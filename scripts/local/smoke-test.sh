#!/usr/bin/env bash
# Smoke test de solo lectura contra la API local.
# Uso: scripts/local/smoke-test.sh [url-base]
# Por defecto usa http://127.0.0.1:3000.

set -euo pipefail

API="${1:-${ARU_LOCAL_API_URL:-http://127.0.0.1:3000}}"
fails=0

check() {
  local label="$1" expected="$2"; shift 2
  local code
  code="$(curl -s -o /tmp/aru-smoke-body.json -w '%{http_code}' "$@" --max-time 30 || true)"
  if [[ ",$expected," == *",$code,"* ]]; then
    echo "OK   ${label} (${code})"
  else
    echo "FAIL ${label} (esperado ${expected}, recibido ${code})" >&2
    cat /tmp/aru-smoke-body.json >&2 || true
    fails=$((fails + 1))
  fi
}

check "GET /me" "200" "$API/me"
check "GET /batches/current" "200,404" "$API/batches/current"
check "GET /admin/lexicon" "200" -H 'x-local-groups: Admins' "$API/admin/lexicon"
check "GET /admin/metrics" "200" -H 'x-local-groups: Admins' "$API/admin/metrics"
check "GET /admin/users" "200" -H 'x-local-groups: Admins' "$API/admin/users"

if ((fails > 0)); then
  echo "Smoke test falló: ${fails} comprobación(es)." >&2
  exit 1
fi
echo "Smoke test local OK."
