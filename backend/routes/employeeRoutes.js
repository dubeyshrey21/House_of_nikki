const express = require("express");
const router = express.Router();

const { verifyToken } = require("../middleware/authMiddleware");

const {
  getEmployees,
  getEmployeeById,
  createEmployee,
  updateEmployee,
  archiveEmployee
} = require("../controllers/employeeController");

const {
  getEmployeeFormOptions
} = require("../controllers/employeeOptionsController");

router.use(verifyToken);

// Keep this before /:id so "form-options" is not treated as an employee ID.
router.get("/form-options", getEmployeeFormOptions);

router.get("/", getEmployees);
router.get("/:id", getEmployeeById);
router.post("/", createEmployee);
router.put("/:id", updateEmployee);
router.delete("/:id", archiveEmployee);

module.exports = router;