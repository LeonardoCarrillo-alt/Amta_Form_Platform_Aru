#!/usr/bin/env bash
#
# Procesa un mensaje de la cola de exportación local invocando ExportFunction
# con SAM Local. Ejecutar de nuevo si la exportación deja un mensaje de
# continuación.

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
QUEUE_URL="${EXPORT_QUEUE_URL:-http://127.0.0.1:4566/000000000000/aru-export-queue-local}"
ENDPOINT="${LOCALSTACK_ENDPOINT:-http://127.0.0.1:4566}"
REGION="${AWS_REGION:-us-east-1}"

# Credenciales ficticias para la API local de LocalStack/AWS CLI.
export AWS_ACCESS_KEY_ID="${ARU_LOCAL_AWS_ACCESS_KEY_ID:-test}"
export AWS_SECRET_ACCESS_KEY="${ARU_LOCAL_AWS_SECRET_ACCESS_KEY:-test}"
unset AWS_SESSION_TOKEN
export AWS_REGION="$REGION"

message_json="$(
  aws sqs receive-message \
    --queue-url "$QUEUE_URL" \
    --endpoint-url "$ENDPOINT" \
    --region "$REGION" \
    --max-number-of-messages 1 \
    --wait-time-seconds 2 \
    --output json
)"

if [[ -z "$message_json" || "$message_json" == "{}" ]]; then
  echo "No hay mensajes en la cola de exportación."
  exit 0
fi

job_id="$(
  python3 -c 'import json,sys; d=json.load(sys.stdin); print(json.loads(d["Messages"][0]["Body"])["job_id"])' \
    <<<"$message_json"
)"
receipt_handle="$(
  python3 -c 'import json,sys; d=json.load(sys.stdin); print(d["Messages"][0]["ReceiptHandle"])' \
    <<<"$message_json"
)"

event_file="$(mktemp)"
python3 - "$job_id" >"$event_file" <<'PY'
import json, sys
print(json.dumps({
  "Records": [{
    "eventSource": "aws:sqs",
    "body": json.dumps({"job_id": sys.argv[1]}),
  }],
}))
PY

cd "$ROOT/backend"
"$ROOT/scripts/local/create-env.sh"
export AWS_ACCESS_KEY_ID="${ARU_LOCAL_AWS_ACCESS_KEY_ID:-test}"
export AWS_SECRET_ACCESS_KEY="${ARU_LOCAL_AWS_SECRET_ACCESS_KEY:-test}"
unset AWS_SESSION_TOKEN

export AWS_REGION="${AWS_REGION:-us-east-1}"

resultado="$(sam local invoke ExportFunction \
  --region "$REGION" \
  --env-vars env.local.json \
  --event "$event_file" 2>&1)"
echo "$resultado"

if ! grep -q '"statusCode": 200' <<<"$resultado"; then
  echo "error: ExportFunction no terminó correctamente; el mensaje NO se elimina." >&2
  # Permitir reintento inmediato en local.
  aws sqs change-message-visibility \
    --queue-url "$QUEUE_URL" \
    --endpoint-url "$ENDPOINT" \
    --region "$REGION" \
    --receipt-handle "$receipt_handle" \
    --visibility-timeout 0 >/dev/null 2>&1 || true
  rm -f "$event_file"
  exit 1
fi

aws sqs delete-message \
  --queue-url "$QUEUE_URL" \
  --endpoint-url "$ENDPOINT" \
  --region "$REGION" \
  --receipt-handle "$receipt_handle"

rm -f "$event_file"
echo "Mensaje de exportación procesado para job_id=$job_id"
