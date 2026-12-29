const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const { db } = require("../config/db");
const { enqueueEmail } = require("../services/notificationService");
const { encryptResetToken } = require("../utils/resetTokenCrypto");

const RESET_EXPIRY_MINUTES = 30;
const PASSWORD_MIN_LENGTH = 12;
const PASSWORD_MAX_LENGTH = 128;
const RATE_WINDOW_MS = 15 * 60 * 1000;
const RATE_LIMIT = 10;
const MAX_RATE_LIMIT_ENTRIES = 5000;

const requestLimits = new Map();

const genericResponse = {
  success: true,
  message: "If an active account exists for that email, a password reset link will be sent."
};

const isValidEmail = email =>
  typeof email === "string" &&
  email.length <= 190 &&
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

const isRateLimited = ip => {
  const now = Date.now();

  for (const [key, value] of requestLimits) {
    if (now - value.startedAt > RATE_WINDOW_MS) {
      requestLimits.delete(key);
    }
  }

  let current = requestLimits.get(ip);

  if (!current || now - current.startedAt > RATE_WINDOW_MS) {
    if (requestLimits.size >= MAX_RATE_LIMIT_ENTRIES) {
      const oldestKey = requestLimits.keys().next().value;
      if (oldestKey !== undefined) requestLimits.delete(oldestKey);
    }

    requestLimits.set(ip, { startedAt: now, count: 1 });
    return false;
  }

  current.count += 1;
  return current.count > RATE_LIMIT;
};

const requestForgotPassword = async (req, res) => {
  let connection;

  try {
    if (!req.body || typeof req.body !== "object" || Array.isArray(req.body) ||
        Object.keys(req.body).some(key => key !== "email")) {
      return res.status(200).json(genericResponse);
    }
    const email = typeof req.body?.email === "string"
      ? req.body.email.trim().toLowerCase()
      : "";

    if (!isValidEmail(email)) {
      return res.status(200).json(genericResponse);
    }

    if (isRateLimited(String(req.ip || "unknown"))) {
      return res.status(429).json({
        success: false,
        message: "Too many requests. Please try again later."
      });
    }

    connection = await db.getConnection();
    await connection.beginTransaction();

    const [users] = await connection.execute(
      `SELECT
         u.id AS user_id,
         u.full_name,
         u.email,
         m.tenant_id
       FROM users u
       INNER JOIN memberships m ON m.user_id = u.id
       INNER JOIN tenants t ON t.id = m.tenant_id
       WHERE u.email = ?
         AND m.account_status = 'ACTIVE'
         AND t.status = 'ACTIVE'
       ORDER BY m.tenant_id ASC
       LIMIT 1
       FOR UPDATE`,
      [email]
    );

    if (users.length === 0) {
      await connection.commit();
      return res.status(200).json(genericResponse);
    }

    const user = users[0];
    const rawToken = crypto.randomBytes(32).toString("hex");
    const tokenHash = crypto
      .createHash("sha256")
      .update(rawToken)
      .digest("hex");

    // Remove expired or already-used tokens.
    await connection.execute(
      `DELETE FROM password_reset_tokens
       WHERE expires_at < UTC_TIMESTAMP()
          OR used_at IS NOT NULL`
    );

    // Only the newest unused reset link remains valid for this user.
    await connection.execute(
      `UPDATE password_reset_tokens
       SET used_at = UTC_TIMESTAMP()
       WHERE user_id = ?
         AND used_at IS NULL`,
      [user.user_id]
    );

    await connection.execute(
      `INSERT INTO password_reset_tokens
        (tenant_id, user_id, token_hash, expires_at)
       VALUES (
         ?, ?, ?,
         DATE_ADD(UTC_TIMESTAMP(3), INTERVAL ? MINUTE)
       )`,
      [user.tenant_id, user.user_id, tokenHash, RESET_EXPIRY_MINUTES]
    );

    const encryptedToken = encryptResetToken(rawToken);

    await enqueueEmail({
      connection,
      tenantId: user.tenant_id,
      userId: user.user_id,
      recipientEmail: user.email,
      templateKey: "password_reset",
      payload: {
        fullName: user.full_name,
        encryptedToken,
        expiryMinutes: RESET_EXPIRY_MINUTES
      },
      idempotencyKey: `password-reset-${crypto.randomUUID()}`
    });

    await connection.commit();

    return res.status(200).json(genericResponse);
  } catch (error) {
    if (connection) {
      await connection.rollback().catch(() => {});
    }

    console.error("Password reset request failed:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to process your request right now. Please try again later."
    });
  } finally {
    if (connection) connection.release();
  }
};

const resetPassword = async (req, res) => {
  let connection;

  try {
    if (!req.body || typeof req.body !== "object" || Array.isArray(req.body) ||
        Object.keys(req.body).some(key => !["token", "password", "confirmPassword"].includes(key))) {
      return res.status(400).json({ success: false, message: "Invalid password reset request." });
    }
    const { token, password, confirmPassword } = req.body;

    if (
      typeof token !== "string" ||
      !/^[a-f0-9]{64}$/i.test(token)
    ) {
      return res.status(400).json({
        success: false,
        message: "This password reset link is invalid or has expired."
      });
    }

    if (
      typeof password !== "string" ||
      password.length < PASSWORD_MIN_LENGTH ||
      password.length > PASSWORD_MAX_LENGTH
    ) {
      return res.status(400).json({
        success: false,
        message: `Password must be between ${PASSWORD_MIN_LENGTH} and ${PASSWORD_MAX_LENGTH} characters.`
      });
    }

    if (password !== confirmPassword) {
      return res.status(400).json({
        success: false,
        message: "Passwords do not match."
      });
    }

    const tokenHash = crypto
      .createHash("sha256")
      .update(token)
      .digest("hex");

    const passwordHash = await bcrypt.hash(password, 12);

    connection = await db.getConnection();
    await connection.beginTransaction();

    const [tokens] = await connection.execute(
      `SELECT
         prt.user_id,
         m.tenant_id
       FROM password_reset_tokens prt
       INNER JOIN memberships m
         ON m.user_id = prt.user_id
        AND m.tenant_id = prt.tenant_id
       INNER JOIN tenants t ON t.id = m.tenant_id
       WHERE prt.token_hash = ?
         AND prt.used_at IS NULL
         AND prt.expires_at > UTC_TIMESTAMP()
         AND m.account_status = 'ACTIVE'
         AND t.status = 'ACTIVE'
       LIMIT 1
       FOR UPDATE`,
      [tokenHash]
    );

    if (tokens.length === 0) {
      await connection.rollback();

      return res.status(400).json({
        success: false,
        message: "This password reset link is invalid or has expired."
      });
    }

    const resetRecord = tokens[0];

    await connection.execute(
      `UPDATE users
       SET password_hash = ?
       WHERE id = ?`,
      [passwordHash, resetRecord.user_id]
    );

    // Invalidate every outstanding reset token for this user.
    await connection.execute(
      `UPDATE password_reset_tokens
       SET used_at = UTC_TIMESTAMP()
       WHERE user_id = ?
         AND used_at IS NULL`,
      [resetRecord.user_id]
    );

    // Revoke every active session immediately.
    await connection.execute(
      `UPDATE user_sessions
       SET logout_at = UTC_TIMESTAMP(3),
           revoked_at = UTC_TIMESTAMP(3),
           logout_reason = 'SECURITY_REVOKED'
       WHERE user_id = ?
         AND logout_at IS NULL
         AND revoked_at IS NULL`,
      [resetRecord.user_id]
    );

    await connection.commit();

    return res.status(200).json({
      success: true,
      message: "Your password has been reset successfully. Please sign in with your new password."
    });
  } catch (error) {
    if (connection) {
      await connection.rollback().catch(() => {});
    }

    console.error("Password reset failed:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to reset your password right now. Please try again."
    });
  } finally {
    if (connection) connection.release();
  }
};

module.exports = {
  requestForgotPassword,
  resetPassword
};
