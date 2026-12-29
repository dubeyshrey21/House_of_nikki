require("dotenv").config();

const { db } = require("../config/db");
const auditLogger = require("../utils/auditLogger");

const EXPECTED_DATABASE = "saas_master_test";
let tenantId;
let actor;

const prefix = `EMPTEST${Date.now()}`;
const createdIds = [];

let passed = 0;
let failed = 0;
let forceAuditFailure = false;

const originalLogAudit = auditLogger.logAudit;

auditLogger.logAudit = async (...args) => {
  if (forceAuditFailure) {
    throw new Error("INTENTIONAL_EMPLOYEE_AUDIT_FAILURE");
  }
  return originalLogAudit(...args);
};

const employees = require("../controllers/employeeController");

function responseCapture() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    }
  };
}

async function invoke(method, id, body = {}, query = {}) {
  const req = {
    user: actor,
    ip: "127.0.0.1",
    params: id ? { id: String(id) } : {},
    query,
    body
  };

  const res = responseCapture();
  await employees[method](req, res);
  return res;
}

function check(label, condition, detail = "") {
  if (condition) {
    passed++;
    console.log(`PASS: ${label}`);
  } else {
    failed++;
    console.error(`FAIL: ${label}`, detail);
  }
}

async function getEmployee(id) {
  const [rows] = await db.execute(
    `SELECT id, full_name, reporting_manager_id, archived_at
     FROM employees WHERE tenant_id = ? AND id = ?`,
    [tenantId, id]
  );
  return rows[0] || null;
}

async function cleanup() {
  if (!createdIds.length) return;

  const connection = await db.getConnection();

  try {
    await connection.beginTransaction();

    const marks = createdIds.map(() => "?").join(",");

    await connection.execute(
      `UPDATE employees SET reporting_manager_id = NULL
       WHERE tenant_id = ? AND id IN (${marks})`,
      [tenantId, ...createdIds]
    );

    await connection.execute(
      `DELETE FROM audit_logs
       WHERE tenant_id = ? AND entity_type = 'employee'
       AND entity_id IN (${marks})`,
      [tenantId, ...createdIds]
    );

    await connection.execute(
      `DELETE FROM employees
       WHERE tenant_id = ? AND id IN (${marks})`,
      [tenantId, ...createdIds]
    );

    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

(async () => {
  try {
    const [database] = await db.query("SELECT DATABASE() AS name");

    if (database[0].name !== EXPECTED_DATABASE) {
      throw new Error(`SAFETY STOP: Connected to ${database[0].name}`);
    }

    console.log("Regression target:", database[0].name);

    const [fixture] = await db.execute(
      `SELECT u.id, m.tenant_id, m.role_id
       FROM users u
       JOIN memberships m ON m.user_id = u.id
       JOIN roles r ON r.id = m.role_id AND r.tenant_id = m.tenant_id
       WHERE m.account_status = 'ACTIVE'
         AND m.data_scope = 'ALL'
         AND r.role_name = 'Administrator'
       ORDER BY m.tenant_id, u.id
       LIMIT 2`
    );
    if (fixture.length !== 1) {
      throw new Error(`Expected exactly one test Administrator fixture; found ${fixture.length}`);
    }
    tenantId = Number(fixture[0].tenant_id);
    actor = { tenant_id: tenantId, user_id: Number(fixture[0].id), role_id: Number(fixture[0].role_id), data_scope: "ALL" };

    check("Administrator test fixture exists", fixture.length === 1);
    if (!fixture.length) throw new Error("Administrator fixture missing");

    console.log("\n--- Validation ---");

    let result = await invoke("getEmployees", null, {}, { page: "0" });
    check("Zero page rejected", result.statusCode === 400);

    result = await invoke("getEmployees", null, {}, { limit: "101" });
    check("Page size above 100 rejected", result.statusCode === 400);

    result = await invoke("getEmployees", null, {}, { search: "x".repeat(101) });
    check("Oversized employee search rejected", result.statusCode === 400);

    result = await invoke("getEmployees", null, {}, { unexpected: "value" });
    check("Unsupported employee list filter rejected", result.statusCode === 400);

    result = await invoke("createEmployee", null, {
      employee_code: `${prefix}U`,
      full_name: "Unsupported Field",
      unexpected_field: "must-not-be-ignored"
    });
    check("Unsupported create field rejected", result.statusCode === 400);

    result = await invoke("createEmployee", null, {
      employee_code: `${prefix}P`,
      full_name: "Invalid Phone",
      phone: "main3 3"
    });
    check("Invalid phone rejected", result.statusCode === 400);

    result = await invoke("createEmployee", null, {
      employee_code: `${prefix}D`,
      full_name: "Invalid Date",
      joining_date: "2026-02-30"
    });
    check("Invalid calendar date rejected", result.statusCode === 400);

    result = await invoke("createEmployee", null, {
      employee_code: `${prefix}S`,
      full_name: "Invalid Status",
      employment_status: "UNKNOWN"
    });
    check("Invalid employment status rejected", result.statusCode === 400);

    console.log("\n--- Create and duplicate ---");

    result = await invoke("createEmployee", null, {
      employee_code: `${prefix}A`,
      full_name: "Regression Employee A"
    });

    check("Create employee A", result.statusCode === 201, result.body);
    const employeeA = result.body?.data?.id;
    if (employeeA) createdIds.push(employeeA);

    result = await invoke("createEmployee", null, {
      employee_code: `${prefix}A`,
      full_name: "Duplicate Employee"
    });
    check("Duplicate employee code rejected", result.statusCode === 409);

    let employeeB = null;

    if (employeeA) {
      result = await invoke("createEmployee", null, {
        employee_code: `${prefix}B`,
        full_name: "Regression Employee B",
        reporting_manager_id: employeeA
      });

      check("Create employee B under A", result.statusCode === 201, result.body);
      employeeB = result.body?.data?.id;
      if (employeeB) createdIds.push(employeeB);
    }

    console.log("\n--- Reporting hierarchy ---");

    if (employeeA) {
      result = await invoke("updateEmployee", employeeA, {
        reporting_manager_id: employeeA
      });
      check("Self-reporting rejected", result.statusCode === 400);
    }

    if (employeeA && employeeB) {
      result = await invoke("updateEmployee", employeeA, {
        reporting_manager_id: employeeB
      });
      check("Indirect reporting cycle rejected", result.statusCode === 400);

      const row = await getEmployee(employeeA);
      check("Rejected cycle leaves hierarchy unchanged",
        row && row.reporting_manager_id === null);
    }

    console.log("\n--- Update and rollback ---");

    if (employeeA) {
      result = await invoke("updateEmployee", employeeA, {
        full_name: "Regression Employee A Updated"
      });
      check("Employee update succeeds", result.statusCode === 200);

      forceAuditFailure = true;
      result = await invoke("updateEmployee", employeeA, {
        full_name: "Should Roll Back"
      });
      forceAuditFailure = false;

      check("Update audit failure returns 500", result.statusCode === 500);

      const row = await getEmployee(employeeA);
      check("Failed update rolled back",
        row?.full_name === "Regression Employee A Updated");

      result = await invoke("updateEmployee", employeeA, {
        unsupported_field: "invalid"
      });
      check("Unsupported update field rejected", result.statusCode === 400);
    }

    console.log("\n--- Archive and rollback ---");

    if (employeeB) {
      forceAuditFailure = true;
      result = await invoke("archiveEmployee", employeeB);
      forceAuditFailure = false;

      check("Archive audit failure returns 500", result.statusCode === 500);

      let row = await getEmployee(employeeB);
      check("Failed archive rolled back", row && row.archived_at === null);

      result = await invoke("archiveEmployee", employeeB);
      check("Employee archive succeeds", result.statusCode === 200);

      result = await invoke("archiveEmployee", employeeB);
      check("Repeat archive rejected", result.statusCode === 409);
    }
  } catch (error) {
    failed++;
    console.error("TEST SUITE ERROR:", error);
  } finally {
    forceAuditFailure = false;
    auditLogger.logAudit = originalLogAudit;

    try {
      await cleanup();
      console.log("Temporary records cleaned.");
    } catch (error) {
      failed++;
      console.error("CLEANUP ERROR:", error);
    }

    console.log(`\nFINAL RESULT: ${passed} passed, ${failed} failed`);

    await db.end();
    if (failed) process.exitCode = 1;
  }
})();
