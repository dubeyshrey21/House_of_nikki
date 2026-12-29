const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { db } = require("../config/db");
const { logAudit } = require("../utils/auditLogger");

const uploadDir = path.resolve(__dirname, "..", "private_uploads", "employee-documents");

const validId = value =>
  /^\d+$/.test(String(value || "")) &&
  Number.isSafeInteger(Number(value)) && Number(value) > 0;

const permission = async (tenantId, roleId, code) => {
  const [rows] = await db.execute(
    `SELECT 1
     FROM role_permissions rp
     INNER JOIN roles r
       ON r.id = rp.role_id AND r.tenant_id = ?
     INNER JOIN permissions p ON p.code = rp.permission_code
     WHERE r.id = ? AND p.code = ?
     LIMIT 1`,
    [tenantId, roleId, code]
  );
  return rows.length > 0;
};

const audit = async (req, action, id, oldValues = null, newValues = null, connection = db) => {
  await logAudit({
    tenantId: req.user.tenant_id,
    userId: req.user.user_id,
    moduleCode: "employee",
    action,
    entityType: "employee_document",
    entityId: id,
    oldValues,
    newValues,
    ipAddress: req.ip,
    connection
  });
};

const cleanup = async file => {
  if (file?.path) await fs.promises.unlink(file.path).catch(() => {});
};

const canAccessEmployee = async (req, employeeId) => {
  const conditions = ["id = ?", "tenant_id = ?"];
  const values = [employeeId, req.user.tenant_id];

  if (req.user.data_scope === "SELF") {
    conditions.push("user_id = ?");
    values.push(req.user.user_id);
  }

  const [rows] = await db.execute(
    `SELECT id FROM employees WHERE ${conditions.join(" AND ")} LIMIT 1`,
    values
  );
  return rows.length > 0;
};

const safeStoredPath = stored => {
  const resolved = path.resolve(uploadDir, path.basename(stored || ""));
  return resolved.startsWith(uploadDir + path.sep) ? resolved : null;
};

const validSignature = (buffer, originalName) => {
  const ext = path.extname(originalName || "").toLowerCase();
  return (
    (ext === ".pdf" && buffer.subarray(0, 5).toString() === "%PDF-") ||
    ((ext === ".jpg" || ext === ".jpeg") &&
      buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) ||
    (ext === ".png" &&
      buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) ||
    (ext === ".docx" && buffer[0] === 0x50 && buffer[1] === 0x4b)
  );
};

const getDocuments = async (req, res) => {
  try {
    if (!(await permission(req.user.tenant_id, req.user.role_id, "employee.view"))) {
      return res.status(403).json({ success: false, message: "You do not have permission to view employee documents." });
    }
    if (!["ALL", "SELF"].includes(req.user.data_scope)) {
      return res.status(403).json({ success: false, message: "Your data scope is not supported for document access. Contact your administrator." });
    }

    const conditions = ["d.tenant_id = ?"];
    const values = [req.user.tenant_id];

    if (req.user.data_scope === "SELF") {
      conditions.push("e.user_id = ?");
      values.push(req.user.user_id);
    }
    if (req.query.employee_id) {
      if (!validId(req.query.employee_id)) {
        return res.status(400).json({ success: false, message: "Invalid employee selection." });
      }
      conditions.push("d.employee_id = ?");
      values.push(Number(req.query.employee_id));
    }
    if (req.query.status) {
      const status = String(req.query.status).toUpperCase();
      if (!["PENDING", "VERIFIED", "REJECTED"].includes(status)) {
        return res.status(400).json({ success: false, message: "Invalid verification status." });
      }
      conditions.push("d.verification_status = ?");
      values.push(status);
    }
    const search = String(req.query.search || "").trim();
    if (search) {
      conditions.push("(d.document_name LIKE ? OR d.document_type LIKE ? OR e.full_name LIKE ? OR e.employee_code LIKE ?)");
      const term = `%${search}%`;
      values.push(term, term, term, term);
    }

    const [documents] = await db.execute(
      `SELECT d.id, d.employee_id, d.document_type, d.document_name,
       d.file_type, d.file_size, d.verification_status, d.uploaded_at,
       d.updated_at, e.full_name AS employee_name, e.employee_code,
       u.full_name AS uploaded_by_name, v.full_name AS verified_by_name
       FROM employee_documents d
       INNER JOIN employees e ON e.id = d.employee_id AND e.tenant_id = d.tenant_id
       LEFT JOIN users u ON u.id = d.uploaded_by
       LEFT JOIN users v ON v.id = d.verified_by
       WHERE ${conditions.join(" AND ")}
       ORDER BY d.uploaded_at DESC`,
      values
    );
    return res.json({ success: true, documents });
  } catch (error) {
    console.error("Get documents error:", error);
    return res.status(500).json({ success: false, message: "Unable to load employee documents." });
  }
};

const uploadDocument = async (req, res) => {
  try {
    if (!(await permission(req.user.tenant_id, req.user.role_id, "employee.manage")) || req.user.data_scope !== "ALL") {
      return res.status(403).json({ success: false, message: "You do not have permission to upload employee documents." });
    }

    const employeeId = req.body.employee_id;
    const documentType = String(req.body.document_type || "").trim();
    const documentName = String(req.body.document_name || "").trim();

    if (!validId(employeeId) || !documentType || documentType.length > 100 ||
        !documentName || documentName.length > 255 || !req.file) {
      return res.status(400).json({ success: false, message: "Select an employee, document type, document name and file." });
    }
    if (!(await canAccessEmployee(req, Number(employeeId)))) {
      return res.status(404).json({ success: false, message: "Employee not found in your organisation." });
    }

    const buffer = await fs.promises.readFile(req.file.path);
    if (!validSignature(buffer, req.file.originalname)) {
      return res.status(400).json({ success: false, message: "The file content does not match its file type." });
    }

    const hash = crypto.createHash("sha256").update(buffer).digest("hex");
    const connection = await db.getConnection();
    let documentId;
    try {
      await connection.beginTransaction();
      const [result] = await connection.execute(
        `INSERT INTO employee_documents
         (tenant_id, employee_id, document_type, document_name, file_path,
          storage_backend, file_data, file_sha256, file_type, file_size, uploaded_by)
         VALUES (?, ?, ?, ?, ?, 'MYSQL', ?, ?, ?, ?, ?)`,
        [
          req.user.tenant_id, Number(employeeId), documentType, documentName,
          `MYSQL:${crypto.randomUUID()}`, buffer, hash, req.file.mimetype,
          buffer.length, req.user.user_id
        ]
      );
      documentId = result.insertId;
      await audit(req, "EMPLOYEE_DOCUMENT_UPLOADED", documentId, null, {
        employee_id: Number(employeeId),
        document_type: documentType,
        document_name: documentName,
        file_size: buffer.length,
        storage_backend: "MYSQL",
        file_sha256: hash
      }, connection);
      await connection.commit();
    } catch (error) {
      await connection.rollback().catch(() => {});
      throw error;
    } finally {
      connection.release();
    }

    return res.status(201).json({
      success: true, message: "Document uploaded successfully.", id: documentId
    });
  } catch (error) {
    console.error("Upload document error:", error);
    return res.status(500).json({ success: false, message: "Unable to upload the document." });
  } finally {
    await cleanup(req.file);
  }
};

const downloadDocument = async (req, res) => {
  try {
    if (!validId(req.params.id)) {
      return res.status(400).json({ success: false, message: "Invalid document ID." });
    }
    if (!(await permission(req.user.tenant_id, req.user.role_id, "employee.view"))) {
      return res.status(403).json({ success: false, message: "You do not have permission to view documents." });
    }
    if (!["ALL", "SELF"].includes(req.user.data_scope)) {
      return res.status(403).json({ success: false, message: "Your data scope is not supported for document access." });
    }

    const [rows] = await db.execute(
      `SELECT d.*, e.user_id AS employee_user_id
       FROM employee_documents d
       INNER JOIN employees e ON e.id = d.employee_id AND e.tenant_id = d.tenant_id
       WHERE d.id = ? AND d.tenant_id = ? LIMIT 1`,
      [Number(req.params.id), req.user.tenant_id]
    );

    if (!rows.length ||
        (req.user.data_scope === "SELF" &&
         Number(rows[0].employee_user_id) !== Number(req.user.user_id))) {
      return res.status(404).json({ success: false, message: "Document not found." });
    }

    const document = rows[0];
    let buffer;

    if (document.storage_backend === "MYSQL") {
      if (!document.file_data) {
        return res.status(404).json({ success: false, message: "The stored file is unavailable." });
      }
      buffer = Buffer.from(document.file_data);
      if (document.file_sha256) {
        const hash = crypto.createHash("sha256").update(buffer).digest("hex");
        if (hash !== document.file_sha256) {
          console.error("Document integrity check failed:", document.id);
          return res.status(500).json({ success: false, message: "Document integrity verification failed." });
        }
      }
    } else {
      const filePath = safeStoredPath(document.file_path);
      if (!filePath || !fs.existsSync(filePath)) {
        return res.status(404).json({ success: false, message: "The stored file is unavailable." });
      }
      buffer = await fs.promises.readFile(filePath);
    }

    const types = {
      "application/pdf": [".pdf", "application/pdf"],
      "image/jpeg": [".jpg", "image/jpeg"],
      "image/png": [".png", "image/png"],
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document": [
        ".docx",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
      ]
    };
    const type = types[document.file_type] || ["", "application/octet-stream"];

    res.setHeader("Content-Type", type[1]);
    res.setHeader("Content-Length", buffer.length);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "private, no-store, max-age=0");
    res.setHeader("Pragma", "no-cache");
    res.setHeader("Content-Disposition", `attachment; filename="employee-document-${document.id}${type[0]}"`);
    return res.send(buffer);
  } catch (error) {
    console.error("Download document error:", error);
    return res.status(500).json({ success: false, message: "Unable to download the document." });
  }
};

const updateDocument = async (req, res) => {
  try {
    if (!validId(req.params.id)) {
      return res.status(400).json({ success: false, message: "Invalid document ID." });
    }
    if (!(await permission(req.user.tenant_id, req.user.role_id, "employee.manage")) || req.user.data_scope !== "ALL") {
      return res.status(403).json({ success: false, message: "You do not have permission to edit documents." });
    }

    const employeeId = req.body.employee_id;
    const documentType = String(req.body.document_type || "").trim();
    const documentName = String(req.body.document_name || "").trim();

    if (!validId(employeeId) || !documentType || documentType.length > 100 ||
        !documentName || documentName.length > 255) {
      return res.status(400).json({ success: false, message: "Select an employee, document category and document name." });
    }
    if (!(await canAccessEmployee(req, Number(employeeId)))) {
      return res.status(404).json({ success: false, message: "Employee not found." });
    }

    const [rows] = await db.execute(
      "SELECT * FROM employee_documents WHERE id = ? AND tenant_id = ? LIMIT 1",
      [Number(req.params.id), req.user.tenant_id]
    );
    if (!rows.length) {
      return res.status(404).json({ success: false, message: "Document not found." });
    }

    const old = rows[0];
    let buffer = null;
    let hash = null;
    let fileType = old.file_type;
    let fileSize = old.file_size;
    let filePath = old.file_path;

    if (req.file) {
      buffer = await fs.promises.readFile(req.file.path);
      if (!validSignature(buffer, req.file.originalname)) {
        return res.status(400).json({ success: false, message: "The file content does not match its file type." });
      }
      hash = crypto.createHash("sha256").update(buffer).digest("hex");
      fileType = req.file.mimetype;
      fileSize = buffer.length;
      filePath = `MYSQL:${crypto.randomUUID()}`;
    }

    const connection = await db.getConnection();
    try {
      await connection.beginTransaction();
      if (buffer) {
        await connection.execute(
          `UPDATE employee_documents SET employee_id = ?, document_type = ?,
           document_name = ?, file_path = ?, storage_backend = 'MYSQL',
           file_data = ?, file_sha256 = ?, file_type = ?, file_size = ?,
           verification_status = 'PENDING', verified_by = NULL
           WHERE id = ? AND tenant_id = ?`,
          [
            Number(employeeId), documentType, documentName, filePath,
            buffer, hash, fileType, fileSize,
            Number(req.params.id), req.user.tenant_id
          ]
        );
      } else {
        await connection.execute(
          `UPDATE employee_documents SET employee_id = ?, document_type = ?, document_name = ?
           WHERE id = ? AND tenant_id = ?`,
          [Number(employeeId), documentType, documentName, Number(req.params.id), req.user.tenant_id]
        );
      }
      await audit(req, "EMPLOYEE_DOCUMENT_UPDATED", Number(req.params.id), {
        employee_id: old.employee_id,
        document_type: old.document_type,
        document_name: old.document_name
      }, {
        employee_id: Number(employeeId),
        document_type: documentType,
        document_name: documentName,
        file_replaced: Boolean(buffer)
      }, connection);
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }

    return res.json({
      success: true,
      message: buffer
        ? "Document and file updated. Replacement is pending verification."
        : "Document details updated successfully."
    });
  } catch (error) {
    console.error("Update document error:", error);
    return res.status(500).json({ success: false, message: "Unable to update the document." });
  } finally {
    await cleanup(req.file);
  }
};

const updateVerification = async (req, res) => {
  try {
    if (!validId(req.params.id)) {
      return res.status(400).json({ success: false, message: "Invalid document ID." });
    }
    if (!(await permission(req.user.tenant_id, req.user.role_id, "employee.documents.verify")) || req.user.data_scope !== "ALL") {
      return res.status(403).json({ success: false, message: "You do not have permission to verify documents." });
    }

    const status = String(req.body.status || "").toUpperCase();
    if (!["PENDING", "VERIFIED", "REJECTED"].includes(status)) {
      return res.status(400).json({ success: false, message: "Choose a valid verification status." });
    }

    const connection = await db.getConnection();
    try {
      await connection.beginTransaction();
      const [rows] = await connection.execute(
        `SELECT id, verification_status
         FROM employee_documents
         WHERE id = ? AND tenant_id = ?
         LIMIT 1 FOR UPDATE`,
        [Number(req.params.id), req.user.tenant_id]
      );
      if (!rows.length) {
        await connection.rollback();
        return res.status(404).json({ success: false, message: "Document not found." });
      }

      await connection.execute(
        `UPDATE employee_documents SET verification_status = ?, verified_by = ?
         WHERE id = ? AND tenant_id = ?`,
        [status, status === "PENDING" ? null : req.user.user_id, Number(req.params.id), req.user.tenant_id]
      );

      await audit(req, "EMPLOYEE_DOCUMENT_VERIFICATION_UPDATED", Number(req.params.id),
        { verification_status: rows[0].verification_status },
        { verification_status: status },
        connection
      );
      await connection.commit();
    } catch (error) {
      await connection.rollback().catch(() => {});
      throw error;
    } finally {
      connection.release();
    }
    return res.json({ success: true, message: "Document verification status updated." });
  } catch (error) {
    console.error("Verify document error:", error);
    return res.status(500).json({ success: false, message: "Unable to update document verification." });
  }
};

const deleteDocument = async (req, res) => {
  try {
    if (!validId(req.params.id)) {
      return res.status(400).json({ success: false, message: "Invalid document ID." });
    }
    if (!(await permission(req.user.tenant_id, req.user.role_id, "employee.manage")) || req.user.data_scope !== "ALL") {
      return res.status(403).json({ success: false, message: "You do not have permission to delete documents." });
    }

    const connection = await db.getConnection();
    let deletedDocument;
    try {
      await connection.beginTransaction();
      const [rows] = await connection.execute(
        `SELECT id, file_path, storage_backend, document_name
         FROM employee_documents
         WHERE id = ? AND tenant_id = ?
         LIMIT 1 FOR UPDATE`,
        [Number(req.params.id), req.user.tenant_id]
      );
      if (!rows.length) {
        await connection.rollback();
        return res.status(404).json({ success: false, message: "Document not found." });
      }
      deletedDocument = rows[0];

      await connection.execute(
        "DELETE FROM employee_documents WHERE id = ? AND tenant_id = ?",
        [Number(req.params.id), req.user.tenant_id]
      );

      await audit(req, "EMPLOYEE_DOCUMENT_DELETED", Number(req.params.id),
        { document_name: deletedDocument.document_name }, null, connection
      );
      await connection.commit();
    } catch (error) {
      await connection.rollback().catch(() => {});
      throw error;
    } finally {
      connection.release();
    }

    // Filesystem cleanup is deliberately after commit; MYSQL blobs are removed transactionally.
    if (deletedDocument.storage_backend !== "MYSQL") {
      const filePath = safeStoredPath(deletedDocument.file_path);
      if (filePath) await fs.promises.unlink(filePath).catch(() => {});
    }

    return res.json({ success: true, message: "Document deleted successfully." });
  } catch (error) {
    console.error("Delete document error:", error);
    return res.status(500).json({ success: false, message: "Unable to delete the document." });
  }
};

module.exports = {
  getDocuments,
  uploadDocument,
  downloadDocument,
  updateDocument,
  updateVerification,
  deleteDocument
};
