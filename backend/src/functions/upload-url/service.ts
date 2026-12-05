/**
 * T2.3 — generación de la presigned POST de audio.
 */

import { ApiError, ConflictError, NotFoundError } from '../../lib/errors';
import { requireActiveAccount, requireConsent } from '../../lib/auth';
import { ddb, getItem, table, type DocumentClient } from '../../lib/dynamo';
import {
  AUDIO_MAX_BYTES,
  audioPresignedTtlSeconds,
  buildAudioKey,
  createAudioUploadPost,
  type AudioContentType,
  type S3,
} from '../../lib/s3';
import type { LoteItem, UsuarioItem } from '../../lib/types';

export interface UploadUrlDeps {
  client?: DocumentClient;
  s3?: S3;
  bucket?: string;
  ttlSeconds?: number;
  createPost?: typeof createAudioUploadPost;
}

export interface SolicitudUrlInput {
  respuesta_id: string;
  lote_id: string;
  palabra_id: string;
  content_type: AudioContentType;
  variante_index?: number | null;
}

export interface UrlSubidaResult {
  url: string;
  fields: Record<string, string>;
  audio_key: string;
}

function bucketAudio(deps: UploadUrlDeps): string {
  const bucket = deps.bucket ?? process.env.AUDIO_BUCKET_NAME;
  if (!bucket) {
    throw new ApiError(500, 'configuracion_incompleta', 'Falta la variable AUDIO_BUCKET_NAME.');
  }
  return bucket;
}

export async function solicitarUrlSubida(
  usuario: UsuarioItem,
  body: SolicitudUrlInput,
  deps: UploadUrlDeps = {},
): Promise<UrlSubidaResult> {
  requireActiveAccount(usuario);
  requireConsent(usuario);

  const client = deps.client ?? ddb;
  const lote = await getItem<LoteItem>(
    { TableName: table('lotes'), Key: { lote_id: body.lote_id } },
    client,
  );

  if (!lote || lote.user_id !== usuario.user_id) {
    throw new NotFoundError('El lote no existe o no es tuyo.', 'lote_no_encontrado');
  }
  if (lote.estado !== 'activo') {
    throw new ConflictError('El lote no está activo.', 'lote_no_activo');
  }
  if (lote.palabra_ids[lote.indice_actual] !== body.palabra_id) {
    throw new ConflictError(
      'La palabra no es la tarjeta actual del lote.',
      'tarjeta_fuera_de_orden',
    );
  }

  // La clave siempre usa el speaker del token, nunca un valor del body.
  const audioKey = buildAudioKey({
    speakerUuid: usuario.user_id,
    respuestaId: body.respuesta_id,
    contentType: body.content_type,
    varianteIndex: body.variante_index ?? null,
  });

  const createPost = deps.createPost ?? createAudioUploadPost;
  const post = await createPost(
    {
      bucket: bucketAudio(deps),
      key: audioKey,
      contentType: body.content_type,
      expiresInSeconds: deps.ttlSeconds ?? audioPresignedTtlSeconds(),
      maxBytes: AUDIO_MAX_BYTES,
    },
    deps.s3,
  );

  return { url: post.url, fields: post.fields, audio_key: audioKey };
}
