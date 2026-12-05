/**
 * Detección de ejecución local con SAM CLI.
 *
 * Solo se considera local cuando SAM CLI inyecta AWS_SAM_LOCAL=true y el
 * entorno explícito es "local". En AWS Lambda normal ninguna de esas señales
 * está presente.
 */

export const LOCAL_DYNAMODB_ENDPOINT = 'http://127.0.0.1:8000';
export const LOCALSTACK_ENDPOINT = 'http://127.0.0.1:4566';

export function isLocalMode(): boolean {
  return process.env.AWS_SAM_LOCAL === 'true' && process.env.ENVIRONMENT === 'local';
}
