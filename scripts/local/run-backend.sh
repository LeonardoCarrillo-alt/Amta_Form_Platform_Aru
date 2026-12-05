#!/usr/bin/env bash
# Inicia la API de Aru con SAM Local y las variables locales.

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT/backend"

"$ROOT/scripts/local/create-env.sh"

# Credenciales ficticias: SAM Local las inyecta en los contenedores.
export AWS_ACCESS_KEY_ID="${ARU_LOCAL_AWS_ACCESS_KEY_ID:-test}"
export AWS_SECRET_ACCESS_KEY="${ARU_LOCAL_AWS_SECRET_ACCESS_KEY:-test}"
unset AWS_SESSION_TOKEN
export AWS_REGION="${AWS_REGION:-us-east-1}"

sam build --region us-east-1
exec sam local start-api \
  --region us-east-1 \
  --env-vars env.local.json \
  --port "${API_PORT:-3000}"
