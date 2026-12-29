require("dotenv").config({ path: require("path").join(__dirname, "../.env") });

const nodemailer = require("nodemailer");
const { renderEmail } = require("../workers/emailWorker");

const recipient = process.env.SMTP_TEST_RECIPIENT;
const testName = "Shreyy - TEST ONLY";

async function main() {
  const required = [
    "SMTP_HOST",
    "SMTP_PORT",
    "SMTP_USER",
    "SMTP_PASS",
    "SMTP_FROM",
    "SMTP_TEST_RECIPIENT"
  ];

  const missing = required.filter(key => !process.env[key]?.trim());

  if (missing.length) {
    throw new Error(`Missing SMTP configuration: ${missing.join(", ")}`);
  }

  const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT),
    secure: process.env.SMTP_SECURE === "true",
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS
    },
    connectionTimeout: 15000,
    greetingTimeout: 15000,
    socketTimeout: 30000
  });

  const cases = [
    {
      key: "employee_approved",
      payload: {
        fullName: testName,
        employeeCode: "TEST-NOT-A-REAL-EMPLOYEE"
      }
    },
    {
      key: "employee_rejected",
      payload: {
        fullName: testName,
        reason: "TEST ONLY — No actual registration decision has been made."
      }
    }
  ];

  try {
    await transporter.verify();
    console.log("SMTP verification: PASS");

    for (const testCase of cases) {
      const rendered = renderEmail(testCase.key, testCase.payload);
      const testMarker = "TEST ONLY — NO ACCOUNT STATUS CHANGE";

      const info = await transporter.sendMail({
        from: process.env.SMTP_FROM,
        to: recipient,
        subject: `[TEST ONLY] ${rendered.subject}`,
        text: `${testMarker}\n\n${rendered.text}`,
        html: `
          <div style="padding:14px;background:#fff3cd;color:#664d03;
                      border:1px solid #ffecb5;margin-bottom:20px;
                      font-weight:bold">
            ${testMarker}
          </div>
          ${rendered.html}
        `
      });

      const accepted = (info.accepted || []).some(
        value => String(value).toLowerCase() === recipient.toLowerCase()
      );

      if (!accepted) {
        throw new Error(`${testCase.key}: recipient not accepted`);
      }

      console.log(`${testCase.key}: ACCEPTED BY SMTP`);
      console.log(`Message ID: ${info.messageId}`);
    }

    console.log("Both template delivery tests completed.");
    console.log("No employee account or database record was modified.");
  } finally {
    transporter.close();
  }
}

main().catch(error => {
  console.error("EMAIL TEST FAILED:", error.message);
  process.exitCode = 1;
});