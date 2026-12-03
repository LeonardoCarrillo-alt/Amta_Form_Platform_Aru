/**
 * T3.2 — limpieza de lotes vencidos y compensación de lotes fallidos.
 */

import {
  cancellationCodes,
  ddb,
  isConditionalCheckFailed,
  isTransactionCanceled,
  queryAll,
  table,
  transactWrite,
  updateItem,
  type DocumentClient,
} from '../../lib/dynamo';
import type { LoteItem } from '../../lib/types';

export const DEFAULT_EXPIRY_HOURS = 72;
export const PARES_POR_TRANSACCION = 24;

export interface BatchCleanupDeps {
  client?: DocumentClient;
  now?: () => Date;
  expiryHours?: number;
}

export interface CleanupResult {
  lotes_revisados: number;
  vencidos: number;
  fallidos_compensados: number;
  reservas_liberadas: number;
  errores: number;
}

function resolverExpiry(deps: BatchCleanupDeps): number {
  if (deps.expiryHours !== undefined) {
    return deps.expiryHours;
  }
  const parsed = Number(process.env.BATCH_EXPIRY_HOURS);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_EXPIRY_HOURS;
}

function enBloques<T>(items: T[], tamano: number): T[][] {
  const bloques: T[][] = [];
  for (let i = 0; i < items.length; i += tamano) {
    bloques.push(items.slice(i, i + tamano));
  }
  return bloques;
}

async function consultarLotes(
  now: Date,
  expiryHours: number,
  client: DocumentClient,
): Promise<LoteItem[]> {
  const cutoff = new Date(now.getTime() - expiryHours * 60 * 60 * 1000).toISOString();

  // Tres Queries separadas: el PK del GSI no admite IN.
  const [activos, provisionando, fallidos] = await Promise.all([
    queryAll<LoteItem>(
      {
        TableName: table('lotes'),
        IndexName: 'estado-ultima_actividad-index',
        KeyConditionExpression: 'estado = :estado AND ultima_actividad < :cutoff',
        ExpressionAttributeValues: { ':estado': 'activo', ':cutoff': cutoff },
      },
      client,
    ),
    queryAll<LoteItem>(
      {
        TableName: table('lotes'),
        IndexName: 'estado-ultima_actividad-index',
        KeyConditionExpression: 'estado = :estado AND ultima_actividad < :cutoff',
        ExpressionAttributeValues: { ':estado': 'provisionando', ':cutoff': cutoff },
      },
      client,
    ),
    queryAll<LoteItem>(
      {
        TableName: table('lotes'),
        IndexName: 'estado-ultima_actividad-index',
        KeyConditionExpression: 'estado = :estado',
        ExpressionAttributeValues: { ':estado': 'fallido' },
      },
      client,
    ),
  ]);

  const porId = new Map<string, LoteItem>();
  for (const lote of [...activos, ...provisionando, ...fallidos]) {
    porId.set(lote.lote_id, lote);
  }
  return [...porId.values()];
}

function accionesPar(userId: string, palabraId: string) {
  return [
    {
      Update: {
        TableName: table('asignaciones'),
        Key: { user_id: userId, palabra_id: palabraId },
        UpdateExpression: 'SET estado = :liberada',
        ConditionExpression: 'estado = :asignada',
        ExpressionAttributeValues: { ':liberada': 'liberada', ':asignada': 'asignada' },
      },
    },
    {
      Update: {
        TableName: table('lexico'),
        Key: { palabra_id: palabraId },
        UpdateExpression: 'SET reservas_activas = reservas_activas - :uno',
        ConditionExpression: 'reservas_activas >= :uno',
        ExpressionAttributeValues: { ':uno': 1 },
      },
    },
  ];
}

/**
 * Compensa un bloque de pares. Si una condición falla (asignación ya
 * respondida o liberada), reintenta par por par para no bloquear al resto.
 */
async function compensarBloque(
  userId: string,
  palabraIds: string[],
  client: DocumentClient,
): Promise<number> {
  if (palabraIds.length === 0) {
    return 0;
  }

  try {
    await transactWrite(
      { TransactItems: palabraIds.flatMap((id) => accionesPar(userId, id)) },
      client,
    );
    return palabraIds.length;
  } catch (error) {
    if (!isTransactionCanceled(error)) {
      throw error;
    }
  }

  let liberadas = 0;
  for (const palabraId of palabraIds) {
    try {
      await transactWrite({ TransactItems: accionesPar(userId, palabraId) }, client);
      liberadas += 1;
    } catch (error) {
      if (!isTransactionCanceled(error)) {
        throw error;
      }
      // El par ya no estaba "asignada" o no tenía reserva: no se toca.
    }
  }
  return liberadas;
}

async function procesarLote(
  lote: LoteItem,
  deps: BatchCleanupDeps,
): Promise<{ nuevoEstado: 'vencido' | 'fallido_compensado'; liberadas: number }> {
  const client = deps.client ?? ddb;
  const adquiridas = Math.max(
    0,
    Math.min(lote.palabras_adquiridas ?? 0, lote.palabra_ids.length),
  );
  const palabraIds = [...new Set(lote.palabra_ids.slice(0, adquiridas))];

  let liberadas = 0;
  for (const bloque of enBloques(palabraIds, PARES_POR_TRANSACCION)) {
    liberadas += await compensarBloque(lote.user_id, bloque, client);
  }

  // active_batch_id se limpia solo después de compensar todas las reservas.
  try {
    await updateItem(
      {
        TableName: table('usuarios'),
        Key: { user_id: lote.user_id },
        UpdateExpression: 'SET active_batch_id = :nulo',
        ConditionExpression: 'active_batch_id = :lote',
        ExpressionAttributeValues: { ':nulo': null, ':lote': lote.lote_id },
      },
      client,
    );
  } catch (error) {
    if (!isConditionalCheckFailed(error)) {
      throw error;
    }
  }

  const nuevoEstado = lote.estado === 'fallido' ? 'fallido_compensado' : 'vencido';
  try {
    await updateItem(
      {
        TableName: table('lotes'),
        Key: { lote_id: lote.lote_id },
        UpdateExpression: 'SET estado = :nuevo',
        ConditionExpression: 'estado = :anterior',
        ExpressionAttributeValues: { ':nuevo': nuevoEstado, ':anterior': lote.estado },
      },
      client,
    );
  } catch (error) {
    if (!isConditionalCheckFailed(error)) {
      throw error;
    }
  }

  return { nuevoEstado, liberadas };
}

export async function limpiarLotesVencidos(
  deps: BatchCleanupDeps = {},
): Promise<CleanupResult> {
  const client = deps.client ?? ddb;
  const now = deps.now ? deps.now() : new Date();
  const expiryHours = resolverExpiry(deps);
  const lotes = await consultarLotes(now, expiryHours, client);

  const resultado: CleanupResult = {
    lotes_revisados: lotes.length,
    vencidos: 0,
    fallidos_compensados: 0,
    reservas_liberadas: 0,
    errores: 0,
  };

  for (const lote of lotes) {
    try {
      const { nuevoEstado, liberadas } = await procesarLote(lote, deps);
      if (nuevoEstado === 'vencido') {
        resultado.vencidos += 1;
      } else {
        resultado.fallidos_compensados += 1;
      }
      resultado.reservas_liberadas += liberadas;
    } catch (error) {
      resultado.errores += 1;
      console.error(
        JSON.stringify({
          level: 'error',
          msg: 'batch-cleanup: fallo al procesar lote',
          lote_id: lote.lote_id,
          error: error instanceof Error ? error.message : String(error),
          codigos: cancellationCodes(error),
        }),
      );
    }
  }

  return resultado;
}
