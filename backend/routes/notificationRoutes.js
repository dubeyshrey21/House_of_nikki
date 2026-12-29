const express = require("express");
const router = express.Router();

const { verifyToken } = require("../middleware/authMiddleware");

const {
  getMyNotifications,
  markNotificationRead,
  markAllNotificationsRead,
  getRecipients,
  sendNotification,
  createNotificationStreamTicket,
  connectNotificationStream
} = require("../controllers/notificationController");

// EventSource cannot send a Bearer Authorization header.
// The stream therefore authenticates with a short-lived,
// single-use ticket instead of the normal JWT.
router.get("/stream", connectNotificationStream);

// All remaining notification APIs require normal JWT authentication.
router.use(verifyToken);

router.post("/stream-ticket", createNotificationStreamTicket);
router.get("/recipients", getRecipients);
router.get("/", getMyNotifications);
router.patch("/read-all", markAllNotificationsRead);
router.patch("/:id/read", markNotificationRead);
router.post("/", sendNotification);

module.exports = router;
