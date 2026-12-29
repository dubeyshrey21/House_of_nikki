const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const base = path.resolve(__dirname, "..");
const read = file => fs.readFileSync(path.join(base, file), "utf8");
const security = read("controllers/securityAdminController.js");
const reset = read("controllers/passwordResetController.js");
const login = read("controllers/loginController.js");
const checks = [
  ["User access update rejects unsupported body keys", /hasOnlyKeys\(req\.body, \[\"role_id\", \"data_scope\", \"account_status\"\]\)/.test(security)],
  ["Role creation rejects non-string fields and caps description", /description\.length > 500/.test(security)],
  ["Role permission payload is capped at 100 entries", /codes\.length > 100/.test(security)],
  ["Role permission codes have bounded lengths", /code\.length > 120/.test(security)],
  ["Audit log query rejects unsupported parameters", /hasOnlyKeys\(req\.query, \[\"page\", \"limit\", \"search\", \"action\"\]\)/.test(security)],
  ["Audit pagination has strict positive bounds", /parseBoundedInteger\(req\.query\.page, 1, 1, 1000000\)/.test(security) && /parseBoundedInteger\(req\.query\.limit, 25, 1, 100\)/.test(security)],
  ["Audit search and action filters are length bounded", /req\.query\.search\.length > 100/.test(security) && /req\.query\.action\.length > 100/.test(security)],
  ["Forgot-password endpoint accepts only email field", /key !== \"email\"/.test(reset)],
  ["Reset-password endpoint rejects unsupported fields", /\[\"token\", \"password\", \"confirmPassword\"\]/.test(reset)],
  ["Login no longer hardcodes tenant id 1", !/m\.tenant_id\s*=\s*1/.test(login)],
  ["Login rejects ambiguous multiple tenant memberships", /users\.length > 1/.test(login)],
  ["Single Administrator remains protected", /only Administrator account is protected/i.test(security) && /newIsAdministrator && !oldIsAdministrator/.test(security)]
];
let failed = 0;
for (const [name, ok] of checks) { console.log(`${ok ? "PASS" : "FAIL"}: ${name}`); if (!ok) failed++; }
console.log(`\nSECURITY CONTRACT RESULT: ${checks.length - failed} passed, ${failed} failed`);
if (failed) process.exit(1);
