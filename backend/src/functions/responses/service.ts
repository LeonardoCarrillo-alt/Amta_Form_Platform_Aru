/**
 * POST /responses (design.md §4.3).
 */

import { ApiError, ConflictError } from '../../lib/errors';
import { requireActiveAccount, requireConsent } from '../../lib/auth';
import type { TransactWriteCommandInput } from '@aws-sdk/lib-dynamodb';
import {
  cancellationCodes,
  ddb,
  getItem,
  isTransactionCanceled,
  table,
  toEpochSeconds,
  transactWrite,
  type DocumentClient,
} from '../../lib/dynamo';
import {
  DEFAULT_IDEMPOTENCY_TTL_SECONDS,
  hashRequestBody,
} from '../../lib/idempotency';
import { headObject, isAudioKeyOwnedBy, type S3 } from '../../lib/s3';
import type {
  IdempotencyItem,
  LexicoItem,
  LoteItem,
  RespuestaItem,
  UsuarioItem,
  VarianteRespuesta,
} from '../../lib/types';

const MAX_BYTES_ITEM = 400 * 1024;

export interface ResponsesDeps {
  client?: DocumentClient;
  s3?: S3;
  bucket?: string;
  now?: () => Date;
}

export interface RespuestaInput {
  respuesta_id: string;
  palabra_id: string;
  lote_id: string;
  traduccion_aymara?: string;
  audio_key?: string;
  duracion_audio_seg?: number;
  variantes?: VarianteRespuesta[];
  comentario?: string;
  saltada: boolean;
}

export interface GuardarRespuestaResult {
  respuesta_id: string;
  ya_existia?: boolean;
}

function bucketAudio(deps: ResponsesDeps): string {
  const bucket = deps.bucket ?? process.env.AUDIO_BUCKET_NAME;
  if (!bucket) {
    throw new ApiError(500, 'configuracion_incompleta', 'Falta la variable AUDIO_BUCKET_NAME.');
  }
  return bucket;
}

function validarContenido(body: RespuestaInput): void {
  if (body.saltada) {
    if (body.traduccion_aymara !== undefined || body.audio_key !== undefined) {
      throw new ApiError(
        400,
        'validacion',
        'Una tarjeta saltada no puede incluir traducción ni audio.',
      );
    }
    if (body.duracion_audio_seg !== undefined) {
      throw new ApiError(
        400,
        'validacion',
        'Una tarjeta saltada no puede incluir duración de audio.',
      );
    }
    return;
  }

  if (!body.traduccion_aymara || body.traduccion_aymara.trim() === '') {
    throw new ApiError(400, 'validacion', 'La traducción al aymara es obligatoria.');
  }
  if (!body.audio_key) {
    throw new ApiError(400, 'validacion', 'El audio es obligatorio.');
  }
  if (typeof body.duracion_audio_seg !== 'number' || body.duracion_audio_seg <= 0) {
    throw new ApiError(400, 'validacion', 'La duración del audio es obligatoria.');
  }
  for (const variante of body.variantes ?? []) {
    if (!variante.texto || variante.texto.trim() === '') {
      throw new ApiError(400, 'validacion', 'Cada variante debe tener texto.');
    }
  }
}

function construirRespuesta(
  usuario: UsuarioItem,
  body: RespuestaInput,
  lexico: LexicoItem,
  now: string,
): RespuestaItem {
  const respuesta: RespuestaItem = {
    respuesta_id: body.respuesta_id,
    palabra_id: body.palabra_id,
    speaker_uuid: usuario.user_id,
    lote_id: body.lote_id,
    texto_es: lexico.texto_es,
    variantes: body.variantes,
    comentario: body.comentario,
    saltada: body.saltada,
    variante_dialectal: usuario.variante_dialectal ?? undefined,
    tipo: lexico.tipo,
    categoria: lexico.categoria,
    timestamp: now,
  };

  if (!body.saltada) {
    respuesta.traduccion_aymara = body.traduccion_aymara;
    respuesta.audio_key = body.audio_key;
    respuesta.duracion_audio_seg = body.duracion_audio_seg;
    // DP-8 deshabilitado por defecto: toda respuesta nueva queda pendiente.
    respuesta.estado_revision = 'pendiente';
    respuesta.orden_colaborador = (usuario.total_aportes ?? 0) + 1;
    respuesta.ciclo_verificacion = usuario.orden_verificacion_ciclo ?? 1;
  }

  // La clave de idempotencia no forma parte del ítem. El límite real es el
  // del ítem de Respuestas.
  return respuesta;
}

function validarTamano(item: RespuestaItem): void {
  const bytes = Buffer.byteLength(JSON.stringify(item), 'utf8');
  if (bytes > MAX_BYTES_ITEM) {
    throw new ApiError(
      400,
      'respuesta_demasiado_grande',
      'La respuesta supera el límite de 400 KB de DynamoDB.',
    );
  }
}

function esReplay(idempotencia: IdempotencyItem, hash: string): boolean {
  return idempotencia.request_hash === hash;
}

function conflictoIdempotencia(): ConflictError {
  return new ConflictError(
    'La clave de idempotencia ya se usó con otro contenido.',
    'idempotency_key_conflicto',
  );
}

export async function guardarRespuesta(
  usuario: UsuarioItem,
  idempotencyKey: string,
  body: RespuestaInput,
  deps: ResponsesDeps = {},
): Promise<GuardarRespuestaResult> {
  requireActiveAccount(usuario);
  requireConsent(usuario);
  validarContenido(body);

  const client = deps.client ?? ddb;
  const now = (deps.now ? deps.now() : new Date()).toISOString();
  const requestHash = hashRequestBody(body);

  // Verificación previa de idempotencia (optimización; la transacción manda).
  const idempotenciaPrevia = await getItem<IdempotencyItem>(
    {
      TableName: table('idempotency'),
      Key: { idempotency_key: idempotencyKey },
      ConsistentRead: true,
    },
    client,
  );

  if (idempotenciaPrevia) {
    if (esReplay(idempotenciaPrevia, requestHash)) {
      return { respuesta_id: idempotenciaPrevia.respuesta_id, ya_existia: true };
    }
    throw conflictoIdempotencia();
  }

  const lote = await getItem<LoteItem>(
    { TableName: table('lotes'), Key: { lote_id: body.lote_id } },
    client,
  );

  if (!lote || lote.user_id !== usuario.user_id) {
    throw new ApiError(404, 'lote_no_encontrado', 'El lote no existe o no es tuyo.');
  }
  if (lote.estado !== 'activo') {
    throw new ConflictError('El lote no está activo.', 'lote_no_activo');
  }
  if (lote.palabra_ids[lote.indice_actual] !== body.palabra_id) {
    throw new ConflictError(
      'La tarjeta enviada no es la actual del lote.',
      'tarjeta_fuera_de_orden',
    );
  }

  const lexico = await getItem<LexicoItem>(
    { TableName: table('lexico'), Key: { palabra_id: body.palabra_id } },
    client,
  );
  if (!lexico) {
    throw new ApiError(500, 'datos_inconsistentes', 'El lote apunta a un elemento inexistente.');
  }

  if (!body.saltada) {
    if (!isAudioKeyOwnedBy(body.audio_key ?? '', usuario.user_id)) {
      throw new ApiError(
        400,
        'audio_key_invalida',
        'La clave de audio no pertenece al colaborador.',
      );
    }
    for (const variante of body.variantes ?? []) {
      if (variante.audio_key && !isAudioKeyOwnedBy(variante.audio_key, usuario.user_id)) {
        throw new ApiError(
          400,
          'audio_key_invalida',
          'La clave de audio de una variante no pertenece al colaborador.',
        );
      }
    }

    const head = await headObject(
      { bucket: bucketAudio(deps), key: body.audio_key ?? '' },
      deps.s3,
    );
    if (!head.exists) {
      throw new ApiError(400, 'audio_no_encontrado', 'El audio no existe en S3.');
    }
  }

  const respuesta = construirRespuesta(usuario, body, lexico, now);
  validarTamano(respuesta);

  const esUltima = lote.indice_actual + 1 >= lote.palabra_ids.length;
  const estadoAsignacion = body.saltada ? 'saltada' : 'respondida';

  const loteSet = ['indice_actual = indice_actual + :uno', 'ultima_actividad = :ahora'];
  const loteValues: Record<string, unknown> = {
    ':uno': 1,
    ':ahora': now,
    ':esperado': lote.indice_actual,
    ':activo': 'activo',
  };
  if (esUltima) {
    loteSet.push('estado = :completado');
    loteValues[':completado'] = 'completado';
  }

  const transacciones: NonNullable<TransactWriteCommandInput['TransactItems']> = [
    // 1. Clave de idempotencia
    {
      Put: {
        TableName: table('idempotency'),
        Item: {
          idempotency_key: idempotencyKey,
          respuesta_id: body.respuesta_id,
          request_hash: requestHash,
          expires_at: toEpochSeconds(
            new Date(new Date(now).getTime() + DEFAULT_IDEMPOTENCY_TTL_SECONDS * 1000),
          ),
        } satisfies IdempotencyItem,
        ConditionExpression: 'attribute_not_exists(idempotency_key)',
      },
    },
    // 2. Respuesta
    {
      Put: {
        TableName: table('respuestas'),
        Item: respuesta,
        ConditionExpression: 'attribute_not_exists(respuesta_id)',
      },
    },
    // 3. Liberar la reserva de la asignación
    {
      Update: {
        TableName: table('asignaciones'),
        Key: { user_id: usuario.user_id, palabra_id: body.palabra_id },
        UpdateExpression: 'SET estado = :estado',
        ConditionExpression: 'estado = :asignada',
        ExpressionAttributeValues: {
          ':estado': estadoAsignacion,
          ':asignada': 'asignada',
        },
      },
    },
    // 4. Decrementar reservas_activas en el léxico
    {
      Update: {
        TableName: table('lexico'),
        Key: { palabra_id: body.palabra_id },
        UpdateExpression: 'SET reservas_activas = reservas_activas - :uno',
        ConditionExpression: 'reservas_activas >= :uno',
        ExpressionAttributeValues: { ':uno': 1 },
      },
    },
    // 5. Avanzar el lote (y completarlo si era la última tarjeta)
    {
      Update: {
        TableName: table('lotes'),
        Key: { lote_id: body.lote_id },
        UpdateExpression: `SET ${loteSet.join(', ')}`,
        ConditionExpression: 'indice_actual = :esperado AND estado = :activo',
        ExpressionAttributeValues: loteValues,
      },
    },
  ];

  // 6. Actualizar aportes y liberar el bloqueo al completar el lote.
  if (!body.saltada || esUltima) {
    const usuarioSet = [
      'total_aportes = if_not_exists(total_aportes, :cero) + :incremento',
    ];
    const usuarioValues: Record<string, unknown> = {
      ':cero': 0,
      ':incremento': body.saltada ? 0 : 1,
    };
    if (esUltima) {
      usuarioSet.push('active_batch_id = :nulo');
      usuarioValues[':nulo'] = null;
      usuarioValues[':lote'] = body.lote_id;
    }

    transacciones.push({
      Update: {
        TableName: table('usuarios'),
        Key: { user_id: usuario.user_id },
        UpdateExpression: `SET ${usuarioSet.join(', ')}`,
        ...(esUltima ? { ConditionExpression: 'active_batch_id = :lote' } : {}),
        ExpressionAttributeValues: usuarioValues,
      },
    });
  }

  try {
    await transactWrite({ TransactItems: transacciones }, client);
  } catch (error) {
    if (!isTransactionCanceled(error)) {
      throw error;
    }

    const codigos = cancellationCodes(error);

    // Condición de idempotencia: otra petición registró la clave primero.
    if (codigos[0] === 'ConditionalCheckFailed') {
      const actual = await getItem<IdempotencyItem>(
        {
          TableName: table('idempotency'),
          Key: { idempotency_key: idempotencyKey },
          ConsistentRead: true,
        },
        client,
      );
      if (actual && esReplay(actual, requestHash)) {
        return { respuesta_id: actual.respuesta_id, ya_existia: true };
      }
      throw conflictoIdempotencia();
    }

    // respuesta_id ya existe con otra clave.
    if (codigos[1] === 'ConditionalCheckFailed') {
      throw new ConflictError(
        'Ya existe una respuesta con ese respuesta_id.',
        'respuesta_id_duplicado',
      );
    }

    throw new ApiError(
      500,
      'transaccion_fallida',
      'No se pudo guardar la respuesta. Reintenta con la misma clave.',
    );
  }

  return { respuesta_id: body.respuesta_id, ya_existia: false };
}
