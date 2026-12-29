const { db } = require("../config/db");
const { checkModuleAccess } = require("../utils/moduleAccess");
const { logAudit } = require("../utils/auditLogger");

const REFERENCE_TABLES = [
  { key: "employee_count", table: "employees" },
  { key: "holiday_count", table: "holidays" },
  { key: "geofence_count", table: "geofences" },
  { key: "biometric_device_count", table: "biometric_devices" }
];

const validId = value => /^(?:[1-9]\d*)$/.test(String(value ?? "")) && Number.isSafeInteger(Number(value));
const isRecord = value => value !== null && typeof value === "object" && !Array.isArray(value);
const hasOnlyKeys = (value, allowed) => isRecord(value) && Object.keys(value).every(key => allowed.includes(key));
const validText = (value, max) => value === undefined || value === null || (typeof value === "string" && value.length <= max);

const authorize = async (req, res) => {
  if (!(await checkModuleAccess(req.user.tenant_id, "employee"))) {
    res.status(403).json({
      success: false,
      message: "Employee module is not enabled or has expired."
    });
    return false;
  }

  const [rows] = await db.execute(
    `SELECT 1
     FROM role_permissions rp
     INNER JOIN roles r
       ON r.id = rp.role_id AND r.tenant_id = ?
     INNER JOIN permissions p ON p.code = rp.permission_code
     WHERE r.id = ? AND p.code = ?
     LIMIT 1`,
    [req.user.tenant_id, req.user.role_id, "people.manage"]
  );

  if (!rows.length || req.user.data_scope !== "ALL") {
    res.status(403).json({
      success: false,
      message: "You do not have permission to manage branches."
    });
    return false;
  }

  return true;
};

const audit = async (
  req,
  action,
  id,
  oldValues,
  newValues,
  connection = null
) => {
  await logAudit({
    tenantId: req.user.tenant_id,
    userId: req.user.user_id,
    moduleCode: "employee",
    action,
    entityType: "branch",
    entityId: id,
    oldValues,
    newValues,
    ipAddress: req.ip,
    ...(connection ? { connection } : {})
  });
};

const getReferenceCounts = async (connection, tenantId, branchId) => {
  const counts = {};

  for (const item of REFERENCE_TABLES) {
    const [rows] = await connection.query(
      `SELECT COUNT(*) AS total
       FROM ${item.table}
       WHERE tenant_id = ? AND branch_id = ?`,
      [tenantId, branchId]
    );

    counts[item.key] = Number(rows[0].total || 0);
  }

  return counts;
};

const getBranches = async (req, res) => {
  try {
    if (!(await authorize(req, res))) return;

    const tenantId = req.user.tenant_id;
    if (!hasOnlyKeys(req.query, ["search"]) || !validText(req.query.search, 100)) {
      return res.status(400).json({ success: false, message: "Invalid branch search filters." });
    }
    const search = (req.query.search || "").trim();

    const conditions = ["b.tenant_id = ?"];
    const values = [tenantId];

    if (search) {
      conditions.push("(b.branch_name LIKE ? OR b.address LIKE ?)");
      values.push(`%${search}%`, `%${search}%`);
    }

    const [branches] = await db.execute(
      `SELECT
         b.id,
         b.branch_name,
         b.address,
         b.status,

         (SELECT COUNT(*)
          FROM employees e
          WHERE e.tenant_id = b.tenant_id
            AND e.branch_id = b.id) AS employee_count,

         (SELECT COUNT(*)
          FROM employees e
          WHERE e.tenant_id = b.tenant_id
            AND e.branch_id = b.id
            AND e.employment_status IN ('ACTIVE','PROBATION')
         ) AS active_employee_count,

         (SELECT COUNT(*)
          FROM holidays h
          WHERE h.tenant_id = b.tenant_id
            AND h.branch_id = b.id) AS holiday_count,

         (SELECT COUNT(*)
          FROM geofences g
          WHERE g.tenant_id = b.tenant_id
            AND g.branch_id = b.id) AS geofence_count,

         (SELECT COUNT(*)
          FROM biometric_devices d
          WHERE d.tenant_id = b.tenant_id
            AND d.branch_id = b.id) AS biometric_device_count

       FROM branches b
       WHERE ${conditions.join(" AND ")}
       ORDER BY b.branch_name ASC`,
      values
    );

    return res.json({
      success: true,
      count: branches.length,
      branches
    });
  } catch (error) {
    console.error("Get branches error:", error);
    return res.status(500).json({
      success: false,
      message: "Unable to load branches."
    });
  }
};

const createBranch = async (req, res) => {
  let connection;
  let transactionStarted = false;
  try {
    if (!(await authorize(req, res))) return;
    if (!hasOnlyKeys(req.body, ["branch_name", "address"]) ||
        typeof req.body.branch_name !== "string" || !validText(req.body.address, 5000)) {
      return res.status(400).json({ success: false, message: "Invalid branch fields. Check the name and address." });
    }
    const name = req.body.branch_name.trim();
    const address = (req.body.address || "").trim() || null;
    if (!name || name.length > 150) return res.status(400).json({ success: false, message: "Branch name is required (maximum 150 characters)." });
    if (address && address.length > 5000) return res.status(400).json({ success: false, message: "Branch address is too long." });
    connection = await db.getConnection();
    await connection.beginTransaction(); transactionStarted = true;
    const [result] = await connection.query(
      `INSERT INTO branches (tenant_id, branch_name, address, status) VALUES (?, ?, ?, 'ACTIVE')`,
      [req.user.tenant_id, name, address]
    );
    await audit(req, "BRANCH_CREATED", result.insertId, null, { branch_name: name, address, status: "ACTIVE" }, connection);
    await connection.commit(); transactionStarted = false;
    return res.status(201).json({ success: true, message: "Branch created successfully.", id: result.insertId });
  } catch (error) {
    if (connection && transactionStarted) await connection.rollback();
    if (error.code === "ER_DUP_ENTRY") return res.status(409).json({ success: false, message: "A branch with this name already exists." });
    console.error("Create branch error:", error);
    return res.status(500).json({ success: false, message: "Unable to create branch." });
  } finally { if (connection) connection.release(); }
};

const updateBranch = async (req, res) => {
  let connection;
  let transactionStarted = false;
  try {
    if (!(await authorize(req, res))) return;
    if (!validId(req.params.id)) return res.status(400).json({ success: false, message: "Invalid branch ID." });
    if (!hasOnlyKeys(req.body, ["branch_name", "address"]) ||
        typeof req.body.branch_name !== "string" || !validText(req.body.address, 5000)) {
      return res.status(400).json({ success: false, message: "Invalid branch fields. Check the name and address." });
    }
    const name = req.body.branch_name.trim();
    const address = (req.body.address || "").trim() || null;
    if (!name || name.length > 150) return res.status(400).json({ success: false, message: "Branch name is required (maximum 150 characters)." });
    if (address && address.length > 5000) return res.status(400).json({ success: false, message: "Branch address is too long." });
    connection = await db.getConnection();
    await connection.beginTransaction(); transactionStarted = true;
    const [existing] = await connection.query(
      `SELECT * FROM branches WHERE tenant_id = ? AND id = ? LIMIT 1 FOR UPDATE`,
      [req.user.tenant_id, req.params.id]
    );
    if (!existing.length) { await connection.rollback(); transactionStarted = false; return res.status(404).json({ success: false, message: "Branch not found." }); }
    await connection.query(
      `UPDATE branches SET branch_name = ?, address = ? WHERE tenant_id = ? AND id = ?`,
      [name, address, req.user.tenant_id, req.params.id]
    );
    await audit(req, "BRANCH_UPDATED", req.params.id, existing[0], { branch_name: name, address }, connection);
    await connection.commit(); transactionStarted = false;
    return res.json({ success: true, message: "Branch updated successfully." });
  } catch (error) {
    if (connection && transactionStarted) await connection.rollback();
    if (error.code === "ER_DUP_ENTRY") return res.status(409).json({ success: false, message: "A branch with this name already exists." });
    console.error("Update branch error:", error);
    return res.status(500).json({ success: false, message: "Unable to update branch." });
  } finally { if (connection) connection.release(); }
};

const updateBranchStatus = async (req, res) => {
  let connection;

  try {
    if (!(await authorize(req, res))) return;

    if (!validId(req.params.id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid branch ID."
      });
    }

    if (!hasOnlyKeys(req.body, ["status"]) || typeof req.body.status !== "string") {
      return res.status(400).json({ success: false, message: "Invalid status payload." });
    }
    const status = req.body.status.toUpperCase();

    if (!["ACTIVE", "INACTIVE"].includes(status)) {
      return res.status(400).json({
        success: false,
        message: "Status must be ACTIVE or INACTIVE."
      });
    }

    connection = await db.getConnection();
    await connection.beginTransaction();

    const [rows] = await connection.query(
      `SELECT id, branch_name, status
       FROM branches
       WHERE tenant_id = ? AND id = ?
       FOR UPDATE`,
      [req.user.tenant_id, req.params.id]
    );

    if (!rows.length) {
      await connection.rollback();
      return res.status(404).json({
        success: false,
        message: "Branch not found."
      });
    }

    const branch = rows[0];

    if (branch.status === status) {
      await connection.commit();
      return res.json({
        success: true,
        message: `Branch is already ${status.toLowerCase()}.`
      });
    }

    await connection.query(
      `UPDATE branches
       SET status = ?
       WHERE tenant_id = ? AND id = ?`,
      [status, req.user.tenant_id, req.params.id]
    );

    await audit(
      req,
      status === "INACTIVE" ? "BRANCH_ARCHIVED" : "BRANCH_RESTORED",
      req.params.id,
      { status: branch.status },
      { status },
      connection
    );

    await connection.commit();

    return res.json({
      success: true,
      message: status === "INACTIVE"
        ? "Branch archived successfully. Existing records are preserved."
        : "Branch restored successfully."
    });
  } catch (error) {
    if (connection) await connection.rollback();

    console.error("Update branch status error:", error);
    return res.status(500).json({
      success: false,
      message: "Unable to update branch status."
    });
  } finally {
    if (connection) connection.release();
  }
};

const deleteBranch = async (req, res) => {
  let connection;

  try {
    if (!(await authorize(req, res))) return;

    if (!validId(req.params.id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid branch ID."
      });
    }

    connection = await db.getConnection();
    await connection.beginTransaction();

    const [rows] = await connection.query(
      `SELECT id, branch_name, address, status
       FROM branches
       WHERE tenant_id = ? AND id = ?
       FOR UPDATE`,
      [req.user.tenant_id, req.params.id]
    );

    if (!rows.length) {
      await connection.rollback();
      return res.status(404).json({
        success: false,
        message: "Branch not found."
      });
    }

    const branch = rows[0];

    const counts = await getReferenceCounts(
      connection,
      req.user.tenant_id,
      req.params.id
    );

    const totalReferences = Object.values(counts).reduce(
      (sum, count) => sum + count,
      0
    );

    if (totalReferences > 0) {
      await connection.rollback();

      return res.status(409).json({
        success: false,
        message: "This branch cannot be permanently deleted because records are linked to it. Archive it instead.",
        references: counts
      });
    }

    await connection.query(
      `DELETE FROM branches
       WHERE tenant_id = ? AND id = ?`,
      [req.user.tenant_id, req.params.id]
    );

    await audit(
      req,
      "BRANCH_DELETED",
      req.params.id,
      branch,
      null,
      connection
    );

    await connection.commit();

    return res.json({
      success: true,
      message: "Branch permanently deleted."
    });
  } catch (error) {
    if (connection) await connection.rollback();

    if (error.code === "ER_ROW_IS_REFERENCED_2") {
      return res.status(409).json({
        success: false,
        message: "This branch is referenced by another record and cannot be deleted. Archive it instead."
      });
    }

    console.error("Delete branch error:", error);
    return res.status(500).json({
      success: false,
      message: "Unable to delete branch."
    });
  } finally {
    if (connection) connection.release();
  }
};

module.exports = {
  getBranches,
  createBranch,
  updateBranch,
  updateBranchStatus,
  deleteBranch
};
