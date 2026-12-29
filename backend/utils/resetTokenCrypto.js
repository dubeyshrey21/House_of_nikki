const crypto = require("crypto");

const getEncryptionKey = () => {
  const secret = process.env.JWT_SECRET;

  if (typeof secret !== "string" || secret.length < 32) {
    throw new Error("PASSWORD_RESET_ENCRYPTION_KEY_UNAVAILABLE");
  }

  return crypto
    .createHash("sha256")
    .update(`house-of-nikki-password-reset:${secret}`)
    .digest();
};

const encryptResetToken = token => {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(
    "aes-256-gcm",
    getEncryptionKey(),
    iv
  );

  const encrypted = Buffer.concat([
    cipher.update(token, "utf8"),
    cipher.final()
  ]);

  const tag = cipher.getAuthTag();

  return [
    iv.toString("base64url"),
    tag.toString("base64url"),
    encrypted.toString("base64url")
  ].join(".");
};

const decryptResetToken = value => {
  if (typeof value !== "string") {
    throw new Error("INVALID_ENCRYPTED_RESET_TOKEN");
  }

  const [ivValue, tagValue, encryptedValue] = value.split(".");

  if (!ivValue || !tagValue || !encryptedValue) {
    throw new Error("INVALID_ENCRYPTED_RESET_TOKEN");
  }

  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    getEncryptionKey(),
    Buffer.from(ivValue, "base64url")
  );

  decipher.setAuthTag(Buffer.from(tagValue, "base64url"));

  return Buffer.concat([
    decipher.update(Buffer.from(encryptedValue, "base64url")),
    decipher.final()
  ]).toString("utf8");
};

module.exports = {
  encryptResetToken,
  decryptResetToken
};
