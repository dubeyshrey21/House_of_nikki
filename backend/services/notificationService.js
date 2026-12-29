const { db } = require("../config/db");

const VALID_TYPES = ["INFO", "SUCCESS", "WARNING", "ALERT"];

const validId = value =>
  Number.isSafeInteger(Number(value)) && Number(value) > 0;

const createInAppNotification = async ({
  connection = db,
  tenantId,
  userId,
  title,
  message,
  notificationType = "INFO",
  referenceType = null,
  referenceId = null
}) => {
  if (!validId(tenantId) || !validId(userId)) {
    throw new Error("INVALID_NOTIFICATION_RECIPIENT");
  }

  if (typeof title !== "string" || !title.trim() || title.length > 200) {
    throw new Error("INVALID_NOTIFICATION_TITLE");
  }

  if (typeof message !== "string" || !message.trim() || message.length > 10000) {
    throw new Error("INVALID_NOTIFICATION_MESSAGE");
  }

  if (!VALID_TYPES.includes(notificationType)) {
    throw new Error("INVALID_NOTIFICATION_TYPE");
  }

  const [result] = await connection.execute(
    `INSERT INTO notifications
      (tenant_id, user_id, title, message, notification_type,
       reference_type, reference_id)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      tenantId,
      userId,
      title.trim(),
      message.trim(),
      notificationType,
      referenceType,
      referenceId
    ]
  );

  return result.insertId;
};

const enqueueEmail = async ({
  connection = db,
  tenantId,
  userId,
  recipientEmail,
  templateKey,
  payload,
  idempotencyKey
}) => {
  if (!validId(tenantId) || !validId(userId)) {
    throw new Error("INVALID_EMAIL_RECIPIENT");
  }

  if (
    typeof recipientEmail !== "string" ||
    recipientEmail.length > 190 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipientEmail)
  ) {
    throw new Error("INVALID_EMAIL_ADDRESS");
  }

  if (
    typeof templateKey !== "string" ||
    !/^[a-z0-9_.-]{1,100}$/i.test(templateKey)
  ) {
    throw new Error("INVALID_EMAIL_TEMPLATE");
  }

  if (
    typeof idempotencyKey !== "string" ||
    !idempotencyKey.trim() ||
    idempotencyKey.length > 190
  ) {
    throw new Error("INVALID_EMAIL_IDEMPOTENCY_KEY");
  }

  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new Error("INVALID_EMAIL_PAYLOAD");
  }

  const key = idempotencyKey.trim();

  const findExisting = async () => {
    const [rows] = await connection.execute(
      `SELECT id FROM email_outbox
       WHERE idempotency_key = ?
       LIMIT 1`,
      [key]
    );

    return rows.length ? rows[0].id : null;
  };

  const existingId = await findExisting();

  if (existingId !== null) {
    return { id: existingId, alreadyQueued: true };
  }

  try {
    const [result] = await connection.execute(
      `INSERT INTO email_outbox
        (tenant_id, user_id, recipient_email, template_key,
         payload, idempotency_key)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        tenantId,
        userId,
        recipientEmail.trim().toLowerCase(),
        templateKey,
        JSON.stringify(payload),
        key
      ]
    );

    return {
      id: result.insertId,
      alreadyQueued: false
    };
  } catch (error) {
    if (error.code !== "ER_DUP_ENTRY") {
      throw error;
    }

    const duplicateId = await findExisting();

    if (duplicateId === null) {
      throw error;
    }

    return {
      id: duplicateId,
      alreadyQueued: true
    };
  }
};

module.exports = {
  createInAppNotification,
  enqueueEmail
};
