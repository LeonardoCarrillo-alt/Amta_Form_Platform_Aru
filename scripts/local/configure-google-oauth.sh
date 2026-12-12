#!/usr/bin/env bash
#
# Guarda el Client ID y el Client Secret de Google para el login local.
# El secret se pide de forma oculta y el archivo queda con permisos 600.
#
# Uso:
#   ./scripts/local/configure-google-oauth.sh

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
CONFIG="$ROOT/scripts/local/google-oauth.local.json"

if [[ -f "$CONFIG" ]]; then
  read -rp "Ya existe ${CONFIG}. ¿Sobrescribir? [s/N] " answer
  if [[ ! "$answer" =~ ^[sSyY]$ ]]; then
    echo "Cancelado."
    exit 0
  fi
fi

read -rp "Google Client ID: " CLIENT_ID
read -rsp "Google Client Secret: " CLIENT_SECRET
echo
read -rp "Correos con rol Admin (separados por coma, opcional): " ADMINS
read -rp "Correos con rol Reviewer (separados por coma, opcional): " REVIEWERS

CONFIG_PATH="$CONFIG" \
CLIENT_ID="$CLIENT_ID" \
CLIENT_SECRET="$CLIENT_SECRET" \
ADMINS="$ADMINS" \
REVIEWERS="$REVIEWERS" \
python3 - <<'PY'
import json
import os

def lista(valor):
    return [item.strip().lower() for item in (valor or '').split(',') if item.strip()]

ruta = os.environ['CONFIG_PATH']
datos = {
    'clientId': os.environ['CLIENT_ID'].strip(),
    'clientSecret': os.environ['CLIENT_SECRET'].strip(),
    'admins': lista(os.environ.get('ADMINS')),
    'reviewers': lista(os.environ.get('REVIEWERS')),
    'requireSession': True,
}
with open(ruta, 'w', encoding='utf-8') as archivo:
    json.dump(datos, archivo, ensure_ascii=False, indent=2)
    archivo.write('\n')
os.chmod(ruta, 0o600)
print(f'Configuración guardada en {ruta}')
PY

unset CLIENT_SECRET

cat <<EOF

Siguiente paso:
  1. Agrega VITE_AUTH_MODE=local-google en plataforma_Amta/frontend/.env.local
  2. Reinicia el proxy y Vite
  3. Abre http://127.0.0.1:8080 y pulsa «Continuar con Google»
EOF
