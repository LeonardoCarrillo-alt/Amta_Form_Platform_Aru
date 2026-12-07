#!/usr/bin/env bash
# Inicia el proxy same-origin que une Vite (5173) y SAM Local (3000).

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT"

exec node scripts/local/dev-proxy.mjs
