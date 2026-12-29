#!/usr/bin/env bash
set -Eeuo pipefail
ROOT="$(pwd)"
if [[ ! -f "$ROOT/backend/package.json" || ! -f "$ROOT/frontend/package.json" ]]; then
  echo "Run from the HouseOfNikki-EMS repository root." >&2
  exit 1
fi
export DB_NAME="saas_master_test"

echo "========== DATABASE SAFETY PREFLIGHT =========="
(
  cd backend
  node <<'NODE'
const { db } = require('./config/db');
(async () => {
  try {
    const [rows] = await db.query('SELECT DATABASE() AS db_name');
    console.log('Connected database:', rows[0]?.db_name);
    if (rows[0]?.db_name !== 'saas_master_test') throw new Error('SAFETY STOP: refusing to run outside saas_master_test.');
  } finally { await db.end(); }
})().catch(e => { console.error(e.message); process.exit(1); });
NODE
)

echo "========== CREATE ISOLATED TEST FIXTURE =========="
FIXTURE_OUTPUT="$(cd backend && node scripts/prepareFinalTestFixture.js 2>&1)"
printf '%s\n' "$FIXTURE_OUTPUT"
FIXTURE_JSON="$(printf '%s\n' "$FIXTURE_OUTPUT" | grep -E '^\{.*\}$' | tail -n 1)"
if [[ -z "$FIXTURE_JSON" ]]; then echo "Could not read QA fixture JSON output." >&2; exit 1; fi
export TEST_TENANT_ID="$(node -e 'const v=JSON.parse(process.argv[1]);process.stdout.write(String(v.tenantId))' "$FIXTURE_JSON")"
export TEST_ROLE_ID="$(node -e 'const v=JSON.parse(process.argv[1]);process.stdout.write(String(v.roleId))' "$FIXTURE_JSON")"
echo "Temporary test fixture prepared for tenant $TEST_TENANT_ID (role ID $TEST_ROLE_ID)."
cleanup_fixture() {
  echo "========== CLEAN UP ISOLATED TEST FIXTURE =========="
  (cd backend && node scripts/cleanupFinalTestFixture.js) || echo "WARNING: QA fixture cleanup needs attention." >&2
}
trap cleanup_fixture EXIT INT TERM

echo "========== BACKEND SYNTAX =========="
while IFS= read -r file; do node --check "$file"; done < <(
  find backend/controllers backend/middleware backend/routes backend/services backend/utils backend/workers backend/scripts -type f -name '*.js' -print
)
node --check backend/testSessionFlow.js

echo "========== EMPLOYEE MANAGEMENT =========="
node backend/scripts/testEmployeeRegression.js
node backend/scripts/testEmployeeAudit.js
node backend/scripts/testEmployeeProfileValidation.js

echo "========== ORGANIZATION MANAGEMENT =========="
node backend/scripts/testOrgIntegrity.js
node backend/scripts/testOrgSecurityRegression.js

echo "========== SECURITY & ADMINISTRATION =========="
node backend/scripts/testSecurityUtilities.js
node backend/scripts/testSecurityAdminHardening.js
node backend/scripts/testPasswordResetCrypto.js
node backend/scripts/applyPasswordResetTestMigration.js
node backend/scripts/testPasswordResetLifecycle.js

echo "========== DOCUMENT ANTIVIRUS =========="
node backend/scripts/testDocumentScannerEicar.js

echo "========== COMMUNICATIONS & PLATFORM =========="
node backend/scripts/testPlatformHardening.js
node backend/scripts/testNotificationReliability.js

echo "========== FRONTEND LINT & BUILD =========="
npm --prefix frontend run lint
npm --prefix frontend run build

echo "========== SESSION E2E =========="
TEST_SERVER_PORT="${TEST_SERVER_PORT:-5011}"
TEST_BASE_URL="${TEST_BASE_URL:-http://127.0.0.1:${TEST_SERVER_PORT}/api}"
TEST_SERVER_LOG="${TMPDIR:-/tmp}/hon-ems-test-server-$$.log"
(
  export DB_NAME="saas_master_test" PORT="$TEST_SERVER_PORT" TEST_BASE_URL
  export SMTP_HOST="" SMTP_PORT="" SMTP_USER="" SMTP_PASS="" SMTP_FROM=""
  node backend/server.js >"$TEST_SERVER_LOG" 2>&1 &
  TEST_SERVER_PID=$!
  cleanup_test_server() { kill "$TEST_SERVER_PID" >/dev/null 2>&1 || true; wait "$TEST_SERVER_PID" >/dev/null 2>&1 || true; rm -f "$TEST_SERVER_LOG"; }
  trap cleanup_test_server EXIT
  READY=0
  for attempt in $(seq 1 40); do
    if curl -fsS "http://127.0.0.1:${TEST_SERVER_PORT}/health/ready" >/dev/null 2>&1; then READY=1; break; fi
    sleep 1
  done
  if [[ "$READY" != "1" ]]; then echo "Test backend did not become ready. Server log follows:" >&2; cat "$TEST_SERVER_LOG" >&2; exit 1; fi
  node backend/testSessionFlow.js
)

echo "========== FINAL AUTOMATED CLOSURE BATCH COMPLETE =========="
echo "SMTP acceptance is simulated; actual inbox delivery, manual browser QA and hosting deployment are not claimed as passed."
