/**
 * Lambda `upload-url`: POST /audio-upload-url (design.md §4.3, §2.5).
 */

import { z } from 'zod';
import { requireActiveAccount, requireConsent } from '../../lib/auth';
import { ApiError, ConflictError, ForbiddenError } from '../../lib/errors';
import { getItem, table, type DocumentClient } from '../../lib/dynamo';
import {
  audioPresignedTtlSeconds,
  buildAudioKey,
  createAudioUploadPost,
  isAudioContentType,
  type AudioContentType,
  type PresignedPost,
} from '../../lib/s3';
import { uuidV4Schema } from '../../lib/validation';
import type { LoteItem, UsuarioItem } from '../../lib/types';

export const uploadUrlSchema = z.object({
  respuesta_id: uuidV4Schema,
  lote_id: uuidV4Schema,
  palabra_id: uuidV4Schema,
  content_type: z.string().refine(isAudioContentType, 'content_type debe ser audio/webm o audio/mp4.'),
  variante_index: z.number().int().min(0).nullable().optional(),
});

export type UploadUrlInput = z.infer<typeof uploadUrlSchema>;

export interface UploadUrlDeps {
  client?: DocumentClient;
  createPost?: (args: {
    bucket: string;
    key: string;
    contentType: AudioContentType;
    expiresInSeconds?: number;
  }) => Promise<PresignedPost>;
}

export interface UploadUrlResult {
  url: string;
  fields: Record<string, string>;
  audio_key: string;
}

function bucketName(): string {
  const bucket = process.env.AUDIO_BUCKET_NAME;
  if (!bucket) {
    throw new ApiError(500, 'configuracion_incompleta', 'Falta la variable AUDIO_BUCKET_NAME.');
  }
  return bucket;
}

export async function crearUrlSubida(
  usuario: UsuarioItem,
  input: UploadUrlInput,
  deps: UploadUrlDeps = {},
): Promise<UploadUrlResult> {
  requireActiveAccount(usuario);
  requireConsent(usuario);

  const lote = await getItem<LoteItem>(
    { TableName: table('lotes'), Key: { lote_id: input.lote_id } },
    deps.client,
  );
  if (!lote || lote.user_id !== usuario.user_id) {
    throw new ForbiddenError('El lote no existe o no te pertenece.', 'lote_no_autorizado');
  }
  if (lote.estado !== 'activo') {
    throw new ConflictError('El lote no está activo.', 'lote_no_activo');
  }
  if (lote.palabra_ids[lote.indice_actual] !== input.palabra_id) {
    throw new ConflictError('La palabra no es la tarjeta actual del lote.', 'tarjeta_fuera_de_orden');
  }

  const contentType = input.content_type as AudioContentType;
  const audioKey = buildAudioKey({
    speakerUuid: usuario.user_id,
    respuestaId: input.respuesta_id,
    contentType,
    varianteIndex: input.variante_index,
  });

  const createPost = deps.createPost ?? createAudioUploadPost;
  const post = await createPost({
    bucket: bucketName(),
    key: audioKey,
    contentType,
    expiresInSeconds: audioPresignedTtlSeconds(),
  });

  return { url: post.url, fields: post.fields, audio_key: audioKey };
}
