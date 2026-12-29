const { db } = require("../config/db");
const { logAudit } = require("../utils/auditLogger");

const isPlainObject = value => value !== null && typeof value === "object" && !Array.isArray(value);
const hasOnlyKeys = (value, allowed) => isPlainObject(value) && Object.keys(value).every(key => allowed.includes(key));
const parseBoundedInteger = (value, fallback, min, max) => {
  if (value === undefined || value === null || value === "") return fallback;
  if (!(typeof value === "string" || typeof value === "number")) return null;
  const raw = String(value);
  if (!/^\d+$/.test(raw)) return null;
  const number = Number(raw);
  return Number.isSafeInteger(number) && number >= min && number <= max ? number : null;
};

const hasPermission = async (tenantId, roleId, code, connection = db) => {
  const [rows] = await connection.execute(
    `SELECT 1
     FROM role_permissions rp
     INNER JOIN roles r
       ON r.id = rp.role_id AND r.tenant_id = ?
     WHERE r.id = ? AND rp.permission_code = ?
     LIMIT 1`,
    [tenantId, roleId, code]
  );
  return rows.length > 0;
};

const authorize = async (req, res, permission) => {
  if (!await hasPermission(req.user.tenant_id, req.user.role_id, permission)) {
    res.status(403).json({ success: false, message: "Permission denied." });
    return false;
  }
  if (req.user.data_scope !== "ALL") {
    res.status(403).json({ success: false, message: "Full organisation access is required." });
    return false;
  }
  return true;
};

const audit = (req, connection, action, entityType, entityId, oldValues, newValues) =>
  logAudit({
    tenantId: req.user.tenant_id,
    userId: req.user.user_id,
    moduleCode: "core",
    action,
    entityType,
    entityId,
    oldValues,
    newValues,
    ipAddress: req.ip,
    connection
  });

const getUsers = async (req, res) => {
  try {
    if (!await authorize(req, res, "users.manage")) return;
    const [users] = await db.execute(
      `SELECT u.id AS user_id, u.full_name, u.email, u.phone,
              u.last_login_at, u.created_at, u.is_platform_admin,
              m.account_status, m.data_scope, m.role_id,
              r.role_name,
              e.employee_code
       FROM memberships m
       INNER JOIN users u ON u.id = m.user_id
       INNER JOIN roles r ON r.id = m.role_id AND r.tenant_id = m.tenant_id
       LEFT JOIN employees e ON e.tenant_id = m.tenant_id AND e.user_id = m.user_id
       WHERE m.tenant_id = ?
       ORDER BY m.created_at DESC`,
      [req.user.tenant_id]
    );
    res.json({ success: true, users });
  } catch (error) {
    console.error("Security users:", error);
    res.status(500).json({ success: false, message: "Unable to load users." });
  }
};

const updateUser = async (req, res) => {
  let connection;
  try {
    if (!await authorize(req, res, "users.manage")) return;
    const userId = Number(req.params.id);
    if (!hasOnlyKeys(req.body, ["role_id", "data_scope", "account_status"])) {
      return res.status(400).json({ success: false, message: "Unsupported or invalid user settings." });
    }
    const { role_id, data_scope, account_status } = req.body;
    const scopes = ["ALL", "SELF"];
    const statuses = ["PENDING", "ACTIVE", "REJECTED", "INACTIVE"];
    if (!Number.isSafeInteger(userId) || userId <= 0 ||
        !Number.isSafeInteger(Number(role_id)) ||
        !scopes.includes(data_scope) || !statuses.includes(account_status)) {
      return res.status(400).json({ success: false, message: "Invalid user settings." });
    }
    if (userId === Number(req.user.user_id)) {
      return res.status(400).json({ success: false, message: "You cannot change your own account access here." });
    }

    connection = await db.getConnection();
    await connection.beginTransaction();

    const [rows] = await connection.execute(
      `SELECT m.user_id, m.role_id, m.data_scope, m.account_status,
              r.role_name
       FROM memberships m
       INNER JOIN roles r ON r.id = m.role_id AND r.tenant_id = m.tenant_id
       WHERE m.tenant_id = ? AND m.user_id = ? FOR UPDATE`,
      [req.user.tenant_id, userId]
    );
    if (!rows.length) {
      await connection.rollback();
      return res.status(404).json({ success: false, message: "User not found." });
    }

    const [targetRole] = await connection.execute(
      "SELECT id, role_name FROM roles WHERE tenant_id = ? AND id = ?",
      [req.user.tenant_id, Number(role_id)]
    );
    if (!targetRole.length) {
      await connection.rollback();
      return res.status(400).json({ success: false, message: "Selected role is not valid." });
    }

    const old = rows[0];
    const oldIsAdministrator = old.role_name === "Administrator";
    const newIsAdministrator = targetRole[0].role_name === "Administrator";

    // The system has one protected Administrator identity. It cannot be
    // assigned to another user, demoted, deactivated, or given limited scope.
    if (newIsAdministrator && !oldIsAdministrator) {
      await connection.rollback();
      return res.status(409).json({
        success: false,
        message: "The system already has its single Administrator account. Administrator access cannot be assigned to another user."
      });
    }

    if (oldIsAdministrator &&
        (!newIsAdministrator || account_status !== "ACTIVE" || data_scope !== "ALL")) {
      await connection.rollback();
      return res.status(400).json({
        success: false,
        message: "The only Administrator account is protected and must remain ACTIVE with ALL organisation access."
      });
    }

    await connection.execute(
      `UPDATE memberships SET role_id = ?, data_scope = ?, account_status = ?
       WHERE tenant_id = ? AND user_id = ?`,
      [Number(role_id), data_scope, account_status, req.user.tenant_id, userId]
    );
    await audit(req, connection, "USER_ACCESS_UPDATED", "USER", userId, old, {
      role_id: Number(role_id), role_name: targetRole[0].role_name, data_scope, account_status
    });
    await connection.commit();
    res.json({ success: true, message: "User access updated successfully." });
  } catch (error) {
    if (connection) await connection.rollback();
    console.error("Update user:", error);
    res.status(500).json({ success: false, message: "Unable to update user access." });
  } finally {
    if (connection) connection.release();
  }
};

const getRoles = async (req, res) => {
  try {
    if (!await authorize(req, res, "roles.manage")) return;
    const tenantId = req.user.tenant_id;
    const [roles] = await db.execute(
      `SELECT r.id, r.role_name, r.description, r.is_system,
              COUNT(DISTINCT m.user_id) AS user_count
       FROM roles r LEFT JOIN memberships m
         ON m.tenant_id = r.tenant_id AND m.role_id = r.id
       WHERE r.tenant_id = ?
       GROUP BY r.id ORDER BY r.is_system DESC, r.role_name`,
      [tenantId]
    );
    const [permissions] = await db.execute(
      `SELECT p.code, p.module_code, p.code AS permission_name
       FROM permissions p ORDER BY p.module_code, p.code`
    );
    const [assignments] = await db.execute(
      `SELECT rp.role_id, rp.permission_code
       FROM role_permissions rp INNER JOIN roles r ON r.id = rp.role_id
       WHERE r.tenant_id = ?`,
      [tenantId]
    );
    res.json({ success: true, roles, permissions, assignments });
  } catch (error) {
    console.error("Get roles:", error);
    res.status(500).json({ success: false, message: "Unable to load roles." });
  }
};

const createRole = async (req, res) => {
  let connection;
  try {
    if (!await authorize(req, res, "roles.manage")) return;
    if (!hasOnlyKeys(req.body, ["role_name", "description"]) ||
        typeof req.body.role_name !== "string" ||
        (req.body.description !== undefined && typeof req.body.description !== "string")) {
      return res.status(400).json({ success: false, message: "Invalid role details." });
    }
    const name = req.body.role_name.trim();
    const description = (req.body.description || "").trim();
    if (name.length < 2 || name.length > 100 || description.length > 500) {
      return res.status(400).json({ success: false, message: "Role name must be 2–100 characters." });
    }
    if (name.toLowerCase() === "administrator") {
      return res.status(400).json({
        success: false,
        message: "Administrator is a protected system role and cannot be created as a custom role."
      });
    }
    connection = await db.getConnection();
    await connection.beginTransaction();
    const [result] = await connection.execute(
      "INSERT INTO roles (tenant_id, role_name, description, is_system) VALUES (?, ?, ?, 0)",
      [req.user.tenant_id, name, description || null]
    );
    await audit(req, connection, "ROLE_CREATED", "ROLE", result.insertId, null, { role_name: name, description });
    await connection.commit();
    res.status(201).json({ success: true, message: "Role created.", role_id: result.insertId });
  } catch (error) {
    if (connection) await connection.rollback();
    if (error.code === "ER_DUP_ENTRY") return res.status(409).json({ success: false, message: "A role with this name already exists." });
    console.error("Create role:", error);
    res.status(500).json({ success: false, message: "Unable to create role." });
  } finally {
    if (connection) connection.release();
  }
};

const updateRolePermissions = async (req, res) => {
  let connection;
  try {
    if (!await authorize(req, res, "roles.manage")) return;
    const roleId = Number(req.params.id);
    const codes = req.body?.permissions;
    if (!hasOnlyKeys(req.body, ["permissions"]) ||
        !Number.isSafeInteger(roleId) || roleId <= 0 || !Array.isArray(codes) ||
        codes.length > 100 || codes.some(code => typeof code !== "string" || code.length < 1 || code.length > 120) ||
        new Set(codes).size !== codes.length) {
      return res.status(400).json({ success: false, message: "Invalid permission selection." });
    }
    connection = await db.getConnection();
    await connection.beginTransaction();
    const [roles] = await connection.execute(
      "SELECT id, role_name, is_system FROM roles WHERE tenant_id = ? AND id = ? FOR UPDATE",
      [req.user.tenant_id, roleId]
    );
    if (!roles.length) {
      await connection.rollback();
      return res.status(404).json({ success: false, message: "Role not found." });
    }
    if (roles[0].is_system || roles[0].role_name === "Administrator") {
      await connection.rollback();
      return res.status(403).json({ success: false, message: "System role permissions are protected." });
    }
    if (codes.length) {
      const placeholders = codes.map(() => "?").join(",");
      const [valid] = await connection.execute(
        `SELECT code FROM permissions WHERE code IN (${placeholders})`, codes
      );
      if (valid.length !== codes.length) {
        await connection.rollback();
        return res.status(400).json({ success: false, message: "Unknown permission supplied." });
      }
    }
    await connection.execute("DELETE FROM role_permissions WHERE role_id = ?", [roleId]);
    for (const code of codes) {
      await connection.execute(
        "INSERT INTO role_permissions (role_id, permission_code) VALUES (?, ?)",
        [roleId, code]
      );
    }
    await audit(req, connection, "ROLE_PERMISSIONS_UPDATED", "ROLE", roleId, null, { permissions: codes });
    await connection.commit();
    res.json({ success: true, message: "Role permissions updated." });
  } catch (error) {
    if (connection) await connection.rollback();
    console.error("Update role permissions:", error);
    res.status(500).json({ success: false, message: "Unable to update permissions." });
  } finally {
    if (connection) connection.release();
  }
};

const getAuditLogs = async (req, res) => {
  try {
    if (!await authorize(req, res, "audit.view")) return;
    if (!hasOnlyKeys(req.query, ["page", "limit", "search", "action"])) {
      return res.status(400).json({ success: false, message: "Unsupported audit log filter." });
    }
    const page = parseBoundedInteger(req.query.page, 1, 1, 1000000);
    const limit = parseBoundedInteger(req.query.limit, 25, 1, 100);
    if (page === null || limit === null ||
        (req.query.search !== undefined && (typeof req.query.search !== "string" || req.query.search.length > 100)) ||
        (req.query.action !== undefined && (typeof req.query.action !== "string" || req.query.action.length > 100))) {
      return res.status(400).json({ success: false, message: "Invalid audit log filters." });
    }
    const offset = (page - 1) * limit;
    const term = (req.query.search || "").trim();
    const action = (req.query.action || "").trim();
    const where = ["a.tenant_id = ?"];
    const params = [req.user.tenant_id];
    if (term) {
      where.push("(u.full_name LIKE ? OR u.email LIKE ? OR a.entity_type LIKE ? OR CAST(a.entity_id AS CHAR) LIKE ?)");
      params.push(...Array(4).fill(`%${term}%`));
    }
    if (action) {
      where.push("a.action = ?");
      params.push(action);
    }
    const clause = where.join(" AND ");
    const [count] = await db.execute(
      `SELECT COUNT(*) AS total FROM audit_logs a LEFT JOIN users u ON u.id = a.user_id WHERE ${clause}`,
      params
    );
    const [logs] = await db.execute(
      `SELECT a.id, a.module_code, a.action, a.entity_type, a.entity_id,
              a.old_values, a.new_values, a.ip_address, a.created_at,
              u.full_name AS actor_name, u.email AS actor_email
       FROM audit_logs a LEFT JOIN users u ON u.id = a.user_id
       WHERE ${clause} ORDER BY a.created_at DESC, a.id DESC LIMIT ? OFFSET ?`,
      [...params, limit, offset]
    );
    res.json({
      success: true, logs,
      pagination: { page, limit, total: Number(count[0].total), pages: Math.ceil(Number(count[0].total) / limit) }
    });
  } catch (error) {
    console.error("Audit logs:", error);
    res.status(500).json({ success: false, message: "Unable to load audit logs." });
  }
};

module.exports = {
  getUsers, updateUser, getRoles, createRole,
  updateRolePermissions, getAuditLogs
};
