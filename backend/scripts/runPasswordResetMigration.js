const fs = require("fs");
const path = require("path");
require("dotenv").config();

const mysql = require("mysql2/promise");

(async () => {
  let connection;

  try {
    connection = await mysql.createConnection({
      host: process.env.DB_HOST,
      user: process.env.DB_USER,
      password: process.env.DB_PASSWORD,
      database: process.env.DB_NAME,
      timezone: "Z",
      allowPublicKeyRetrieval: true,
      multipleStatements: true
    });

    const [databaseRows] = await connection.query(
      "SELECT DATABASE() AS database_name"
    );

    if (databaseRows[0]?.database_name !== "saas_master") {
      throw new Error("Unexpected database. Expected saas_master.");
    }

    const initialMigrationPath = path.join(
      __dirname,
      "../../database/migrations/005_create_password_reset_tokens.sql"
    );
    const tenantScopeMigrationPath = path.join(
      __dirname,
      "../../database/migrations/010_scope_password_reset_tokens_to_tenant.sql"
    );

    await connection.query(fs.readFileSync(initialMigrationPath, "utf8"));
    await connection.query(fs.readFileSync(tenantScopeMigrationPath, "utf8"));

    const [columns] = await connection.query(`
      SELECT IS_NULLABLE
      FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME = 'password_reset_tokens'
        AND COLUMN_NAME = 'tenant_id'
    `);
    const [foreignKeys] = await connection.query(`
      SELECT CONSTRAINT_NAME
      FROM information_schema.REFERENTIAL_CONSTRAINTS
      WHERE CONSTRAINT_SCHEMA = DATABASE()
        AND TABLE_NAME = 'password_reset_tokens'
        AND CONSTRAINT_NAME = 'fk_password_reset_membership'
    `);

    if (columns.length !== 1 || columns[0].IS_NULLABLE !== "NO" || foreignKeys.length !== 1) {
      throw new Error("Password reset tenant-scope migration verification failed.");
    }

    console.log("Password reset tenant-scope migration completed and verified.");
  } catch (error) {
    console.error("Password reset migration failed:", error.message);
    process.exitCode = 1;
  } finally {
    if (connection) await connection.end();
  }
})();
