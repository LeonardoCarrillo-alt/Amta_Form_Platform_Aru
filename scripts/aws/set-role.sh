#!/usr/bin/env bash
#
# Asigna (o quita) un rol de Aru a un usuario ya registrado en Cognito.
# Los roles son los grupos del User Pool: Admins, Reviewers y Collaborators.
# Toda persona que se registra entra como Collaborators automáticamente;
# este script la sube a revisor o administrador.
#
# Uso:
#   scripts/aws/set-role.sh <correo> <Admins|Reviewers|Collaborators> [--quitar]
#   scripts/aws/set-role.sh --listar
#
# Opciones de entorno:
#   ARU_STACK   Stack SAM (por defecto: aru-dev)
#   AWS_REGION  Región (por defecto: us-east-2)
#
# Requiere AWS CLI v2 con credenciales de la cuenta del proyecto y permisos
# para CloudFormation (lectura) y Cognito (list-users, admin-*-group).
# No imprime contraseñas ni tokens.

set -euo pipefail

STACK="${ARU_STACK:-aru-dev}"
REGION="${AWS_REGION:-us-east-2}"

usage() {
  cat >&2 <<'EOF'
Uso:
  scripts/aws/set-role.sh <correo> <Admins|Reviewers|Collaborators> [--quitar]
  scripts/aws/set-role.sh --listar

Ejemplos:
  scripts/aws/set-role.sh ana@empresa.com Admins        # administradora
  scripts/aws/set-role.sh luis@empresa.com Reviewers    # revisor
  scripts/aws/set-role.sh luis@empresa.com Reviewers --quitar
  ARU_STACK=aru-prod scripts/aws/set-role.sh ana@empresa.com Admins

La persona debe haberse registrado antes en la página (correo o Google).
Después de cambiar el rol, debe cerrar sesión y volver a entrar.
EOF
}

if ! command -v aws >/dev/null 2>&1; then
  echo "error: AWS CLI ('aws') no está instalado o no está en PATH." >&2
  exit 1
fi

user_pool_id="$(
  aws cloudformation describe-stacks \
    --stack-name "$STACK" \
    --region "$REGION" \
    --query "Stacks[0].Outputs[?OutputKey=='UserPoolId'].OutputValue | [0]" \
    --output text 2>/dev/null || true
)"
if [[ -z "$user_pool_id" || "$user_pool_id" == "None" ]]; then
  echo "error: no se encontró el User Pool del stack '${STACK}' en ${REGION}." >&2
  echo "       ¿Está desplegado? ¿Las credenciales de AWS son de la cuenta correcta?" >&2
  exit 1
fi

if [[ "${1:-}" == "--listar" ]]; then
  echo "Usuarios del User Pool ${user_pool_id} (stack ${STACK}):"
  aws cognito-idp list-users \
    --user-pool-id "$user_pool_id" \
    --region "$REGION" \
    --query "Users[].[Username, Attributes[?Name=='email'].Value | [0], UserStatus]" \
    --output text |
    while IFS=$'\t' read -r username email status; do
      groups="$(
        aws cognito-idp admin-list-groups-for-user \
          --user-pool-id "$user_pool_id" \
          --username "$username" \
          --region "$REGION" \
          --query "Groups[].GroupName" \
          --output text
      )"
      printf '  %-36s %-14s %s\n' "${email:-$username}" "$status" "${groups:-(sin grupo)}"
    done
  exit 0
fi

if [[ $# -lt 2 || $# -gt 3 ]]; then
  usage
  exit 2
fi

email="$(printf '%s' "$1" | tr '[:upper:]' '[:lower:]')"
group="$2"
action="agregar"
if [[ "${3:-}" == "--quitar" ]]; then
  action="quitar"
elif [[ -n "${3:-}" ]]; then
  usage
  exit 2
fi

case "$group" in
  Admins | Reviewers | Collaborators) ;;
  *)
    echo "error: rol inválido '${group}'. Usa Admins, Reviewers o Collaborators." >&2
    exit 2
    ;;
esac

# Una persona puede tener dos usuarios con el mismo correo (correo y Google):
# se aplica el rol a todos.
usernames="$(
  aws cognito-idp list-users \
    --user-pool-id "$user_pool_id" \
    --region "$REGION" \
    --filter "email = \"${email}\"" \
    --query "Users[].Username" \
    --output text
)"
if [[ -z "$usernames" || "$usernames" == "None" ]]; then
  echo "error: no hay ningún usuario registrado con el correo ${email}." >&2
  echo "       Pídele que primero se registre en la página y vuelve a intentarlo." >&2
  exit 1
fi

for username in $usernames; do
  if [[ "$action" == "agregar" ]]; then
    aws cognito-idp admin-add-user-to-group \
      --user-pool-id "$user_pool_id" \
      --username "$username" \
      --group-name "$group" \
      --region "$REGION"
  else
    aws cognito-idp admin-remove-user-from-group \
      --user-pool-id "$user_pool_id" \
      --username "$username" \
      --group-name "$group" \
      --region "$REGION"
  fi
  groups="$(
    aws cognito-idp admin-list-groups-for-user \
      --user-pool-id "$user_pool_id" \
      --username "$username" \
      --region "$REGION" \
      --query "Groups[].GroupName" \
      --output text
  )"
  echo "${email} (${username}): ${groups:-(sin grupo)}"
done

echo "Listo. La persona debe cerrar sesión y volver a entrar para ver el cambio."
