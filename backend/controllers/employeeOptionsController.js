const { db } = require("../config/db");
const { checkModuleAccess } = require("../utils/moduleAccess");

const getEmployeeFormOptions = async (req, res) => {
  try {
    const tenantId = req.user.tenant_id;

    const moduleEnabled = await checkModuleAccess(tenantId, "employee");

    if (!moduleEnabled) {
      return res.status(403).json({
        success: false,
        message: "Employee module is not enabled or has expired."
      });
    }

    if (
      req.user.data_scope !== "ALL" ||
      !req.user.role_id
    ) {
      return res.status(403).json({
        success: false,
        message: "Full employee management permission is required."
      });
    }

    const [permissions] = await db.query(
      `SELECT 1
       FROM role_permissions rp
       INNER JOIN roles r
         ON r.id = rp.role_id AND r.tenant_id = ?
       INNER JOIN permissions p
         ON p.code = rp.permission_code
       WHERE r.id = ?
         AND p.code = 'employee.manage'
       LIMIT 1`,
      [tenantId, req.user.role_id]
    );

    if (!permissions.length) {
      return res.status(403).json({
        success: false,
        message: "You do not have permission to manage employees."
      });
    }

    const [
      [branches],
      [departments],
      [designations],
      [reportingManagers]
    ] = await Promise.all([
      db.query(
        `SELECT id, branch_name
         FROM branches
         WHERE tenant_id = ?
           AND status = 'ACTIVE'
         ORDER BY branch_name ASC`,
        [tenantId]
      ),

      db.query(
        `SELECT id, department_name, department_code
         FROM departments
         WHERE tenant_id = ?
           AND status = 'ACTIVE'
         ORDER BY department_name ASC`,
        [tenantId]
      ),

      db.query(
        `SELECT
           d.id,
           d.designation_name,
           d.department_id,
           dp.department_name
         FROM designations d
         INNER JOIN departments dp
           ON dp.id = d.department_id
          AND dp.tenant_id = d.tenant_id
         WHERE d.tenant_id = ?
           AND d.status = 'ACTIVE'
           AND dp.status = 'ACTIVE'
         ORDER BY dp.department_name, d.designation_name`,
        [tenantId]
      ),

      db.query(
        `SELECT id, employee_code, full_name
         FROM employees
         WHERE tenant_id = ?
           AND archived_at IS NULL
           AND employment_status IN ('ACTIVE', 'PROBATION')
         ORDER BY full_name ASC
         LIMIT 500`,
        [tenantId]
      )
    ]);

    const [loginAccounts] = await db.query(
      `SELECT
         u.id AS user_id,
         u.full_name,
         u.email
       FROM memberships m
       INNER JOIN users u
         ON u.id = m.user_id
       INNER JOIN roles r
         ON r.id = m.role_id
        AND r.tenant_id = m.tenant_id
       LEFT JOIN employees e
         ON e.tenant_id = m.tenant_id
        AND e.user_id = m.user_id
       WHERE m.tenant_id = ?
         AND m.account_status = 'ACTIVE'
         AND r.role_name = 'Employee'
         AND e.id IS NULL
       ORDER BY u.full_name ASC`,
      [tenantId]
    );

    return res.status(200).json({
      success: true,
      message: "Employee form options fetched successfully.",
      data: {
        branches,
        departments,
        designations,
        reportingManagers,
        loginAccounts
      }
    });
  } catch (error) {
    console.error("Employee Form Options Error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to load employee form options."
    });
  }
};

module.exports = { getEmployeeFormOptions };