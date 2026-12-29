
const { db } = require("../config/db");
const { checkModuleAccess } = require("../utils/moduleAccess");
const { logAudit } = require("../utils/auditLogger");

const EMPLOYMENT_TYPES = [
  "FULL_TIME",
  "PART_TIME",
  "CONTRACT",
  "INTERN"
];

const EMPLOYMENT_STATUSES = [
  "ACTIVE",
  "PROBATION",
  "NOTICE_PERIOD",
  "RESIGNED",
  "TERMINATED"
];

const checkEmployeeModule = async (tenantId, connection = db) => {
  return checkModuleAccess(tenantId, "employee", connection);
};

const hasPermission = async (tenantId, roleId, permissionCode, connection = db) => {
  const [rows] = await connection.query(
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

const isValidId = (value) => {
  return (
    (typeof value === "number" || typeof value === "string") &&
    String(value).trim() !== "" &&
    /^\d+$/.test(String(value)) &&
    Number.isSafeInteger(Number(value)) &&
    Number(value) > 0
  );
};

const getOptionalId = (value) => {
  if (value === undefined || value === null || value === "") {
    return null;
  }

  return isValidId(value) ? Number(value) : undefined;
};

const isValidDate = (value) => {
  if (value === null || value === "") {
    return true;
  }

  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(value)
  ) {
    return false;
  }

  const date = new Date(`${value}T00:00:00Z`);

  return (
    !Number.isNaN(date.getTime()) &&
    date.toISOString().slice(0, 10) === value
  );
};

const isValidIndianMobile = (value) => {
  if (value === undefined || value === null || value === "") return true;
  return typeof value === "string" && /^[6-9]\d{9}$/.test(value.trim());
};

const isValidBody = (body) => {
  return (
    body !== null &&
    typeof body === "object" &&
    !Array.isArray(body)
  );
};

// Build privacy-conscious audit changes.
// Phone numbers and other sensitive fields are excluded.
const buildEmployeeAuditChanges = (oldEmployee, newEmployee) => {
  const auditableFields = [
    "employee_code",
    "full_name",
    "branch_id",
    "department_id",
    "designation_id",
    "reporting_manager_id",
    "joining_date",
    "employment_type",
    "employment_status"
  ];

  const oldValues = {};
  const newValues = {};

  for (const field of auditableFields) {
    const oldValue = oldEmployee[field] ?? null;
    const newValue = newEmployee[field] ?? null;

    const normalize = (value) => {
      if (value instanceof Date) {
        return value.toISOString();
      }

      return value;
    };

    if (
      JSON.stringify(normalize(oldValue)) !==
      JSON.stringify(normalize(newValue))
    ) {
      oldValues[field] = oldValue;
      newValues[field] = newValue;
    }
  }

  return { oldValues, newValues };
};

// Validate references within the same tenant
const validateReferences = async (
  connection,
  tenantId,
  data,
  currentEmployeeId = null
) => {
  let currentBranchId = null;
  let currentDepartmentId = null;
  let currentDesignationId = null;

  if (currentEmployeeId) {
    const [rows] = await connection.query(
      `SELECT branch_id, department_id, designation_id
       FROM employees
       WHERE id = ?
         AND tenant_id = ?
       FOR UPDATE`,
      [currentEmployeeId, tenantId]
    );

    if (!rows.length) {
      throw new Error("EMPLOYEE_NOT_FOUND");
    }

    currentBranchId = rows[0].branch_id;
    currentDepartmentId = rows[0].department_id;
    currentDesignationId = rows[0].designation_id;
  }

  if (data.branch_id) {
    const [rows] = await connection.query(
      `SELECT id, status
       FROM branches
       WHERE id = ?
         AND tenant_id = ?
       LIMIT 1
       FOR UPDATE`,
      [data.branch_id, tenantId]
    );

    if (!rows.length) {
      throw new Error("INVALID_BRANCH");
    }

    const isExistingAssignment =
      currentEmployeeId &&
      Number(currentBranchId) === Number(data.branch_id);

    if (rows[0].status !== "ACTIVE" && !isExistingAssignment) {
      throw new Error("INVALID_BRANCH");
    }
  }

  const departmentId =
    data.department_id !== undefined
      ? data.department_id
      : currentDepartmentId;

  const designationId =
    data.designation_id !== undefined
      ? data.designation_id
      : currentDesignationId;

  if (departmentId !== null && departmentId !== undefined) {
    const [rows] = await connection.query(
      `SELECT id
       FROM departments
       WHERE id = ?
         AND tenant_id = ?
         AND status = 'ACTIVE'
       LIMIT 1
       FOR UPDATE`,
      [departmentId, tenantId]
    );

    if (!rows.length) {
      throw new Error("INVALID_DEPARTMENT");
    }
  }

  if (designationId !== null && designationId !== undefined) {
    if (!departmentId) {
      throw new Error("DEPARTMENT_REQUIRED");
    }

    const [rows] = await connection.query(
      `SELECT id
       FROM designations
       WHERE id = ?
         AND tenant_id = ?
         AND department_id = ?
         AND status = 'ACTIVE'
       LIMIT 1
       FOR UPDATE`,
      [designationId, tenantId, departmentId]
    );

    if (!rows.length) {
      throw new Error("INVALID_DESIGNATION");
    }
  }

  if (data.reporting_manager_id) {
    const [rows] = await connection.query(
      `SELECT id
       FROM employees
       WHERE id = ?
         AND tenant_id = ?
         AND employment_status IN ('ACTIVE', 'PROBATION')
         AND id != ?
       LIMIT 1`,
      [
        data.reporting_manager_id,
        tenantId,
        currentEmployeeId || 0
      ]
    );

    if (!rows.length) {
      throw new Error("INVALID_REPORTING_MANAGER");
    }

    // Walk upward from the proposed manager. If the employee being
    // updated is encountered, this assignment would create a cycle.
    if (currentEmployeeId) {
      const [cycleRows] = await connection.query(
        `WITH RECURSIVE manager_chain (id, reporting_manager_id) AS (
           SELECT id, reporting_manager_id
           FROM employees
           WHERE id = ?
             AND tenant_id = ?

           UNION DISTINCT

           SELECT e.id, e.reporting_manager_id
           FROM employees e
           INNER JOIN manager_chain mc
             ON e.id = mc.reporting_manager_id
           WHERE e.tenant_id = ?
         )
         SELECT id
         FROM manager_chain
         WHERE id = ?
         LIMIT 1`,
        [
          data.reporting_manager_id,
          tenantId,
          tenantId,
          currentEmployeeId
        ]
      );

      if (cycleRows.length) {
        throw new Error("REPORTING_CYCLE");
      }
    }
  }
};

// Validation error responses
const sendValidationError = (res, error) => {
  const messages = {
    INVALID_BRANCH:
      "Selected branch does not exist in this tenant.",

    INVALID_DEPARTMENT:
      "Selected department is invalid or inactive.",

    INVALID_DESIGNATION:
      "Selected designation is invalid, inactive, or belongs to another department.",

    DEPARTMENT_REQUIRED:
      "A valid department is required when assigning a designation.",

    SELF_REPORTING_MANAGER:
      "An employee cannot be their own reporting manager.",

    INVALID_REPORTING_MANAGER:
      "Selected reporting manager is invalid or inactive.",

    REPORTING_CYCLE:
      "This reporting manager assignment would create a circular hierarchy.",

    EMPLOYEE_NOT_FOUND:
      "Employee not found."
  };

  if (messages[error.message]) {
    return res.status(
      error.message === "EMPLOYEE_NOT_FOUND" ? 404 : 400
    ).json({
      success: false,
      message: messages[error.message]
    });
  }

  return null;
};

const rollbackTransaction = async (connection, transactionStarted) => {
  if (connection && transactionStarted) {
    try {
      await connection.rollback();
    } catch (error) {
      console.error("Transaction Rollback Error:", error.message);
    }
  }
};

// GET /api/employees
const getEmployees = async (req, res) => {
  try {
    const moduleEnabled = await checkEmployeeModule(req.user.tenant_id);

    if (!moduleEnabled) {
      return res.status(403).json({
        success: false,
        message: "Employee module is not enabled or has expired."
      });
    }

    const allowed = await hasPermission(req.user.tenant_id, req.user.role_id,
      "employee.view"
    );

    if (!allowed) {
      return res.status(403).json({
        success: false,
        message: "You do not have permission to view employees."
      });
    }

    if (!["ALL", "SELF"].includes(req.user.data_scope)) {
      return res.status(403).json({
        success: false,
        message: "Your data access scope is not supported."
      });
    }

    const query = req.query || {};
    const allowedQueryFields = ["page", "limit", "search", "status"];
    const unsupportedQueryFields = Object.keys(query).filter(
      field => !allowedQueryFields.includes(field)
    );

    if (unsupportedQueryFields.length) {
      return res.status(400).json({
        success: false,
        message: "Request contains unsupported employee filters.",
        fields: unsupportedQueryFields
      });
    }

    const parsePositiveInteger = (value, fallback, maximum) => {
      if (value === undefined || value === null || value === "") return fallback;
      if (
        (typeof value !== "string" && typeof value !== "number") ||
        !/^\d+$/.test(String(value))
      ) return null;
      const parsed = Number(value);
      return Number.isSafeInteger(parsed) && parsed >= 1 && parsed <= maximum
        ? parsed
        : null;
    };

    const page = parsePositiveInteger(query.page, 1, 1000000);
    const limit = parsePositiveInteger(query.limit, 10, 100);

    if (page === null || limit === null) {
      return res.status(400).json({
        success: false,
        message: "Invalid pagination values. Page must be positive and limit must be between 1 and 100."
      });
    }

    const offset = (page - 1) * limit;

    if (!Number.isSafeInteger(offset)) {
      return res.status(400).json({
        success: false,
        message: "Invalid pagination values."
      });
    }

    const conditions = ["e.tenant_id = ?", "e.archived_at IS NULL"];
    const values = [req.user.tenant_id];

    if (req.user.data_scope === "SELF") {
      conditions.push("e.user_id = ?");
      values.push(req.user.user_id);
    }

    if (
      query.search !== undefined &&
      (typeof query.search !== "string" || query.search.length > 100)
    ) {
      return res.status(400).json({
        success: false,
        message: "Search must be text and cannot exceed 100 characters."
      });
    }

    const search = typeof query.search === "string" ? query.search.trim() : "";

    if (search) {
      conditions.push(
        `(e.full_name LIKE ?
          OR e.employee_code LIKE ?
          OR e.phone LIKE ?)`
      );

      const term = `%${search}%`;
      values.push(term, term, term);
    }

    if (
      query.status !== undefined &&
      (typeof query.status !== "string" || query.status.length > 30)
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid employment status filter."
      });
    }

    const status = typeof query.status === "string"
      ? query.status.trim().toUpperCase()
      : "";

    if (status) {
      if (!EMPLOYMENT_STATUSES.includes(status)) {
        return res.status(400).json({
          success: false,
          message: "Invalid employment status."
        });
      }

      conditions.push("e.employment_status = ?");
      values.push(status);
    }

    const where = conditions.join(" AND ");

    const [employees] = await db.query(
      `SELECT
         e.id,
         e.employee_code,
         e.full_name,
         e.phone,
         e.branch_id,
         e.department_id,
         e.designation_id,
         e.reporting_manager_id,
         e.joining_date,
         e.employment_type,
         e.employment_status,
         e.created_at,
         e.updated_at
       FROM employees e
       WHERE ${where}
       ORDER BY e.id DESC
       LIMIT ? OFFSET ?`,
      [...values, limit, offset]
    );

    const [countRows] = await db.query(
      `SELECT COUNT(*) AS total
       FROM employees e
       WHERE ${where}`,
      values
    );

    const total = Number(countRows[0].total);

    return res.status(200).json({
      success: true,
      message: "Employees fetched successfully.",
      data: employees,
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit)
      }
    });
  } catch (error) {
    console.error("Get Employees Error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to fetch employees."
    });
  }
};

// GET /api/employees/:id
const getEmployeeById = async (req, res) => {
  try {
    if (!isValidId(req.params.id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid employee ID."
      });
    }

    const moduleEnabled = await checkEmployeeModule(req.user.tenant_id);

    if (!moduleEnabled) {
      return res.status(403).json({
        success: false,
        message: "Employee module is not enabled or has expired."
      });
    }

    const allowed = await hasPermission(req.user.tenant_id, req.user.role_id,
      "employee.view"
    );

    if (!allowed) {
      return res.status(403).json({
        success: false,
        message: "You do not have permission to view employees."
      });
    }

    if (!["ALL", "SELF"].includes(req.user.data_scope)) {
      return res.status(403).json({
        success: false,
        message: "Your data access scope is not supported."
      });
    }

    const conditions = ["tenant_id = ?", "id = ?"];
    const values = [
      req.user.tenant_id,
      Number(req.params.id)
    ];

    if (req.user.data_scope === "SELF") {
      conditions.push("user_id = ?");
      values.push(req.user.user_id);
    }

    const [rows] = await db.query(
      `SELECT
         id,
         employee_code,
         full_name,
         phone,
         branch_id,
         department_id,
         designation_id,
         reporting_manager_id,
         joining_date,
         employment_type,
         employment_status,
         created_at,
         updated_at
       FROM employees
       WHERE ${conditions.join(" AND ")}
       LIMIT 1`,
      values
    );

    if (!rows.length) {
      return res.status(404).json({
        success: false,
        message: "Employee not found."
      });
    }

    return res.status(200).json({
      success: true,
      message: "Employee fetched successfully.",
      data: rows[0]
    });
  } catch (error) {
    console.error("Get Employee Error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to fetch employee."
    });
  }
};

// POST /api/employees
const createEmployee = async (req, res) => {
  let connection;
  let transactionStarted = false;

  try {
    if (!isValidBody(req.body)) {
      return res.status(400).json({
        success: false,
        message: "A valid JSON object is required."
      });
    }

    const moduleEnabled = await checkEmployeeModule(req.user.tenant_id);

    if (!moduleEnabled) {
      return res.status(403).json({
        success: false,
        message: "Employee module is not enabled or has expired."
      });
    }

    const allowed = await hasPermission(req.user.tenant_id, req.user.role_id,
      "employee.manage"
    );

    if (!allowed || req.user.data_scope !== "ALL") {
      return res.status(403).json({
        success: false,
        message: "Full employee management permission is required."
      });
    }

    const allowedCreateFields = [
      "employee_code", "full_name", "phone", "branch_id", "department_id",
      "designation_id", "reporting_manager_id", "joining_date",
      "employment_type", "employment_status", "user_id"
    ];
    const unsupportedFields = Object.keys(req.body).filter(
      field => !allowedCreateFields.includes(field)
    );

    if (unsupportedFields.length) {
      return res.status(400).json({
        success: false,
        message: "Request contains unsupported employee fields.",
        fields: unsupportedFields
      });
    }

    const {
      employee_code,
      full_name,
      phone,
      branch_id,
      department_id,
      designation_id,
      reporting_manager_id,
      joining_date,
      employment_type = "FULL_TIME",
      employment_status = "ACTIVE",
      user_id
    } = req.body;

    if (
      typeof employee_code !== "string" ||
      !employee_code.trim() ||
      employee_code.trim().length > 30
    ) {
      return res.status(400).json({
        success: false,
        message: "A valid employee code is required (maximum 30 characters)."
      });
    }

    if (
      typeof full_name !== "string" ||
      !full_name.trim() ||
      full_name.trim().length > 150
    ) {
      return res.status(400).json({
        success: false,
        message: "A valid employee name is required (maximum 150 characters)."
      });
    }

    if (!isValidIndianMobile(phone)) {
      return res.status(400).json({
        success: false,
        message: "Invalid phone number."
      });
    }

    if (!EMPLOYMENT_TYPES.includes(employment_type)) {
      return res.status(400).json({
        success: false,
        message: "Invalid employment type."
      });
    }

    if (!EMPLOYMENT_STATUSES.includes(employment_status)) {
      return res.status(400).json({
        success: false,
        message: "Invalid employment status."
      });
    }

    if (!isValidDate(joining_date ?? null)) {
      return res.status(400).json({
        success: false,
        message: "Invalid joining date. Use YYYY-MM-DD."
      });
    }

    const linkedUserId = getOptionalId(user_id);

    if (linkedUserId === undefined) {
      return res.status(400).json({
        success: false,
        message: "Invalid login account selection."
      });
    }

    const data = {
      branch_id: getOptionalId(branch_id),
      department_id: getOptionalId(department_id),
      designation_id: getOptionalId(designation_id),
      reporting_manager_id: getOptionalId(reporting_manager_id)
    };

    if (Object.values(data).some(value => value === undefined)) {
      return res.status(400).json({
        success: false,
        message: "One or more reference IDs are invalid."
      });
    }

    connection = await db.getConnection();

    await connection.beginTransaction();
    transactionStarted = true;

    if (!await checkEmployeeModule(req.user.tenant_id, connection)) {
      throw new Error("EMPLOYEE_MODULE_UNAVAILABLE");
    }

    await validateReferences(connection, req.user.tenant_id, data);

    if (linkedUserId !== null) {
      const [accounts] = await connection.query(
        `SELECT m.user_id
         FROM memberships m
         INNER JOIN roles r
           ON r.id = m.role_id
          AND r.tenant_id = m.tenant_id
         LEFT JOIN employees e
           ON e.tenant_id = m.tenant_id
          AND e.user_id = m.user_id
         WHERE m.tenant_id = ?
           AND m.user_id = ?
           AND m.account_status = 'ACTIVE'
           AND r.role_name = 'Employee'
           AND e.id IS NULL
         FOR UPDATE`,
        [req.user.tenant_id, linkedUserId]
      );

      if (!accounts.length) {
        throw new Error("EMPLOYEE_ACCOUNT_NOT_ELIGIBLE");
      }
    }

    const [result] = await connection.query(
      `INSERT INTO employees (
         tenant_id,
         user_id,
         employee_code,
         full_name,
         phone,
         branch_id,
         department_id,
         designation_id,
         reporting_manager_id,
         joining_date,
         employment_type,
         employment_status
       )
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        req.user.tenant_id,
        linkedUserId,
        employee_code.trim(),
        full_name.trim(),
        phone && phone.trim() ? phone.trim() : null,
        data.branch_id,
        data.department_id,
        data.designation_id,
        data.reporting_manager_id,
        joining_date || null,
        employment_type,
        employment_status
      ]
    );

    await logAudit({
      tenantId: req.user.tenant_id,
      userId: req.user.user_id,
      action: "EMPLOYEE_CREATED",
      entityType: "employee",
      entityId: result.insertId,
      newValues: {
        employee_code: employee_code.trim(),
        full_name: full_name.trim(),
        employment_type,
        employment_status
      },
      ipAddress: req.ip,
      connection
    });

    await connection.commit();
    transactionStarted = false;

    return res.status(201).json({
      success: true,
      message: "Employee created successfully.",
      data: {
        id: result.insertId,
        employee_code: employee_code.trim(),
        full_name: full_name.trim()
      }
    });
  } catch (error) {
    await rollbackTransaction(connection, transactionStarted);
    transactionStarted = false;

    if (error.message === "EMPLOYEE_MODULE_UNAVAILABLE") {
      return res.status(403).json({
        success: false,
        message: "Employee module is not enabled or has expired."
      });
    }

    if (error.message === "EMPLOYEE_ACCOUNT_NOT_ELIGIBLE") {
      return res.status(409).json({
        success: false,
        message: "This login account is no longer eligible for linking. Refresh the form and try again."
      });
    }

    if (error.code === "ER_DUP_ENTRY") {
      return res.status(409).json({
        success: false,
        message: "This employee code already exists or the selected login account is already linked."
      });
    }

    const validationResponse = sendValidationError(res, error);

    if (validationResponse) {
      return validationResponse;
    }

    console.error("Create Employee Error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to create employee."
    });
  } finally {
    if (connection) {
      connection.release();
    }
  }
};

// PUT /api/employees/:id
const updateEmployee = async (req, res) => {
  let connection;
  let transactionStarted = false;

  try {
    if (!isValidId(req.params.id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid employee ID."
      });
    }

    if (!isValidBody(req.body)) {
      return res.status(400).json({
        success: false,
        message: "A valid JSON object is required."
      });
    }

    const moduleEnabled = await checkEmployeeModule(req.user.tenant_id);

    if (!moduleEnabled) {
      return res.status(403).json({
        success: false,
        message: "Employee module is not enabled or has expired."
      });
    }

    const allowed = await hasPermission(req.user.tenant_id, req.user.role_id,
      "employee.manage"
    );

    if (!allowed || req.user.data_scope !== "ALL") {
      return res.status(403).json({
        success: false,
        message: "Full employee management permission is required."
      });
    }

    const employeeId = Number(req.params.id);

    const allowedFields = [
      "employee_code",
      "full_name",
      "phone",
      "branch_id",
      "department_id",
      "designation_id",
      "reporting_manager_id",
      "joining_date",
      "employment_type",
      "employment_status"
    ];

    const unknownFields = Object.keys(req.body).filter(
      field => !allowedFields.includes(field)
    );

    if (unknownFields.length > 0) {
      return res.status(400).json({
        success: false,
        message: "Request contains unsupported fields.",
        fields: unknownFields
      });
    }

    const updates = [];
    const values = [];
    const data = {};

    for (const field of allowedFields) {
      if (!Object.prototype.hasOwnProperty.call(req.body, field)) {
        continue;
      }

      let value = req.body[field];

      if (field === "employee_code") {
        if (
          typeof value !== "string" ||
          !value.trim() ||
          value.trim().length > 30
        ) {
          return res.status(400).json({
            success: false,
            message: "Invalid employee code."
          });
        }

        value = value.trim();
      }

      if (field === "full_name") {
        if (
          typeof value !== "string" ||
          !value.trim() ||
          value.trim().length > 150
        ) {
          return res.status(400).json({
            success: false,
            message: "Invalid employee name."
          });
        }

        value = value.trim();
      }

      if (field === "phone") {
        if (!isValidIndianMobile(value)) {
          return res.status(400).json({
            success: false,
            message: "Invalid phone number."
          });
        }

        value = value && value.trim() ? value.trim() : null;
      }

      if (
        [
          "branch_id",
          "department_id",
          "designation_id",
          "reporting_manager_id"
        ].includes(field)
      ) {
        value = getOptionalId(value);

        if (value === undefined) {
          return res.status(400).json({
            success: false,
            message: `Invalid ${field}.`
          });
        }

        data[field] = value;
      }

      if (field === "joining_date" && !isValidDate(value)) {
        return res.status(400).json({
          success: false,
          message: "Invalid joining date. Use YYYY-MM-DD."
        });
      }

      if (
        field === "employment_type" &&
        !EMPLOYMENT_TYPES.includes(value)
      ) {
        return res.status(400).json({
          success: false,
          message: "Invalid employment type."
        });
      }

      if (
        field === "employment_status" &&
        !EMPLOYMENT_STATUSES.includes(value)
      ) {
        return res.status(400).json({
          success: false,
          message: "Invalid employment status."
        });
      }

      updates.push(`${field} = ?`);
      values.push(value);
    }

    if (!updates.length) {
      return res.status(400).json({
        success: false,
        message: "No valid fields provided for update."
      });
    }

    connection = await db.getConnection();

    await connection.beginTransaction();
    transactionStarted = true;

    if (!await checkEmployeeModule(req.user.tenant_id, connection)) {
      throw new Error("EMPLOYEE_MODULE_UNAVAILABLE");
    }

    const [existing] = await connection.query(
      `SELECT *
       FROM employees
       WHERE id = ?
         AND tenant_id = ?
       FOR UPDATE`,
      [employeeId, req.user.tenant_id]
    );

    if (!existing.length) {
      throw new Error("EMPLOYEE_NOT_FOUND");
    }

    const oldEmployee = existing[0];

    await validateReferences(
      connection,
      req.user.tenant_id,
      data,
      employeeId
    );

    values.push(req.user.tenant_id, employeeId);

    await connection.query(
      `UPDATE employees
       SET ${updates.join(", ")}
       WHERE tenant_id = ?
         AND id = ?`,
      values
    );

    const [updatedRows] = await connection.query(
      `SELECT *
       FROM employees
       WHERE id = ?
         AND tenant_id = ?
       LIMIT 1`,
      [employeeId, req.user.tenant_id]
    );

    if (!updatedRows.length) {
      throw new Error("EMPLOYEE_NOT_FOUND");
    }

    const auditChanges = buildEmployeeAuditChanges(
      oldEmployee,
      updatedRows[0]
    );

    // Only log actual changes. Phone and other sensitive fields are excluded.
    if (Object.keys(auditChanges.newValues).length > 0) {
      await logAudit({
        tenantId: req.user.tenant_id,
        userId: req.user.user_id,
        action: "EMPLOYEE_UPDATED",
        entityType: "employee",
        entityId: employeeId,
        oldValues: auditChanges.oldValues,
        newValues: auditChanges.newValues,
        ipAddress: req.ip,
        connection
      });
    }

    await connection.commit();
    transactionStarted = false;

    return res.status(200).json({
      success: true,
      message: "Employee updated successfully."
    });
  } catch (error) {
    await rollbackTransaction(connection, transactionStarted);
    transactionStarted = false;

    if (error.message === "EMPLOYEE_MODULE_UNAVAILABLE") {
      return res.status(403).json({
        success: false,
        message: "Employee module is not enabled or has expired."
      });
    }

    if (error.code === "ER_DUP_ENTRY") {
      return res.status(409).json({
        success: false,
        message: "This employee code already exists."
      });
    }

    const validationResponse = sendValidationError(res, error);

    if (validationResponse) {
      return validationResponse;
    }

    console.error("Update Employee Error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to update employee."
    });
  } finally {
    if (connection) {
      connection.release();
    }
  }
};

const archiveEmployee = async (req, res) => {
  let connection;
  let transactionStarted = false;

  try {
    if (!isValidId(req.params.id)) {
      return res.status(400).json({ success: false, message: "Invalid employee ID." });
    }

    const moduleEnabled = await checkEmployeeModule(req.user.tenant_id);
    if (!moduleEnabled) {
      return res.status(403).json({ success: false, message: "Employee module is not enabled or has expired." });
    }

    const allowed = await hasPermission(req.user.tenant_id, req.user.role_id, "employee.manage");
    if (!allowed || req.user.data_scope !== "ALL") {
      return res.status(403).json({ success: false, message: "Full employee management permission is required." });
    }

    connection = await db.getConnection();
    await connection.beginTransaction();
    transactionStarted = true;

    const [rows] = await connection.query(
      `SELECT id, employee_code, full_name, archived_at
       FROM employees
       WHERE id = ? AND tenant_id = ?
       FOR UPDATE`,
      [Number(req.params.id), req.user.tenant_id]
    );

    if (!rows.length) {
      await connection.rollback();
      transactionStarted = false;
      return res.status(404).json({ success: false, message: "Employee not found." });
    }

    if (rows[0].archived_at) {
      await connection.rollback();
      transactionStarted = false;
      return res.status(409).json({ success: false, message: "Employee is already archived." });
    }

    await connection.query(
      `UPDATE employees
       SET archived_at = CURRENT_TIMESTAMP, archived_by = ?
       WHERE id = ? AND tenant_id = ? AND archived_at IS NULL`,
      [req.user.user_id, Number(req.params.id), req.user.tenant_id]
    );

    await logAudit({
      tenantId: req.user.tenant_id,
      userId: req.user.user_id,
      action: "EMPLOYEE_ARCHIVED",
      entityType: "employee",
      entityId: Number(req.params.id),
      oldValues: { employee_code: rows[0].employee_code, full_name: rows[0].full_name },
      newValues: { archived: true },
      ipAddress: req.ip,
      connection
    });

    await connection.commit();
    transactionStarted = false;
    return res.status(200).json({ success: true, message: "Employee archived successfully." });
  } catch (error) {
    if (transactionStarted && connection) await connection.rollback();
    console.error("Archive Employee Error:", error);
    return res.status(500).json({ success: false, message: "Unable to archive employee." });
  } finally {
    if (connection) connection.release();
  }
};

module.exports = {
  getEmployees,
  getEmployeeById,
  createEmployee,
  updateEmployee,
  archiveEmployee,
  buildEmployeeAuditChanges
};
