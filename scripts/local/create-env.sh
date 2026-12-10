#!/usr/bin/env bash
# Genera backend/env.local.json con el gateway de Docker. Si ya existe, solo
# agrega las claves nuevas del ejemplo sin sobrescribir valores existentes.

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT/backend"

gateway="$(docker network inspect bridge -f '{{range .IPAM.Config}}{{.Gateway}}{{end}}' 2>/dev/null || true)"
if [[ -z "$gateway" ]]; then
  echo "error: no se pudo obtener el gateway de la red Docker." >&2
  exit 1
fi

generado="$(mktemp)"
trap 'rm -f "$generado"' EXIT
sed "s|__LOCAL_HOST__|${gateway}|g" env.local.example.json > "$generado"

if [[ -f env.local.json ]]; then
  python3 - "$generado" <<'PY'
import json
import sys

with open(sys.argv[1], encoding="utf-8") as f:
    ejemplo = json.load(f)

with open("env.local.json", encoding="utf-8") as f:
    actual = json.load(f)

parametros = actual.setdefault("Parameters", {})
faltantes = {k: v for k, v in ejemplo["Parameters"].items() if k not in parametros}
if faltantes:
    parametros.update(faltantes)
    with open("env.local.json", "w", encoding="utf-8") as f:
        json.dump(actual, f, indent=2, ensure_ascii=False)
        f.write("\n")
    print("actualizado backend/env.local.json con: " + ", ".join(faltantes))
PY
  exit 0
fi

mv "$generado" env.local.json
trap - EXIT
echo "creado backend/env.local.json (gateway local ${gateway})"
