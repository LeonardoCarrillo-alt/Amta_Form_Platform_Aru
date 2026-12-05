#!/usr/bin/env bash
# Inicia el frontend Vite apuntando al proxy local same-origin.

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT/plataforma_Amta/frontend"

if [[ ! -f .env.local ]]; then
  cat > .env.local <<'EOF'
VITE_API_BASE_URL=http://127.0.0.1:8080/api
VITE_USE_MOCK_API=false
EOF
  echo "creado plataforma_Amta/frontend/.env.local para el entorno local"
fi

exec npm run dev -- --host 127.0.0.1 --port "${FRONTEND_PORT:-5173}"
