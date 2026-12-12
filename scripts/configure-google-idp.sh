#!/usr/bin/env bash
#
# Configura el Identity Provider de Google en Cognito después del despliegue.
# El client secret se lee de SSM Parameter Store (SecureString) y nunca se
# imprime ni se guarda en el repositorio.
#
# Uso:
#   ./scripts/configure-google-idp.sh <stack-name> [region]
#
# Requiere AWS CLI v2 y permisos para CloudFormation, SSM y Cognito.

set -euo pipefail

readonly DEFAULT_REGION="us-east-2"
readonly PROVIDER_NAME="Google"
readonly SCOPES="openid email profile"

usage() {
  cat >&2 <<'EOF'
Uso: ./scripts/configure-google-idp.sh <stack-name> [region]

  stack-name  Stack SAM desplegado (por ejemplo, aru-dev).
  region      Región AWS (por defecto: us-east-2).

El client ID se lee del parámetro GoogleClientId del stack. El client secret
se lee del parámetro SSM indicado por GoogleClientSecretParameterName
(por defecto /aru/google/client_secret). No se imprimen secretos.
EOF
}

if [[ $# -lt 1 || $# -gt 2 ]]; then
  usage
  exit 2
fi

stack_name="$1"
region="${2:-${AWS_REGION:-$DEFAULT_REGION}}"

if ! command -v aws >/dev/null 2>&1; then
  echo "error: AWS CLI ('aws') no está instalado o no está en PATH." >&2
  exit 1
fi

stack_param() {
  local key="$1"
  aws cloudformation describe-stacks \
    --stack-name "$stack_name" \
    --region "$region" \
    --query "Stacks[0].Parameters[?ParameterKey=='${key}'].ParameterValue | [0]" \
    --output text
}

stack_output() {
  local key="$1"
  aws cloudformation describe-stacks \
    --stack-name "$stack_name" \
    --region "$region" \
    --query "Stacks[0].Outputs[?OutputKey=='${key}'].OutputValue | [0]" \
    --output text
}

user_pool_id="$(stack_output UserPoolId)"
client_id="$(stack_param GoogleClientId)"
secret_path="$(stack_param GoogleClientSecretParameterName)"

if [[ -z "$user_pool_id" || "$user_pool_id" == "None" ]]; then
  echo "error: el stack no expone UserPoolId." >&2
  exit 1
fi
if [[ -z "$client_id" || "$client_id" == "None" ]]; then
  echo "error: falta el parámetro GoogleClientId en el stack." >&2
  exit 1
fi
if [[ -z "$secret_path" || "$secret_path" == "None" ]]; then
  echo "error: falta el parámetro GoogleClientSecretParameterName en el stack." >&2
  exit 1
fi

if ! client_secret="$(
  aws ssm get-parameter \
    --name "$secret_path" \
    --with-decryption \
    --region "$region" \
    --query Parameter.Value \
    --output text 2>/dev/null
)"; then
  echo "error: no se pudo leer el secreto en SSM '${secret_path}'." >&2
  echo "       Créalo como SecureString antes de ejecutar este script." >&2
  exit 1
fi

if [[ -z "$client_secret" || "$client_secret" == "None" ]]; then
  echo "error: el secreto en SSM '${secret_path}' está vacío." >&2
  exit 1
fi

provider_exists="$(
  aws cognito-idp list-identity-providers \
    --user-pool-id "$user_pool_id" \
    --region "$region" \
    --query "Providers[?ProviderName=='${PROVIDER_NAME}'].ProviderName | [0]" \
    --output text
)"

provider_details="client_id=${client_id},client_secret=${client_secret},authorize_scopes=${SCOPES}"

if [[ -n "$provider_exists" && "$provider_exists" != "None" ]]; then
  aws cognito-idp update-identity-provider \
    --user-pool-id "$user_pool_id" \
    --provider-name "$PROVIDER_NAME" \
    --provider-details "$provider_details" \
    --region "$region" >/dev/null
  echo "Identity Provider '${PROVIDER_NAME}' actualizado en ${user_pool_id}."
else
  aws cognito-idp create-identity-provider \
    --user-pool-id "$user_pool_id" \
    --provider-name "$PROVIDER_NAME" \
    --provider-type Google \
    --provider-details "$provider_details" \
    --region "$region" >/dev/null
  echo "Identity Provider '${PROVIDER_NAME}' creado en ${user_pool_id}."
fi

echo "Google OAuth configurado. Activa VITE_COGNITO_GOOGLE=true en Cloudflare Pages y vuelve a publicar (ver docs/despliegue.md)."
