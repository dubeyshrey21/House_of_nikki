const { db } = require("../config/db");
const { hasOnlyKeys, parseNotificationLimit } = require("../utils/platformValidation");
const { checkModuleAccess } = require("../utils/moduleAccess");
const { logAudit } = require("../utils/auditLogger");
const {
  createSseTicket,
  consumeSseTicket,
  openNotificationStream,
  publishNotificationCreated
} = require("../services/realtimeNotificationService");
const { enqueueEmail } = require("../services/notificationService");

const validId = value =>
  /^\d+$/.test(String(value ?? "")) &&
  Number.isSafeInteger(Number(value)) && Number(value) > 0;


const hasPermission = async (tenantId, roleId, code, connection = db) => {
  const [rows] = await connection.query(
    `SELECT 1
     FROM role_permissions rp
     INNER JOIN roles r
       ON r.id = rp.role_id AND r.tenant_id = ?
     INNER JOIN permissions p ON p.code = rp.permission_code
     WHERE r.id = ? AND p.code = ?
     LIMIT 1`,
    [tenantId, roleId, code]
  );
  return rows.length > 0;
};

const authorizeAdmin = async (req, res) => {
  if (!await checkModuleAccess(req.user.tenant_id, "employee")) {
    res.status(403).json({ success: false, message: "Employee module is unavailable." });
    return false;
  }
  const allowed = await hasPermission(req.user.tenant_id, req.user.role_id, "employee.manage");
  if (!allowed || req.user.data_scope !== "ALL") {
    res.status(403).json({ success: false, message: "Full employee management permission is required." });
    return false;
  }
  return true;
};

const getMyNotifications = async (req, res) => {
  try {
    const parsedLimit = parseNotificationLimit(req.query || {});
    if (!parsedLimit.valid) {
      return res.status(400).json({
        success: false,
        message: "Notification query accepts only an integer limit from 1 to 100."
      });
    }
    const limit = parsedLimit.value;
    const [rows] = await db.query(
      `SELECT id, title, message, notification_type, reference_type,
       reference_id, read_at, created_at
       FROM notifications WHERE tenant_id = ? AND user_id = ?
       ORDER BY created_at DESC, id DESC LIMIT ?`,
      [req.user.tenant_id, req.user.user_id, limit]
    );
    const [[counts]] = await db.query(
      `SELECT COUNT(*) AS total_count,
       SUM(CASE WHEN read_at IS NULL THEN 1 ELSE 0 END) AS unread_count
       FROM notifications WHERE tenant_id = ? AND user_id = ?`,
      [req.user.tenant_id, req.user.user_id]
    );
    return res.json({
      success: true,
      data: rows,
      counts: {
        total: Number(counts.total_count || 0),
        unread: Number(counts.unread_count || 0)
      }
    });
  } catch (error) {
    console.error("Get notifications:", error);
    return res.status(500).json({ success: false, message: "Unable to load notifications." });
  }
};

const markNotificationRead = async (req, res) => {
  try {
    if (!validId(req.params.id)) {
      return res.status(400).json({ success: false, message: "Invalid notification ID." });
    }
    const [result] = await db.query(
      `UPDATE notifications SET read_at = COALESCE(read_at, UTC_TIMESTAMP())
       WHERE id = ? AND tenant_id = ? AND user_id = ?`,
      [Number(req.params.id), req.user.tenant_id, req.user.user_id]
    );
    if (!result.affectedRows) {
      const [rows] = await db.query(
        `SELECT id FROM notifications WHERE id = ? AND tenant_id = ? AND user_id = ?`,
        [Number(req.params.id), req.user.tenant_id, req.user.user_id]
      );
      if (!rows.length) {
        return res.status(404).json({ success: false, message: "Notification not found." });
      }
    }
    return res.json({ success: true, message: "Notification marked as read." });
  } catch (error) {
    console.error("Mark notification read:", error);
    return res.status(500).json({ success: false, message: "Unable to update notification." });
  }
};

const markAllNotificationsRead = async (req, res) => {
  try {
    const [result] = await db.query(
      `UPDATE notifications
       SET read_at = COALESCE(read_at, UTC_TIMESTAMP())
       WHERE tenant_id = ? AND user_id = ? AND read_at IS NULL`,
      [req.user.tenant_id, req.user.user_id]
    );
    return res.json({
      success: true,
      message: "All notifications marked as read.",
      data: { updated: Number(result.affectedRows || 0) }
    });
  } catch (error) {
    console.error("Mark all notifications read:", error);
    return res.status(500).json({
      success: false,
      message: "Unable to mark all notifications as read."
    });
  }
};

const getRecipients = async (req, res) => {
  try {
    if (!await authorizeAdmin(req, res)) return;
    const [rows] = await db.query(
      `SELECT e.id AS employee_id, e.employee_code, e.full_name, u.email, m.user_id
       FROM employees e
       INNER JOIN memberships m ON m.tenant_id = e.tenant_id AND m.user_id = e.user_id
       INNER JOIN users u ON u.id = e.user_id
       WHERE e.tenant_id = ? AND e.user_id IS NOT NULL
       AND m.account_status = 'ACTIVE'
       AND e.employment_status IN ('ACTIVE','PROBATION','NOTICE_PERIOD')
       ORDER BY e.full_name`,
      [req.user.tenant_id]
    );
    return res.json({ success: true, data: rows });
  } catch (error) {
    console.error("Get notification recipients:", error);
    return res.status(500).json({ success: false, message: "Unable to load linked employee accounts." });
  }
};

const sendNotification = async (req, res) => {
  let connection;
  let transactionStarted = false;
  try {
    if (!await authorizeAdmin(req, res)) return;
    if (!hasOnlyKeys(req.body, ["employee_id", "title", "message", "notification_type"])) {
      return res.status(400).json({
        success: false,
        message: "Unsupported notification fields were supplied."
      });
    }
    const { employee_id, title, message, notification_type = "INFO" } = req.body;
    const allowedTypes = ["INFO", "SUCCESS", "WARNING", "ALERT"];

    if (!validId(employee_id)) {
      return res.status(400).json({ success: false, message: "Select a valid employee." });
    }
    if (typeof title !== "string" || !title.trim() || title.trim().length > 200) {
      return res.status(400).json({ success: false, message: "Title is required (maximum 200 characters)." });
    }
    if (typeof message !== "string" || !message.trim() || message.trim().length > 10000) {
      return res.status(400).json({ success: false, message: "Message is required (maximum 10,000 characters)." });
    }
    if (!allowedTypes.includes(notification_type)) {
      return res.status(400).json({ success: false, message: "Invalid notification type." });
    }

    connection = await db.getConnection();
    await connection.beginTransaction();
    transactionStarted = true;

    const [recipients] = await connection.query(
      `SELECT e.id, e.user_id, u.email FROM employees e
       INNER JOIN users u ON u.id = e.user_id
       INNER JOIN memberships m ON m.tenant_id = e.tenant_id AND m.user_id = e.user_id
       WHERE e.id = ? AND e.tenant_id = ? AND e.user_id IS NOT NULL
       AND m.account_status = 'ACTIVE'
       AND e.employment_status IN ('ACTIVE','PROBATION','NOTICE_PERIOD')
       LIMIT 1 FOR UPDATE`,
      [Number(employee_id), req.user.tenant_id]
    );

    if (!recipients.length) {
      await connection.rollback();
      transactionStarted = false;
      return res.status(400).json({
        success: false,
        message: "Employee has no active linked login account. Link an account before sending a notification."
      });
    }

    const recipient = recipients[0];
    const [result] = await connection.query(
      `INSERT INTO notifications
       (tenant_id, user_id, title, message, notification_type, reference_type, reference_id)
       VALUES (?, ?, ?, ?, ?, 'employee', ?)`,
      [req.user.tenant_id, recipient.user_id, title.trim(), message.trim(),
       notification_type, Number(employee_id)]
    );

    await logAudit({
      tenantId: req.user.tenant_id,
      userId: req.user.user_id,
      action: "EMPLOYEE_NOTIFICATION_SENT",
      entityType: "notification",
      entityId: result.insertId,
      newValues: { employee_id: Number(employee_id), recipient_user_id: recipient.user_id, notification_type },
      ipAddress: req.ip,
      connection
    });

    await connection.commit();
    transactionStarted = false;

    // In-app delivery is committed independently. Email is best-effort:
    // an SMTP/outbox issue must not erase the employee's in-app notification.
    let emailQueued = false;
    try {
      await enqueueEmail({
        tenantId: req.user.tenant_id,
        userId: recipient.user_id,
        recipientEmail: recipient.email,
        templateKey: "notification",
        payload: { title: title.trim(), message: message.trim() },
        idempotencyKey: `employee-notification-${result.insertId}`
      });
      emailQueued = true;
    } catch (emailError) {
      console.error("Notification email enqueue failed:", emailError.message);
    }

    publishNotificationCreated({
      tenantId: req.user.tenant_id,
      userId: recipient.user_id
    });

    return res.status(201).json({
      success: true,
      message: emailQueued
        ? "In-app notification created; email queued separately."
        : "In-app notification created. Email could not be queued.",
      data: { id: result.insertId, inAppDelivered: true, emailQueued }
    });
  } catch (error) {
    if (connection && transactionStarted) {
      try { await connection.rollback(); } catch {}
    }
    console.error("Send notification:", error);
    return res.status(500).json({ success: false, message: "Unable to send notification." });
  } finally {
    if (connection) connection.release();
  }
};


const createNotificationStreamTicket = async (req, res) => {
  try {
    const result = await createSseTicket({
      tenantId: req.user.tenant_id,
      userId: req.user.user_id,
      sessionId: req.user.session_id
    });

    res.set("Cache-Control", "no-store");
    res.set("Pragma", "no-cache");
    res.set("Referrer-Policy", "no-referrer");

    return res.status(201).json({
      success: true,
      data: {
        ticket: result.ticket,
        expiresIn: result.expiresIn
      }
    });
  } catch (error) {
    console.error("Create notification stream ticket:", error.message);
    return res.status(500).json({
      success: false,
      message: "Unable to establish notification stream."
    });
  }
};

const connectNotificationStream = async (req, res) => {
  try {
    const ticket = req.query.ticket;
    const identity = await consumeSseTicket(ticket);

    if (!identity) {
      return res.status(401).json({
        success: false,
        message: "Notification stream ticket is invalid, expired, or already used."
      });
    }

    return openNotificationStream(req, res, identity);
  } catch (error) {
    console.error("Open notification stream:", error.message);

    if (!res.headersSent) {
      return res.status(500).json({
        success: false,
        message: "Unable to establish notification stream."
      });
    }

    return res.end();
  }
};

module.exports = {
  getMyNotifications,
  markNotificationRead,
  markAllNotificationsRead,
  getRecipients,
  sendNotification,
  createNotificationStreamTicket,
  connectNotificationStream
};
