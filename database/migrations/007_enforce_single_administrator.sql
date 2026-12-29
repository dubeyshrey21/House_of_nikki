-- Preflight first, before creating persistent objects. If it fails, no table
-- or trigger is created and the migration can be corrected and retried safely.
DROP PROCEDURE IF EXISTS hn_validate_single_administrator;
DELIMITER $$
CREATE PROCEDURE hn_validate_single_administrator()
BEGIN
  DECLARE administrator_count INT DEFAULT 0;
  DECLARE active_administrator_count INT DEFAULT 0;

  SELECT COUNT(*) INTO administrator_count
  FROM memberships m
  INNER JOIN roles r ON r.id = m.role_id AND r.tenant_id = m.tenant_id
  WHERE LOWER(r.role_name) = 'administrator';

  SELECT COUNT(*) INTO active_administrator_count
  FROM memberships m
  INNER JOIN roles r ON r.id = m.role_id AND r.tenant_id = m.tenant_id
  WHERE LOWER(r.role_name) = 'administrator'
    AND m.account_status = 'ACTIVE'
    AND m.data_scope = 'ALL';

  IF administrator_count <> 1 OR active_administrator_count <> 1 THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'Migration stopped: expected exactly one ACTIVE Administrator with ALL scope system-wide. Review memberships before retrying.';
  END IF;
END$$
DELIMITER ;

CALL hn_validate_single_administrator();
DROP PROCEDURE hn_validate_single_administrator;

CREATE TABLE IF NOT EXISTS administrator_account_guard (
  singleton_id TINYINT UNSIGNED NOT NULL PRIMARY KEY,
  tenant_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  CONSTRAINT chk_administrator_singleton CHECK (singleton_id = 1),
  UNIQUE KEY uq_administrator_guard_identity (tenant_id, user_id)
);

INSERT INTO administrator_account_guard (singleton_id, tenant_id, user_id)
SELECT 1, m.tenant_id, m.user_id
FROM memberships m
INNER JOIN roles r ON r.id = m.role_id AND r.tenant_id = m.tenant_id
WHERE LOWER(r.role_name) = 'administrator'
  AND m.account_status = 'ACTIVE'
  AND m.data_scope = 'ALL'
  AND NOT EXISTS (
    SELECT 1 FROM administrator_account_guard g WHERE g.singleton_id = 1
  );

-- The singleton row was seeded exactly once by the INSERT ... SELECT above.
-- Do not insert it again: singleton_id=1 is intentionally unique.

DROP TRIGGER IF EXISTS memberships_single_admin_before_insert;
DROP TRIGGER IF EXISTS memberships_single_admin_before_update;
DROP TRIGGER IF EXISTS memberships_single_admin_before_delete;
DROP TRIGGER IF EXISTS users_single_admin_before_delete;
DROP TRIGGER IF EXISTS roles_single_admin_before_insert;
DROP TRIGGER IF EXISTS roles_single_admin_before_update;
DROP TRIGGER IF EXISTS roles_single_admin_before_delete;

DELIMITER $$
CREATE TRIGGER memberships_single_admin_before_insert
BEFORE INSERT ON memberships
FOR EACH ROW
BEGIN
  DECLARE new_role_name VARCHAR(100);
  SELECT role_name INTO new_role_name
  FROM roles WHERE tenant_id = NEW.tenant_id AND id = NEW.role_id;

  IF LOWER(new_role_name) = 'administrator' THEN
    IF NEW.account_status <> 'ACTIVE' OR NEW.data_scope <> 'ALL' THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'The single Administrator must be ACTIVE with ALL data scope.';
    END IF;
    INSERT INTO administrator_account_guard (singleton_id, tenant_id, user_id)
    VALUES (1, NEW.tenant_id, NEW.user_id);
  END IF;
END$$

CREATE TRIGGER memberships_single_admin_before_update
BEFORE UPDATE ON memberships
FOR EACH ROW
BEGIN
  DECLARE old_role_name VARCHAR(100);
  DECLARE new_role_name VARCHAR(100);

  SELECT role_name INTO old_role_name
  FROM roles WHERE tenant_id = OLD.tenant_id AND id = OLD.role_id;
  SELECT role_name INTO new_role_name
  FROM roles WHERE tenant_id = NEW.tenant_id AND id = NEW.role_id;

  IF LOWER(old_role_name) = 'administrator' THEN
    IF LOWER(new_role_name) <> 'administrator'
       OR NEW.tenant_id <> OLD.tenant_id
       OR NEW.user_id <> OLD.user_id
       OR NEW.account_status <> 'ACTIVE'
       OR NEW.data_scope <> 'ALL' THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'The only Administrator account cannot be reassigned, demoted, deactivated, or restricted.';
    END IF;
  ELSEIF LOWER(new_role_name) = 'administrator' THEN
    IF NEW.account_status <> 'ACTIVE' OR NEW.data_scope <> 'ALL' THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'The single Administrator must be ACTIVE with ALL data scope.';
    END IF;
    INSERT INTO administrator_account_guard (singleton_id, tenant_id, user_id)
    VALUES (1, NEW.tenant_id, NEW.user_id);
  END IF;
END$$

CREATE TRIGGER memberships_single_admin_before_delete
BEFORE DELETE ON memberships
FOR EACH ROW
BEGIN
  DECLARE old_role_name VARCHAR(100);
  SELECT role_name INTO old_role_name
  FROM roles WHERE tenant_id = OLD.tenant_id AND id = OLD.role_id;
  IF LOWER(old_role_name) = 'administrator' THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'The only Administrator membership cannot be deleted.';
  END IF;
END$$

CREATE TRIGGER users_single_admin_before_delete
BEFORE DELETE ON users
FOR EACH ROW
BEGIN
  IF EXISTS (
    SELECT 1
    FROM memberships m
    INNER JOIN roles r ON r.id = m.role_id AND r.tenant_id = m.tenant_id
    WHERE m.user_id = OLD.id AND LOWER(r.role_name) = 'administrator'
  ) THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'The only Administrator user account cannot be deleted.';
  END IF;
END$$

CREATE TRIGGER roles_single_admin_before_insert
BEFORE INSERT ON roles
FOR EACH ROW
BEGIN
  IF LOWER(NEW.role_name) = 'administrator' THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'The protected Administrator system role already exists and cannot be duplicated.';
  END IF;
END$$

CREATE TRIGGER roles_single_admin_before_update
BEFORE UPDATE ON roles
FOR EACH ROW
BEGIN
  IF LOWER(OLD.role_name) = 'administrator'
     AND (LOWER(NEW.role_name) <> 'administrator' OR NEW.tenant_id <> OLD.tenant_id) THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'The protected Administrator system role cannot be renamed or moved.';
  END IF;
  IF LOWER(NEW.role_name) = 'administrator' AND LOWER(OLD.role_name) <> 'administrator' THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'A second Administrator system role cannot be created by renaming.';
  END IF;
END$$

CREATE TRIGGER roles_single_admin_before_delete
BEFORE DELETE ON roles
FOR EACH ROW
BEGIN
  IF LOWER(OLD.role_name) = 'administrator' THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'The protected Administrator system role cannot be deleted.';
  END IF;
END$$
DELIMITER ;


DELIMITER $$
CREATE TRIGGER administrator_guard_before_update
BEFORE UPDATE ON administrator_account_guard
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000'
    SET MESSAGE_TEXT = 'The single Administrator guard is immutable.';
END$$

CREATE TRIGGER administrator_guard_before_delete
BEFORE DELETE ON administrator_account_guard
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000'
    SET MESSAGE_TEXT = 'The single Administrator guard cannot be deleted.';
END$$
DELIMITER ;
