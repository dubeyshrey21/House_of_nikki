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

    const databaseName = databaseRows[0]?.database_name;

    if (databaseName !== "saas_master") {
      throw new Error(
        `Unexpected database "${databaseName}". Expected saas_master.`
      );
    }

    const migrationPath = path.join(
      __dirname,
      "../../database/migrations/004_create_notification_infrastructure.sql"
    );

    const sql = fs.readFileSync(migrationPath, "utf8");

    await connection.query(sql);

    const [tables] = await connection.query(`
      SELECT TABLE_NAME
      FROM information_schema.TABLES
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME IN (
          'email_outbox',
          'sse_connection_tickets'
        )
      ORDER BY TABLE_NAME
    `);

    if (tables.length !== 2) {
      throw new Error("Migration verification failed.");
    }

    console.log("Notification infrastructure migration completed.");
    console.table(tables);
  } catch (error) {
    console.error("Migration failed:", error.message);
    process.exitCode = 1;
  } finally {
    if (connection) await connection.end();
  }
})();
