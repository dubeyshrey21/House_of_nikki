const fs = require("fs");
const path = require("path");
require("dotenv").config({ path: path.resolve(__dirname, "../.env") });
const mysql = require("mysql2/promise");

(async () => {
  let connection;
  try {
    if (process.env.DB_NAME !== "saas_master_test") {
      throw new Error("SAFETY STOP: test migration runner only permits saas_master_test.");
    }
    connection = await mysql.createConnection({
      host: process.env.DB_HOST,
      user: process.env.DB_USER,
      password: process.env.DB_PASSWORD,
      database: process.env.DB_NAME,
      timezone: "Z",
      allowPublicKeyRetrieval: true,
      multipleStatements: true
    });
    const [rows] = await connection.query("SELECT DATABASE() AS db_name");
    if (rows[0]?.db_name !== "saas_master_test") {
      throw new Error("SAFETY STOP: connected database is not saas_master_test.");
    }
    const initialSql = fs.readFileSync(
      path.join(__dirname, "../../database/migrations/005_create_password_reset_tokens.sql"),
      "utf8"
    );
    await connection.query(initialSql);
    const upgradeSql = fs.readFileSync(
      path.join(__dirname, "../../database/migrations/010_scope_password_reset_tokens_to_tenant.sql"),
      "utf8"
    );
    await connection.query(upgradeSql);
    const [columns] = await connection.query(
      `SELECT IS_NULLABLE FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'password_reset_tokens'
         AND COLUMN_NAME = 'tenant_id'`
    );
    const [foreignKeys] = await connection.query(
      `SELECT CONSTRAINT_NAME FROM information_schema.REFERENTIAL_CONSTRAINTS
       WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'password_reset_tokens'
         AND CONSTRAINT_NAME = 'fk_password_reset_membership'`
    );
    if (columns.length !== 1 || columns[0].IS_NULLABLE !== "NO" || foreignKeys.length !== 1) {
      throw new Error("Password reset tenant-scope schema verification failed.");
    }
    console.log("PASS: password_reset_tokens is tenant-scoped with a composite membership foreign key.");
  } catch (error) {
    console.error("Password reset schema upgrade failed:", error.message);
    process.exitCode = 1;
  } finally {
    if (connection) await connection.end();
  }
})();
