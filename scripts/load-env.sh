#!/usr/bin/env bash
#
# Genera las variables VITE_* del frontend a partir de los outputs del stack
# SAM. El contenido se escribe en stdout; el llamador decide dónde guardarlo.
# No escribe archivos por sí mismo y nunca imprime credenciales.
#
# Uso:
#   ./scripts/load-env.sh <stack-name> [region]
#
# Ejemplo:
#   ./scripts/load-env.sh aru-dev > plataforma_Amta/frontend/.env.local
#
# Requiere AWS CLI v2 con permisos de solo lectura sobre CloudFormation.

set -euo pipefail

readonly DEFAULT_REGION="us-east-1"

usage() {
  cat >&2 <<'EOF'
Uso: ./scripts/load-env.sh <stack-name> [region]

  stack-name  Nombre del stack SAM (por ejemplo, aru-dev).
  region      Región AWS (por defecto: us-east-1).

El resultado se imprime en stdout para que el llamador decida el archivo de
destino. Este script no sobrescribe archivos locales.
EOF
}

if [[ $# -lt 1 || $# -gt 2 ]]; then
  usage
  exit 2
fi

stack_name="$1"
region="${2:-${AWS_REGION:-$DEFAULT_REGION}}"

if [[ -z "$stack_name" ]]; then
  echo "error: el nombre del stack no puede estar vacío." >&2
  exit 2
fi

if ! command -v aws >/dev/null 2>&1; then
  echo "error: AWS CLI ('aws') no está instalado o no está en PATH." >&2
  exit 1
fi

get_output() {
  local key="$1"
  local value

  if ! value="$(
    aws cloudformation describe-stacks \
      --stack-name "$stack_name" \
      --region "$region" \
      --query "Stacks[0].Outputs[?OutputKey=='${key}'].OutputValue | [0]" \
      --output text 2>/dev/null
  )"; then
    echo "error: no se pudieron leer los outputs del stack '${stack_name}' en '${region}'." >&2
    echo "       Verifica el nombre del stack, la región y las credenciales de AWS." >&2
    exit 1
  fi

  if [[ -z "$value" || "$value" == "None" ]]; then
    echo "error: el stack '${stack_name}' no expone el output '${key}'." >&2
    exit 1
  fi

  printf '%s' "$value"
}

api_base_url="$(get_output ApiBaseUrl)"
user_pool_id="$(get_output UserPoolId)"
user_pool_client_id="$(get_output UserPoolClientId)"
hosted_ui_domain="$(get_output CognitoHostedUIDomain)"

# Google solo está activo si el stack se desplegó con un GoogleClientId real.
google_client_id="$(
  aws cloudformation describe-stacks \
    --stack-name "$stack_name" \
    --region "$region" \
    --query "Stacks[0].Parameters[?ParameterKey=='GoogleClientId'].ParameterValue | [0]" \
    --output text 2>/dev/null || true
)"
google_enabled=false
if [[ -n "$google_client_id" && "$google_client_id" != "None" && "$google_client_id" != "replace-with-google-client-id" ]]; then
  google_enabled=true
fi

cat <<EOF
VITE_API_BASE_URL=${api_base_url}
VITE_COGNITO_USER_POOL_ID=${user_pool_id}
VITE_COGNITO_USER_POOL_CLIENT_ID=${user_pool_client_id}
VITE_COGNITO_HOSTED_UI_DOMAIN=${hosted_ui_domain}
VITE_COGNITO_GOOGLE=${google_enabled}
EOF
