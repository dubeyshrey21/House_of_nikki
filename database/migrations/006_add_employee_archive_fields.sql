-- Employee soft-archive support. Run once against the saas_master database.
ALTER TABLE employees
  ADD COLUMN archived_at DATETIME NULL DEFAULT NULL AFTER updated_at,
  ADD COLUMN archived_by BIGINT UNSIGNED NULL DEFAULT NULL AFTER archived_at,
  ADD INDEX idx_employees_tenant_archived (tenant_id, archived_at),
  ADD CONSTRAINT fk_employees_archived_by
    FOREIGN KEY (archived_by) REFERENCES users(id);
