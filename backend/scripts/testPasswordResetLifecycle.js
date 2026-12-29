const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const { db } = require("../config/db");
const { requestForgotPassword, resetPassword } = require("../controllers/passwordResetController");
const { decryptResetToken } = require("../utils/resetTokenCrypto");
const { processJob } = require("../workers/emailWorker");

const tenantId = Number(process.env.TEST_TENANT_ID);
const roleId = Number(process.env.TEST_ROLE_ID);
const EXPECTED_DATABASE = "saas_master_test";

const makeResponse = () => ({
  statusCode: 200,
  body: null,
  status(code) { this.statusCode = code; return this; },
  json(body) { this.body = body; return this; }
});

(async () => {
  let userId = null;
  let fixtureTenantId = tenantId;
  let fixtureRoleId = roleId;
  const sessionId = crypto.randomUUID();
  const email = `password-reset-test-${crypto.randomUUID()}@example.com`;
  const originalPassword = crypto.randomBytes(24).toString("hex");
  const newPassword = `New-${crypto.randomBytes(20).toString("hex")}`;

  const check = (condition, message) => {
    if (!condition) throw new Error(message);
    console.log(`PASS: ${message}`);
  };

  try {
    if (typeof process.env.JWT_SECRET !== "string" || process.env.JWT_SECRET.length < 32) {
      throw new Error("JWT_SECRET must be configured for password-reset lifecycle tests.");
    }
    process.env.FRONTEND_URL = "https://qa.houseofnikki.invalid";
    process.env.PUBLIC_APP_URL = "https://qa.houseofnikki.invalid";

    const [databaseRows] = await db.query("SELECT DATABASE() AS db_name");
    check(databaseRows[0]?.db_name === EXPECTED_DATABASE,
      "Password reset lifecycle is connected only to saas_master_test.");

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
      `SELECT t.id FROM tenants t INNER JOIN roles r ON r.tenant_id = t.id
       WHERE t.id = ? AND r.id = ? AND t.status = 'ACTIVE'
         AND LOWER(r.role_name) NOT IN ('administrator', 'admin') LIMIT 1`,
      [fixtureTenantId, fixtureRoleId]
    );
    check(fixtures.length === 1, "Active tenant and non-Administrator role fixture exists.");

    const [userResult] = await db.execute(
      `INSERT INTO users (full_name, email, password_hash, is_platform_admin)
       VALUES (?, ?, ?, FALSE)`,
      ["Temporary Password Reset Test", email, await bcrypt.hash(originalPassword, 12)]
    );
    userId = userResult.insertId;
    await db.execute(
      `INSERT INTO memberships (tenant_id, user_id, role_id, data_scope, account_status)
       VALUES (?, ?, ?, 'SELF', 'ACTIVE')`,
      [fixtureTenantId, userId, fixtureRoleId]
    );
    await db.execute(
      `INSERT INTO user_sessions
       (session_id, tenant_id, user_id, login_at, last_activity_at, expires_at, created_at)
       VALUES (?, ?, ?, UTC_TIMESTAMP(3), UTC_TIMESTAMP(3),
               DATE_ADD(UTC_TIMESTAMP(3), INTERVAL 1 DAY), UTC_TIMESTAMP(3))`,
      [sessionId, fixtureTenantId, userId]
    );

    const forgotResponse = makeResponse();
    await requestForgotPassword({ body: { email }, ip: `password-reset-test-${userId}` }, forgotResponse);
    check(forgotResponse.statusCode === 200 && forgotResponse.body?.success,
      "Forgot-password request returns the non-enumerating success response.");

    const [outboxRows] = await db.execute(
      `SELECT id, recipient_email, template_key, payload, status
       FROM email_outbox WHERE tenant_id = ? AND user_id = ? AND template_key = 'password_reset'
       ORDER BY id DESC LIMIT 1`,
      [fixtureTenantId, userId]
    );
    check(outboxRows.length === 1, "Password reset email is queued in the transactional outbox.");
    const job = outboxRows[0];
    const payload = typeof job.payload === "string" ? JSON.parse(job.payload) : job.payload;
    check(Boolean(payload.encryptedToken), "Reset token is encrypted inside the email outbox payload.");
    const rawToken = decryptResetToken(payload.encryptedToken);
    check(/^[a-f0-9]{64}$/i.test(rawToken), "Queued reset token decrypts to the expected token format.");

    const fakeMailer = {
      async sendMail(message) {
        check(message.to === email && message.subject.includes("Reset your House of Nikki EMS password"),
          "Password reset email template targets the test account.");
        check(message.text.includes("/reset-password?token="),
          "Password reset email contains the reset link.");
        return { accepted: [email], rejected: [] };
      }
    };
    await db.execute(
      "UPDATE email_outbox SET status = 'PROCESSING', attempts = 1, locked_at = UTC_TIMESTAMP(3) WHERE id = ?",
      [job.id]
    );
    await processJob({ ...job, payload, attempts: 0, max_attempts: 5 }, fakeMailer);
    const [sentRows] = await db.execute("SELECT status, sent_at FROM email_outbox WHERE id = ?", [job.id]);
    check(sentRows[0]?.status === "SENT" && Boolean(sentRows[0]?.sent_at),
      "Email worker marks the accepted reset email as sent.");

    const resetResponse = makeResponse();
    await resetPassword({ body: { token: rawToken, password: newPassword, confirmPassword: newPassword } }, resetResponse);
    check(resetResponse.statusCode === 200 && resetResponse.body?.success,
      "Password reset accepts the valid one-time token.");

    const [userRows] = await db.execute("SELECT password_hash FROM users WHERE id = ?", [userId]);
    check(await bcrypt.compare(newPassword, userRows[0].password_hash),
      "Password hash is updated to the new password.");
    const [tokenRows] = await db.execute(
      "SELECT used_at FROM password_reset_tokens WHERE tenant_id = ? AND user_id = ? ORDER BY id DESC LIMIT 1",
      [fixtureTenantId, userId]
    );
    check(Boolean(tokenRows[0]?.used_at), "Used reset token is invalidated.");
    const [sessionRows] = await db.execute(
      "SELECT revoked_at, logout_reason FROM user_sessions WHERE session_id = ? AND tenant_id = ? AND user_id = ?",
      [sessionId, fixtureTenantId, userId]
    );
    check(Boolean(sessionRows[0]?.revoked_at) && sessionRows[0]?.logout_reason === "SECURITY_REVOKED",
      "All active sessions are revoked after password reset.");

    const replayResponse = makeResponse();
    await resetPassword({ body: { token: rawToken, password: newPassword, confirmPassword: newPassword } }, replayResponse);
    check(replayResponse.statusCode === 400,
      "A reset token cannot be reused.");

    console.log("Password reset DB/email-outbox lifecycle: all assertions passed (SMTP adapter simulated; no external email sent).");
  } catch (error) {
    console.error("PASSWORD RESET LIFECYCLE FAILED:", error.message);
    process.exitCode = 1;
  } finally {
    if (userId !== null) {
      try {
        await db.execute("DELETE FROM email_outbox WHERE tenant_id = ? AND user_id = ?", [fixtureTenantId, userId]);
        await db.execute("DELETE FROM password_reset_tokens WHERE tenant_id = ? AND user_id = ?", [fixtureTenantId, userId]);
        await db.execute("DELETE FROM user_sessions WHERE tenant_id = ? AND user_id = ?", [fixtureTenantId, userId]);
        await db.execute("DELETE FROM memberships WHERE tenant_id = ? AND user_id = ?", [fixtureTenantId, userId]);
        await db.execute("DELETE FROM users WHERE id = ?", [userId]);
        console.log("Temporary password-reset records cleaned up.");
      } catch (cleanupError) {
        console.error("PASSWORD RESET CLEANUP FAILED:", cleanupError.message);
        process.exitCode = 1;
      }
    }
    await db.end();
  }
})();
