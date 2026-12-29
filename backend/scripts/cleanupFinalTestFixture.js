'use strict';
require('dotenv').config();
const { db } = require('../config/db');
(async () => {
  const roleId = Number(process.env.TEST_ROLE_ID);
  const tenantId = Number(process.env.TEST_TENANT_ID);
  try {
    const [dbRows] = await db.query('SELECT DATABASE() AS db_name');
    if (dbRows[0]?.db_name !== 'saas_master_test') throw new Error('SAFETY STOP: fixture cleanup is allowed only on saas_master_test.');
    if (!Number.isSafeInteger(roleId) || roleId < 1 || !Number.isSafeInteger(tenantId) || tenantId < 1) return;
    const [roles] = await db.execute(
      "SELECT role_name FROM roles WHERE id=? AND tenant_id=? AND role_name LIKE '__HON_FINAL_TEST_%' AND is_system=0",
      [roleId, tenantId]
    );
    if (!roles.length) return;
    const [memberships] = await db.execute('SELECT COUNT(*) AS total FROM memberships WHERE tenant_id=? AND role_id=?', [tenantId, roleId]);
    if (Number(memberships[0].total) !== 0) throw new Error('Temporary QA role still has memberships; refusing to delete it.');
    await db.execute('DELETE FROM role_permissions WHERE role_id=?', [roleId]);
    await db.execute('DELETE FROM roles WHERE id=? AND tenant_id=?', [roleId, tenantId]);
    console.log('Temporary QA role cleaned up.');
  } finally { await db.end(); }
})().catch(error => { console.error('QA ROLE CLEANUP FAILED:', error.message); process.exitCode = 1; });
