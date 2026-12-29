const bcrypt = require("bcryptjs");
const crypto = require("crypto");
const jwt = require("jsonwebtoken");
const { db } = require("./config/db");

const BASE_URL = process.env.TEST_BASE_URL || "http://localhost:5001/api";
const TEST_TENANT_ID = Number(process.env.TEST_TENANT_ID);
const TEST_ROLE_ID = Number(process.env.TEST_ROLE_ID);
const EXPECTED_TEST_DATABASE = "saas_master_test";

const run = async () => {

  const uniqueId = crypto.randomUUID();
  const email = `session-test-${uniqueId}@example.com`;
  const password = crypto.randomBytes(24).toString("hex");
  const fullName = "Temporary Session Test";
  let userId = null;
  let fixtureTenantId = TEST_TENANT_ID;
  let fixtureRoleId = TEST_ROLE_ID;

  const check = (condition, message) => {
    if (!condition) throw new Error(message);
    console.log(`PASS: ${message}`);
  };

  try {
    const [databaseRows] = await db.query("SELECT DATABASE() AS db_name");
    check(databaseRows[0]?.db_name === EXPECTED_TEST_DATABASE,
      "Session E2E is connected only to saas_master_test.");

    if (!Number.isSafeInteger(fixtureTenantId) || fixtureTenantId < 1 ||
        !Number.isSafeInteger(fixtureRoleId) || fixtureRoleId < 1) {
      const [fixtures] = await db.query(
        `SELECT t.id AS tenant_id, r.id AS role_id
         FROM tenants t
         INNER JOIN roles r ON r.tenant_id = t.id
         INNER JOIN tenant_modules tm ON tm.tenant_id = t.id
         WHERE t.status = 'ACTIVE'
           AND LOWER(r.role_name) NOT IN ('administrator', 'admin')
           AND tm.module_code = 'employee' AND tm.is_enabled = 1
           AND (tm.expires_at IS NULL OR tm.expires_at > UTC_TIMESTAMP())
         ORDER BY t.id, r.id LIMIT 1`
      );
      if (!fixtures.length) throw new Error("No active tenant with an enabled Employee module and non-Administrator role was found. Set TEST_TENANT_ID and TEST_ROLE_ID explicitly.");
      fixtureTenantId = Number(fixtures[0].tenant_id);
      fixtureRoleId = Number(fixtures[0].role_id);
    }
    const [fixtures] = await db.execute(
      `SELECT t.id FROM tenants t
       INNER JOIN roles r ON r.tenant_id = t.id
       INNER JOIN tenant_modules tm ON tm.tenant_id = t.id
       WHERE t.id = ? AND r.id = ? AND t.status = 'ACTIVE'
         AND LOWER(r.role_name) NOT IN ('administrator', 'admin')
         AND tm.module_code = 'employee' AND tm.is_enabled = 1
         AND (tm.expires_at IS NULL OR tm.expires_at > UTC_TIMESTAMP())
       LIMIT 1`,
      [fixtureTenantId, fixtureRoleId]
    );
    check(fixtures.length === 1, "Active tenant, non-Administrator role and Employee module fixture exists.");

    const passwordHash = await bcrypt.hash(password, 12);
    const [userResult] = await db.execute(
      `INSERT INTO users (full_name, email, password_hash, is_platform_admin)
       VALUES (?, ?, ?, FALSE)`,
      [fullName, email, passwordHash]
    );
    userId = userResult.insertId;

    await db.execute(
      `INSERT INTO memberships (tenant_id, user_id, role_id, data_scope, account_status)
       VALUES (?, ?, ?, 'SELF', 'ACTIVE')`,
      [fixtureTenantId, userId, fixtureRoleId]
    );
    console.log("Temporary test membership created.");

    const login = async () => {
      const response = await fetch(`${BASE_URL}/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password })
      });
      const data = await response.json();
      check(response.status === 200 && data.success && data.token,
        "Login creates an authenticated session.");
      return data.token;
    };

    const token = await login();
    const sessionResponse = await fetch(`${BASE_URL}/auth/sessions`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    const sessionData = await sessionResponse.json();
    check(sessionResponse.status === 200 && sessionData.success,
      "Authenticated session history endpoint works.");

    const currentSession = sessionData.sessions.find(session =>
      session.is_current === 1 || session.is_current === true);
    check(Boolean(currentSession), "Current session appears in session history.");
    check(currentSession.is_active === 1 || currentSession.is_active === true,
      "New session is marked active.");

    const logoutResponse = await fetch(`${BASE_URL}/auth/logout`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` }
    });
    const logoutData = await logoutResponse.json();
    check(logoutResponse.status === 200 && logoutData.success,
      "Logout successfully closes the session.");

    const afterLogoutResponse = await fetch(`${BASE_URL}/auth/me`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    check(afterLogoutResponse.status === 401,
      "Logged-out token is rejected by authentication middleware.");

    const expiringToken = await login();
    const decoded = jwt.decode(expiringToken);
    check(Boolean(decoded?.jti), "Second session has a JWT session identifier.");
    await db.execute(
      `UPDATE user_sessions SET expires_at = DATE_SUB(UTC_TIMESTAMP(3), INTERVAL 1 SECOND)
       WHERE session_id = ? AND tenant_id = ? AND user_id = ?`,
      [decoded.jti, fixtureTenantId, userId]
    );
    const expiredResponse = await fetch(`${BASE_URL}/auth/me`, {
      headers: { Authorization: `Bearer ${expiringToken}` }
    });
    check(expiredResponse.status === 401, "Expired session token is rejected.");

    console.log("\nAll session flow tests passed.");
  } catch (error) {
    console.error("\nSESSION TEST FAILED:", error.message);
    process.exitCode = 1;
  } finally {
    if (userId !== null) {
      try {
        await db.execute("DELETE FROM user_sessions WHERE user_id = ? AND tenant_id = ?", [userId, fixtureTenantId]);
        await db.execute("DELETE FROM memberships WHERE user_id = ? AND tenant_id = ?", [userId, fixtureTenantId]);
        await db.execute("DELETE FROM users WHERE id = ?", [userId]);
        console.log("Temporary test data cleaned up.");
      } catch (cleanupError) {
        console.error("CLEANUP FAILED:", cleanupError.message);
        process.exitCode = 1;
      }
    }
    await db.end();
  }
};

run().catch(async error => {
  console.error("SESSION TEST FAILED:", error.message);
  process.exitCode = 1;
  await db.end().catch(() => {});
});
