require("dotenv").config();

const assert = require("node:assert/strict");
const { db } = require("../config/db");

// Force email queue failure before loading the controller.
const emailService = require("../services/notificationService");
emailService.enqueueEmail = async () => {
  throw new Error("SIMULATED_EMAIL_QUEUE_FAILURE");
};

const controller = require("../controllers/notificationController");

const originalQuery = db.query;
const originalGetConnection = db.getConnection;

(async () => {
  let committed = false;
  let rolledBack = false;
  let auditInserted = false;
  let notificationInserted = false;
  let recipientQueryParams;

  const fakeConnection = {
    async beginTransaction() {},
    async commit() { committed = true; },
    async rollback() { rolledBack = true; },
    release() {},

    async query(sql, params) {
      if (sql.includes("FROM employees e")) {
        recipientQueryParams = params;
        return [[{
          id: 501,
          user_id: 701,
          email: "employee@example.test"
        }]];
      }

      if (sql.includes("INSERT INTO notifications")) {
        notificationInserted = true;
        return [{ insertId: 9001 }];
      }

      if (sql.includes("INSERT INTO audit_logs")) {
        auditInserted = true;
        return [{ affectedRows: 1 }];
      }

      throw new Error("Unexpected connection query: " + sql);
    }
  };

  try {
    db.query = async (sql) => {
      if (sql.includes("FROM tenant_modules")) {
        return [[{ is_enabled: 1 }]];
      }
      if (sql.includes("FROM role_permissions")) {
        return [[{ ok: 1 }]];
      }
      throw new Error("Unexpected pool query: " + sql);
    };

    db.getConnection = async () => fakeConnection;

    let statusCode;
    let responseBody;

    const req = {
      user: {
        tenant_id: 11,
        user_id: 22,
        role_id: 1,
        data_scope: "ALL"
      },
      body: {
        employee_id: 501,
        title: "Reliability test",
        message: "Testing independent email failure.",
        notification_type: "INFO"
      },
      ip: "127.0.0.1"
    };

    const res = {
      status(code) {
        statusCode = code;
        return this;
      },
      json(body) {
        responseBody = body;
        return this;
      }
    };

    await controller.sendNotification(req, res);

    assert.equal(statusCode, 201);
    assert.equal(notificationInserted, true);
    assert.equal(auditInserted, true);
    assert.equal(committed, true);
    assert.equal(rolledBack, false);
    assert.equal(responseBody.data.inAppDelivered, true);
    assert.equal(responseBody.data.emailQueued, false);
    assert.deepEqual(recipientQueryParams, [501, 11]);

    console.log("PASS: In-app notification survives email queue failure.");
    console.log("PASS: Audit entry remains in the committed transaction.");
    console.log("PASS: Email failure is reported separately.");
    console.log("PASS: Recipient lookup is tenant-scoped.");

    let bulkSql = "";
    let bulkParams;

    db.query = async (sql, params) => {
      bulkSql = sql;
      bulkParams = params;
      return [{ affectedRows: 60 }];
    };

    let bulkStatus;
    let bulkBody;

    await controller.markAllNotificationsRead(
      { user: { tenant_id: 11, user_id: 22 } },
      {
        status(code) {
          bulkStatus = code;
          return this;
        },
        json(body) {
          bulkBody = body;
          return this;
        }
      }
    );

    assert.equal(bulkStatus, undefined);
    assert.deepEqual(bulkParams, [11, 22]);
    assert.match(bulkSql, /tenant_id\s*=\s*\?/i);
    assert.match(bulkSql, /user_id\s*=\s*\?/i);
    assert.equal(bulkBody.data.updated, 60);

    console.log("PASS: Bulk read is scoped to the authenticated tenant and user.");
    console.log("PASS: Bulk read reports the updated row count.");
    console.log("RESULT: Notification reliability tests passed.");
  } finally {
    db.query = originalQuery;
    db.getConnection = originalGetConnection;
    await db.end();
  }
})().catch(error => {
  console.error("FAIL:", error);
  process.exit(1);
});
