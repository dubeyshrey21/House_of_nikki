require("dotenv").config();

const { db } = require("../config/db");
const auditLogger = require("../utils/auditLogger");

const EXPECTED_DATABASE = "saas_master_test";
let tenantId;
let actor;

const suffix = `${Date.now()}${Math.floor(Math.random() * 900 + 100)}`;
const prefix = `ZZ_SEC_${suffix}`;
const branchName = `${prefix}_BRANCH`;
const departmentName = `${prefix}_DEPARTMENT`;
const departmentCode = `Z${suffix.slice(-10)}`;

const created = {
  branchIds: [],
  departmentIds: []
};

let passed = 0;
let failed = 0;
let forceAuditFailure = false;

const originalLogAudit = auditLogger.logAudit;

auditLogger.logAudit = async (data) => {
  if (
    forceAuditFailure &&
    ["BRANCH_CREATED", "DEPARTMENT_CREATED"].includes(data.action)
  ) {
    throw new Error("INTENTIONAL_AUDIT_FAILURE_TEST");
  }
  return originalLogAudit(data);
};

function responseCapture() {
  return {
    statusCode: 200,
    body: undefined,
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

async function invoke(controller, method, user, body = {}) {
  const req = {
    user,
    ip: "127.0.0.1",
    params: {},
    query: {},
    body
  };
  const res = responseCapture();
  await controller[method](req, res);
  return res;
}

function check(label, condition, detail = "") {
  if (condition) {
    passed++;
    console.log(`PASS: ${label}`);
  } else {
    failed++;
    console.error(`FAIL: ${label}${detail ? ` — ${detail}` : ""}`);
  }
}

async function countRows(table, column, value) {
  const allowed = {
    branches: ["branch_name"],
    departments: ["department_name"]
  };

  if (!allowed[table]?.includes(column)) {
    throw new Error("Unsafe count query");
  }

  const [rows] = await db.execute(
    `SELECT COUNT(*) AS total FROM ${table}
     WHERE tenant_id = ? AND ${column} = ?`,
    [tenantId, value]
  );
  return Number(rows[0].total);
}

async function cleanup() {
  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();

    for (const id of created.departmentIds) {
      await connection.query(
        "DELETE FROM audit_logs WHERE tenant_id=? AND entity_type='department' AND entity_id=?",
        [tenantId, id]
      );
      await connection.query(
        "DELETE FROM departments WHERE tenant_id=? AND id=?",
        [tenantId, id]
      );
    }

    for (const id of created.branchIds) {
      await connection.query(
        "DELETE FROM audit_logs WHERE tenant_id=? AND entity_type='branch' AND entity_id=?",
        [tenantId, id]
      );
      await connection.query(
        "DELETE FROM branches WHERE tenant_id=? AND id=?",
        [tenantId, id]
      );
    }

    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

(async () => {
  let branches;
  let departments;

  try {
    const [databaseRows] = await db.query("SELECT DATABASE() AS db");
    const database = databaseRows[0].db;
    console.log("Regression target:", database);

    if (database !== "saas_master_test") {
      throw new Error(`Refusing to run against ${database}`);
    }

    if (database !== EXPECTED_DATABASE) throw new Error(`Refusing to run against ${database}`);
    const [fixture] = await db.execute(`
      SELECT u.id, m.tenant_id, m.role_id
      FROM users u
      JOIN memberships m ON m.user_id=u.id
      JOIN roles r ON r.id=m.role_id AND r.tenant_id=m.tenant_id
      WHERE m.account_status='ACTIVE' AND m.data_scope='ALL'
        AND r.role_name='Administrator'
      ORDER BY m.tenant_id, u.id LIMIT 2
    `);
    if (fixture.length !== 1) throw new Error(`Expected exactly one test Administrator fixture; found ${fixture.length}`);
    tenantId = Number(fixture[0].tenant_id);
    actor = { tenant_id: tenantId, user_id: Number(fixture[0].id), role_id: Number(fixture[0].role_id), data_scope: "ALL" };

    branches = require("../controllers/branchController");
    departments = require("../controllers/departmentController");

    console.log("\n--- CONCURRENT DUPLICATE BRANCH ---");
    const branchResults = await Promise.all([
      invoke(branches, "createBranch", actor, {
        branch_name: branchName,
        address: "Security regression test"
      }),
      invoke(branches, "createBranch", actor, {
        branch_name: branchName,
        address: "Security regression test duplicate"
      })
    ]);

    for (const result of branchResults) {
      if (result.statusCode === 201 && result.body?.id) {
        created.branchIds.push(result.body.id);
      }
    }

    check(
      "Concurrent branch creation allows exactly one insert",
      branchResults.filter(r => r.statusCode === 201).length === 1 &&
      branchResults.filter(r => r.statusCode === 409).length === 1,
      JSON.stringify(branchResults.map(r => r.statusCode))
    );

    check(
      "Exactly one matching branch exists",
      await countRows("branches", "branch_name", branchName) === 1
    );

    console.log("\n--- CONCURRENT DUPLICATE DEPARTMENT ---");
    const departmentResults = await Promise.all([
      invoke(departments, "createDepartment", actor, {
        department_name: departmentName,
        department_code: departmentCode,
        description: "Security regression test",
        head_employee_id: null
      }),
      invoke(departments, "createDepartment", actor, {
        department_name: departmentName,
        department_code: departmentCode,
        description: "Security regression test duplicate",
        head_employee_id: null
      })
    ]);

    for (const result of departmentResults) {
      if (result.statusCode === 201 && result.body?.id) {
        created.departmentIds.push(result.body.id);
      }
    }

    check(
      "Concurrent department creation allows exactly one insert",
      departmentResults.filter(r => r.statusCode === 201).length === 1 &&
      departmentResults.filter(r => r.statusCode === 409).length === 1,
      JSON.stringify(departmentResults.map(r => r.statusCode))
    );

    check(
      "Exactly one matching department exists",
      await countRows("departments", "department_name", departmentName) === 1
    );

    console.log("\n--- AUDIT FAILURE ROLLBACK ---");
    forceAuditFailure = true;

    const rollbackBranchName = `${prefix}_ROLLBACK_BRANCH`;
    const rollbackBranch = await invoke(
      branches,
      "createBranch",
      actor,
      { branch_name: rollbackBranchName, address: null }
    );

    check(
      "Branch audit failure returns server error",
      rollbackBranch.statusCode === 500,
      JSON.stringify(rollbackBranch.body)
    );

    check(
      "Branch insert rolled back after audit failure",
      await countRows("branches", "branch_name", rollbackBranchName) === 0
    );

    const rollbackDepartmentName = `${prefix}_ROLLBACK_DEPARTMENT`;
    const rollbackDepartment = await invoke(
      departments,
      "createDepartment",
      actor,
      {
        department_name: rollbackDepartmentName,
        department_code: `R${suffix.slice(-10)}`,
        description: null,
        head_employee_id: null
      }
    );

    check(
      "Department audit failure returns server error",
      rollbackDepartment.statusCode === 500,
      JSON.stringify(rollbackDepartment.body)
    );

    check(
      "Department insert rolled back after audit failure",
      await countRows("departments", "department_name", rollbackDepartmentName) === 0
    );

    forceAuditFailure = false;

    console.log("\n--- UNKNOWN TENANT ACCESS ---");
    const unknownTenant = {
      ...actor,
      tenant_id: 999999
    };

    const denied = await invoke(
      branches,
      "createBranch",
      unknownTenant,
      { branch_name: `${prefix}_UNKNOWN_TENANT`, address: null }
    );

    check(
      "Unknown tenant is denied",
      denied.statusCode === 403,
      JSON.stringify(denied.body)
    );

    check(
      "Unknown tenant created no branch",
      await countRows("branches", "branch_name", `${prefix}_UNKNOWN_TENANT`) === 0
    );

  } catch (error) {
    failed++;
    console.error("TEST RUN ERROR:", error.stack || error.message);
  } finally {
    forceAuditFailure = false;

    try {
      await cleanup();
      console.log("\nTemporary test records cleaned.");
    } catch (error) {
      failed++;
      console.error("CLEANUP ERROR:", error.message);
    }

    console.log(`\nRESULT: ${passed} passed, ${failed} failed`);
    await db.end();
    if (failed > 0) process.exitCode = 1;
  }
})();
