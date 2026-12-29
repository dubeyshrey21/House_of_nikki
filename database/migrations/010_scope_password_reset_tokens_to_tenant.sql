-- Upgrade legacy password_reset_tokens to tenant-scoped ownership.
-- Safe to re-run. Ambiguous legacy tokens are invalidated rather than assigned
-- to an arbitrary tenant.

SET @hon_has_tenant_id = (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'password_reset_tokens'
    AND COLUMN_NAME = 'tenant_id'
);
SET @hon_sql = IF(
  @hon_has_tenant_id = 0,
  'ALTER TABLE password_reset_tokens ADD COLUMN tenant_id BIGINT UNSIGNED NULL AFTER id',
  'SELECT 1'
);
PREPARE hon_stmt FROM @hon_sql;
EXECUTE hon_stmt;
DEALLOCATE PREPARE hon_stmt;

-- Backfill only when the user has exactly one membership. Invalidate tokens
-- for users with no membership or multiple memberships; never guess a tenant.
UPDATE password_reset_tokens prt
INNER JOIN (
  SELECT user_id, MIN(tenant_id) AS tenant_id
  FROM memberships
  GROUP BY user_id
  HAVING COUNT(*) = 1
) membership ON membership.user_id = prt.user_id
SET prt.tenant_id = membership.tenant_id
WHERE prt.tenant_id IS NULL;

DELETE FROM password_reset_tokens
WHERE tenant_id IS NULL
   OR NOT EXISTS (
     SELECT 1 FROM memberships m
     WHERE m.tenant_id = password_reset_tokens.tenant_id
       AND m.user_id = password_reset_tokens.user_id
   );

ALTER TABLE password_reset_tokens
  MODIFY COLUMN tenant_id BIGINT UNSIGNED NOT NULL;

SET @hon_has_index = (
  SELECT COUNT(*) FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'password_reset_tokens'
    AND INDEX_NAME = 'idx_password_reset_tenant_user'
);
SET @hon_sql = IF(
  @hon_has_index = 0,
  'CREATE INDEX idx_password_reset_tenant_user ON password_reset_tokens (tenant_id, user_id)',
  'SELECT 1'
);
PREPARE hon_stmt FROM @hon_sql;
EXECUTE hon_stmt;
DEALLOCATE PREPARE hon_stmt;

SET @hon_has_fk = (
  SELECT COUNT(*) FROM information_schema.REFERENTIAL_CONSTRAINTS
  WHERE CONSTRAINT_SCHEMA = DATABASE()
    AND TABLE_NAME = 'password_reset_tokens'
    AND CONSTRAINT_NAME = 'fk_password_reset_membership'
);
SET @hon_sql = IF(
  @hon_has_fk = 0,
  'ALTER TABLE password_reset_tokens ADD CONSTRAINT fk_password_reset_membership FOREIGN KEY (tenant_id, user_id) REFERENCES memberships (tenant_id, user_id) ON DELETE CASCADE',
  'SELECT 1'
);
PREPARE hon_stmt FROM @hon_sql;
EXECUTE hon_stmt;
DEALLOCATE PREPARE hon_stmt;
