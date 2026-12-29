-- House of Nikki EMS
-- Migration 009: Assign Employee permissions to tenant Administrators.
-- Idempotent: existing role permissions are preserved.

INSERT IGNORE INTO role_permissions (role_id, permission_code)
SELECT r.id, p.code
FROM roles r
INNER JOIN permissions p
    ON p.module_code = 'employee'
   AND p.code IN ('employee.view', 'employee.manage')
WHERE r.role_name = 'Administrator';
