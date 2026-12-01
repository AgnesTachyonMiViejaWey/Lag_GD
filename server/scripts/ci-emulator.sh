#!/usr/bin/env bash
# Se ejecuta dentro de "firebase emulators:exec": primero el código directo, luego en el runtime de Workers.
set -euo pipefail
echo "=== 1. Emulador de Firestore ==="
node --test --test-concurrency=1 --test-reporter=spec test/worker.test.mjs

echo "=== 2. Runtime de Workers (wrangler dev) + emulador ==="
cat > .dev.vars <<VARS
FIREBASE_PROJECT_ID=demo-s0
EMULATOR_HOST=127.0.0.1:8080
JWKS_URL=http://127.0.0.1:8788/jwks
S0_ALLOW_SEED=1
VARS
npx -y wrangler@4.20.0 dev --port 8787 --ip 127.0.0.1 > wrangler.log 2>&1 &
trap 'kill $! 2>/dev/null || true; rm -f .dev.vars' EXIT
for i in $(seq 1 90); do curl -s -o /dev/null http://127.0.0.1:8787/ && break; sleep 2; done
curl -s -o /dev/null http://127.0.0.1:8787/ || { cat wrangler.log; exit 1; }
status=0
BASE_URL=http://127.0.0.1:8787 node --test --test-concurrency=1 --test-reporter=spec test/worker.test.mjs || status=$?
echo "--- registro de wrangler (final) ---"; tail -n 25 wrangler.log
exit $status
