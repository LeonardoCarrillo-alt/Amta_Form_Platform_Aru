#!/usr/bin/env bash
#
# Arranca DynamoDB Local + LocalStack (S3/SQS) e inicializa tablas y datos.
# No despliega nada en AWS y no sobrescribe env.local.json si ya existe.

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT"

if ! command -v docker >/dev/null 2>&1; then
  echo "error: Docker no está instalado o no está en PATH." >&2
  exit 1
fi

if ! docker compose version >/dev/null 2>&1 && ! docker-compose version >/dev/null 2>&1; then
  echo "error: se requiere Docker Compose v2 o docker-compose." >&2
  exit 1
fi

compose() {
  if docker compose version >/dev/null 2>&1; then
    docker compose -f docker-compose.local.yml "$@"
  else
    docker-compose -f docker-compose.local.yml "$@"
  fi
}

compose up -d

cd backend
"$ROOT/scripts/local/create-env.sh"
node scripts/local-init.mjs

echo
echo "Servicios locales listos."
echo "Ahora ejecuta, en terminales separadas:"
echo "  scripts/local/run-backend.sh"
echo "  scripts/local/run-frontend.sh"
echo "  scripts/local/run-proxy.sh"
