const express = require("express");
const cors = require("cors");
require("dotenv").config();

const validateProductionEnvironment = () => {
  if (process.env.NODE_ENV !== "production") return;

  const required = [
    "DB_HOST", "DB_USER", "DB_PASSWORD", "DB_NAME",
    "FRONTEND_URL", "JWT_SECRET",
    "SMTP_HOST", "SMTP_PORT", "SMTP_USER", "SMTP_PASS", "SMTP_FROM", "SMTP_SECURE"
  ];
  const missing = required.filter(name => !process.env[name]?.trim());

  if (missing.length) {
    throw new Error(`Missing production environment variables: ${missing.join(", ")}`);
  }

  if (Buffer.byteLength(process.env.JWT_SECRET, "utf8") < 64) {
    throw new Error("Production JWT_SECRET must contain at least 64 bytes of high-entropy random data.");
  }

  if (!["true", "false"].includes(process.env.SMTP_SECURE)) {
    throw new Error("SMTP_SECURE must be set to exactly true or false.");
  }

  const origins = process.env.FRONTEND_URL.split(",").map(value => value.trim()).filter(Boolean);
  if (!origins.length || origins.some(value => {
    try {
      const parsed = new URL(value);
      return parsed.protocol !== "https:" || parsed.origin !== value ||
        parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1";
    } catch {
      return true;
    }
  })) {
    throw new Error("Every production FRONTEND_URL origin must be a valid HTTPS origin.");
  }

  if (process.env.PUBLIC_APP_URL) {
    const publicUrl = new URL(process.env.PUBLIC_APP_URL);
    if (publicUrl.protocol !== "https:" || publicUrl.hostname === "localhost" ||
        !origins.includes(publicUrl.origin)) {
      throw new Error("PUBLIC_APP_URL must use HTTPS and match one of the FRONTEND_URL origins.");
    }
  }
};

const { connectDB, db } = require("./config/db");
const {
  startEmailWorker,
  stopEmailWorker
} = require("./workers/emailWorker");

const {
  closeAllNotificationStreams
} = require("./services/realtimeNotificationService");

// Import routes
const authRoutes = require("./routes/authRoutes");
const adminRoutes = require("./routes/adminRoutes");
const securityAdminRoutes = require("./routes/securityAdminRoutes");
const employeeRoutes = require("./routes/employeeRoutes");
const departmentRoutes = require("./routes/departmentRoutes");
const designationRoutes = require("./routes/designationRoutes");
const branchRoutes = require("./routes/branchRoutes");
const documentRoutes = require("./routes/documentRoutes");
const employeeProfileRoutes = require("./routes/employeeProfileRoutes");
const notificationRoutes = require("./routes/notificationRoutes");
const dateTimePreferenceRoutes = require("./routes/dateTimePreferenceRoutes");

const app = express();

// Baseline security headers (Helmet-equivalent essentials without another runtime dependency).
app.disable("x-powered-by");
app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  res.setHeader("Cross-Origin-Resource-Policy", "same-site");
  if (process.env.NODE_ENV === "production") {
    res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  }
  next();
});

// Middleware
// Trust only the explicitly configured reverse-proxy hop count or trusted
// proxy list. Do not set this to "true" on an internet-facing deployment.
if (process.env.TRUST_PROXY) {
  const proxySetting = process.env.TRUST_PROXY.trim();
  app.set(
    "trust proxy",
    /^\d+$/.test(proxySetting)
      ? Number(proxySetting)
      : proxySetting.split(",").map(value => value.trim()).filter(Boolean)
  );
}

app.use(
  cors({
    origin: (process.env.FRONTEND_URL || "http://localhost:5173")
      .split(",").map(value => value.trim()).filter(Boolean),
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
    credentials: false
  })
);

app.use(express.json({ limit: "10kb" }));

// Authenticated HR data, documents and API responses must not be cached
// by browsers or shared intermediary caches.
app.use("/api", (req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Pragma", "no-cache");
  next();
});

// Health checks
app.get("/health/live", (req, res) => {
  res.status(200).json({ status: "alive" });
});

app.get("/health/ready", async (req, res) => {
  try {
    await db.query("SELECT 1");
    res.status(200).json({ status: "ready" });
  } catch {
    res.status(503).json({ status: "not_ready" });
  }
});

// Backward-compatible root health check
app.get("/", (req, res) => {
  res.status(200).json({
    success: true,
    message: "House of Nikki EMS Backend is running!"
  });
});

// API routes
app.use("/api/auth", authRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/admin/security", securityAdminRoutes);
app.use("/api/employees", employeeRoutes);
app.use("/api/departments", departmentRoutes);
app.use("/api/designations", designationRoutes);
app.use("/api/branches", branchRoutes);
app.use("/api/documents", documentRoutes);
app.use("/api/employee-profiles", employeeProfileRoutes);
app.use("/api/notifications", notificationRoutes);
app.use("/api/preferences/date-time", dateTimePreferenceRoutes);

// Handle unknown routes
app.use((req, res) => {
  res.status(404).json({
    success: false,
    message: "API route not found."
  });
});

// Global error handler
app.use((err, req, res, next) => {
  console.error("Server Error:", err);

  res.status(500).json({
    success: false,
    message: "Internal server error."
  });
});

let server;
let shuttingDown = false;

const shutdown = async signal => {
  if (shuttingDown) return;
  shuttingDown = true;

  console.log(`Received ${signal}. Starting graceful shutdown...`);

  try {
    closeAllNotificationStreams();
    await stopEmailWorker();

    if (server) {
      await new Promise((resolve, reject) => {
        server.close(error => {
          if (error) reject(error);
          else resolve();
        });
      });
    }

    await db.end();

    console.log("EMS backend shutdown completed.");
    process.exit(0);
  } catch (error) {
    console.error("Backend shutdown error:", error.message);
    process.exit(1);
  }
};

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));

const startServer = async () => {
  try {
    validateProductionEnvironment();
    await connectDB();

    const PORT = Number(process.env.PORT) || 5001;

    server = app.listen(PORT, () => {
      console.log(`EMS Backend running on port ${PORT}`);

      startEmailWorker();
    });

    server.on("error", error => {
      console.error("HTTP server error:", error.message);
      shutdown("SERVER_ERROR");
    });
  } catch (error) {
    console.error("Server startup failed:", error.message);
    await db.end().catch(() => {});
    process.exit(1);
  }
};

startServer();
