/**
 * Idempotencia atómica para `POST /responses` (design.md §3.7 y §4.3, A-06).
 *
 * Garantía: `PutItem` condicional con `attribute_not_exists(idempotency_key)`.
 * Si llegan dos peticiones con la misma clave, solo una adquiere el registro;
 * la otra se compara mediante `request_hash` para distinguir un reintento
 * legítimo (replay) de una reutilización de clave con otro contenido (409).
 */

import { createHash } from 'node:crypto';
import { GetCommand, PutCommand } from '@aws-sdk/lib-dynamodb';
import { isConditionalCheckFailed, table, toEpochSeconds, type DocumentClient } from './dynamo';
import { ddb } from './dynamo';
import type { IdempotencyItem } from './types';

export type IdempotencyStatus = 'acquired' | 'replay' | 'conflict';

export interface IdempotencyOutcome {
  status: IdempotencyStatus;
  /** respuesta_id original (presente en replay y conflict). */
  respuestaId?: string;
}

export const DEFAULT_IDEMPOTENCY_TTL_SECONDS = 24 * 60 * 60; // 24 h

/** Serialización determinista: ordena claves recursivamente. */
function sortValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sortValue);
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (value && typeof value === 'object') {
    const source = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(source).sort()) {
      const item = source[key];
      if (item === undefined) {
        continue;
      }
      sorted[key] = sortValue(item);
    }
    return sorted;
  }
  return value;
}

/** JSON estable para hashear el body sin depender del orden de claves. */
export function stableStringify(value: unknown): string {
  return JSON.stringify(sortValue(value));
}

/** SHA-256 hexadecimal del body, independiente del orden de claves. */
export function hashRequestBody(body: unknown): string {
  return createHash('sha256').update(stableStringify(body)).digest('hex');
}

export interface AcquireIdempotencyParams {
  key: string;
  respuestaId: string;
  requestBody: unknown;
  /** Default: 24 h. */
  ttlSeconds?: number;
  /** Default: tabla resuelta desde TABLE_IDEMPOTENCY. */
  tableName?: string;
  /** Default: documento client compartido (inyectable en tests). */
  client?: DocumentClient;
  /** Fecha de referencia (inyectable en tests). */
  now?: Date;
}

/**
 * Intenta adquirir la clave de idempotencia.
 * - `acquired`: es la primera vez, se puede continuar con el guardado.
 * - `replay`: reintento con el mismo body; devolver la respuesta original.
 * - `conflict`: misma clave con body distinto; responder 409.
 */
export async function acquireIdempotency(
  params: AcquireIdempotencyParams,
): Promise<IdempotencyOutcome> {
  const client = params.client ?? ddb;
  const tableName = params.tableName ?? table('idempotency');
  const requestHash = hashRequestBody(params.requestBody);
  const now = params.now ?? new Date();
  const ttlSeconds = params.ttlSeconds ?? DEFAULT_IDEMPOTENCY_TTL_SECONDS;

  const item: IdempotencyItem = {
    idempotency_key: params.key,
    respuesta_id: params.respuestaId,
    request_hash: requestHash,
    expires_at: toEpochSeconds(new Date(now.getTime() + ttlSeconds * 1000)),
  };

  try {
    await client.send(
      new PutCommand({
        TableName: tableName,
        Item: item,
        ConditionExpression: 'attribute_not_exists(idempotency_key)',
      }),
    );
    return { status: 'acquired' };
  } catch (error) {
    if (!isConditionalCheckFailed(error)) {
      throw error;
    }
  }

  const existing = await client.send(
    new GetCommand({ TableName: tableName, Key: { idempotency_key: params.key } }),
  );
  const stored = existing.Item as IdempotencyItem | undefined;

  if (!stored) {
    // El registro condicional falló pero ya no está (p. ej. expirado por TTL).
    // No se puede verificar; se trata como conflicto para no duplicar datos.
    return { status: 'conflict' };
  }

  if (stored.request_hash !== requestHash) {
    return { status: 'conflict', respuestaId: stored.respuesta_id };
  }

  return { status: 'replay', respuestaId: stored.respuesta_id };
}
