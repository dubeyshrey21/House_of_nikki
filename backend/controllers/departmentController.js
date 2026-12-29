const { db } = require("../config/db");
const { checkModuleAccess } = require("../utils/moduleAccess");
const { logAudit } = require("../utils/auditLogger");

const authorize = async (req, res) => {
  const tenantId = req.user.tenant_id;

  if (!(await checkModuleAccess(tenantId, "employee"))) {
    res.status(403).json({ success: false, message: "Employee module is not enabled or has expired." });
    return false;
  }

  const [permissions] = await db.execute(
    `SELECT 1
     FROM role_permissions rp
     INNER JOIN roles r
       ON r.id = rp.role_id AND r.tenant_id = ?
     INNER JOIN permissions p ON p.code = rp.permission_code
     WHERE r.id = ? AND p.code = ?
     LIMIT 1`,
    [req.user.tenant_id, req.user.role_id, "people.manage"]
  );

  if (!permissions.length || req.user.data_scope !== "ALL") {
    res.status(403).json({ success: false, message: "You do not have permission to manage departments." });
    return false;
  }

  return true;
};

const validId = value => /^(?:[1-9]\d*)$/.test(String(value ?? "")) && Number.isSafeInteger(Number(value));
const isRecord = value => value !== null && typeof value === "object" && !Array.isArray(value);
const hasOnlyKeys = (value, allowed) => isRecord(value) && Object.keys(value).every(key => allowed.includes(key));
const validOptionalText = (value, max) => value === undefined || value === null || (typeof value === "string" && value.length <= max);
const audit = async (req, action, id, oldValues, newValues, connection = db) => {
  try {
    await logAudit({
      tenantId: req.user.tenant_id,
      userId: req.user.user_id,
      moduleCode: "employee",
      action,
      entityType: "department",
      entityId: id,
      oldValues,
      newValues,
      ipAddress: req.ip,
      connection
    });
  } catch (error) {
    console.error("Department audit log error:", error.message);

    // Transactional callers must fail if their audit insert fails.
    if (connection !== db) {
      throw error;
    }
  }
};

const getDepartments = async (req, res) => {
  try {
    if (!(await authorize(req, res))) return;

    const tenantId = req.user.tenant_id;
    if (!hasOnlyKeys(req.query, ["search", "status"]) ||
        !validOptionalText(req.query.search, 100) || !validOptionalText(req.query.status, 10)) {
      return res.status(400).json({ success: false, message: "Invalid department search filters." });
    }
    const search = (req.query.search || "").trim();
    const status = (req.query.status || "").toUpperCase();

    if (status && !["ACTIVE", "INACTIVE"].includes(status)) {
      return res.status(400).json({ success: false, message: "Invalid department status." });
    }

    const conditions = ["d.tenant_id = ?"];
    const values = [tenantId];

    if (search) {
      conditions.push("(d.department_name LIKE ? OR d.department_code LIKE ? OR d.description LIKE ?)");
      values.push(`%${search}%`, `%${search}%`, `%${search}%`);
    }

    if (status) {
      conditions.push("d.status = ?");
      values.push(status);
    }

    const [departments] = await db.execute(
      `SELECT d.id, d.department_name, d.department_code, d.description,
        d.head_employee_id, d.status,
        h.full_name AS head_name, h.employee_code AS head_employee_code,
        (SELECT COUNT(*) FROM employees e WHERE e.tenant_id = d.tenant_id AND e.department_id = d.id) AS employee_count,
        (SELECT COUNT(*) FROM designations g WHERE g.tenant_id = d.tenant_id AND g.department_id = d.id) AS designation_count
       FROM departments d
       LEFT JOIN employees h ON h.tenant_id = d.tenant_id AND h.id = d.head_employee_id
       WHERE ${conditions.join(" AND ")}
       ORDER BY d.department_name ASC`,
      values
    );

    return res.json({ success: true, count: departments.length, departments });
  } catch (error) {
    console.error("Get departments error:", error);
    return res.status(500).json({ success: false, message: "Unable to load departments." });
  }
};

const getDepartmentOptions = async (req, res) => {
  try {
    if (!(await authorize(req, res))) return;

    const [employees] = await db.execute(
      `SELECT id, employee_code, full_name, department_id
       FROM employees
       WHERE tenant_id = ? AND employment_status IN ('ACTIVE', 'PROBATION')
       ORDER BY full_name`,
      [req.user.tenant_id]
    );

    return res.json({ success: true, employees });
  } catch (error) {
    console.error("Department options error:", error);
    return res.status(500).json({ success: false, message: "Unable to load department options." });
  }
};

const createDepartment = async (req, res) => {
  let connection; let transactionStarted = false;
  try {
    if (!(await authorize(req, res))) return;
    if (!hasOnlyKeys(req.body, ["department_name", "department_code", "description", "head_employee_id"]) ||
        typeof req.body.department_name !== "string" || typeof req.body.department_code !== "string" ||
        !validOptionalText(req.body.description, 5000)) {
      return res.status(400).json({ success: false, message: "Invalid department fields." });
    }
    const name = req.body.department_name.trim();
    const code = req.body.department_code.trim().toUpperCase();
    const description = (req.body.description || "").trim() || null;
    const headRaw = req.body.head_employee_id;
    const headId = headRaw === "" || headRaw === undefined || headRaw === null ? null : headRaw;
    if (!name || name.length > 150) return res.status(400).json({ success: false, message: "Department name is required (maximum 150 characters)." });
    if (!/^[A-Z0-9_-]{2,30}$/.test(code)) return res.status(400).json({ success: false, message: "Code must contain 2–30 letters, numbers, hyphens or underscores." });
    if (description && description.length > 5000) return res.status(400).json({ success: false, message: "Description is too long." });
    if (headId !== null && !validId(headId)) return res.status(400).json({ success: false, message: "Invalid department head." });
    connection = await db.getConnection(); await connection.beginTransaction(); transactionStarted = true;
    if (headId !== null) {
      const [heads] = await connection.query(
        `SELECT id FROM employees WHERE tenant_id = ? AND id = ? AND employment_status IN ('ACTIVE','PROBATION') LIMIT 1 FOR UPDATE`,
        [req.user.tenant_id, headId]
      );
      if (!heads.length) { await connection.rollback(); transactionStarted = false; return res.status(400).json({ success: false, message: "Selected department head is not an active employee." }); }
    }
    const [result] = await connection.query(
      `INSERT INTO departments (tenant_id, department_name, department_code, description, head_employee_id, status) VALUES (?, ?, ?, ?, ?, 'ACTIVE')`,
      [req.user.tenant_id, name, code, description, headId]
    );
    await audit(req, "DEPARTMENT_CREATED", result.insertId, null, { department_name: name, department_code: code, description, head_employee_id: headId, status: "ACTIVE" }, connection);
    await connection.commit(); transactionStarted = false;
    return res.status(201).json({ success: true, message: "Department created successfully.", id: result.insertId });
  } catch (error) {
    if (connection && transactionStarted) await connection.rollback();
    if (error.code === "ER_DUP_ENTRY") return res.status(409).json({ success: false, message: "A department with this name or code already exists." });
    console.error("Create department error:", error);
    return res.status(500).json({ success: false, message: "Unable to create department." });
  } finally { if (connection) connection.release(); }
};

const updateDepartment = async (req, res) => {
  let connection; let transactionStarted = false;
  try {
    if (!(await authorize(req, res))) return;
    if (!validId(req.params.id)) return res.status(400).json({ success: false, message: "Invalid department ID." });
    if (!hasOnlyKeys(req.body, ["department_name", "department_code", "description", "head_employee_id"]) ||
        typeof req.body.department_name !== "string" || typeof req.body.department_code !== "string" ||
        !validOptionalText(req.body.description, 5000)) {
      return res.status(400).json({ success: false, message: "Invalid department fields." });
    }
    const name = req.body.department_name.trim();
    const code = req.body.department_code.trim().toUpperCase();
    const description = (req.body.description || "").trim() || null;
    const headRaw = req.body.head_employee_id;
    const headId = headRaw === "" || headRaw === undefined || headRaw === null ? null : headRaw;
    if (!name || name.length > 150) return res.status(400).json({ success: false, message: "Department name is required (maximum 150 characters)." });
    if (!/^[A-Z0-9_-]{2,30}$/.test(code)) return res.status(400).json({ success: false, message: "Enter a valid department code (2–30 characters)." });
    if (description && description.length > 5000) return res.status(400).json({ success: false, message: "Description is too long." });
    if (headId !== null && !validId(headId)) return res.status(400).json({ success: false, message: "Invalid department head." });
    connection = await db.getConnection(); await connection.beginTransaction(); transactionStarted = true;
    const [existing] = await connection.query(
      `SELECT * FROM departments WHERE tenant_id = ? AND id = ? LIMIT 1 FOR UPDATE`,
      [req.user.tenant_id, req.params.id]
    );
    if (!existing.length) { await connection.rollback(); transactionStarted = false; return res.status(404).json({ success: false, message: "Department not found." }); }
    if (headId !== null) {
      const [heads] = await connection.query(
        `SELECT id FROM employees WHERE tenant_id = ? AND id = ? AND employment_status IN ('ACTIVE','PROBATION') LIMIT 1 FOR UPDATE`,
        [req.user.tenant_id, headId]
      );
      if (!heads.length) { await connection.rollback(); transactionStarted = false; return res.status(400).json({ success: false, message: "Selected department head is not an active employee." }); }
    }
    await connection.query(
      `UPDATE departments SET department_name = ?, department_code = ?, description = ?, head_employee_id = ? WHERE tenant_id = ? AND id = ?`,
      [name, code, description, headId, req.user.tenant_id, req.params.id]
    );
    await audit(req, "DEPARTMENT_UPDATED", req.params.id, existing[0], { department_name: name, department_code: code, description, head_employee_id: headId }, connection);
    await connection.commit(); transactionStarted = false;
    return res.json({ success: true, message: "Department updated successfully." });
  } catch (error) {
    if (connection && transactionStarted) await connection.rollback();
    if (error.code === "ER_DUP_ENTRY") return res.status(409).json({ success: false, message: "A department with this name or code already exists." });
    console.error("Update department error:", error);
    return res.status(500).json({ success: false, message: "Unable to update department." });
  } finally { if (connection) connection.release(); }
};

const updateDepartmentStatus = async (req, res) => {
  let connection;
  let transactionStarted = false;

  try {
    if (!(await authorize(req, res))) return;

    if (!validId(req.params.id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid department ID."
      });
    }

    if (!hasOnlyKeys(req.body, ["status"]) || typeof req.body.status !== "string") {
      return res.status(400).json({ success: false, message: "Invalid status payload." });
    }
    const status = req.body.status.toUpperCase();

    if (!["ACTIVE", "INACTIVE"].includes(status)) {
      return res.status(400).json({
        success: false,
        message: "Invalid status."
      });
    }

    connection = await db.getConnection();
    await connection.beginTransaction();
    transactionStarted = true;

    // Serialize department status changes with employee assignments.
    const [rows] = await connection.query(
      `SELECT *
       FROM departments
       WHERE tenant_id = ?
         AND id = ?
       LIMIT 1
       FOR UPDATE`,
      [req.user.tenant_id, req.params.id]
    );

    if (!rows.length) {
      await connection.rollback();
      transactionStarted = false;

      return res.status(404).json({
        success: false,
        message: "Department not found."
      });
    }

    if (status === "INACTIVE") {
      const [assigned] = await connection.query(
        `SELECT COUNT(*) AS total
         FROM employees
         WHERE tenant_id = ?
           AND department_id = ?
           AND employment_status IN ('ACTIVE', 'PROBATION')`,
        [req.user.tenant_id, req.params.id]
      );

      if (Number(assigned[0].total) > 0) {
        await connection.rollback();
        transactionStarted = false;

        return res.status(409).json({
          success: false,
          message: "This department has active or probation employees. Reassign them before deactivating it."
        });
      }
    }

    await connection.query(
      `UPDATE departments
       SET status = ?
       WHERE tenant_id = ?
         AND id = ?`,
      [status, req.user.tenant_id, req.params.id]
    );

    await audit(
      req,
      status === "ACTIVE"
        ? "DEPARTMENT_ACTIVATED"
        : "DEPARTMENT_DEACTIVATED",
      req.params.id,
      { status: rows[0].status },
      { status },
      connection
    );

    await connection.commit();
    transactionStarted = false;

    return res.json({
      success: true,
      message: `Department ${status.toLowerCase()} successfully.`
    });
  } catch (error) {
    if (connection && transactionStarted) {
      try {
        await connection.rollback();
      } catch (rollbackError) {
        console.error("Department status rollback error:", rollbackError);
      }
    }

    console.error("Department status error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to update department status."
    });
  } finally {
    if (connection) connection.release();
  }
};

module.exports = { getDepartments, getDepartmentOptions, createDepartment, updateDepartment, updateDepartmentStatus };
