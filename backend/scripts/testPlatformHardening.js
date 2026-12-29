const assert = require("node:assert/strict");
const { hasOnlyKeys, validTimezone, parseNotificationLimit } = require("../utils/platformValidation");

assert.equal(validTimezone("Asia/Kolkata"), true);
assert.equal(validTimezone("Not/A_Timezone"), false);
assert.equal(validTimezone("x".repeat(65)), false);
assert.equal(hasOnlyKeys({ timezone: "UTC", time_format: "24H", date_format: "YYYY-MM-DD" },
  ["timezone", "time_format", "date_format"]), true);
assert.equal(hasOnlyKeys({ timezone: "UTC", role: "ADMIN" }, ["timezone", "time_format", "date_format"]), false);
assert.equal(hasOnlyKeys([], ["timezone"]), false);

assert.deepEqual(parseNotificationLimit({}), { valid: true, value: 50 });
assert.deepEqual(parseNotificationLimit({ limit: "1" }), { valid: true, value: 1 });
assert.deepEqual(parseNotificationLimit({ limit: "100" }), { valid: true, value: 100 });
assert.equal(parseNotificationLimit({ limit: "0" }).valid, false);
assert.equal(parseNotificationLimit({ limit: "101" }).valid, false);
assert.equal(parseNotificationLimit({ limit: "1abc" }).valid, false);
assert.equal(parseNotificationLimit({ limit: ["10"] }).valid, false);
assert.equal(parseNotificationLimit({ limit: "10", tenant_id: "2" }).valid, false);
assert.equal(hasOnlyKeys({ employee_id: 1, title: "Hi", message: "Hello" },
  ["employee_id", "title", "message", "notification_type"]), true);
assert.equal(hasOnlyKeys({ employee_id: 1, title: "Hi", message: "Hello", tenant_id: 2 },
  ["employee_id", "title", "message", "notification_type"]), false);

console.log("Platform hardening tests passed (15 assertions).");
