#!/usr/bin/env bash
# Detiene los contenedores locales de Aru.

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT"

if docker compose version >/dev/null 2>&1; then
  docker compose -f docker-compose.local.yml down
else
  docker-compose -f docker-compose.local.yml down
fi
