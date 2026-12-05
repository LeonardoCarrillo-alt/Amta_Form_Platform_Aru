/**
 * T3.1 — creación y consulta de lotes (design.md §4.2).
 */

import { ApiError, ConflictError, NotFoundError } from '../../lib/errors';
import { requireActiveAccount, requireConsent } from '../../lib/auth';
import {
  ddb,
  getItem,
  queryAll,
  table,
  transactWrite,
  updateItem,
  cancellationCodes,
  isTransactionCanceled,
  type DocumentClient,
} from '../../lib/dynamo';
import { getUsuarioById } from '../../lib/usuarios';
import type {
  AsignacionItem,
  LoteItem,
  LexicoItem,
  TamanoLote,
  UsuarioItem,
} from '../../lib/types';

const MAX_ACCIONES_TRANSACCION = 100;

/** Máximo de elementos por bloque en la fase 2: 49 pares = 98 acciones. */
export const TAMANO_BLOQUE = 49;

export interface BatchesDeps {
  client?: DocumentClient;
  now?: () => Date;
  newId?: () => string;
  nMax?: number;
  /** Fuente de aleatoriedad para el desempate (inyectable en tests). */
  random?: () => number;
}

export interface CrearLoteResult {
  lote_id: string;
  total: number;
  requested_size: number;
  partial: boolean;
  indice_actual: number;
}

export interface TarjetaActual {
  palabra_id: string;
  texto_es: string;
  tipo: string;
  categoria: string;
}

export interface LoteActualResult {
  lote_id: string;
  indice_actual: number;
  total: number;
  partial: boolean;
  tarjeta_actual: TarjetaActual | null;
}

function resolverNMax(deps: BatchesDeps): number {
  if (deps.nMax !== undefined) {
    return deps.nMax;
  }
  const parsed = Number(process.env.N_MAX);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 5;
}

function nuevoId(deps: BatchesDeps): string {
  return deps.newId ? deps.newId() : crypto.randomUUID();
}

function cobertura(item: LexicoItem): number {
  return (item.aprobadas_texto ?? 0) + (item.aprobadas_audio ?? 0);
}

function esElegible(item: LexicoItem, nMax: number, previas: Set<string>): boolean {
  if (previas.has(item.palabra_id)) {
    return false;
  }
  if (item.estado === 'completada' || item.estado === 'rechazada') {
    return false;
  }
  const reservas = item.reservas_activas ?? 0;
  return (
    (item.aprobadas_texto ?? 0) + reservas < nMax &&
    (item.aprobadas_audio ?? 0) + reservas < nMax
  );
}

async function seleccionarElegibles(
  usuarioId: string,
  nMax: number,
  deps: BatchesDeps,
): Promise<LexicoItem[]> {
  const client = deps.client ?? ddb;

  const [asignaciones, pendientes, asignadas] = await Promise.all([
    queryAll<AsignacionItem>(
      {
        TableName: table('asignaciones'),
        KeyConditionExpression: 'user_id = :uid',
        ExpressionAttributeValues: { ':uid': usuarioId },
      },
      client,
    ),
    queryAll<LexicoItem>(
      {
        TableName: table('lexico'),
        IndexName: 'estado-creado_en-index',
        KeyConditionExpression: 'estado = :estado',
        ExpressionAttributeValues: { ':estado': 'pendiente' },
      },
      client,
    ),
    queryAll<LexicoItem>(
      {
        TableName: table('lexico'),
        IndexName: 'estado-creado_en-index',
        KeyConditionExpression: 'estado = :estado',
        ExpressionAttributeValues: { ':estado': 'asignada' },
      },
      client,
    ),
  ]);

  const previas = new Set(asignaciones.map((a) => a.palabra_id));
  const vistos = new Set<string>();
  const candidatos: LexicoItem[] = [];

  for (const item of [...pendientes, ...asignadas]) {
    if (vistos.has(item.palabra_id)) {
      continue;
    }
    vistos.add(item.palabra_id);
    if (esElegible(item, nMax, previas)) {
      candidatos.push(item);
    }
  }

  const random = deps.random ?? Math.random;
  const conDesempate = candidatos.map((item) => ({ item, azar: random() }));
  conDesempate.sort(
    (a, b) => cobertura(a.item) - cobertura(b.item) || a.azar - b.azar,
  );
  return conDesempate.map((entry) => entry.item);
}

function condicionesReserva(item: LexicoItem, nMax: number): {
  UpdateExpression: string;
  ConditionExpression: string;
  ExpressionAttributeValues: Record<string, unknown>;
} {
  // DynamoDB no permite aritmética en ConditionExpression: se precalculan
  // los límites con los valores leídos durante la selección.
  const maxTexto = nMax - (item.aprobadas_texto ?? 0);
  const maxAudio = nMax - (item.aprobadas_audio ?? 0);
  return {
    UpdateExpression: 'SET reservas_activas = reservas_activas + :uno',
    ConditionExpression:
      'reservas_activas < :maxTexto AND reservas_activas < :maxAudio',
    ExpressionAttributeValues: {
      ':uno': 1,
      ':maxTexto': maxTexto,
      ':maxAudio': maxAudio,
    },
  };
}

function accionReserva(item: LexicoItem, nMax: number) {
  return {
    Update: {
      TableName: table('lexico'),
      Key: { palabra_id: item.palabra_id },
      ...condicionesReserva(item, nMax),
    },
  };
}

function accionAsignacion(item: LexicoItem, usuarioId: string, loteId: string, now: string) {
  const asignacion: AsignacionItem = {
    user_id: usuarioId,
    palabra_id: item.palabra_id,
    lote_id: loteId,
    estado: 'asignada',
    asignado_en: now,
  };
  return {
    Put: {
      TableName: table('asignaciones'),
      Item: asignacion,
      ConditionExpression: 'attribute_not_exists(user_id) AND attribute_not_exists(palabra_id)',
    },
  };
}

function accionBloqueoUsuario(usuarioId: string, loteId: string) {
  return {
    Update: {
      TableName: table('usuarios'),
      Key: { user_id: usuarioId },
      UpdateExpression: 'SET active_batch_id = :lote',
      // Cubre active_batch_id ausente o NULL explícito.
      ConditionExpression:
        'attribute_not_exists(active_batch_id) OR attribute_type(active_batch_id, :tipoNulo)',
      ExpressionAttributeValues: { ':lote': loteId, ':tipoNulo': 'NULL' },
    },
  };
}

function errorLoteExistente(loteId: string | null | undefined): ConflictError {
  return new ConflictError(
    loteId
      ? `Ya tienes un lote activo (${loteId}).`
      : 'Ya tienes un lote activo.',
    'lote_activo_existente',
  );
}

/** Lote ≤ 49: una única transacción con 2 + 2N acciones. */
async function crearLoteTransaccional(
  usuario: UsuarioItem,
  seleccion: LexicoItem[],
  requestedSize: number,
  loteId: string,
  now: string,
  nMax: number,
  deps: BatchesDeps,
): Promise<CrearLoteResult> {
  const client = deps.client ?? ddb;
  const lote: LoteItem = {
    lote_id: loteId,
    user_id: usuario.user_id,
    palabra_ids: seleccion.map((item) => item.palabra_id),
    requested_size: requestedSize,
    palabras_adquiridas: seleccion.length,
    indice_actual: 0,
    estado: 'activo',
    ultima_actividad: now,
    creado_en: now,
  };

  const transacciones = [
    {
      Put: {
        TableName: table('lotes'),
        Item: lote,
        ConditionExpression: 'attribute_not_exists(lote_id)',
      },
    },
    accionBloqueoUsuario(usuario.user_id, loteId),
    ...seleccion.flatMap((item) => [
      accionAsignacion(item, usuario.user_id, loteId, now),
      accionReserva(item, nMax),
    ]),
  ];

  if (transacciones.length > MAX_ACCIONES_TRANSACCION) {
    throw new ApiError(500, 'limite_transaccion', 'El lote supera el límite de DynamoDB.');
  }

  try {
    await transactWrite({ TransactItems: transacciones }, client);
  } catch (error) {
    if (isTransactionCanceled(error)) {
      const codigos = cancellationCodes(error);
      if (codigos[1] === 'ConditionalCheckFailed') {
        const actual = await getUsuarioById(usuario.user_id, client);
        throw errorLoteExistente(actual?.active_batch_id);
      }
      throw new ConflictError(
        'Los elementos cambiaron mientras se creaba el lote. Intenta de nuevo.',
        'conflicto_reserva',
      );
    }
    throw error;
  }

  return {
    lote_id: loteId,
    total: seleccion.length,
    requested_size: requestedSize,
    partial: seleccion.length < requestedSize,
    indice_actual: 0,
  };
}

/** Lote > 49: crear en `provisionando`, bloques de 49 y pasar a `activo`. */
async function crearLoteEnDosFases(
  usuario: UsuarioItem,
  seleccion: LexicoItem[],
  requestedSize: number,
  loteId: string,
  now: string,
  nMax: number,
  deps: BatchesDeps,
): Promise<CrearLoteResult> {
  const client = deps.client ?? ddb;
  const lote: LoteItem = {
    lote_id: loteId,
    user_id: usuario.user_id,
    palabra_ids: seleccion.map((item) => item.palabra_id),
    requested_size: requestedSize,
    palabras_adquiridas: 0,
    indice_actual: 0,
    estado: 'provisionando',
    ultima_actividad: now,
    creado_en: now,
  };

  try {
    await transactWrite(
      {
        TransactItems: [
          {
            Put: {
              TableName: table('lotes'),
              Item: lote,
              ConditionExpression: 'attribute_not_exists(lote_id)',
            },
          },
          accionBloqueoUsuario(usuario.user_id, loteId),
        ],
      },
      client,
    );
  } catch (error) {
    if (isTransactionCanceled(error) && cancellationCodes(error)[1] === 'ConditionalCheckFailed') {
      const actual = await getUsuarioById(usuario.user_id, client);
      throw errorLoteExistente(actual?.active_batch_id);
    }
    throw error;
  }

  try {
    for (let i = 0; i < seleccion.length; i += TAMANO_BLOQUE) {
      const bloque = seleccion.slice(i, i + TAMANO_BLOQUE);
      const transacciones = bloque.flatMap((item) => [
        accionAsignacion(item, usuario.user_id, loteId, now),
        accionReserva(item, nMax),
      ]);

      await transactWrite({ TransactItems: transacciones }, client);

      await updateItem(
        {
          TableName: table('lotes'),
          Key: { lote_id: loteId },
          UpdateExpression:
            'SET palabras_adquiridas = if_not_exists(palabras_adquiridas, :cero) + :n, ultima_actividad = :ahora',
          ConditionExpression: 'estado = :provisionando',
          ExpressionAttributeValues: {
            ':cero': 0,
            ':n': bloque.length,
            ':ahora': now,
            ':provisionando': 'provisionando',
          },
        },
        client,
      );
    }

    await updateItem(
      {
        TableName: table('lotes'),
        Key: { lote_id: loteId },
        UpdateExpression:
          'SET estado = :activo, palabras_adquiridas = :total, ultima_actividad = :ahora',
        ConditionExpression: 'estado = :provisionando',
        ExpressionAttributeValues: {
          ':activo': 'activo',
          ':total': seleccion.length,
          ':ahora': now,
          ':provisionando': 'provisionando',
        },
      },
      client,
    );
  } catch (error) {
    // Fase 2 fallida: el lote queda "fallido" con lo ya adquirido y el
    // active_batch_id se conserva hasta que batch-cleanup compense (T3.2).
    try {
      await updateItem(
        {
          TableName: table('lotes'),
          Key: { lote_id: loteId },
          UpdateExpression: 'SET estado = :fallido, ultima_actividad = :ahora',
          ExpressionAttributeValues: { ':fallido': 'fallido', ':ahora': now },
        },
        client,
      );
    } catch {
      // La compensación de batch-cleanup se encargará del lote.
    }
    throw new ApiError(
      500,
      'transaccion_fallida',
      'No se pudo completar la creación del lote. El equipo lo compensará.',
    );
  }

  return {
    lote_id: loteId,
    total: seleccion.length,
    requested_size: requestedSize,
    partial: seleccion.length < requestedSize,
    indice_actual: 0,
  };
}

export async function crearLote(
  usuario: UsuarioItem,
  tamano: TamanoLote,
  deps: BatchesDeps = {},
): Promise<CrearLoteResult> {
  requireActiveAccount(usuario);
  requireConsent(usuario);

  if (usuario.active_batch_id) {
    throw errorLoteExistente(usuario.active_batch_id);
  }

  const nMax = resolverNMax(deps);
  const elegibles = await seleccionarElegibles(usuario.user_id, nMax, deps);

  if (elegibles.length === 0) {
    throw new ApiError(
      400,
      'sin_elementos_disponibles',
      'No hay elementos disponibles para asignar.',
    );
  }

  const seleccion = elegibles.slice(0, tamano);
  const loteId = nuevoId(deps);
  const now = nowIsoDesde(deps);

  if (seleccion.length <= TAMANO_BLOQUE) {
    return crearLoteTransaccional(usuario, seleccion, tamano, loteId, now, nMax, deps);
  }
  return crearLoteEnDosFases(usuario, seleccion, tamano, loteId, now, nMax, deps);
}

function nowIsoDesde(deps: BatchesDeps): string {
  return (deps.now ? deps.now() : new Date()).toISOString();
}

export async function obtenerLoteActual(
  usuario: UsuarioItem,
  deps: BatchesDeps = {},
): Promise<LoteActualResult> {
  const client = deps.client ?? ddb;

  requireActiveAccount(usuario);

  if (!usuario.active_batch_id) {
    throw new NotFoundError('No tienes un lote activo.', 'sin_lote_activo');
  }

  const lote = await getItem<LoteItem>(
    { TableName: table('lotes'), Key: { lote_id: usuario.active_batch_id } },
    client,
  );

  if (!lote || lote.user_id !== usuario.user_id || lote.estado !== 'activo') {
    throw new NotFoundError('No tienes un lote activo.', 'sin_lote_activo');
  }

  const total = lote.palabra_ids.length;
  if (lote.indice_actual >= total) {
    throw new NotFoundError('No tienes un lote activo.', 'sin_lote_activo');
  }

  const palabraId = lote.palabra_ids[lote.indice_actual];
  const lexico = await getItem<LexicoItem>(
    { TableName: table('lexico'), Key: { palabra_id: palabraId } },
    client,
  );

  if (!lexico) {
    throw new ApiError(500, 'datos_inconsistentes', 'El lote apunta a un elemento inexistente.');
  }

  return {
    lote_id: lote.lote_id,
    indice_actual: lote.indice_actual,
    total,
    partial: total < (lote.requested_size ?? total),
    tarjeta_actual: {
      palabra_id: lexico.palabra_id,
      texto_es: lexico.texto_es,
      tipo: lexico.tipo,
      categoria: lexico.categoria,
    },
  };
}
