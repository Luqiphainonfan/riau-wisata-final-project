#!/bin/sh
# Phase 8-F: runs a production-mode local server and the whole verification suite inside a network namespace that has
# NO network except loopback (any outbound connection fails). Needs Linux `unshare` + `ip`, a build in .next
# (pnpm local:build or figma make verify-deploy), and for the browser script Playwright + Chromium
# (PLAYWRIGHT_MODULE, CHROMIUM_PATH). The server uses a COPY of data/ so the working database is untouched.
# Usage: sh tests/run-offline.sh
set -u
cd "$(dirname "$0")/.."
export ADMIN_EMAIL="${ADMIN_EMAIL:-admin@wisata-riau.local}" ADMIN_PASSWORD="${ADMIN_PASSWORD:-Riau12345!}"
exec unshare -rn sh -c '
set -u
ip link set lo up
PORT=3101
D=/tmp/offline-data
rm -rf $D && mkdir -p $D && cp -r data/. $D/ && rm -rf $D/auto-backups
export WISATA_LOCAL_MODE=true LOCAL_DATA_DIR=$D LOCAL_DATABASE_PATH=$D/wisata-riau.db LOCAL_MEDIA_DIR=$D/media PORT=$PORT
export TEST_BASE_URL=http://localhost:$PORT BASE=http://localhost:$PORT TEST_ADMIN_EMAIL=$ADMIN_EMAIL TEST_ADMIN_PASSWORD=$ADMIN_PASSWORD
export PLAYWRIGHT_MODULE=${PLAYWRIGHT_MODULE:-/opt/playwright-mcp/node_modules/playwright/index.mjs} CHROMIUM_PATH=${CHROMIUM_PATH:-/usr/bin/chromium}
FAIL=0
step() { printf "\n=== %s\n" "$1"; }
start_server() { setsid node scripts/local.mjs start > /tmp/offline-server.log 2>&1 & SERVER=$!; i=0; until curl -s -m 2 -o /dev/null localhost:$PORT/api/regions?limit=1; do i=$((i+1)); [ $i -gt 90 ] && { echo "server did not start"; tail -20 /tmp/offline-server.log; exit 1; }; sleep 1; done; }
stop_server() { kill -TERM -- -$SERVER 2>/dev/null; sleep 4; kill -KILL -- -$SERVER 2>/dev/null; sleep 1; }
run() { name=$1; shift; step "$name"; "$@" 2>&1 | grep -E "^(# (pass|fail)|not ok|ok |PASS|FAIL|    error|  error)" | grep -v "^# pass 0" ; [ "${PIPESTATUS:-0}" ] ; }

step "network is really blocked"
if curl -s -m 4 -o /dev/null https://example.com; then echo "OUTBOUND NETWORK STILL WORKS - abort"; exit 1; else echo "outbound requests fail (loopback only)"; fi
start_server
for t in admin-auth admin-crud destination-view dashboard destination-location sprint3-api tourism-statistics image-validation sprint5-workflow auth-matrix approval-workflows demo-manager main-admin-regression no-external-runtime; do
  step "node --test tests/$t.test.mjs"
  OUT=$(node --test --test-reporter=tap tests/$t.test.mjs 2>&1); echo "$OUT" | grep -E "^# (pass|fail)|^not ok"; echo "$OUT" | grep -q "^# fail 0" || FAIL=1
done
step "persistence + upload, then application restart"
node tests/persistence-restart.mjs edit 2>&1 | grep -E "^ok|Error|rror:" || FAIL=1
node tests/media-persistence.mjs upload 2>&1 | grep -E "^ok|rror:" || FAIL=1
node -e "
import(\"./tests/_helpers.mjs\").then(async (h) => { const l = await h.destLogin(\"manager.muara@wisatariau.local\", \"RiauManager123!\"); const a = await h.adminLogin(); require(\"fs\").writeFileSync(\"/tmp/offline-cookies.json\", JSON.stringify({ d: l.cookie, a })) })" 2>&1 | tail -2
stop_server
echo "server stopped; restarting"
start_server
node -e "
import(\"./tests/_helpers.mjs\").then(async (h) => { const c = JSON.parse(require(\"fs\").readFileSync(\"/tmp/offline-cookies.json\")); const d = await h.call(\"/manage\", { headers: { Cookie: c.d } }); const a = await h.j(c.a, \"GET\", \"/api/admins/me\"); console.log(d.status === 200 && a.body.user ? \"ok - sessions survive the restart\" : \"FAIL - sessions lost\", d.status) })" 2>&1 | grep -E "ok -|FAIL" || FAIL=1
node tests/persistence-restart.mjs verify 2>&1 | grep -E "^ok|rror:" || FAIL=1
node tests/media-persistence.mjs verify 2>&1 | grep -E "^ok|rror:" || FAIL=1
node tests/media-persistence.mjs replace 2>&1 | grep -E "^ok|rror:" || FAIL=1
node tests/media-persistence.mjs cleanup 2>&1 | grep -E "^ok|rror:" || FAIL=1
node tests/persistence-restart.mjs restore 2>&1 | grep -E "^ok|rror:" || FAIL=1
step "node tests/offline-verification.mjs (real browser, all non-localhost traffic blocked and counted)"
OUT=$(node tests/offline-verification.mjs 2>&1); echo "$OUT" | tail -45 | cut -c1-200
echo "$OUT" | grep -q "^PASS" || { echo "no PASS lines: the browser script did not run"; FAIL=1; }
echo "$OUT" | grep -q "^FAIL" && FAIL=1
stop_server
step "RESULT"
[ $FAIL -eq 0 ] && echo "OFFLINE RUN: ALL PASSED" || echo "OFFLINE RUN: FAILURES (see above)"
exit $FAIL
'
