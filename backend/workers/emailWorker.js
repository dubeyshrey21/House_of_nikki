const nodemailer = require("nodemailer");
const { db } = require("../config/db");

const POLL_INTERVAL_MS = 5000;
const LOCK_TIMEOUT_MINUTES = 10;
const BATCH_SIZE = 5;

let timer = null;
let stopped = false;
let activeCycle = null;
let wakeSleep = null;
let transporter = null;

const smtpConfigured = () =>
  Boolean(
    process.env.SMTP_HOST &&
    process.env.SMTP_PORT &&
    process.env.SMTP_USER &&
    process.env.SMTP_PASS &&
    process.env.SMTP_FROM
  );

const getTransporter = () => {
  if (!smtpConfigured()) return null;

  if (!transporter) {
    const port = Number(process.env.SMTP_PORT);

    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error("INVALID_SMTP_PORT");
    }

    transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port,
      secure: process.env.SMTP_SECURE === "true",
      requireTLS: process.env.NODE_ENV === "production" && process.env.SMTP_SECURE !== "true",
      tls: { minVersion: "TLSv1.2" },
      auth: {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS
      },
      connectionTimeout: 15000,
      greetingTimeout: 15000,
      socketTimeout: 30000
    });
  }

  return transporter;
};

const escapeHtml = value =>
  String(value ?? "").replace(/[&<>"']/g, character => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[character]);

const getRetryDelaySeconds = attempts =>
  Math.min(3600, 30 * (2 ** Math.min(attempts - 1, 7)));

const renderEmail = (templateKey, payload) => {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new Error("INVALID_EMAIL_TEMPLATE_PAYLOAD");
  }

  const appUrl = process.env.PUBLIC_APP_URL ||
    (process.env.FRONTEND_URL || "http://localhost:5173").split(",")[0].trim();
  const safeUrl = escapeHtml(appUrl);

  let subject;
  let heading;
  let bodyText;
  let bodyHtml = "";

  if (templateKey === "notification") {
    const title = String(payload.title || "").trim();
    const message = String(payload.message || "").trim();

    if (!title || !message || title.length > 200 || message.length > 10000) {
      throw new Error("INVALID_EMAIL_TEMPLATE_PAYLOAD");
    }

    subject = title;
    heading = title;
    bodyText = message;
    bodyHtml = `<p style="font-size:15px;line-height:1.7;white-space:pre-wrap">${escapeHtml(message)}</p>`;
  } else if (templateKey === "employee_approved") {
    const fullName = String(payload.fullName || "").trim();
    const employeeCode = String(payload.employeeCode || "").trim();

    if (
      !fullName || fullName.length > 200 ||
      !employeeCode || employeeCode.length > 100
    ) {
      throw new Error("INVALID_EMAIL_TEMPLATE_PAYLOAD");
    }

    subject = "Your House of Nikki EMS account is approved";
    heading = "Your employee account has been approved";

    bodyText =
      `Hello ${fullName},\n\n` +
      "Your employee registration has been approved. Your House of Nikki EMS account is now active.\n\n" +
      `Employee code: ${employeeCode}\n\n` +
      `You can now sign in to House of Nikki EMS: ${appUrl}\n\n` +
      "Welcome to House of Nikki.";

    bodyHtml = `
      <p>Hello ${escapeHtml(fullName)},</p>
      <p style="font-size:15px;line-height:1.7">
        Your employee registration has been approved. Your House of Nikki EMS account is now active.
      </p>
      <div style="background:#f7f6f1;border-left:3px solid #b69a64;padding:16px;margin:20px 0">
        <div style="font-size:12px;color:#66756b">YOUR EMPLOYEE CODE</div>
        <strong style="font-size:18px">${escapeHtml(employeeCode)}</strong>
      </div>
      <p>You can now sign in to House of Nikki EMS.</p>
      <p>Welcome to House of Nikki.</p>
    `;
  } else if (templateKey === "employee_rejected") {
    const fullName = String(payload.fullName || "").trim();
    const reason = String(payload.reason || "").trim();

    if (
      !fullName || fullName.length > 200 ||
      reason.length > 500
    ) {
      throw new Error("INVALID_EMAIL_TEMPLATE_PAYLOAD");
    }

    subject = "Update on your House of Nikki EMS registration";
    heading = "Update on your employee registration";

    bodyText =
      `Hello ${fullName},\n\n` +
      "Thank you for your interest in joining House of Nikki. After reviewing your registration, we are unable to approve it at this time.\n\n" +
      (reason ? `Reason: ${reason}\n\n` : "") +
      "If you need clarification, please contact the House of Nikki team.";

    bodyHtml = `
      <p>Hello ${escapeHtml(fullName)},</p>
      <p style="font-size:15px;line-height:1.7">
        Thank you for your interest in joining House of Nikki. After reviewing your registration, we are unable to approve it at this time.
      </p>
      ${reason ? `
        <div style="background:#f7f6f1;border-left:3px solid #b69a64;padding:16px;margin:20px 0">
          <strong>Reason provided</strong>
          <p style="margin:8px 0 0;line-height:1.6">${escapeHtml(reason)}</p>
        </div>
      ` : ""}
      <p>If you need clarification, please contact the House of Nikki team.</p>
    `;
  } else if (templateKey === "password_reset") {
    const fullName = String(payload.fullName || "").trim();
    const encryptedToken = String(payload.encryptedToken || "");
    const expiryMinutes = Number(payload.expiryMinutes);

    if (
      !fullName || fullName.length > 150 ||
      !encryptedToken || encryptedToken.length > 1000 ||
      !Number.isInteger(expiryMinutes) ||
      expiryMinutes < 1 || expiryMinutes > 60
    ) {
      throw new Error("INVALID_EMAIL_TEMPLATE_PAYLOAD");
    }

    const { decryptResetToken } = require("../utils/resetTokenCrypto");
    const rawToken = decryptResetToken(encryptedToken);
    const configuredUrl = process.env.PUBLIC_APP_URL ||
      (process.env.FRONTEND_URL || "").split(",")[0].trim();

    if (!configuredUrl) {
      throw new Error("FRONTEND_URL_NOT_CONFIGURED");
    }

    const resetUrl = new URL("/reset-password", configuredUrl);
    resetUrl.searchParams.set("token", rawToken);

    subject = "Reset your House of Nikki EMS password";
    heading = "Password reset request";

    bodyText =
      `Hello ${fullName},\\n\\n` +
      "We received a request to reset your House of Nikki EMS password.\\n\\n" +
      `Use this secure link to choose a new password: ${resetUrl.toString()}\\n\\n` +
      `This link expires in ${expiryMinutes} minutes and can only be used once.\\n\\n` +
      "If you did not request this change, you can safely ignore this email.";

    bodyHtml = `
      <p>Hello ${escapeHtml(fullName)},</p>
      <p style="font-size:15px;line-height:1.7">
        We received a request to reset your House of Nikki EMS password.
      </p>
      <p style="margin:24px 0">
        <a href="${escapeHtml(resetUrl.toString())}"
           style="display:inline-block;background:#193629;color:#fff;
                  padding:13px 20px;text-decoration:none;border-radius:4px">
          Reset password
        </a>
      </p>
      <p style="font-size:13px;line-height:1.7">
        This link expires in ${expiryMinutes} minutes and can only be used once.
      </p>
      <p style="font-size:13px;line-height:1.7">
        If you did not request this change, you can safely ignore this email.
      </p>
    `;
  } else {
    throw new Error("UNSUPPORTED_EMAIL_TEMPLATE");
  }

  return {
    subject,
    text: templateKey === "password_reset" ? bodyText : `${bodyText}\n\nLogin to House of Nikki EMS: ${appUrl}`,
    html: `
      <div style="font-family:Arial,sans-serif;color:#193629;max-width:600px;margin:auto;padding:28px">
        <div style="border-bottom:2px solid #b69a64;padding-bottom:16px;margin-bottom:24px">
          <strong>HOUSE OF NIKKI</strong>
          <div style="font-size:12px;color:#66756b;margin-top:5px">EMPLOYEE MANAGEMENT SYSTEM</div>
        </div>
        <h2 style="font-size:21px">${escapeHtml(heading)}</h2>
        ${bodyHtml}
        ${templateKey === "password_reset" ? "" : `
          <p style="margin-top:28px">
            <a href="${safeUrl}" style="color:#193629">Open House of Nikki EMS</a>
          </p>
        `}
        <p style="font-size:12px;color:#777;margin-top:32px">
          This is an automated notification. Please do not reply to this email.
        </p>
      </div>
    `
  };
};

const claimBatch = async () => {
  const connection = await db.getConnection();

  try {
    await connection.beginTransaction();

    await connection.query(
      `UPDATE email_outbox
       SET status = 'FAILED',
           locked_at = NULL,
           last_error = 'Processing lease expired after maximum attempts'
       WHERE status = 'PROCESSING'
         AND locked_at < DATE_SUB(NOW(3), INTERVAL ? MINUTE)
         AND attempts >= max_attempts`,
      [LOCK_TIMEOUT_MINUTES]
    );

    const [rows] = await connection.query(
      `SELECT id, recipient_email, template_key, payload, attempts, max_attempts
       FROM email_outbox
       WHERE (
         (status = 'PENDING' AND available_at <= NOW(3))
         OR
         (status = 'PROCESSING'
          AND locked_at < DATE_SUB(NOW(3), INTERVAL ? MINUTE)
          AND attempts < max_attempts)
       )
       ORDER BY available_at ASC, id ASC
       LIMIT ${BATCH_SIZE}
       FOR UPDATE SKIP LOCKED`,
      [LOCK_TIMEOUT_MINUTES]
    );

    if (rows.length) {
      const ids = rows.map(row => row.id);
      const placeholders = ids.map(() => "?").join(",");

      await connection.execute(
        `UPDATE email_outbox
         SET status = 'PROCESSING',
             locked_at = NOW(3),
             attempts = attempts + 1
         WHERE id IN (${placeholders})`,
        ids
      );
    }

    await connection.commit();
    return rows;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
};

const markSent = async id => {
  await db.execute(
    `UPDATE email_outbox
     SET status = 'SENT',
         sent_at = NOW(3),
         locked_at = NULL,
         last_error = NULL
     WHERE id = ? AND status = 'PROCESSING'`,
    [id]
  );
};

const markFailed = async (job, error) => {
  // claimBatch() has already incremented attempts in the database.
  const attempts = Number(job.attempts) + 1;
  const maxAttempts = Number(job.max_attempts);
  const permanentlyFailed = attempts >= maxAttempts;

  const delaySeconds = getRetryDelaySeconds(attempts);

  await db.execute(
    `UPDATE email_outbox
     SET status = ?,
         available_at = DATE_ADD(
           NOW(3), INTERVAL ? SECOND
         ),
         locked_at = NULL,
         last_error = ?
     WHERE id = ? AND status = 'PROCESSING'`,
    [
      permanentlyFailed ? "FAILED" : "PENDING",
      delaySeconds,
      String(error.message || "Email delivery failed").slice(0, 2000),
      job.id
    ]
  );
};

const processJob = async (job, mailer) => {
  try {
    const payload = typeof job.payload === "string"
      ? JSON.parse(job.payload)
      : job.payload;

    const rendered = renderEmail(job.template_key, payload);

    const result = await mailer.sendMail({
      from: process.env.SMTP_FROM,
      to: job.recipient_email,
      subject: rendered.subject,
      text: rendered.text,
      html: rendered.html
    });

    const accepted = (result.accepted || []).map(value =>
      String(value).toLowerCase()
    );
    const rejected = (result.rejected || []).map(value =>
      String(value).toLowerCase()
    );
    const recipient = String(job.recipient_email).toLowerCase();

    if (!accepted.includes(recipient) || rejected.includes(recipient)) {
      throw new Error("SMTP_PROVIDER_DID_NOT_ACCEPT_RECIPIENT");
    }

    await markSent(job.id);
  } catch (error) {
    console.error(`Email job ${job.id} failed:`, error.message);
    await markFailed(job, error);
  }
};

const runCycle = async () => {
  if (stopped) return;

  try {
    const mailer = getTransporter();

    if (!mailer) return;

    const jobs = await claimBatch();

    for (const job of jobs) {
      await processJob(job, mailer);
    }
  } catch (error) {
    console.error("Email worker cycle error:", error.message);
  }
};

const sleep = () => new Promise(resolve => {
  wakeSleep = resolve;

  timer = setTimeout(() => {
    timer = null;
    wakeSleep = null;
    resolve();
  }, POLL_INTERVAL_MS);
});

const startEmailWorker = () => {
  if (activeCycle || stopped) return;

  if (!smtpConfigured()) {
    console.log("Email worker idle: SMTP configuration is incomplete.");
  } else {
    console.log("Email worker started.");
  }

  activeCycle = (async () => {
    while (!stopped) {
      await runCycle();

      if (!stopped) {
        await sleep();
      }
    }
  })();
};

const stopEmailWorker = async () => {
  stopped = true;

  if (timer) {
    clearTimeout(timer);
    timer = null;
  }

  if (wakeSleep) {
    const wake = wakeSleep;
    wakeSleep = null;
    wake();
  }

  if (activeCycle) {
    await activeCycle;
    activeCycle = null;
  }

  if (transporter) {
    transporter.close();
    transporter = null;
  }
};

module.exports = {
  startEmailWorker,
  stopEmailWorker,
  renderEmail,
  escapeHtml,
  getRetryDelaySeconds,
  processJob
};
