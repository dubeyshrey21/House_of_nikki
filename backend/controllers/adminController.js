
const { db } = require("../config/db");
const { checkModuleAccess } = require("../utils/moduleAccess");
const { logAudit } = require("../utils/auditLogger");
const {
  createInAppNotification,
  enqueueEmail
} = require("../services/notificationService");

// Check whether Employee module is enabled and not expired
const checkEmployeeModule = async (tenantId, connection = db) => {
  return checkModuleAccess(tenantId, "employee", connection);
};

// Check permission
const hasPermission = async (tenantId, roleId, permissionCode, connection = db) => {
  const [rows] = await connection.execute(
    `SELECT 1
     FROM role_permissions rp
     INNER JOIN roles r
       ON r.id = rp.role_id AND r.tenant_id = ?
     INNER JOIN permissions p
       ON p.code = rp.permission_code
     WHERE r.id = ? AND p.code = ?
     LIMIT 1`,
    [tenantId, roleId, permissionCode]
  );
  return rows.length > 0;
};

// Validate user ID
const isValidUserId = (value) => {
  return (
    (typeof value === "string" ||
      typeof value === "number") &&
    String(value).trim() !== "" &&
    /^\d+$/.test(String(value)) &&
    Number.isSafeInteger(Number(value)) &&
    Number(value) > 0
  );
};

// Safely rollback transaction
const rollbackTransaction = async (
  connection,
  transactionStarted
) => {
  if (connection && transactionStarted) {
    try {
      await connection.rollback();
    } catch (error) {
      console.error("Transaction Rollback Error:", error.message);
    }
  }
};

// Check admin permission and module access
const authorizeEmployeeManagement = async (req, res) => {
  const tenantId = req.user.tenant_id;
  const roleId = req.user.role_id;

  const moduleEnabled = await checkEmployeeModule(tenantId);

  if (!moduleEnabled) {
    res.status(403).json({
      success: false,
      message: "Employee module is not enabled or has expired."
    });

    return false;
  }

  const allowed = await hasPermission(req.user.tenant_id, roleId,
    "people.manage"
  );

  if (!allowed || req.user.data_scope !== "ALL") {
    res.status(403).json({
      success: false,
      message: "You do not have permission to manage employee registrations."
    });

    return false;
  }

  return true;
};

// GET /api/admin/pending-employees
const getPendingEmployees = async (req, res) => {
  try {
    const authorized = await authorizeEmployeeManagement(req, res);

    if (!authorized) {
      return;
    }

    const [employees] = await db.execute(
      `SELECT
         u.id,
         u.full_name,
         u.email,
         u.phone,
         m.account_status,
         m.created_at
       FROM memberships m
       INNER JOIN users u
         ON u.id = m.user_id
       INNER JOIN roles r
         ON r.id = m.role_id
         AND r.tenant_id = m.tenant_id
       WHERE m.tenant_id = ?
         AND r.role_name = 'Employee'
         AND m.account_status = 'PENDING'
       ORDER BY m.created_at DESC`,
      [req.user.tenant_id]
    );

    return res.status(200).json({
      success: true,
      count: employees.length,
      employees
    });
  } catch (error) {
    console.error("Pending Employees Error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to fetch employee requests."
    });
  }
};

// PUT /api/admin/approve-employee/:id
const approveEmployee = async (req, res) => {
  let connection;
  let transactionStarted = false;

  try {
    if (!isValidUserId(req.params.id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid employee user ID."
      });
    }

    const authorized = await authorizeEmployeeManagement(req, res);

    if (!authorized) {
      return;
    }

    const userId = Number(req.params.id);
    const tenantId = req.user.tenant_id;

    connection = await db.getConnection();

    await connection.beginTransaction();
    transactionStarted = true;

    // Recheck module access inside transaction
    if (!await checkEmployeeModule(tenantId, connection)) {
      throw new Error("EMPLOYEE_MODULE_UNAVAILABLE");
    }

    // Lock pending membership before approval
    const [requests] = await connection.execute(
      `SELECT
         m.user_id,
         m.role_id,
         m.account_status,
         u.full_name,
         u.email,
         u.phone
       FROM memberships m
       INNER JOIN users u
         ON u.id = m.user_id
       INNER JOIN roles r
         ON r.id = m.role_id
         AND r.tenant_id = m.tenant_id
       WHERE m.tenant_id = ?
         AND m.user_id = ?
         AND r.role_name = 'Employee'
         AND m.account_status = 'PENDING'
       FOR UPDATE`,
      [tenantId, userId]
    );

    if (requests.length !== 1) {
      await rollbackTransaction(connection, transactionStarted);
      transactionStarted = false;

      return res.status(404).json({
        success: false,
        message: "Pending employee request not found."
      });
    }

    const employee = requests[0];

    // Generate tenant-specific employee code
    const employeeCode = `EMP-${tenantId}-${employee.user_id}`;

    // Check whether employee record already exists
    const [existingEmployees] = await connection.execute(
      `SELECT id, employee_code
       FROM employees
       WHERE tenant_id = ?
         AND user_id = ?
       LIMIT 1
       FOR UPDATE`,
      [tenantId, employee.user_id]
    );

    let finalEmployeeCode = employeeCode;
    let employeeRecordId;

    if (existingEmployees.length > 0) {
      // Reuse existing employee record
      finalEmployeeCode = existingEmployees[0].employee_code;
      employeeRecordId = existingEmployees[0].id;
    } else {
      // Create canonical employee record
      const [insertResult] = await connection.execute(
        `INSERT INTO employees (
           tenant_id,
           user_id,
           employee_code,
           full_name,
           phone
         )
         VALUES (?, ?, ?, ?, ?)`,
        [
          tenantId,
          employee.user_id,
          employeeCode,
          employee.full_name,
          employee.phone
        ]
      );

      employeeRecordId = insertResult.insertId;
    }

    // Activate employee membership
    const [updateResult] = await connection.execute(
      `UPDATE memberships
       SET account_status = 'ACTIVE'
       WHERE tenant_id = ?
         AND user_id = ?
         AND account_status = 'PENDING'`,
      [tenantId, employee.user_id]
    );

    if (updateResult.affectedRows !== 1) {
      throw new Error("MEMBERSHIP_ACTIVATION_FAILED");
    }

    await logAudit({
      tenantId,
      userId: req.user.user_id,
      action: "EMPLOYEE_REGISTRATION_APPROVED",
      entityType: "employee",
      entityId: employeeRecordId,
      newValues: {
        user_id: employee.user_id,
        employee_code: finalEmployeeCode,
        account_status: "ACTIVE"
      },
      ipAddress: req.ip,
      connection
    });

    await createInAppNotification({
      connection,
      tenantId,
      userId: employee.user_id,
      title: "Employee account approved",
      message: `Your employee account has been approved. Your employee code is ${finalEmployeeCode}. You can now sign in to House of Nikki EMS.`,
      notificationType: "SUCCESS",
      referenceType: "employee",
      referenceId: employeeRecordId
    });

    await enqueueEmail({
      connection,
      tenantId,
      userId: employee.user_id,
      recipientEmail: employee.email,
      templateKey: "employee_approved",
      payload: {
        fullName: employee.full_name,
        employeeCode: finalEmployeeCode
      },
      idempotencyKey: `employee-approval-${tenantId}-${employee.user_id}`
    });

    await connection.commit();
    transactionStarted = false;

    return res.status(200).json({
      success: true,
      message: "Employee approved. Notification and email have been queued.",
      employee: {
        user_id: employee.user_id,
        employee_id: employeeRecordId,
        employee_code: finalEmployeeCode
      }
    });
  } catch (error) {
    await rollbackTransaction(connection, transactionStarted);
    transactionStarted = false;

    console.error("Approve Employee Error:", error);

    if (error.message === "EMPLOYEE_MODULE_UNAVAILABLE") {
      return res.status(403).json({
        success: false,
        message: "Employee module is not enabled or has expired."
      });
    }

    if (error.code === "ER_DUP_ENTRY") {
      return res.status(409).json({
        success: false,
        message: "Employee record already exists or employee code is duplicated."
      });
    }

    return res.status(500).json({
      success: false,
      message: "Unable to approve employee."
    });
  } finally {
    if (connection) {
      connection.release();
    }
  }
};

// PUT /api/admin/reject-employee/:id
const rejectEmployee = async (req, res) => {
  let connection;
  let transactionStarted = false;

  try {
    if (!isValidUserId(req.params.id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid employee user ID."
      });
    }

    const authorized = await authorizeEmployeeManagement(req, res);

    if (!authorized) {
      return;
    }

    const reasonInput = req.body?.reason;
    if (reasonInput !== undefined &&
        (typeof reasonInput !== "string" || reasonInput.length > 500)) {
      return res.status(400).json({
        success: false,
        message: "Rejection reason must be text up to 500 characters."
      });
    }

    const rejectionReason = typeof reasonInput === "string"
      ? reasonInput.trim()
      : "";

    const userId = Number(req.params.id);
    const tenantId = req.user.tenant_id;

    connection = await db.getConnection();

    await connection.beginTransaction();
    transactionStarted = true;

    // Recheck module access inside transaction
    if (!await checkEmployeeModule(tenantId, connection)) {
      throw new Error("EMPLOYEE_MODULE_UNAVAILABLE");
    }

    // Lock pending membership
    const [requests] = await connection.execute(
      `SELECT m.user_id, m.account_status, u.full_name, u.email
       FROM memberships m
       INNER JOIN users u
         ON u.id = m.user_id
       INNER JOIN roles r
         ON r.id = m.role_id
         AND r.tenant_id = m.tenant_id
       WHERE m.tenant_id = ?
         AND m.user_id = ?
         AND r.role_name = 'Employee'
         AND m.account_status = 'PENDING'
       FOR UPDATE`,
      [tenantId, userId]
    );

    if (requests.length !== 1) {
      await rollbackTransaction(connection, transactionStarted);
      transactionStarted = false;

      return res.status(404).json({
        success: false,
        message: "Pending employee request not found."
      });
    }

    const [result] = await connection.execute(
      `UPDATE memberships
       SET account_status = 'REJECTED'
       WHERE tenant_id = ?
         AND user_id = ?
         AND account_status = 'PENDING'`,
      [tenantId, userId]
    );

    if (result.affectedRows !== 1) {
      throw new Error("MEMBERSHIP_REJECTION_FAILED");
    }

    await logAudit({
      tenantId,
      userId: req.user.user_id,
      action: "EMPLOYEE_REGISTRATION_REJECTED",
      entityType: "employee_registration",
      entityId: userId,
      oldValues: {
        account_status: "PENDING"
      },
      newValues: {
        account_status: "REJECTED"
      },
      ipAddress: req.ip,
      connection
    });

    const employee = requests[0];
    const rejectionMessage = rejectionReason
      ? `Your employee registration was not approved. Reason: ${rejectionReason}`
      : "Your employee registration was not approved. Please contact House of Nikki for further information.";

    await createInAppNotification({
      connection,
      tenantId,
      userId: employee.user_id,
      title: "Employee registration update",
      message: rejectionMessage,
      notificationType: "WARNING",
      referenceType: "employee_registration",
      referenceId: employee.user_id
    });

    await enqueueEmail({
      connection,
      tenantId,
      userId: employee.user_id,
      recipientEmail: employee.email,
      templateKey: "employee_rejected",
      payload: {
        fullName: employee.full_name,
        reason: rejectionReason
      },
      idempotencyKey: `employee-rejection-${tenantId}-${employee.user_id}`
    });

    await connection.commit();
    transactionStarted = false;

    return res.status(200).json({
      success: true,
      message: "Registration rejected. Notification and email have been queued."
    });
  } catch (error) {
    await rollbackTransaction(connection, transactionStarted);
    transactionStarted = false;

    console.error("Reject Employee Error:", error);

    if (error.message === "EMPLOYEE_MODULE_UNAVAILABLE") {
      return res.status(403).json({
        success: false,
        message: "Employee module is not enabled or has expired."
      });
    }

    return res.status(500).json({
      success: false,
      message: "Unable to reject employee."
    });
  } finally {
    if (connection) {
      connection.release();
    }
  }
};

module.exports = {
  getPendingEmployees,
  approveEmployee,
  rejectEmployee
};
