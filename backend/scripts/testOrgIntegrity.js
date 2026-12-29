/**
 * House of Nikki EMS — Part 3 organisation CRUD integration tests
 *
 * Runs against the DB selected by backend/.env, overridden below with:
 *   DB_NAME=saas_master_test node scripts/testOrgIntegrity.js
 *
 * Discovers the unique active ALL-scope test Administrator on the isolated
 * saas_master_test database, then creates uniquely named temporary records.
 * It cleans up only records created by this run, including their audit rows.
 *
 * Does NOT test employee-assignment concurrency or forced audit failure.
 */
require("dotenv").config();

const { db } = require("../config/db");
const branches = require("../controllers/branchController");
const departments = require("../controllers/departmentController");
const designations = require("../controllers/designationController");

const EXPECTED_DATABASE = "saas_master_test";
let tenantId;
let actor;
const suffix = `${Date.now()}${Math.floor(Math.random() * 900 + 100)}`;
const prefix = `ZZ_INT_${suffix}`;

const created = {
  branchId: null,
  departmentId: null,
  designationId: null
};

let passed = 0;
let failed = 0;

function responseCapture() {
  return {
    statusCode: 200,
    body: undefined,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };
}

async function invoke(controller, method, { id, body = {}, query = {} } = {}) {
  const req = {
    user: actor,
    ip: "127.0.0.1",
    params: id ? { id: String(id) } : {},
    query,
    body
  };
  const res = responseCapture();
  await controller[method](req, res);
  return res;
}

function check(label, condition, detail = "") {
  if (condition) {
    passed += 1;
    console.log(`PASS: ${label}`);
  } else {
    failed += 1;
    console.error(`FAIL: ${label}${detail ? ` — ${detail}` : ""}`);
  }
}

async function auditCount(entityType, entityId, actions) {
  const placeholders = actions.map(() => "?").join(",");
  const [rows] = await db.execute(
    `SELECT COUNT(*) AS total
       FROM audit_logs
      WHERE tenant_id = ?
        AND entity_type = ?
        AND entity_id = ?
        AND action IN (${placeholders})`,
    [tenantId, entityType, entityId, ...actions]
  );
  return Number(rows[0].total);
}

async function cleanup() {
  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();

    if (created.designationId) {
      await connection.query(
        "DELETE FROM audit_logs WHERE tenant_id = ? AND entity_type = 'designation' AND entity_id = ?",
        [tenantId, created.designationId]
      );
      await connection.query(
        "DELETE FROM designations WHERE tenant_id = ? AND id = ?",
        [tenantId, created.designationId]
      );
    }

    if (created.departmentId) {
      await connection.query(
        "DELETE FROM audit_logs WHERE tenant_id = ? AND entity_type = 'department' AND entity_id = ?",
        [tenantId, created.departmentId]
      );
      await connection.query(
        "DELETE FROM departments WHERE tenant_id = ? AND id = ?",
        [tenantId, created.departmentId]
      );
    }

    if (created.branchId) {
      await connection.query(
        "DELETE FROM audit_logs WHERE tenant_id = ? AND entity_type = 'branch' AND entity_id = ?",
        [tenantId, created.branchId]
      );
      await connection.query(
        "DELETE FROM branches WHERE tenant_id = ? AND id = ?",
        [tenantId, created.branchId]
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
  try {
    const [databaseRows] = await db.query("SELECT DATABASE() AS db");
    const currentDatabase = databaseRows[0].db;
    console.log(`Integration target database: ${currentDatabase}`);

    if (currentDatabase !== "saas_master_test") {
      throw new Error(
        `Refusing to run: expected saas_master_test, got ${currentDatabase}`
      );
    }

    if (currentDatabase !== EXPECTED_DATABASE) throw new Error(`Refusing to run against ${currentDatabase}`);
    const [fixtureRows] = await db.execute(
      `SELECT u.id, m.tenant_id, m.role_id
         FROM users u
         JOIN memberships m ON m.user_id = u.id
         JOIN roles r ON r.id = m.role_id AND r.tenant_id = m.tenant_id
        WHERE m.account_status = 'ACTIVE' AND m.data_scope = 'ALL'
          AND r.role_name = 'Administrator'
        ORDER BY m.tenant_id, u.id LIMIT 2`
    );
    check("Exactly one test Administrator fixture exists", fixtureRows.length === 1);
    if (fixtureRows.length !== 1) throw new Error("Expected exactly one test Administrator fixture");
    tenantId = Number(fixtureRows[0].tenant_id);
    actor = { tenant_id: tenantId, user_id: Number(fixtureRows[0].id), role_id: Number(fixtureRows[0].role_id), data_scope: "ALL" };

    // Strict API contract validation: reject coercion, unknown keys and oversized filters.
    let validation = await invoke(branches, "createBranch", {
      body: { branch_name: 42, address: "Valid address" }
    });
    check("Branch rejects non-string names", validation.statusCode === 400);
    validation = await invoke(branches, "createBranch", {
      body: { branch_name: "Valid branch", address: "x", tenant_id: 999 }
    });
    check("Branch rejects unsupported create fields", validation.statusCode === 400);
    validation = await invoke(branches, "updateBranchStatus", {
      id: 1, body: { status: "ACTIVE", tenant_id: 999 }
    });
    check("Branch status rejects unsupported fields", validation.statusCode === 400);
    validation = await invoke(branches, "getBranches", {
      query: { search: "x".repeat(101) }
    });
    check("Branch search length is bounded", validation.statusCode === 400);

    validation = await invoke(departments, "createDepartment", {
      body: { department_name: "Valid department", department_code: "VALID", description: {}, head_employee_id: null }
    });
    check("Department rejects non-string descriptions", validation.statusCode === 400);
    validation = await invoke(departments, "createDepartment", {
      body: { department_name: "Valid department", department_code: "VALID", description: "", head_employee_id: null, tenant_id: 999 }
    });
    check("Department rejects unsupported create fields", validation.statusCode === 400);
    validation = await invoke(departments, "updateDepartmentStatus", {
      id: 1, body: { status: "ACTIVE", extra: true }
    });
    check("Department status rejects unsupported fields", validation.statusCode === 400);
    validation = await invoke(departments, "getDepartments", {
      query: { search: "x".repeat(101) }
    });
    check("Department search length is bounded", validation.statusCode === 400);

    validation = await invoke(designations, "createDesignation", {
      body: { designation_name: 12, department_id: 1, description: null }
    });
    check("Designation rejects non-string names", validation.statusCode === 400);
    validation = await invoke(designations, "createDesignation", {
      body: { designation_name: "Valid designation", department_id: 1, description: null, tenant_id: 999 }
    });
    check("Designation rejects unsupported create fields", validation.statusCode === 400);
    validation = await invoke(designations, "updateDesignationStatus", {
      id: 1, body: { status: "ACTIVE", extra: true }
    });
    check("Designation status rejects unsupported fields", validation.statusCode === 400);
    validation = await invoke(designations, "getDesignations", {
      query: { search: "x".repeat(101) }
    });
    check("Designation search length is bounded", validation.statusCode === 400);

    // Branch: create, duplicate rejection, update, status transitions.
    let result = await invoke(branches, "createBranch", {
      body: { branch_name: `${prefix}_BRANCH`, address: "Integration test address" }
    });
    check("Branch create succeeds", result.statusCode === 201, JSON.stringify(result.body));
    created.branchId = result.body?.id || null;

    if (created.branchId) {
      result = await invoke(branches, "createBranch", {
        body: { branch_name: `${prefix}_BRANCH`, address: "Duplicate" }
      });
      check("Duplicate branch rejected with 409", result.statusCode === 409);

      result = await invoke(branches, "updateBranch", {
        id: created.branchId,
        body: { branch_name: `${prefix}_BRANCH_UPDATED`, address: "Updated address" }
      });
      check("Branch update succeeds", result.statusCode === 200, JSON.stringify(result.body));

      result = await invoke(branches, "updateBranchStatus", {
        id: created.branchId, body: { status: "INACTIVE" }
      });
      check("Branch deactivation succeeds", result.statusCode === 200, JSON.stringify(result.body));

      result = await invoke(branches, "updateBranchStatus", {
        id: created.branchId, body: { status: "ACTIVE" }
      });
      check("Branch reactivation succeeds", result.statusCode === 200, JSON.stringify(result.body));

      check(
        "Branch create/update/status audit entries exist",
        (await auditCount("branch", created.branchId, [
          "BRANCH_CREATED", "BRANCH_UPDATED", "BRANCH_ARCHIVED", "BRANCH_RESTORED"
        ])) >= 4
      );
    }

    // Department: create, duplicate rejection, update, status transitions.
    result = await invoke(departments, "createDepartment", {
      body: {
        department_name: `${prefix}_DEPARTMENT`,
        department_code: `Z${suffix.slice(-10)}`,
        description: "Integration test department",
        head_employee_id: null
      }
    });
    check("Department create succeeds", result.statusCode === 201, JSON.stringify(result.body));
    created.departmentId = result.body?.id || null;

    if (created.departmentId) {
      result = await invoke(departments, "createDepartment", {
        body: {
          department_name: `${prefix}_DEPARTMENT`,
          department_code: `Y${suffix.slice(-10)}`,
          description: null,
          head_employee_id: null
        }
      });
      check("Duplicate department rejected with 409", result.statusCode === 409);

      result = await invoke(departments, "updateDepartment", {
        id: created.departmentId,
        body: {
          department_name: `${prefix}_DEPARTMENT_UPDATED`,
          department_code: `X${suffix.slice(-10)}`,
          description: "Updated integration test department",
          head_employee_id: null
        }
      });
      check("Department update succeeds", result.statusCode === 200, JSON.stringify(result.body));

      result = await invoke(departments, "updateDepartmentStatus", {
        id: created.departmentId, body: { status: "INACTIVE" }
      });
      check("Department deactivation succeeds with no assigned employees", result.statusCode === 200, JSON.stringify(result.body));

      result = await invoke(departments, "updateDepartmentStatus", {
        id: created.departmentId, body: { status: "ACTIVE" }
      });
      check("Department reactivation succeeds", result.statusCode === 200, JSON.stringify(result.body));

      check(
        "Department create/update/status audit entries exist",
        (await auditCount("department", created.departmentId, [
          "DEPARTMENT_CREATED", "DEPARTMENT_UPDATED",
          "DEPARTMENT_DEACTIVATED", "DEPARTMENT_ACTIVATED"
        ])) >= 4
      );
    }

    // Designation: create, duplicate rejection, update, status transitions.
    if (created.departmentId) {
      result = await invoke(designations, "createDesignation", {
        body: {
          department_id: created.departmentId,
          designation_name: `${prefix}_DESIGNATION`,
          description: "Integration test designation"
        }
      });
      check("Designation create succeeds", result.statusCode === 201, JSON.stringify(result.body));
      created.designationId = result.body?.id || null;

      if (created.designationId) {
        result = await invoke(designations, "createDesignation", {
          body: {
            department_id: created.departmentId,
            designation_name: `${prefix}_DESIGNATION`,
            description: null
          }
        });
        check("Duplicate designation rejected with 409", result.statusCode === 409);

        result = await invoke(designations, "updateDesignation", {
          id: created.designationId,
          body: {
            department_id: created.departmentId,
            designation_name: `${prefix}_DESIGNATION_UPDATED`,
            description: "Updated integration test designation"
          }
        });
        check("Designation update succeeds", result.statusCode === 200, JSON.stringify(result.body));

        result = await invoke(designations, "updateDesignationStatus", {
          id: created.designationId, body: { status: "INACTIVE" }
        });
        check("Designation deactivation succeeds with no assigned employees", result.statusCode === 200, JSON.stringify(result.body));

        result = await invoke(designations, "updateDesignationStatus", {
          id: created.designationId, body: { status: "ACTIVE" }
        });
        check("Designation reactivation succeeds", result.statusCode === 200, JSON.stringify(result.body));

        check(
          "Designation create/update/status audit entries exist",
          (await auditCount("designation", created.designationId, [
            "DESIGNATION_CREATED", "DESIGNATION_UPDATED",
            "DESIGNATION_DEACTIVATED", "DESIGNATION_ACTIVATED"
          ])) >= 4
        );
      }
    }
  } catch (error) {
    failed += 1;
    console.error("TEST RUN ERROR:", error.stack || error.message);
  } finally {
    try {
      await cleanup();
      console.log("Temporary integration records and their audit rows cleaned up.");
    } catch (cleanupError) {
      failed += 1;
      console.error("CLEANUP ERROR — inspect test records manually:", cleanupError.message);
    }

    console.log(`\nRESULT: ${passed} passed, ${failed} failed`);
    await db.end();
    if (failed) process.exitCode = 1;
  }
})();
