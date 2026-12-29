
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const crypto = require("crypto");
const { db } = require("../config/db");
const { checkModuleAccess } = require("../utils/moduleAccess");

const getDeviceDetails = (userAgent = "") => {
  const ua = String(userAgent);

  let browserName = "Unknown";
  let operatingSystem = "Unknown";
  let deviceName = "Desktop";

  if (/Edg\//i.test(ua)) browserName = "Microsoft Edge";
  else if (/Chrome\//i.test(ua)) browserName = "Google Chrome";
  else if (/Firefox\//i.test(ua)) browserName = "Mozilla Firefox";
  else if (/Safari\//i.test(ua)) browserName = "Safari";

  if (/Windows/i.test(ua)) operatingSystem = "Windows";
  else if (/Mac OS X|Macintosh/i.test(ua)) operatingSystem = "macOS";
  else if (/Android/i.test(ua)) operatingSystem = "Android";
  else if (/iPhone|iPad|iOS/i.test(ua)) operatingSystem = "iOS";
  else if (/Linux/i.test(ua)) operatingSystem = "Linux";

  if (/Mobile|Android|iPhone/i.test(ua)) {
    deviceName = "Mobile";
  } else if (/iPad|Tablet/i.test(ua)) {
    deviceName = "Tablet";
  }

  return { browserName, operatingSystem, deviceName };
};

const loginUser = async (req, res) => {
  let connection;

  try {
    const { email, password } = req.body || {};

    if (
      typeof email !== "string" ||
      typeof password !== "string" ||
      !email.trim() ||
      !password
    ) {
      return res.status(400).json({
        success: false,
        message: "Email and password are required."
      });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    if (
      normalizedEmail.length > 190 ||
      !emailRegex.test(normalizedEmail)
    ) {
      return res.status(400).json({
        success: false,
        message: "Please enter a valid email address."
      });
    }

    if (
      typeof process.env.JWT_SECRET !== "string" ||
      process.env.JWT_SECRET.length < 32
    ) {
      console.error("JWT_SECRET is missing or too short.");

      return res.status(500).json({
        success: false,
        message: "Server authentication configuration error."
      });
    }

    const [users] = await db.execute(
      `SELECT
          u.id AS user_id,
          u.full_name,
          u.email,
          u.password_hash,
          u.is_platform_admin,
          m.tenant_id,
          m.role_id,
          m.data_scope,
          m.account_status,
          r.role_name,
          t.status AS tenant_status
       FROM users u
       INNER JOIN memberships m
          ON m.user_id = u.id
       INNER JOIN roles r
          ON r.id = m.role_id
          AND r.tenant_id = m.tenant_id
       INNER JOIN tenants t
          ON t.id = m.tenant_id
       WHERE u.email = ?
       LIMIT 2`,
      [normalizedEmail]
    );

    if (users.length === 0) {
      return res.status(401).json({
        success: false,
        message: "Invalid email or password."
      });
    }

    if (users.length > 1) {
      return res.status(409).json({
        success: false,
        message: "Multiple organization memberships found. Please contact administrator."
      });
    }

    const user = users[0];

    const isPasswordValid = await bcrypt.compare(
      password,
      user.password_hash
    );

    if (!isPasswordValid) {
      return res.status(401).json({
        success: false,
        message: "Invalid email or password."
      });
    }

    if (user.account_status === "PENDING") {
      return res.status(403).json({
        success: false,
        message: "Your registration is awaiting admin approval."
      });
    }

    if (user.account_status !== "ACTIVE") {
      return res.status(403).json({
        success: false,
        message: "Your account is not active."
      });
    }

    if (user.tenant_status !== "ACTIVE") {
      return res.status(403).json({
        success: false,
        message: "Organization account is not active."
      });
    }

    const moduleEnabled = await checkModuleAccess(
      user.tenant_id,
      "employee"
    );

    if (!moduleEnabled) {
      return res.status(403).json({
        success: false,
        message: "Employee Management is not enabled or has expired."
      });
    }

    const sessionId = crypto.randomUUID();
    const userAgent = String(req.get("user-agent") || "").slice(0, 2000);
    const { browserName, operatingSystem, deviceName } =
      getDeviceDetails(userAgent);

    const ipAddress = req.ip || null;

    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 23)
      .replace("T", " ");

    const token = jwt.sign(
      {
        user_id: user.user_id,
        tenant_id: user.tenant_id,
        role_id: user.role_id,
        role_name: user.role_name,
        data_scope: user.data_scope,
        is_platform_admin: Boolean(user.is_platform_admin)
      },
      process.env.JWT_SECRET,
      {
        algorithm: "HS256",
        expiresIn: "1d",
        jwtid: sessionId
      }
    );

    connection = await db.getConnection();
    await connection.beginTransaction();

    await connection.execute(
      `INSERT INTO user_sessions (
          session_id,
          tenant_id,
          user_id,
          ip_address,
          user_agent,
          device_name,
          browser_name,
          operating_system,
          login_at,
          last_activity_at,
          expires_at,
          login_location_permission,
          created_at
       ) VALUES (
          ?, ?, ?, ?, ?, ?, ?, ?,
          UTC_TIMESTAMP(3),
          UTC_TIMESTAMP(3),
          ?,
          'NOT_ASKED',
          UTC_TIMESTAMP(3)
       )`,
      [
        sessionId,
        user.tenant_id,
        user.user_id,
        ipAddress,
        userAgent,
        deviceName,
        browserName,
        operatingSystem,
        expiresAt
      ]
    );

    await connection.execute(
      "UPDATE users SET last_login_at = UTC_TIMESTAMP() WHERE id = ?",
      [user.user_id]
    );

    await connection.commit();

    return res.status(200).json({
      success: true,
      message: "Login successful!",
      token,
      user: {
        id: user.user_id,
        full_name: user.full_name,
        email: user.email,
        tenant_id: user.tenant_id,
        role_id: user.role_id,
        role: user.role_name,
        data_scope: user.data_scope
      }
    });

  } catch (error) {
    if (connection) {
      try {
        await connection.rollback();
      } catch (rollbackError) {
        console.error("Login rollback error:", rollbackError);
      }
    }

    console.error("Login Error:", error);

    return res.status(500).json({
      success: false,
      message: "Something went wrong during login."
    });

  } finally {
    if (connection) {
      connection.release();
    }
  }
};

module.exports = { loginUser };
