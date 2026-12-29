
const mysql = require("mysql2/promise");
require("dotenv").config({ path: require("path").resolve(__dirname, "../.env") });

const isProduction = process.env.NODE_ENV === "production";
const ssl = isProduction
  ? {
      rejectUnauthorized: true,
      ...(process.env.DB_SSL_CA
        ? { ca: process.env.DB_SSL_CA.replace(/\\n/g, "\n") }
        : {})
    }
  : undefined;

const db = mysql.createPool({
  host: process.env.DB_HOST,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,

  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,

  // Public-key retrieval is retained only for local development.
  // Production connections must use TLS with certificate verification.
  allowPublicKeyRetrieval: !isProduction,
  ...(ssl ? { ssl } : {})
});

async function connectDB() {
  try {
    const connection = await db.getConnection();

    const [rows] = await connection.query("SELECT DATABASE() AS db_name");
console.log("MySQL Connected Database:", rows[0].db_name);

    connection.release();
  } catch (error) {
    console.error("MySQL Connection Failed:", error.message);
    process.exit(1);
  }
}

module.exports = { db, connectDB };
