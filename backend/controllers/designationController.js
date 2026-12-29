const { db } = require("../config/db");
const { checkModuleAccess } = require("../utils/moduleAccess");
const { logAudit } = require("../utils/auditLogger");

const authorize = async (req, res) => {
  if (!(await checkModuleAccess(req.user.tenant_id, "employee"))) {
    res.status(403).json({ success: false, message: "Employee module is not enabled or has expired." });
    return false;
  }
  const [rows] = await db.execute(
    `SELECT 1 FROM role_permissions rp
     INNER JOIN roles r
       ON r.id = rp.role_id AND r.tenant_id = ?
     INNER JOIN permissions p ON p.code = rp.permission_code
     WHERE r.id = ? AND p.code = ? LIMIT 1`,
    [req.user.tenant_id, req.user.role_id, "people.manage"]
  );
  if (!rows.length || req.user.data_scope !== "ALL") {
    res.status(403).json({ success: false, message: "You do not have permission to manage designations." });
    return false;
  }
  return true;
};

const validId = value => /^(?:[1-9]\d*)$/.test(String(value ?? "")) && Number.isSafeInteger(Number(value));
const isRecord = value => value !== null && typeof value === "object" && !Array.isArray(value);
const hasOnlyKeys = (value, allowed) => isRecord(value) && Object.keys(value).every(key => allowed.includes(key));
const validOptionalText = (value, max) => value === undefined || value === null || (typeof value === "string" && value.length <= max);

const audit = async (req, action, id, oldValues, newValues, connection = db) => {
  await logAudit({
    tenantId: req.user.tenant_id,
    userId: req.user.user_id,
    moduleCode: "employee",
    action,
    entityType: "designation",
    entityId: id,
    oldValues,
    newValues,
    ipAddress: req.ip,
    connection
  });
};

const getDesignations = async (req, res) => {
  try {
    if (!(await authorize(req, res))) return;
    const tenantId = req.user.tenant_id;
    if (!hasOnlyKeys(req.query, ["search", "department_id", "status"]) ||
        !validOptionalText(req.query.search, 100) ||
        !validOptionalText(req.query.department_id, 20) ||
        !validOptionalText(req.query.status, 10)) {
      return res.status(400).json({ success: false, message: "Invalid designation search filters." });
    }
    const search = (req.query.search || "").trim();
    const departmentId = String(req.query.department_id || "").trim();
    const status = (req.query.status || "").toUpperCase();

    if (status && !["ACTIVE", "INACTIVE"].includes(status))
      return res.status(400).json({ success: false, message: "Invalid status." });

    const conditions = ["g.tenant_id = ?"];
    const values = [tenantId];

    if (search) {
      conditions.push("(g.designation_name LIKE ? OR g.description LIKE ? OR d.department_name LIKE ?)");
      values.push(`%${search}%`, `%${search}%`, `%${search}%`);
    }
    if (departmentId) {
      if (!validId(departmentId)) return res.status(400).json({ success: false, message: "Invalid department." });
      conditions.push("g.department_id = ?");
      values.push(departmentId);
    }
    if (status) {
      conditions.push("g.status = ?");
      values.push(status);
    }

    const [designations] = await db.execute(
      `SELECT g.id, g.department_id, g.designation_name, g.description, g.status,
        d.department_name,
        (SELECT COUNT(*) FROM employees e
         WHERE e.tenant_id = g.tenant_id AND e.designation_id = g.id) AS employee_count
       FROM designations g
       INNER JOIN departments d ON d.tenant_id = g.tenant_id AND d.id = g.department_id
       WHERE ${conditions.join(" AND ")}
       ORDER BY d.department_name, g.designation_name`,
      values
    );
    return res.json({ success: true, count: designations.length, designations });
  } catch (error) {
    console.error("Get designations error:", error);
    return res.status(500).json({ success: false, message: "Unable to load designations." });
  }
};

const getDepartmentOptions = async (req, res) => {
  try {
    if (!(await authorize(req, res))) return;
    const [departments] = await db.execute(
      `SELECT id, department_name FROM departments
       WHERE tenant_id = ? AND status = 'ACTIVE'
       ORDER BY department_name`,
      [req.user.tenant_id]
    );
    return res.json({ success: true, departments });
  } catch (error) {
    console.error("Designation department options error:", error);
    return res.status(500).json({ success: false, message: "Unable to load departments." });
  }
};

const createDesignation = async (req, res) => {
  let connection; let transactionStarted = false;
  try {
    if (!(await authorize(req, res))) return;
    if (!hasOnlyKeys(req.body, ["designation_name", "department_id", "description"]) ||
        typeof req.body.designation_name !== "string" ||
        !validOptionalText(req.body.description, 5000)) {
      return res.status(400).json({ success: false, message: "Invalid designation fields." });
    }
    const name = req.body.designation_name.trim();
    const departmentId = req.body.department_id;
    const description = (req.body.description || "").trim() || null;
    if (!name || name.length > 100) return res.status(400).json({ success: false, message: "Designation name is required (maximum 100 characters)." });
    if (!validId(departmentId)) return res.status(400).json({ success: false, message: "Select a valid department." });
    if (description && description.length > 5000) return res.status(400).json({ success: false, message: "Description is too long." });
    connection = await db.getConnection(); await connection.beginTransaction(); transactionStarted = true;
    const [departments] = await connection.query(
      `SELECT id FROM departments WHERE tenant_id = ? AND id = ? AND status = 'ACTIVE' LIMIT 1 FOR UPDATE`,
      [req.user.tenant_id, departmentId]
    );
    if (!departments.length) { await connection.rollback(); transactionStarted = false; return res.status(400).json({ success: false, message: "Selected department is unavailable or inactive." }); }
    const [result] = await connection.query(
      `INSERT INTO designations (tenant_id, department_id, designation_name, description, status) VALUES (?, ?, ?, ?, 'ACTIVE')`,
      [req.user.tenant_id, departmentId, name, description]
    );
    await audit(req, "DESIGNATION_CREATED", result.insertId, null, { department_id: departmentId, designation_name: name, description, status: "ACTIVE" }, connection);
    await connection.commit(); transactionStarted = false;
    return res.status(201).json({ success: true, message: "Designation created successfully.", id: result.insertId });
  } catch (error) {
    if (connection && transactionStarted) await connection.rollback();
    if (error.code === "ER_DUP_ENTRY") return res.status(409).json({ success: false, message: "This designation already exists in the selected department." });
    console.error("Create designation error:", error);
    return res.status(500).json({ success: false, message: "Unable to create designation." });
  } finally { if (connection) connection.release(); }
};

const updateDesignation = async (req, res) => {
  let connection; let transactionStarted = false;
  try {
    if (!(await authorize(req, res))) return;
    if (!validId(req.params.id)) return res.status(400).json({ success: false, message: "Invalid designation ID." });
    if (!hasOnlyKeys(req.body, ["designation_name", "department_id", "description"]) ||
        typeof req.body.designation_name !== "string" ||
        !validOptionalText(req.body.description, 5000)) {
      return res.status(400).json({ success: false, message: "Invalid designation fields." });
    }
    const name = req.body.designation_name.trim();
    const departmentId = req.body.department_id;
    const description = (req.body.description || "").trim() || null;
    if (!name || name.length > 100) return res.status(400).json({ success: false, message: "Designation name is required (maximum 100 characters)." });
    if (!validId(departmentId)) return res.status(400).json({ success: false, message: "Select a valid department." });
    if (description && description.length > 5000) return res.status(400).json({ success: false, message: "Description is too long." });
    connection = await db.getConnection(); await connection.beginTransaction(); transactionStarted = true;
    const [existing] = await connection.query(
      `SELECT * FROM designations WHERE tenant_id = ? AND id = ? LIMIT 1 FOR UPDATE`,
      [req.user.tenant_id, req.params.id]
    );
    if (!existing.length) { await connection.rollback(); transactionStarted = false; return res.status(404).json({ success: false, message: "Designation not found." }); }
    const [departments] = await connection.query(
      `SELECT id FROM departments WHERE tenant_id = ? AND id = ? AND status = 'ACTIVE' LIMIT 1 FOR UPDATE`,
      [req.user.tenant_id, departmentId]
    );
    if (!departments.length) { await connection.rollback(); transactionStarted = false; return res.status(400).json({ success: false, message: "Selected department is unavailable or inactive." }); }
    await connection.query(
      `UPDATE designations SET department_id = ?, designation_name = ?, description = ? WHERE tenant_id = ? AND id = ?`,
      [departmentId, name, description, req.user.tenant_id, req.params.id]
    );
    await audit(req, "DESIGNATION_UPDATED", req.params.id, existing[0], { department_id: departmentId, designation_name: name, description }, connection);
    await connection.commit(); transactionStarted = false;
    return res.json({ success: true, message: "Designation updated successfully." });
  } catch (error) {
    if (connection && transactionStarted) await connection.rollback();
    if (error.code === "ER_DUP_ENTRY") return res.status(409).json({ success: false, message: "This designation already exists in the selected department." });
    console.error("Update designation error:", error);
    return res.status(500).json({ success: false, message: "Unable to update designation." });
  } finally { if (connection) connection.release(); }
};

const updateDesignationStatus = async (req, res) => {
  let connection; let transactionStarted = false;
  try {
    if (!(await authorize(req, res))) return;
    if (!validId(req.params.id)) return res.status(400).json({ success: false, message: "Invalid designation ID." });
    if (!hasOnlyKeys(req.body, ["status"]) || typeof req.body.status !== "string") {
      return res.status(400).json({ success: false, message: "Invalid status payload." });
    }
    const status = req.body.status.toUpperCase();
    if (!["ACTIVE", "INACTIVE"].includes(status)) return res.status(400).json({ success: false, message: "Invalid status." });
    connection = await db.getConnection(); await connection.beginTransaction(); transactionStarted = true;
    const [rows] = await connection.query(
      `SELECT * FROM designations WHERE tenant_id = ? AND id = ? LIMIT 1 FOR UPDATE`,
      [req.user.tenant_id, req.params.id]
    );
    if (!rows.length) { await connection.rollback(); transactionStarted = false; return res.status(404).json({ success: false, message: "Designation not found." }); }
    if (rows[0].status === status) { await connection.commit(); transactionStarted = false; return res.json({ success: true, message: `Designation is already ${status.toLowerCase()}.` }); }
    if (status === "INACTIVE") {
      const [assigned] = await connection.query(
        `SELECT COUNT(*) AS total FROM employees WHERE tenant_id = ? AND designation_id = ? AND employment_status IN ('ACTIVE','PROBATION')`,
        [req.user.tenant_id, req.params.id]
      );
      if (Number(assigned[0].total) > 0) { await connection.rollback(); transactionStarted = false; return res.status(409).json({ success: false, message: "This designation has active or probation employees. Reassign them before deactivating it." }); }
    }
    await connection.query(`UPDATE designations SET status = ? WHERE tenant_id = ? AND id = ?`, [status, req.user.tenant_id, req.params.id]);
    await audit(req, status === "ACTIVE" ? "DESIGNATION_ACTIVATED" : "DESIGNATION_DEACTIVATED", req.params.id, { status: rows[0].status }, { status }, connection);
    await connection.commit(); transactionStarted = false;
    return res.json({ success: true, message: `Designation ${status === "ACTIVE" ? "activated" : "deactivated"} successfully.` });
  } catch (error) {
    if (connection && transactionStarted) await connection.rollback();
    console.error("Update designation status error:", error);
    return res.status(500).json({ success: false, message: "Unable to update designation status." });
  } finally { if (connection) connection.release(); }
};

module.exports = {
  getDesignations, getDepartmentOptions, createDesignation,
  updateDesignation, updateDesignationStatus
};
