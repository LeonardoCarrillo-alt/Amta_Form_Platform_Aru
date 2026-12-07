/**
 * Cliente DynamoDB compartido y helpers de acceso.
 *
 * Las funciones Lambda no crean clientes propios: reutilizan este documento
 * client (una instancia por contenedor). Los nombres de tabla se resuelven
 * desde variables de entorno inyectadas por SAM (design.md §2.3).
 */

import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import {
  BatchWriteCommand,
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  QueryCommand,
  ScanCommand,
  TransactWriteCommand,
  UpdateCommand,
  type BatchWriteCommandInput,
  type GetCommandInput,
  type PutCommandInput,
  type QueryCommandInput,
  type ScanCommandInput,
  type TransactWriteCommandInput,
  type UpdateCommandInput,
  type UpdateCommandOutput,
} from '@aws-sdk/lib-dynamodb';
import { isLocalMode, LOCAL_DYNAMODB_ENDPOINT } from './local';
import type { NombreTabla } from './types';

const endpoint =
  process.env.DYNAMODB_ENDPOINT || (isLocalMode() ? LOCAL_DYNAMODB_ENDPOINT : undefined);

const baseClient = endpoint ? new DynamoDBClient({ endpoint }) : new DynamoDBClient({});

export const ddb = DynamoDBDocumentClient.from(baseClient, {
  marshallOptions: {
    // Evita fallos al enviar campos opcionales en `undefined`.
    removeUndefinedValues: true,
    convertEmptyValues: false,
  },
});

/** Variable de entorno que contiene el nombre físico de cada tabla. */
export const TABLE_ENV: Record<NombreTabla, string> = {
  lexico: 'TABLE_LEXICO',
  usuarios: 'TABLE_USUARIOS',
  lotes: 'TABLE_LOTES',
  respuestas: 'TABLE_RESPUESTAS',
  revisiones: 'TABLE_REVISIONES',
  asignaciones: 'TABLE_ASIGNACIONES',
  idempotency: 'TABLE_IDEMPOTENCY',
};

/** Resuelve el nombre físico de una tabla desde el entorno. */
export function table(name: NombreTabla): string {
  const envKey = TABLE_ENV[name];
  const value = process.env[envKey];
  if (!value) {
    throw new Error(`Falta la variable de entorno ${envKey} (tabla "${name}").`);
  }
  return value;
}

export type DocumentClient = DynamoDBDocumentClient;

export async function getItem<T>(
  params: GetCommandInput,
  client: DocumentClient = ddb,
): Promise<T | undefined> {
  const result = await client.send(new GetCommand(params));
  return result.Item as T | undefined;
}

export async function putItem(
  params: PutCommandInput,
  client: DocumentClient = ddb,
): Promise<void> {
  await client.send(new PutCommand(params));
}

export async function updateItem(
  params: UpdateCommandInput,
  client: DocumentClient = ddb,
): Promise<UpdateCommandOutput> {
  return client.send(new UpdateCommand(params));
}

export interface QueryResult<T> {
  items: T[];
  lastEvaluatedKey?: Record<string, unknown>;
}

export async function query<T>(
  params: QueryCommandInput,
  client: DocumentClient = ddb,
): Promise<QueryResult<T>> {
  const result = await client.send(new QueryCommand(params));
  return {
    items: (result.Items ?? []) as T[],
    ...(result.LastEvaluatedKey ? { lastEvaluatedKey: result.LastEvaluatedKey } : {}),
  };
}

/** Pagina una Query hasta agotar `LastEvaluatedKey`. */
export async function queryAll<T>(
  params: QueryCommandInput,
  client: DocumentClient = ddb,
): Promise<T[]> {
  const items: T[] = [];
  let startKey: Record<string, unknown> | undefined;
  do {
    const page = await query<T>(
      startKey ? { ...params, ExclusiveStartKey: startKey } : params,
      client,
    );
    items.push(...page.items);
    startKey = page.lastEvaluatedKey;
  } while (startKey);
  return items;
}

export interface ScanResult<T> {
  items: T[];
  lastEvaluatedKey?: Record<string, unknown>;
}

/** Ejecuta un Scan con paginación. */
export async function scan<T>(
  params: ScanCommandInput,
  client: DocumentClient = ddb,
): Promise<ScanResult<T>> {
  const result = await client.send(new ScanCommand(params));
  return {
    items: (result.Items ?? []) as T[],
    ...(result.LastEvaluatedKey ? { lastEvaluatedKey: result.LastEvaluatedKey } : {}),
  };
}

export async function transactWrite(
  params: TransactWriteCommandInput,
  client: DocumentClient = ddb,
): Promise<void> {
  await client.send(new TransactWriteCommand(params));
}

export async function batchWrite(
  params: BatchWriteCommandInput,
  client: DocumentClient = ddb,
): Promise<Record<string, unknown> | undefined> {
  const result = await client.send(new BatchWriteCommand(params));
  return result.UnprocessedItems as Record<string, unknown> | undefined;
}

/** Fecha actual en ISO 8601 UTC. */
export function nowIso(): string {
  return new Date().toISOString();
}

/** Convierte una fecha a Unix epoch seconds (entero, para TTL de DynamoDB). */
export function toEpochSeconds(date: Date = new Date()): number {
  return Math.floor(date.getTime() / 1000);
}

/** True si el error es un fallo de condición de DynamoDB. */
export function isConditionalCheckFailed(error: unknown): boolean {
  const candidate = error as { name?: string; __type?: string } | undefined;
  return (
    candidate?.name === 'ConditionalCheckFailedException' ||
    candidate?.__type?.endsWith('ConditionalCheckFailedException') === true
  );
}

/** True si el error es una transacción cancelada por DynamoDB. */
export function isTransactionCanceled(error: unknown): boolean {
  const candidate = error as { name?: string; __type?: string } | undefined;
  return (
    candidate?.name === 'TransactionCanceledException' ||
    candidate?.__type?.endsWith('TransactionCanceledException') === true
  );
}

/** True si una transacción cancelada falló por una condición no cumplida. */
export function transactionHadConditionalFailure(error: unknown): boolean {
  if (!isTransactionCanceled(error)) {
    return false;
  }
  const reasons = (error as { CancellationReasons?: Array<{ Code?: string }> }).CancellationReasons;
  return Array.isArray(reasons) && reasons.some((reason) => reason.Code === 'ConditionalCheckFailed');
}

/**
 * Códigos de cancelación de una `TransactionCanceledException`, en el mismo
 * orden en que se enviaron las acciones. Devuelve `[]` si no aplica.
 */
export function cancellationCodes(error: unknown): string[] {
  if (!isTransactionCanceled(error)) {
    return [];
  }
  const reasons = (error as { CancellationReasons?: Array<{ Code?: string }> }).CancellationReasons;
  if (!Array.isArray(reasons)) {
    return [];
  }
  return reasons.map((reason) => reason.Code ?? 'None');
}
