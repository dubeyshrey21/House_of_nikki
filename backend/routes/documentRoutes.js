const express = require("express");
const router = express.Router();

const { verifyToken } = require("../middleware/authMiddleware");
const { db } = require("../config/db");
const { checkModuleAccess } = require("../utils/moduleAccess");
const { rateLimiter } = require("../middleware/rateLimiter");

const documentUploadLimiter = rateLimiter({
  windowMs: 60 * 60 * 1000,
  max: 25,
  message: "Document upload limit reached. Please try again later.",
  keyGenerator: req => `document-upload:${req.user.tenant_id}:${req.user.user_id}`
});

const requireDocumentManagement = async (req, res, next) => {
  try {
    if (req.user.data_scope !== "ALL" ||
        !await checkModuleAccess(req.user.tenant_id, "employee")) {
      return res.status(403).json({
        success: false,
        message: "Full employee document management access is required."
      });
    }

    const [rows] = await db.execute(
      `SELECT 1
       FROM role_permissions rp
       INNER JOIN roles r
         ON r.id = rp.role_id
        AND r.tenant_id = ?
       WHERE rp.role_id = ?
         AND rp.permission_code = ?
       LIMIT 1`,
      [req.user.tenant_id, req.user.role_id, "employee.manage"]
    );

    if (!rows.length) {
      return res.status(403).json({
        success: false,
        message: "You do not have permission to upload or edit employee documents."
      });
    }

    return next();
  } catch (error) {
    console.error("Document upload authorization failed:", error.message);
    return res.status(500).json({
      success: false,
      message: "Unable to verify document management access."
    });
  }
};

const {
  uploadEmployeeDocument,
  validateAndScanEmployeeDocument
} = require("../middleware/documentUpload");

const {
  getDocuments,
  uploadDocument,
  downloadDocument,
  updateDocument,
  updateVerification,
  deleteDocument
} = require("../controllers/documentController");

router.use(verifyToken);

router.get("/", getDocuments);

router.post(
  "/",
  requireDocumentManagement,
  documentUploadLimiter,
  uploadEmployeeDocument,
  validateAndScanEmployeeDocument,
  uploadDocument
);

router.get("/:id/download", downloadDocument);

router.put(
  "/:id",
  requireDocumentManagement,
  documentUploadLimiter,
  uploadEmployeeDocument,
  validateAndScanEmployeeDocument,
  updateDocument
);

router.patch("/:id/verification", updateVerification);
router.delete("/:id", deleteDocument);

module.exports = router;
