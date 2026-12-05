#!/usr/bin/env bash
# Genera backend/env.local.json con el gateway de Docker. No sobrescribe uno existente.

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT/backend"

if [[ -f env.local.json ]]; then
  exit 0
fi

gateway="$(docker network inspect bridge -f '{{range .IPAM.Config}}{{.Gateway}}{{end}}' 2>/dev/null || true)"
if [[ -z "$gateway" ]]; then
  echo "error: no se pudo obtener el gateway de la red Docker." >&2
  exit 1
fi

sed "s|__LOCAL_HOST__|${gateway}|g" env.local.example.json > env.local.json
echo "creado backend/env.local.json (gateway local ${gateway})"
