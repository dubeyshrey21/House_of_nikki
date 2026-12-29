const assert = require("node:assert/strict");
process.env.JWT_SECRET = process.env.JWT_SECRET || "final-closure-test-secret-at-least-32-chars";
const { encryptResetToken, decryptResetToken } = require("../utils/resetTokenCrypto");

const token = "a".repeat(64);
const encrypted = encryptResetToken(token);
assert.notEqual(encrypted, token);
assert.equal(decryptResetToken(encrypted), token);

const parts = encrypted.split(".");
const tampered = `${parts[0]}.${parts[1]}.${(parts[2][0] === "A" ? "B" : "A")}${parts[2].slice(1)}`;
assert.throws(() => decryptResetToken(tampered));
assert.throws(() => decryptResetToken("not-a-valid-token"));
assert.throws(() => decryptResetToken(null));

console.log("Password reset token crypto: 4 assertions passed (round-trip, ciphertext separation, tamper rejection, malformed token rejection).");
