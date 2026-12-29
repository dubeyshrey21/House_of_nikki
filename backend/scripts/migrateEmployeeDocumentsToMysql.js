const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { db } = require("../config/db");

const uploadDir = path.resolve(
  __dirname, "..", "private_uploads", "employee-documents"
);

const sha256 = buffer =>
  crypto.createHash("sha256").update(buffer).digest("hex");

async function main() {
  const connection = await db.getConnection();

  try {
    const [documents] = await connection.execute(
      `SELECT id, tenant_id, file_path, file_size
       FROM employee_documents
       WHERE storage_backend = 'FILESYSTEM'
         AND file_data IS NULL
       ORDER BY id`
    );

    console.log(`Documents pending migration: ${documents.length}`);

    for (const document of documents) {
      const filename = path.basename(document.file_path || "");
      const filePath = path.resolve(uploadDir, filename);

      if (
        !filename ||
        filePath !== path.join(uploadDir, filename)
      ) {
        throw new Error(`Unsafe file path for document ${document.id}`);
      }

      const file = await fs.promises.readFile(filePath);

      if (
        document.file_size !== null &&
        Number(document.file_size) !== file.length
      ) {
        throw new Error(`File size mismatch for document ${document.id}`);
      }

      const hash = sha256(file);

      await connection.beginTransaction();

      try {
        const [result] = await connection.execute(
          `UPDATE employee_documents
           SET file_data = ?,
               file_sha256 = ?,
               storage_backend = 'MYSQL'
           WHERE id = ?
             AND tenant_id = ?
             AND storage_backend = 'FILESYSTEM'
             AND file_data IS NULL`,
          [file, hash, document.id, document.tenant_id]
        );

        if (result.affectedRows !== 1) {
          throw new Error(`Migration update failed for document ${document.id}`);
        }

        const [verification] = await connection.execute(
          `SELECT
             OCTET_LENGTH(file_data) AS stored_size,
             file_sha256,
             SHA2(file_data, 256) AS calculated_hash
           FROM employee_documents
           WHERE id = ? AND tenant_id = ?`,
          [document.id, document.tenant_id]
        );

        const stored = verification[0];

        if (
          Number(stored.stored_size) !== file.length ||
          stored.file_sha256 !== hash ||
          stored.calculated_hash !== hash
        ) {
          throw new Error(`Database integrity verification failed for document ${document.id}`);
        }

        await connection.commit();
        console.log(`PASS: Document ${document.id} — ${file.length} bytes — SHA-256 verified`);
      } catch (error) {
        await connection.rollback();
        throw error;
      }
    }

    const [summary] = await connection.execute(
      `SELECT
         COUNT(*) AS total_documents,
         SUM(storage_backend = 'MYSQL' AND file_data IS NOT NULL) AS mysql_documents,
         SUM(storage_backend = 'FILESYSTEM' OR file_data IS NULL) AS pending_documents
       FROM employee_documents`
    );

    console.log("Migration summary:", summary[0]);

    if (Number(summary[0].pending_documents) !== 0) {
      throw new Error("Some documents remain outside MySQL storage.");
    }

    console.log("PASS: All existing employee documents are stored and verified in MySQL.");
  } finally {
    connection.release();
    await db.end();
  }
}

main().catch(error => {
  console.error("DOCUMENT MIGRATION FAILED:", error.message);
  process.exitCode = 1;
});
