
const { db } = require("../config/db");
const { checkModuleAccess } = require("../utils/moduleAccess");
const { logAudit } = require("../utils/auditLogger");

const runTests = async () => {
  const connection = await db.getConnection();
  let transactionStarted = false;

  try {
    const [databaseRows] = await connection.query("SELECT DATABASE() AS name");
    if (databaseRows[0]?.name !== "saas_master_test") {
      throw new Error(`SAFETY STOP: Refusing to run against ${databaseRows[0]?.name || "unknown database"}`);
    }

    const [administratorRows] = await connection.query(`
      SELECT m.tenant_id, m.user_id
      FROM memberships m
      INNER JOIN roles r ON r.id = m.role_id AND r.tenant_id = m.tenant_id
      WHERE m.account_status = 'ACTIVE'
        AND m.data_scope = 'ALL'
        AND LOWER(r.role_name) = 'administrator'
      ORDER BY m.tenant_id, m.user_id
      LIMIT 2
    `);
    if (administratorRows.length !== 1) {
      throw new Error(`Expected exactly one active Administrator fixture; found ${administratorRows.length}`);
    }
    const tenantId = Number(administratorRows[0].tenant_id);

    await connection.beginTransaction();
    transactionStarted = true;

    console.log("\n--- MODULE ACCESS TESTS ---");

    const [modules] = await connection.query(
      `SELECT is_enabled, expires_at
       FROM tenant_modules
       WHERE tenant_id = ? AND module_code = 'employee'
       FOR UPDATE`,
      [tenantId]
    );

    if (modules.length === 0) {
      throw new Error("Employee module record not found.");
    }

    // Test 1: Enabled module
    const enabledAccess = await checkModuleAccess(
      tenantId,
      "employee",
      connection
    );

    if (!enabledAccess) {
      throw new Error("Enabled module access test failed.");
    }

    console.log("PASS: Enabled module allows access.");

    // Test 2: Disabled module
    await connection.query(
      `UPDATE tenant_modules
       SET is_enabled = 0
       WHERE tenant_id = ? AND module_code = 'employee'`, [tenantId]
    );

    const disabledAccess = await checkModuleAccess(
      tenantId,
      "employee",
      connection
    );

    if (disabledAccess) {
      throw new Error("Disabled module access test failed.");
    }

    console.log("PASS: Disabled module blocks access.");

    // Test 3: Expired module
    await connection.query(
      `UPDATE tenant_modules
       SET is_enabled = 1,
           expires_at = '2000-01-01 00:00:00'
       WHERE tenant_id = ? AND module_code = 'employee'`, [tenantId]
    );

    const expiredAccess = await checkModuleAccess(
      tenantId,
      "employee",
      connection
    );

    if (expiredAccess) {
      throw new Error("Expired module access test failed.");
    }

    console.log("PASS: Expired module blocks access.");

    console.log("\n--- AUDIT LOG TEST ---");

    const testAction = `SECURITY_TEST_${Date.now()}`;

    await logAudit({
      tenantId,
      userId: null,
      moduleCode: "employee",
      action: testAction,
      entityType: "SYSTEM_TEST",
      connection
    });

    const [auditRows] = await connection.query(
      `SELECT COUNT(*) AS total
       FROM audit_logs
       WHERE tenant_id = ? AND action = ?`,
      [tenantId, testAction]
    );

    if (Number(auditRows[0].total) !== 1) {
      throw new Error("Audit log insertion test failed.");
    }

    console.log("PASS: Audit log inserted successfully.");

    await connection.rollback();
    transactionStarted = false;

    console.log("\nAll security utility tests passed.");
    console.log("Test database changes rolled back.");

  } catch (error) {
    if (transactionStarted) {
      await connection.rollback();
    }

    console.error("\nTEST FAILED:", error.message);
    process.exitCode = 1;

  } finally {
    connection.release();
    await db.end();
  }
};

runTests();
