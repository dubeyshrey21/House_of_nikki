
const mysql = require("mysql2/promise");
const bcrypt = require("bcryptjs");
const readline = require("readline");
require("dotenv").config();

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout
});

const ask = (question) =>
  new Promise((resolve) => rl.question(question, resolve));

async function createAdmin() {
  let connection;

  try {
    connection = await mysql.createConnection({
      host: process.env.DB_HOST,
      user: process.env.DB_USER,
      password: process.env.DB_PASSWORD,
      database: process.env.DB_NAME
    });

    const tenantId = 1;

    const [roles] = await connection.execute(
      `SELECT id FROM roles
       WHERE tenant_id = ? AND role_name = 'Administrator'
       LIMIT 1`,
      [tenantId]
    );

    if (roles.length === 0) {
      throw new Error("Administrator role not found.");
    }

    const roleId = roles[0].id;

    const [admins] = await connection.execute(
      `SELECT u.id
       FROM memberships m
       INNER JOIN users u ON u.id = m.user_id
       INNER JOIN roles r ON r.id = m.role_id AND r.tenant_id = m.tenant_id
       WHERE r.role_name = 'Administrator'
       LIMIT 1`
    );

    if (admins.length > 0) {
      console.log("The system already has its single Administrator account. No additional Administrator can be created.");
      return;
    }

    const fullName = (await ask("Admin full name: ")).trim();
    const email = (await ask("Admin official email: "))
      .trim()
      .toLowerCase();
    const password = await ask("Admin password: ");

    if (!fullName || !email || password.length < 12) {
      console.log("Invalid details. Password must be at least 12 characters.");
      return;
    }

    const [existingUsers] = await connection.execute(
      "SELECT id FROM users WHERE email = ?",
      [email]
    );

    if (existingUsers.length > 0) {
      console.log("This email is already registered.");
      return;
    }

    const hashedPassword = await bcrypt.hash(password, 12);

    await connection.beginTransaction();

    try {
      const [userResult] = await connection.execute(
        `INSERT INTO users (full_name, email, password_hash)
         VALUES (?, ?, ?)`,
        [fullName, email, hashedPassword]
      );

      await connection.execute(
        `INSERT INTO memberships
         (tenant_id, user_id, role_id, data_scope, account_status)
         VALUES (?, ?, ?, 'ALL', 'ACTIVE')`,
        [tenantId, userResult.insertId, roleId]
      );

      await connection.commit();

      console.log("Administrator account created successfully!");
    } catch (error) {
      await connection.rollback();
      throw error;
    }
  } catch (error) {
    console.error("Admin Setup Error:", error.message);
  } finally {
    rl.close();

    if (connection) {
      await connection.end();
    }
  }
}

createAdmin();
