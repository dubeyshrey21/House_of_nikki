
const express = require("express");
const router = express.Router();
const { rateLimiter } = require("../middleware/rateLimiter");

const loginLimit = rateLimiter({ windowMs: 15 * 60 * 1000, max: 10 });
const registrationLimit = rateLimiter({ windowMs: 60 * 60 * 1000, max: 5 });
const recoveryLimit = rateLimiter({ windowMs: 15 * 60 * 1000, max: 5 });
const resetLimit = rateLimiter({ windowMs: 15 * 60 * 1000, max: 10 });

const {
  registerEmployee
} = require("../controllers/authController");

const {
  loginUser
} = require("../controllers/loginController");

const {
  requestForgotPassword,
  resetPassword
} = require("../controllers/passwordResetController");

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
router.post("/register", registrationLimit, registerEmployee);

// Password recovery (public endpoints)
router.post("/forgot-password", recoveryLimit, requestForgotPassword);
router.post("/reset-password", resetLimit, resetPassword);

// User Login
router.post("/login", loginLimit, loginUser);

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
