# House of Nikki EMS — deployment readiness

## Frontend (Netlify)

- Set the site base directory to `frontend`.
- Build command: `npm run build`.
- Publish directory: `dist`.
- Set `VITE_API_BASE_URL` to the deployed backend origin plus `/api`.
- `frontend/netlify.toml` provides the SPA fallback for React Router.

## Backend (Node hosting)

- Set the service root directory to `backend`.
- Install with `npm ci`; start with `npm start`.
- Configure every variable documented in `backend/.env.example` using the hosting provider's secret manager. The safe placeholder template is `backend/.env.example`.
- Set `FRONTEND_URL` to the exact production frontend origin. Multiple origins may be comma-separated.
- Use a managed MySQL service with TLS and restricted network access.
- Set a unique, high-entropy `JWT_SECRET`; never commit `.env` files.
- The current document controller stores new uploads in MySQL (`storage_backend='MYSQL'`, `file_data` as a `LONGBLOB`) after malware scanning. The local `backend/private_uploads/employee-documents` directory is a temporary staging area only: it must be writable, private, outside the public web root, and have enough temporary disk space.
- Existing legacy rows with `storage_backend='FILESYSTEM'` still depend on their original private file paths. Keep those source files until `backend/scripts/migrateEmployeeDocumentsToMysql.js` has migrated them and document counts plus SHA-256 hashes have been verified. Do not delete the legacy file store based only on the schema migration.
- Include MySQL document BLOBs in encrypted backups and perform a restore rehearsal before relying on the system's document archive.
- Install ClamAV and keep its signature database current. Verify `clamscan` is executable and scanning succeeds before enabling document uploads.
- Configure SMTP and test registration/approval/reset email flows.

## Security and operational limitations

- The included API rate limiter is process-local. For multiple backend instances or serverless deployments, replace it with a shared store such as Redis before production.
- Configure TLS at the hosting provider/load balancer. HSTS is emitted only when `NODE_ENV=production`.
- The API currently uses bearer tokens in browser session storage. A future migration to secure, HttpOnly, SameSite cookies requires coordinated frontend/backend CSRF and session changes; do not change only one side.
- Run the SQL schema and migrations against a staging database first. Never run schema imports or migrations against production without a verified backup and rollback plan.
- Complete end-to-end tests for tenant isolation, role/data-scope enforcement, document upload/download, password reset, sessions, notifications, and email delivery before public launch.
- The included automated password-reset lifecycle test uses a simulated SMTP acceptance adapter; separately verify real SMTP delivery to an approved test mailbox before launch.
- The canonical schema's legacy password-reset table is upgraded by migration `010_scope_password_reset_tokens_to_tenant.sql`; run and verify it on staging before production rollout.

## Data-scope compatibility note

The current employee and document controllers implement `ALL` and `SELF` scopes. `BRANCH` and `TEAM` were selectable in user administration but did not have complete branch/team authorization enforcement across employee documents. The updated user administration therefore offers only `ALL` and `SELF`, and document list/download endpoints fail closed for legacy `BRANCH` or `TEAM` memberships. Review those memberships in Security Administration and explicitly assign the correct supported scope before users resume document access. Do not map a restricted user to `ALL` unless the organisation has approved full-tenant access.


## Local quality checks (no hosting required)

Run the backend's isolated, database-free unit suite with `npm --prefix backend run test:unit`. Run frontend checks with `npm --prefix frontend run lint` and `npm --prefix frontend run build`. The GitHub Actions workflow `.github/workflows/quality.yml` runs these frontend checks, backend syntax validation, and the isolated backend unit contracts on pushes and pull requests to `ems-development`. Database-backed regression scripts are intentionally separate and refuse to run unless the selected database is `saas_master_test`.
