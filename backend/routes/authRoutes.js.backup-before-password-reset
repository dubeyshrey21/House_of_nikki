
const express = require("express");
const router = express.Router();

const {
  registerEmployee
} = require("../controllers/authController");

const {
  loginUser
} = require("../controllers/loginController");

const {
  logoutUser
} = require("../controllers/logoutController");

const {
  getMySessions
} = require("../controllers/sessionController");

const {
  verifyToken
} = require("../middleware/authMiddleware");

// Employee Registration
router.post("/register", registerEmployee);

// User Login
router.post("/login", loginUser);

// User Logout
router.post("/logout", verifyToken, logoutUser);

// My Login Sessions
router.get("/sessions", verifyToken, getMySessions);

// Protected User Profile
router.get("/me", verifyToken, (req, res) => {
  res.status(200).json({
    success: true,
    message: "Authentication successful!",
    user: req.user
  });
});

module.exports = router;
