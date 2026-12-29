const crypto = require("crypto");
const { db } = require("../config/db");

const connections = new Map();
const HEARTBEAT_MS = 25000;
const SESSION_CHECK_MS = 30000;
const TICKET_TTL_SECONDS = 60;

const createSseTicket = async ({ tenantId, userId, sessionId }) => {
  const ticket = crypto.randomBytes(32).toString("base64url");
  const ticketHash = crypto.createHash("sha256").update(ticket).digest("hex");

  const [result] = await db.execute(
    `INSERT INTO sse_connection_tickets
      (ticket_hash, tenant_id, user_id, session_id, expires_at)
     VALUES (?, ?, ?, ?, DATE_ADD(UTC_TIMESTAMP(3), INTERVAL ? SECOND))`,
    [ticketHash, tenantId, userId, sessionId, TICKET_TTL_SECONDS]
  );

  return {
    ticket,
    expiresIn: TICKET_TTL_SECONDS,
    ticketId: result.insertId
  };
};

const consumeSseTicket = async ticket => {
  if (typeof ticket !== "string" || ticket.length < 40 || ticket.length > 100) {
    return null;
  }

  const ticketHash = crypto.createHash("sha256").update(ticket).digest("hex");
  const connection = await db.getConnection();

  try {
    await connection.beginTransaction();

    const [rows] = await connection.execute(
      `SELECT id, tenant_id, user_id, session_id
       FROM sse_connection_tickets
       WHERE ticket_hash = ?
         AND consumed_at IS NULL
         AND expires_at > UTC_TIMESTAMP(3)
       LIMIT 1
       FOR UPDATE`,
      [ticketHash]
    );

    if (!rows.length) {
      await connection.rollback();
      return null;
    }

    const record = rows[0];

    const [sessions] = await connection.execute(
      `SELECT session_id
       FROM user_sessions
       WHERE session_id = ?
         AND tenant_id = ?
         AND user_id = ?
         AND logout_at IS NULL
         AND revoked_at IS NULL
         AND expires_at > UTC_TIMESTAMP(3)
       LIMIT 1`,
      [record.session_id, record.tenant_id, record.user_id]
    );

    if (!sessions.length) {
      await connection.rollback();
      return null;
    }

    await connection.execute(
      `UPDATE sse_connection_tickets
       SET consumed_at = UTC_TIMESTAMP(3)
       WHERE id = ? AND consumed_at IS NULL`,
      [record.id]
    );

    await connection.commit();

    return {
      tenantId: record.tenant_id,
      userId: record.user_id,
      sessionId: record.session_id
    };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
};

const removeConnection = client => {
  const key = `${client.tenantId}:${client.userId}`;
  const userConnections = connections.get(key);

  if (!userConnections) return;

  userConnections.delete(client.id);

  if (!userConnections.size) {
    connections.delete(key);
  }

  clearInterval(client.heartbeat);
  clearInterval(client.sessionCheck);
};

const openNotificationStream = (req, res, identity) => {
  const client = {
    id: crypto.randomUUID(),
    tenantId: identity.tenantId,
    userId: identity.userId,
    sessionId: identity.sessionId,
    response: res,
    heartbeat: null,
    sessionCheck: null
  };

  const key = `${client.tenantId}:${client.userId}`;

  if (!connections.has(key)) {
    connections.set(key, new Map());
  }

  connections.get(key).set(client.id, client);

  res.status(200);
  res.set({
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-store, no-cache, no-transform",
    "Pragma": "no-cache",
    "Referrer-Policy": "no-referrer",
    "Connection": "keep-alive",
    "X-Accel-Buffering": "no"
  });

  res.flushHeaders();
  res.write("event: connected\ndata: {}\n\n");

  client.heartbeat = setInterval(() => {
    if (!res.destroyed && !res.writableEnded) {
      res.write(": heartbeat\n\n");
    }
  }, HEARTBEAT_MS);

  client.sessionCheck = setInterval(async () => {
    try {
      const [sessions] = await db.execute(
        `SELECT session_id
         FROM user_sessions
         WHERE session_id = ?
           AND tenant_id = ?
           AND user_id = ?
           AND logout_at IS NULL
           AND revoked_at IS NULL
           AND expires_at > UTC_TIMESTAMP(3)
         LIMIT 1`,
        [client.sessionId, client.tenantId, client.userId]
      );

      if (!sessions.length) {
        res.write("event: session.expired\ndata: {}\n\n");
        res.end();
        removeConnection(client);
      }
    } catch (error) {
      console.error("SSE session validation error:", error.message);
      res.end();
      removeConnection(client);
    }
  }, SESSION_CHECK_MS);

  res.on("close", () => removeConnection(client));
};

const publishNotificationCreated = ({ tenantId, userId }) => {
  const key = `${tenantId}:${userId}`;
  const userConnections = connections.get(key);

  if (!userConnections) return;

  const event = "event: notification.created\ndata: {}\n\n";

  for (const client of userConnections.values()) {
    if (!client.response.destroyed && !client.response.writableEnded) {
      client.response.write(event);
    }
  }
};

const closeAllNotificationStreams = () => {
  for (const userConnections of connections.values()) {
    for (const client of userConnections.values()) {
      clearInterval(client.heartbeat);
      clearInterval(client.sessionCheck);

      if (!client.response.writableEnded) {
        client.response.end();
      }
    }
  }

  connections.clear();
};

module.exports = {
  createSseTicket,
  consumeSseTicket,
  openNotificationStream,
  publishNotificationCreated,
  closeAllNotificationStreams
};
