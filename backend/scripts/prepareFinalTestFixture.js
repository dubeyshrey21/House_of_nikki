'use strict';
require('dotenv').config();
const crypto = require('crypto');
const { db } = require('../config/db');
(async () => {
  try {
    const [dbRows] = await db.query('SELECT DATABASE() AS db_name');
    if (dbRows[0]?.db_name !== 'saas_master_test') throw new Error('SAFETY STOP: fixture setup is allowed only on saas_master_test.');
    const [tenants] = await db.query(`
      SELECT t.id FROM tenants t
      INNER JOIN tenant_modules tm ON tm.tenant_id=t.id
      WHERE t.status='ACTIVE' AND tm.module_code='employee' AND tm.is_enabled=1
        AND (tm.expires_at IS NULL OR tm.expires_at > UTC_TIMESTAMP())
      ORDER BY t.id LIMIT 1
    `);
    if (!tenants.length) throw new Error('No active test tenant with enabled Employee module exists.');
    const tenantId = Number(tenants[0].id);
    const roleName = `__HON_FINAL_TEST_${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
    const [result] = await db.execute(
      'INSERT INTO roles (tenant_id, role_name, description, is_system) VALUES (?, ?, ?, 0)',
      [tenantId, roleName, 'Temporary automated pre-deployment test role; safe to delete.']
    );
    console.log(JSON.stringify({ tenantId, roleId: Number(result.insertId), roleName }));
  } finally { await db.end(); }
})().catch(error => { console.error(error.message); process.exit(1); });
