const { db } = require("../config/db");
const { logAudit } = require("../utils/auditLogger");
const { checkModuleAccess } = require("../utils/moduleAccess");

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

const validId = value =>
  /^\d+$/.test(String(value)) &&
  Number.isSafeInteger(Number(value)) &&
  Number(value) > 0;

const isValidIndianMobile = value =>
  typeof value === "string" && /^[6-9]\d{9}$/.test(value.trim());

const isValidISODate = value => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  const isRealDate = date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day;
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  return isRealDate && date <= today;
};

const validateEmployeeProfilePayload = body => {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return "Invalid profile data.";
  }

  const bodyKeys = Object.keys(body);
  if (bodyKeys.some(key => !["profile", "emergency_contacts"].includes(key))) {
    return "Unsupported employee profile field provided.";
  }

  const profile = body.profile ?? {};
  const contacts = body.emergency_contacts;
  const allowedProfileKeys = new Set([
    "alternate_email", "date_of_birth", "gender", "address", "work_location"
  ]);
  if (Object.keys(profile).some(key => !allowedProfileKeys.has(key))) {
    return "Unsupported personal information field provided.";
  }

  if (!profile || typeof profile !== "object" || Array.isArray(profile)) {
    return "Invalid personal information.";
  }
  if (!Array.isArray(contacts) || contacts.length > 10) {
    return "Provide a valid emergency contact list (maximum 10).";
  }

  const alternateEmail = profile.alternate_email ?? "";
  const dob = profile.date_of_birth ?? "";
  const gender = profile.gender ?? "";
  const address = profile.address ?? "";
  const workLocation = profile.work_location ?? "";

  if (typeof alternateEmail !== "string" ||
      (alternateEmail.trim() && (alternateEmail.length > 190 ||
       !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(alternateEmail.trim())))) {
    return "Enter a valid alternate email address.";
  }
  if (dob !== "" && !isValidISODate(dob)) {
    return "Enter a valid date of birth that is not in the future.";
  }
  if (typeof gender !== "string" || gender.length > 30 ||
      (gender && !["Female", "Male", "Non-binary", "Prefer not to say"].includes(gender))) {
    return "Select a valid gender option.";
  }
  if (typeof workLocation !== "string" || workLocation.length > 150) {
    return "Work location must be 150 characters or fewer.";
  }
  if (typeof address !== "string" || address.length > 5000) {
    return "Address must be 5,000 characters or fewer.";
  }

  for (const contact of contacts) {
    if (!contact || typeof contact !== "object" || Array.isArray(contact) ||
        Object.keys(contact).some(key => !["id", "contact_name", "relationship", "phone", "alternate_phone"].includes(key)) ||
        (contact.id !== undefined && !validId(contact.id)) ||
        typeof contact.contact_name !== "string" ||
        !contact.contact_name.trim() || contact.contact_name.trim().length > 100 ||
        typeof contact.relationship !== "string" ||
        !contact.relationship.trim() || contact.relationship.trim().length > 50 ||
        !isValidIndianMobile(contact.phone) ||
        (contact.alternate_phone !== undefined &&
         contact.alternate_phone !== null &&
         contact.alternate_phone !== "" &&
         !isValidIndianMobile(contact.alternate_phone))) {
      return "Check emergency contacts: enter a name, relationship and valid 10-digit phone number.";
    }
  }

  return null;
};

const employeeAccess = async (req, res, permission) => {
  const moduleEnabled = await checkModuleAccess(req.user.tenant_id, "employee");
  if (!moduleEnabled) {
    res.status(403).json({ success: false, message: "Employee Management is not enabled for this workspace." });
    return false;
  }

  const allowed = await hasPermission(req.user.tenant_id, req.user.role_id, permission);
  if (!allowed) {
    res.status(403).json({ success: false, message: "You do not have permission to access this employee profile." });
    return false;
  }

  if (!["ALL", "SELF"].includes(req.user.data_scope)) {
    res.status(403).json({ success: false, message: "Unsupported data access scope." });
    return false;
  }

  return true;
};

const getEmployeeProfile = async (req, res) => {
  try {
    if (!validId(req.params.id)) {
      return res.status(400).json({ success: false, message: "Invalid employee ID." });
    }

    if (!await employeeAccess(req, res, "employee.view")) return;

    const tenantId = req.user.tenant_id;
    const employeeId = Number(req.params.id);

    const conditions = ["e.tenant_id = ?", "e.id = ?"];
    const values = [tenantId, employeeId];

    if (req.user.data_scope === "SELF") {
      conditions.push("e.user_id = ?");
      values.push(req.user.user_id);
    }

    const [employees] = await db.query(
      `SELECT e.id, e.employee_code, e.full_name, e.phone,
              e.joining_date, e.employment_type, e.employment_status,
              e.branch_id, e.department_id, e.designation_id,
              e.reporting_manager_id, e.created_at, e.updated_at,
              b.branch_name, d.department_name, g.designation_name,
              manager.full_name AS reporting_manager_name,
              p.alternate_email, p.date_of_birth, p.gender,
              p.address, p.work_location, p.updated_at AS profile_updated_at
       FROM employees e
       LEFT JOIN branches b ON b.id = e.branch_id AND b.tenant_id = e.tenant_id
       LEFT JOIN departments d ON d.id = e.department_id AND d.tenant_id = e.tenant_id
       LEFT JOIN designations g ON g.id = e.designation_id AND g.tenant_id = e.tenant_id
       LEFT JOIN employees manager ON manager.id = e.reporting_manager_id AND manager.tenant_id = e.tenant_id
       LEFT JOIN employee_profiles p ON p.employee_id = e.id AND p.tenant_id = e.tenant_id
       WHERE ${conditions.join(" AND ")} LIMIT 1`,
      values
    );

    if (!employees.length) {
      return res.status(404).json({ success: false, message: "Employee not found." });
    }

    const [contacts] = await db.query(
      `SELECT id, contact_name, relationship, phone, alternate_phone
       FROM employee_emergency_contacts
       WHERE tenant_id = ? AND employee_id = ? ORDER BY id`,
      [tenantId, employeeId]
    );

    const [documents] = await db.query(
      `SELECT id, document_type, document_name, file_type, file_size,
              verification_status, uploaded_at
       FROM employee_documents
       WHERE tenant_id = ? AND employee_id = ?
       ORDER BY uploaded_at DESC`,
      [tenantId, employeeId]
    );

    const [history] = await db.query(
      `SELECT h.id, h.previous_status, h.new_status, h.reason, h.changed_at,
              u.full_name AS changed_by_name
       FROM employee_status_history h
       LEFT JOIN users u ON u.id = h.changed_by
       WHERE h.tenant_id = ? AND h.employee_id = ?
       ORDER BY h.changed_at DESC, h.id DESC`,
      [tenantId, employeeId]
    );

    return res.json({
      success: true,
      data: {
        employee: employees[0],
        emergency_contacts: contacts,
        documents,
        status_history: history
      }
    });
  } catch (error) {
    console.error("Get Employee Profile Error:", error);
    return res.status(500).json({ success: false, message: "Unable to load employee profile." });
  }
};


const getMyEmployeeProfile = async (req, res) => {
  try {
    const [rows] = await db.query(
      `SELECT id FROM employees
       WHERE tenant_id = ? AND user_id = ?
       LIMIT 1`,
      [req.user.tenant_id, req.user.user_id]
    );

    if (!rows.length) {
      return res.status(404).json({
        success: false,
        message: "No employee profile is linked to this account."
      });
    }

    req.params.id = String(rows[0].id);
    return getEmployeeProfile(req, res);
  } catch (error) {
    console.error("Get My Employee Profile Error:", error);
    return res.status(500).json({
      success: false,
      message: "Unable to load your employee profile."
    });
  }
};

const updateEmployeeProfile = async (req, res) => {
  let connection;
  let started = false;

  try {
    if (!validId(req.params.id)) {
      return res.status(400).json({ success: false, message: "Invalid employee ID." });
    }

    if (!await employeeAccess(req, res, "employee.manage")) return;

    if (req.user.data_scope !== "ALL") {
      return res.status(403).json({ success: false, message: "Full employee management access is required." });
    }

    const validationError = validateEmployeeProfilePayload(req.body);
    if (validationError) {
      return res.status(400).json({ success: false, message: validationError });
    }

    const { profile, emergency_contacts: contacts } = req.body;
    const alternateEmail = profile.alternate_email?.trim() || null;
    const dob = profile.date_of_birth || null;
    const gender = profile.gender || null;
    const address = profile.address?.trim() || null;
    const workLocation = profile.work_location?.trim() || null;

    connection = await db.getConnection();
    await connection.beginTransaction();
    started = true;

    const [employeeRows] = await connection.query(
      "SELECT id FROM employees WHERE id = ? AND tenant_id = ? FOR UPDATE",
      [Number(req.params.id), req.user.tenant_id]
    );

    if (!employeeRows.length) {
      await connection.rollback();
      started = false;
      return res.status(404).json({ success: false, message: "Employee not found." });
    }

    await connection.query(
      `INSERT INTO employee_profiles
       (employee_id, tenant_id, alternate_email, date_of_birth, gender, address, work_location)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
       alternate_email = VALUES(alternate_email),
       date_of_birth = VALUES(date_of_birth),
       gender = VALUES(gender),
       address = VALUES(address),
       work_location = VALUES(work_location)`,
      [Number(req.params.id), req.user.tenant_id, alternateEmail, dob, gender, address, workLocation]
    );

    await connection.query(
      "DELETE FROM employee_emergency_contacts WHERE tenant_id = ? AND employee_id = ?",
      [req.user.tenant_id, Number(req.params.id)]
    );

    for (const contact of contacts) {
      await connection.query(
        `INSERT INTO employee_emergency_contacts
         (tenant_id, employee_id, contact_name, relationship, phone, alternate_phone)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [
          req.user.tenant_id, Number(req.params.id),
          contact.contact_name.trim(), contact.relationship.trim(),
          contact.phone.trim(), (typeof contact.alternate_phone === "string" ? contact.alternate_phone.trim() : "") || null
        ]
      );
    }

    await logAudit({
      tenantId: req.user.tenant_id,
      userId: req.user.user_id,
      action: "EMPLOYEE_PROFILE_UPDATED",
      entityType: "employee",
      entityId: Number(req.params.id),
      newValues: { profile_updated: true, emergency_contacts_count: contacts.length },
      ipAddress: req.ip,
      connection
    });

    await connection.commit();
    started = false;

    return res.json({ success: true, message: "Employee profile updated successfully." });
  } catch (error) {
    if (connection && started) await connection.rollback();
    console.error("Update Employee Profile Error:", error);
    return res.status(500).json({ success: false, message: "Unable to update employee profile." });
  } finally {
    if (connection) connection.release();
  }
};


const EMPLOYMENT_STATUSES = [
  "ACTIVE", "PROBATION", "NOTICE_PERIOD", "RESIGNED", "TERMINATED"
];

const changeEmployeeStatus = async (req, res) => {
  let connection;
  let started = false;

  try {
    if (!validId(req.params.id)) {
      return res.status(400).json({ success: false, message: "Invalid employee ID." });
    }

    if (!await employeeAccess(req, res, "employee.manage")) return;

    if (req.user.data_scope !== "ALL") {
      return res.status(403).json({ success: false, message: "Full employee management access is required." });
    }

    const statusBody = req.body || {};
    if (!statusBody || typeof statusBody !== "object" || Array.isArray(statusBody) ||
        Object.keys(statusBody).some(key => !["employment_status", "reason"].includes(key))) {
      return res.status(400).json({ success: false, message: "Invalid employment status request." });
    }
    const { employment_status, reason } = statusBody;

    if (!EMPLOYMENT_STATUSES.includes(employment_status)) {
      return res.status(400).json({ success: false, message: "Select a valid employment status." });
    }

    if (typeof reason !== "string" || !reason.trim() || reason.trim().length > 2000) {
      return res.status(400).json({ success: false, message: "A reason is required (maximum 2,000 characters)." });
    }

    connection = await db.getConnection();
    await connection.beginTransaction();
    started = true;

    const [rows] = await connection.query(
      `SELECT id, employment_status
       FROM employees
       WHERE id = ? AND tenant_id = ?
       FOR UPDATE`,
      [Number(req.params.id), req.user.tenant_id]
    );

    if (!rows.length) {
      await connection.rollback();
      started = false;
      return res.status(404).json({ success: false, message: "Employee not found." });
    }

    const previousStatus = rows[0].employment_status;

    if (previousStatus === employment_status) {
      await connection.rollback();
      started = false;
      return res.status(400).json({ success: false, message: "The employee already has this status." });
    }

    await connection.query(
      `UPDATE employees
       SET employment_status = ?
       WHERE id = ? AND tenant_id = ?`,
      [employment_status, Number(req.params.id), req.user.tenant_id]
    );

    await connection.query(
      `INSERT INTO employee_status_history
       (tenant_id, employee_id, previous_status, new_status, reason, changed_by)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        req.user.tenant_id,
        Number(req.params.id),
        previousStatus,
        employment_status,
        reason.trim(),
        req.user.user_id
      ]
    );

    await logAudit({
      tenantId: req.user.tenant_id,
      userId: req.user.user_id,
      action: "EMPLOYEE_STATUS_CHANGED",
      entityType: "employee",
      entityId: Number(req.params.id),
      oldValues: { employment_status: previousStatus },
      newValues: { employment_status, reason: reason.trim() },
      ipAddress: req.ip,
      connection
    });

    await connection.commit();
    started = false;

    return res.json({
      success: true,
      message: "Employment status updated and history recorded.",
      data: { previous_status: previousStatus, employment_status }
    });
  } catch (error) {
    if (connection && started) await connection.rollback();
    console.error("Change Employee Status Error:", error);
    return res.status(500).json({ success: false, message: "Unable to change employment status." });
  } finally {
    if (connection) connection.release();
  }
};

module.exports = {
  getMyEmployeeProfile, getEmployeeProfile, updateEmployeeProfile, changeEmployeeStatus,
  isValidISODate, validateEmployeeProfilePayload
};
