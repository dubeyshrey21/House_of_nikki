const assert = require("node:assert/strict");
const {
  isValidISODate,
  validateEmployeeProfilePayload
} = require("../controllers/employeeProfileController");

assert.equal(isValidISODate("1998-04-21"), true, "valid DOB is accepted");
assert.equal(isValidISODate("2024-02-29"), true, "valid leap day is accepted");
assert.equal(isValidISODate("2025-02-29"), false, "invalid leap day is rejected");
assert.equal(isValidISODate("2026-02-30"), false, "invalid calendar date is rejected");
assert.equal(isValidISODate("2099-01-01"), false, "future DOB is rejected");
assert.equal(isValidISODate("21-04-1998"), false, "non-ISO date is rejected");

const valid = {
  profile: {
    alternate_email: "employee@example.com",
    date_of_birth: "1998-04-21",
    gender: "Prefer not to say",
    address: "Pune",
    work_location: "Pune Office"
  },
  emergency_contacts: [{
    contact_name: "Emergency Contact",
    relationship: "Parent",
    phone: "9876543210",
    alternate_phone: ""
  }]
};

assert.equal(validateEmployeeProfilePayload(valid), null, "valid profile is accepted");
assert.match(
  validateEmployeeProfilePayload({ ...valid, profile: { ...valid.profile, date_of_birth: "2026-02-30" } }),
  /date of birth/i
);
assert.match(
  validateEmployeeProfilePayload({ ...valid, profile: { ...valid.profile, alternate_email: "invalid" } }),
  /email/i
);
assert.match(
  validateEmployeeProfilePayload({ ...valid, emergency_contacts: [{ ...valid.emergency_contacts[0], phone: "main3 3" }] }),
  /emergency contacts/i
);
assert.match(
  validateEmployeeProfilePayload({ ...valid, emergency_contacts: Array(11).fill(valid.emergency_contacts[0]) }),
  /maximum 10/i
);
assert.match(
  validateEmployeeProfilePayload({ ...valid, profile: [] }),
  /personal information/i
);

assert.match(
  validateEmployeeProfilePayload({ ...valid, unexpected: true }),
  /unsupported employee profile field/i
);
assert.match(
  validateEmployeeProfilePayload({ ...valid, profile: { ...valid.profile, salary: 100000 } }),
  /unsupported personal information field/i
);
assert.match(
  validateEmployeeProfilePayload({ ...valid, emergency_contacts: [{ ...valid.emergency_contacts[0], is_admin: true }] }),
  /emergency contacts/i
);
assert.match(
  validateEmployeeProfilePayload({ ...valid, emergency_contacts: [{ ...valid.emergency_contacts[0], id: "not-an-id" }] }),
  /emergency contacts/i
);

console.log("Employee profile validation tests passed (strict payload allowlists included).");
