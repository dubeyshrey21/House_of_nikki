# House of Nikki EMS — Phone Validation & Employee Archive Fix

## Included changes
- Employee Directory create/edit: optional phone must be a valid 10-digit Indian mobile number (starts 6–9) when supplied.
- Backend employee create/update enforces the same rule; invalid values return HTTP 400.
- Emergency contact primary and alternate phone numbers use the same validation.
- Employee Directory list hides archived records by default.
- Adds an Administrator-permission-protected `DELETE /api/employees/:id` endpoint that performs a soft archive (no hard deletion).
- Archive action records `EMPLOYEE_ARCHIVED` in the audit log.
- Adds `archived_at` and `archived_by` to the canonical schema and migration 006.

## Apply carefully
1. Back up the project and database first.
2. Extract this ZIP into the project root (`~/HouseOfNikki-EMS`) and allow it to merge the included paths.
3. Apply the database migration ONCE, from a terminal in the project root:

   `mysql -u ems_user -p saas_master < database/migrations/006_add_employee_archive_fields.sql`

   Enter the database password when prompted. Do not run this migration twice.
4. Restart the backend and frontend.
5. Verify:
   - Add employee with `123`: rejected before saving.
   - Add employee with `9876543210`: accepted.
   - Edit employee phone to `123`: rejected.
   - Archive an employee as Administrator: confirmation appears, record disappears from active directory, audit log records the action.
   - Call DELETE without login: HTTP 401; call as a user without employee.manage: HTTP 403.

## Important
Archive is intentionally a soft archive, not a permanent delete. It preserves employee-linked documents, profile data, and historical references. The archive migration must be applied before using the new backend endpoint.

## Verification performed in the patch workspace
- `node --check` passed for all 52 backend JavaScript files.
- Static mobile-rule cases checked: valid 10-digit numbers pass; 3-digit, invalid-prefix, 11-digit, +91-prefixed, and spaced values fail.
- Full frontend ESLint/Vite build and live database/API integration were not run in this isolated patch workspace.
