/**
 * Lambda `reviews`: auditoría y re-revisión (design.md §4.5).
 */

import { ScanCommand } from '@aws-sdk/lib-dynamodb';
import { requireActiveAccount } from '../../lib/auth';
import { ConflictError, NotFoundError, ValidationError } from '../../lib/errors';
import {
  ddb,
  getItem,
  isConditionalCheckFailed,
  nowIso,
  putItem,
  query,
  table,
  updateItem,
  type DocumentClient,
} from '../../lib/dynamo';
import { createAudioDownloadUrl } from '../../lib/s3';
import { evaluarVerificacion } from '../../lib/verification';
import type {
  DecisionRevision,
  EstadoRevision,
  LexicoItem,
  MotivoRechazo,
  RespuestaItem,
  RevisionItem,
  UsuarioItem,
} from '../../lib/types';

export const RESERVA_MINUTOS = 10;
export const AUDIO_GET_TTL_SECONDS = 900;

export interface ReviewsDeps {
  client?: DocumentClient;
  now?: () => Date;
  newId?: () => string;
  presignAudio?: (key: string) => Promise<string | undefined>;
}

function resolverAhora(deps: ReviewsDeps): Date {
  return deps.now ? deps.now() : new Date();
}

function bucketName(): string {
  return process.env.AUDIO_BUCKET_NAME ?? '';
}

async function presignDefault(key: string): Promise<string | undefined> {
  const bucket = bucketName();
  if (!bucket) return undefined;
  return createAudioDownloadUrl({ bucket, key, expiresInSeconds: AUDIO_GET_TTL_SECONDS });
}

async function conAudio(respuesta: RespuestaItem, deps: ReviewsDeps) {
  const presign = deps.presignAudio ?? presignDefault;
  const audioUrl = respuesta.audio_key ? await presign(respuesta.audio_key) : undefined;
  const variantes = await Promise.all(
    (respuesta.variantes ?? []).map(async (variante) => ({
      ...variante,
      ...(variante.audio_key
        ? { audio_url: await presign(variante.audio_key) }
        : {}),
    })),
  );
  return { ...respuesta, ...(audioUrl ? { audio_url: audioUrl } : {}), variantes };
}

function reservaVigente(respuesta: RespuestaItem, revisorId: string, now: Date): boolean {
  return (
    respuesta.en_revision_por === revisorId &&
    typeof respuesta.en_revision_hasta === 'string' &&
    new Date(respuesta.en_revision_hasta).getTime() > now.getTime()
  );
}

async function reservar(
  respuestaId: string,
  revisorId: string,
  now: Date,
  soloPendiente: boolean,
  deps: ReviewsDeps,
): Promise<boolean> {
  const hasta = new Date(now.getTime() + RESERVA_MINUTOS * 60 * 1000).toISOString();
  try {
    await updateItem(
      {
        TableName: table('respuestas'),
        Key: { respuesta_id: respuestaId },
        UpdateExpression: 'SET en_revision_hasta = :hasta, en_revision_por = :revisor',
        ConditionExpression: `${
          soloPendiente ? 'estado_revision = :pendiente AND ' : ''
        }(attribute_not_exists(en_revision_hasta) OR en_revision_hasta < :ahora OR en_revision_por = :revisor)`,
        ExpressionAttributeValues: {
          ':hasta': hasta,
          ':revisor': revisorId,
          ':ahora': now.toISOString(),
          ...(soloPendiente ? { ':pendiente': 'pendiente' } : {}),
        },
      },
      deps.client,
    );
    return true;
  } catch (error) {
    if (isConditionalCheckFailed(error)) return false;
    throw error;
  }
}

export async function obtenerSiguienteMuestra(
  revisorId: string,
  deps: ReviewsDeps = {},
): Promise<ReturnType<typeof conAudio> | null> {
  const now = resolverAhora(deps);
  const resultado = await query<RespuestaItem>(
    {
      TableName: table('respuestas'),
      IndexName: 'estado_revision-timestamp-index',
      KeyConditionExpression: 'estado_revision = :estado',
      ExpressionAttributeValues: { ':estado': 'pendiente' },
      Limit: 25,
    },
    deps.client,
  );

  for (const candidata of resultado.items) {
    if (!candidata.audio_key) continue;
    if (await reservar(candidata.respuesta_id, revisorId, now, true, deps)) {
      const actual = await getItem<RespuestaItem>(
        { TableName: table('respuestas'), Key: { respuesta_id: candidata.respuesta_id } },
        deps.client,
      );
      if (actual) return conAudio(actual, deps);
    }
  }
  return null;
}

/**
 * Consulta de solo lectura de una muestra (Historial): devuelve la respuesta
 * con URLs firmadas del audio y de las variantes, sin reservarla ni cambiar
 * nada. Los campos internos de reserva no se exponen.
 */
export async function obtenerMuestra(
  respuestaId: string,
  deps: ReviewsDeps = {},
): Promise<ReturnType<typeof conAudio>> {
  const respuesta = await getItem<RespuestaItem>(
    { TableName: table('respuestas'), Key: { respuesta_id: respuestaId } },
    deps.client,
  );
  if (!respuesta) throw new NotFoundError('Muestra no encontrada.', 'respuesta_no_encontrada');
  const { en_revision_por: _por, en_revision_hasta: _hasta, ...visible } = respuesta;
  return conAudio(visible as RespuestaItem, deps);
}

export async function reservarMuestra(
  respuestaId: string,
  revisorId: string,
  deps: ReviewsDeps = {},
): Promise<ReturnType<typeof conAudio>> {
  const now = resolverAhora(deps);
  const actual = await getItem<RespuestaItem>(
    { TableName: table('respuestas'), Key: { respuesta_id: respuestaId } },
    deps.client,
  );
  if (!actual) throw new NotFoundError('Muestra no encontrada.', 'respuesta_no_encontrada');

  if (!(await reservar(respuestaId, revisorId, now, false, deps))) {
    throw new ConflictError('La muestra está siendo revisada por otro revisor.', 'reserva_invalida');
  }
  const reservada = await getItem<RespuestaItem>(
    { TableName: table('respuestas'), Key: { respuesta_id: respuestaId } },
    deps.client,
  );
  if (!reservada) throw new NotFoundError('Muestra no encontrada.', 'respuesta_no_encontrada');
  return conAudio(reservada, deps);
}

async function actualizarContadoresLexico(
  respuesta: RespuestaItem,
  estadoAnterior: EstadoRevision | undefined,
  decision: DecisionRevision,
  deps: ReviewsDeps,
): Promise<void> {
  const incrementar = decision === 'aprobada' && estadoAnterior !== 'aprobada';
  const decrementar = decision === 'rechazada' && estadoAnterior === 'aprobada';
  if (!incrementar && !decrementar) return;

  const operador = incrementar ? '+' : '-';
  try {
    await updateItem(
      {
        TableName: table('lexico'),
        Key: { palabra_id: respuesta.palabra_id },
        UpdateExpression: `SET aprobadas_texto = aprobadas_texto ${operador} :uno, aprobadas_audio = aprobadas_audio ${operador} :uno`,
        ...(decrementar
          ? { ConditionExpression: 'aprobadas_texto >= :uno AND aprobadas_audio >= :uno' }
          : {}),
        ExpressionAttributeValues: { ':uno': 1 },
      },
      deps.client,
    );
  } catch (error) {
    if (!isConditionalCheckFailed(error)) throw error;
  }
}

async function actualizarContadoresUsuario(
  respuesta: RespuestaItem,
  estadoAnterior: EstadoRevision | undefined,
  decision: DecisionRevision,
  deps: ReviewsDeps,
): Promise<void> {
  if (decision === 'aprobada' && estadoAnterior !== 'aprobada') {
    try {
      await updateItem(
        {
          TableName: table('usuarios'),
          Key: { user_id: respuesta.speaker_uuid },
          UpdateExpression:
            'SET total_aprobados = if_not_exists(total_aprobados, :cero) + :uno',
          ConditionExpression: 'attribute_exists(user_id)',
          ExpressionAttributeValues: { ':cero': 0, ':uno': 1 },
        },
        deps.client,
      );
    } catch (error) {
      if (!isConditionalCheckFailed(error)) throw error;
    }
  } else if (decision === 'rechazada' && estadoAnterior === 'aprobada') {
    try {
      await updateItem(
        {
          TableName: table('usuarios'),
          Key: { user_id: respuesta.speaker_uuid },
          UpdateExpression: 'SET total_aprobados = total_aprobados - :uno',
          ConditionExpression: 'attribute_exists(user_id) AND total_aprobados >= :uno',
          ExpressionAttributeValues: { ':uno': 1 },
        },
        deps.client,
      );
    } catch (error) {
      if (!isConditionalCheckFailed(error)) throw error;
    }
  }
}

async function actualizarVerificacion(
  respuesta: RespuestaItem,
  decision: DecisionRevision,
  deps: ReviewsDeps,
): Promise<void> {
  if (!respuesta.orden_colaborador || respuesta.orden_colaborador > 20 || respuesta.contada_en_verificacion) return;

  const usuario = await getItem<UsuarioItem>(
    { TableName: table('usuarios'), Key: { user_id: respuesta.speaker_uuid } },
    deps.client,
  );
  if (!usuario) return;
  if ((respuesta.ciclo_verificacion ?? 0) !== usuario.orden_verificacion_ciclo) return;

  try {
    await updateItem(
      {
        TableName: table('respuestas'),
        Key: { respuesta_id: respuesta.respuesta_id },
        UpdateExpression: 'SET contada_en_verificacion = :true',
        ConditionExpression:
          'attribute_not_exists(contada_en_verificacion) OR contada_en_verificacion = :false',
        ExpressionAttributeValues: { ':true': true, ':false': false },
      },
      deps.client,
    );
  } catch (error) {
    if (isConditionalCheckFailed(error)) return;
    throw error;
  }

  await updateItem(
    {
      TableName: table('usuarios'),
      Key: { user_id: usuario.user_id },
      UpdateExpression:
        'SET primeras_revisiones_completadas = if_not_exists(primeras_revisiones_completadas, :cero) + :uno' +
        (decision === 'aprobada'
          ? ', primeras_aprobadas = if_not_exists(primeras_aprobadas, :cero) + :uno'
          : ''),
      ExpressionAttributeValues: { ':cero': 0, ':uno': 1 },
    },
    deps.client,
  );

  const actualizado = await getItem<UsuarioItem>(
    { TableName: table('usuarios'), Key: { user_id: usuario.user_id } },
    deps.client,
  );
  if (!actualizado) return;
  const evaluacion = evaluarVerificacion(actualizado);
  if (evaluacion.cambio) {
    await updateItem(
      {
        TableName: table('usuarios'),
        Key: { user_id: actualizado.user_id },
        UpdateExpression: 'SET estado_verificacion = :estado',
        ExpressionAttributeValues: { ':estado': evaluacion.estado_verificacion },
      },
      deps.client,
    );
  }
}

export interface CrearRevisionInput {
  respuesta_id: string;
  decision: DecisionRevision;
  motivo?: MotivoRechazo;
  comentario?: string;
}

export async function crearRevision(
  revisorId: string,
  input: CrearRevisionInput,
  deps: ReviewsDeps = {},
): Promise<{ revision_id: string }> {
  const now = resolverAhora(deps);
  const respuesta = await getItem<RespuestaItem>(
    { TableName: table('respuestas'), Key: { respuesta_id: input.respuesta_id } },
    deps.client,
  );
  if (!respuesta) throw new NotFoundError('Muestra no encontrada.', 'respuesta_no_encontrada');
  if (!reservaVigente(respuesta, revisorId, now)) {
    throw new ConflictError('La reserva de revisión no es válida o expiró.', 'reserva_invalida');
  }
  if (input.decision === 'rechazada' && (!input.motivo || !input.comentario?.trim())) {
    throw new ValidationError('El rechazo requiere motivo y comentario.', {
      ...(input.motivo ? {} : { motivo: 'Obligatorio al rechazar.' }),
      ...(input.comentario?.trim() ? {} : { comentario: 'Obligatorio al rechazar.' }),
    });
  }

  const estadoAnterior = respuesta.estado_revision;
  const revisionId = deps.newId ? deps.newId() : crypto.randomUUID();
  const revision: RevisionItem = {
    revision_id: revisionId,
    respuesta_id: respuesta.respuesta_id,
    revisor_id: revisorId,
    decision: input.decision,
    tipo_revision: 'manual',
    ...(input.motivo ? { motivo: input.motivo } : {}),
    ...(input.comentario ? { comentario: input.comentario } : {}),
    ...(estadoAnterior ? { estado_anterior: estadoAnterior } : {}),
    fecha: now.toISOString(),
    ...(respuesta.categoria ? { categoria: respuesta.categoria } : {}),
    ...(respuesta.texto_es ? { texto_es: respuesta.texto_es } : {}),
    ...(respuesta.speaker_uuid ? { speaker_uuid: respuesta.speaker_uuid } : {}),
  };
  await putItem({ TableName: table('revisiones'), Item: revision }, deps.client);

  await updateItem(
    {
      TableName: table('respuestas'),
      Key: { respuesta_id: respuesta.respuesta_id },
      UpdateExpression: 'SET estado_revision = :estado REMOVE en_revision_hasta, en_revision_por',
      ExpressionAttributeValues: { ':estado': input.decision },
    },
    deps.client,
  );

  await actualizarContadoresLexico(respuesta, estadoAnterior, input.decision, deps);
  await actualizarContadoresUsuario(respuesta, estadoAnterior, input.decision, deps);
  await actualizarVerificacion(respuesta, input.decision, deps);

  return { revision_id: revisionId };
}

export interface ListarRevisionesParams {
  revisor_id?: string;
  decision?: DecisionRevision;
  motivo?: MotivoRechazo;
  categoria?: string;
  fecha_desde?: string;
  fecha_hasta?: string;
  respuesta_id?: string;
  busqueda_frase?: string;
  colaborador_id?: string;
  limit?: number;
  next_token?: string;
}

function decodeToken(token: string | undefined): Record<string, unknown> | undefined {
  if (!token) return undefined;
  try {
    return JSON.parse(Buffer.from(token, 'base64').toString('utf8')) as Record<string, unknown>;
  } catch {
    throw new ValidationError('next_token inválido.', { next_token: 'Token inválido.' });
  }
}

function encodeToken(key: Record<string, unknown> | undefined): string | undefined {
  return key ? Buffer.from(JSON.stringify(key), 'utf8').toString('base64') : undefined;
}

function filtrosRevisiones(params: ListarRevisionesParams) {
  const names: Record<string, string> = {};
  const values: Record<string, unknown> = {};
  const parts: string[] = [];
  if (params.categoria) {
    names['#categoria'] = 'categoria';
    values[':categoria'] = params.categoria;
    parts.push('#categoria = :categoria');
  }
  if (params.decision) {
    names['#decision'] = 'decision';
    values[':decision'] = params.decision;
    parts.push('#decision = :decision');
  }
  if (params.motivo) {
    names['#motivo'] = 'motivo';
    values[':motivo'] = params.motivo;
    parts.push('#motivo = :motivo');
  }
  if (params.busqueda_frase) {
    names['#texto_es'] = 'texto_es';
    values[':frase'] = params.busqueda_frase;
    parts.push('contains(#texto_es, :frase)');
  }
  if (params.colaborador_id) {
    names['#speaker_uuid'] = 'speaker_uuid';
    values[':speaker_uuid'] = params.colaborador_id;
    parts.push('#speaker_uuid = :speaker_uuid');
  }
  return {
    ...(parts.length > 0 ? { FilterExpression: parts.join(' AND ') } : {}),
    ...(Object.keys(names).length > 0 ? { ExpressionAttributeNames: names } : {}),
    ...(Object.keys(values).length > 0 ? { ExpressionAttributeValues: values } : {}),
  };
}

function condicionFecha(params: ListarRevisionesParams) {
  const names: Record<string, string> = {};
  const values: Record<string, unknown> = {};
  let expression = '';
  if (params.fecha_desde && params.fecha_hasta) {
    names['#fecha'] = 'fecha';
    values[':desde'] = params.fecha_desde;
    values[':hasta'] = params.fecha_hasta;
    expression = '#fecha BETWEEN :desde AND :hasta';
  } else if (params.fecha_desde) {
    names['#fecha'] = 'fecha';
    values[':desde'] = params.fecha_desde;
    expression = '#fecha >= :desde';
  } else if (params.fecha_hasta) {
    names['#fecha'] = 'fecha';
    values[':hasta'] = params.fecha_hasta;
    expression = '#fecha <= :hasta';
  }
  return { expression, names, values };
}

export async function listarRevisiones(
  params: ListarRevisionesParams,
  deps: ReviewsDeps = {},
): Promise<{ items: RevisionItem[]; next_token?: string }> {
  const client = deps.client ?? ddb;
  const limit = Math.min(Math.max(params.limit ?? 50, 1), 100);
  const exclusive = decodeToken(params.next_token);
  const filtro = filtrosRevisiones(params);
  const fecha = condicionFecha(params);

  if (params.revisor_id || params.respuesta_id) {
    const indexName = params.revisor_id ? 'revisor_id-fecha-index' : 'respuesta_id-fecha-index';
    const keyName = params.revisor_id ? 'revisor_id' : 'respuesta_id';
    const keyValue = params.revisor_id ?? params.respuesta_id;
    const keyExpression = fecha.expression
      ? `#${keyName} = :key AND ${fecha.expression}`
      : `#${keyName} = :key`;
    const result = await query<RevisionItem>(
      {
        TableName: table('revisiones'),
        IndexName: indexName,
        KeyConditionExpression: keyExpression,
        ExpressionAttributeNames: {
          [`#${keyName}`]: keyName,
          ...fecha.names,
          ...(filtro.ExpressionAttributeNames ?? {}),
        },
        ExpressionAttributeValues: {
          ':key': keyValue,
          ...fecha.values,
          ...(filtro.ExpressionAttributeValues ?? {}),
        },
        ...(filtro.FilterExpression ? { FilterExpression: filtro.FilterExpression } : {}),
        Limit: limit,
        ...(exclusive ? { ExclusiveStartKey: exclusive } : {}),
      },
      client,
    );
    return { items: result.items, next_token: encodeToken(result.lastEvaluatedKey) };
  }

  const result = await client.send(
    new ScanCommand({
      TableName: table('revisiones'),
      Limit: limit,
      ...filtro,
      ...(exclusive ? { ExclusiveStartKey: exclusive } : {}),
    }),
  );
  return {
    items: (result.Items ?? []) as RevisionItem[],
    next_token: encodeToken(result.LastEvaluatedKey as Record<string, unknown> | undefined),
  };
}

export { requireActiveAccount };
