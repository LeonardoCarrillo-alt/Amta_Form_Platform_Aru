/**
 * Acceso a S3 para audios.
 *
 * - Presigned POST: subida directa del navegador con límite de tamaño (NF2/A-02).
 * - Presigned GET: reproducción del audio en auditoría (TTL ≤ 15 min).
 * - HeadObject: validación server-side antes de guardar una respuesta (DP-7).
 */

import {
  GetObjectCommand,
  HeadObjectCommand,
  S3Client,
  type HeadObjectCommandOutput,
} from '@aws-sdk/client-s3';
import { createPresignedPost } from '@aws-sdk/s3-presigned-post';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { isLocalMode, LOCALSTACK_ENDPOINT } from './local';

export const AUDIO_CONTENT_TYPES = ['audio/webm', 'audio/mp4'] as const;

export type AudioContentType = (typeof AUDIO_CONTENT_TYPES)[number];

export const AUDIO_MAX_BYTES = 10 * 1024 * 1024; // 10 MB
export const AUDIO_PREFIX = 'audios';
export const DEFAULT_AUDIO_TTL_SECONDS = 900; // 15 min

export type S3 = S3Client;

const endpoint = process.env.S3_ENDPOINT || (isLocalMode() ? LOCALSTACK_ENDPOINT : undefined);
const publicEndpoint = process.env.S3_PUBLIC_ENDPOINT;

function localClient(clientEndpoint: string): S3Client {
  return new S3Client({
    endpoint: clientEndpoint,
    forcePathStyle: true,
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
  });
}

// LocalStack/MinIO requieren path-style para buckets y URLs presignadas locales.
const defaultClient = endpoint ? localClient(endpoint) : new S3Client({});

// Las URLs presignadas las consume el navegador (host), no la Lambda (contenedor).
// En Docker Desktop el gateway interno no es accesible desde el host, por eso
// permite un endpoint público distinto para firmar.
const signingClient = publicEndpoint ? localClient(publicEndpoint) : defaultClient;

export function isAudioContentType(value: unknown): value is AudioContentType {
  return typeof value === 'string' && (AUDIO_CONTENT_TYPES as readonly string[]).includes(value);
}

/** Extensión del objeto S3 según el content-type validado. */
export function audioExtension(contentType: AudioContentType): 'webm' | 'mp4' {
  return contentType === 'audio/webm' ? 'webm' : 'mp4';
}

/**
 * Construye la clave S3 de un audio (PV4):
 *   audios/{speaker_uuid}/{respuesta_id}.{webm|mp4}
 *   audios/{speaker_uuid}/{respuesta_id}_v{n}.{webm|mp4}  (variante)
 */
export function buildAudioKey(args: {
  speakerUuid: string;
  respuestaId: string;
  contentType: AudioContentType;
  varianteIndex?: number | null;
}): string {
  const suffix =
    args.varianteIndex === undefined || args.varianteIndex === null ? '' : `_v${args.varianteIndex}`;
  return `${AUDIO_PREFIX}/${args.speakerUuid}/${args.respuestaId}${suffix}.${audioExtension(
    args.contentType,
  )}`;
}

/** True si la clave pertenece al prefijo del hablante (evita apropiación de objetos). */
export function isAudioKeyOwnedBy(key: string, speakerUuid: string): boolean {
  return key.startsWith(`${AUDIO_PREFIX}/${speakerUuid}/`);
}

/** TTL de las presigned URLs de audio, leído del entorno (default 900 s). */
export function audioPresignedTtlSeconds(env: NodeJS.ProcessEnv = process.env): number {
  const parsed = Number(env.AUDIO_PRESIGNED_TTL_SECONDS);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : DEFAULT_AUDIO_TTL_SECONDS;
}

export interface PresignedPost {
  url: string;
  fields: Record<string, string>;
}

/** Genera una presigned POST con condición `content-length-range` y Content-Type fijo. */
export async function createAudioUploadPost(
  args: {
    bucket: string;
    key: string;
    contentType: AudioContentType;
    expiresInSeconds?: number;
    maxBytes?: number;
  },
  client: S3 = signingClient,
): Promise<PresignedPost> {
  const result = await createPresignedPost(client, {
    Bucket: args.bucket,
    Key: args.key,
    Expires: args.expiresInSeconds ?? DEFAULT_AUDIO_TTL_SECONDS,
    Fields: { 'Content-Type': args.contentType },
    Conditions: [
      ['content-length-range', 1, args.maxBytes ?? AUDIO_MAX_BYTES],
      ['eq', '$Content-Type', args.contentType],
    ],
  });

  return {
    url: result.url,
    fields: result.fields as Record<string, string>,
  };
}

/** Genera una presigned GET para reproducir un audio. */
export async function createAudioDownloadUrl(
  args: { bucket: string; key: string; expiresInSeconds?: number },
  client: S3 = signingClient,
): Promise<string> {
  return getSignedUrl(
    client,
    new GetObjectCommand({ Bucket: args.bucket, Key: args.key }),
    { expiresIn: args.expiresInSeconds ?? DEFAULT_AUDIO_TTL_SECONDS },
  );
}

export interface HeadObjectResult {
  exists: boolean;
  contentType?: string;
  contentLength?: number;
}

function isNotFound(error: unknown): boolean {
  const candidate = error as {
    name?: string;
    $metadata?: { httpStatusCode?: number };
  } | undefined;
  if (candidate?.$metadata?.httpStatusCode === 404) {
    return true;
  }
  return candidate?.name === 'NotFound' || candidate?.name === 'NoSuchKey';
}

/**
 * Verifica que un objeto exista. No lanza si el objeto no existe:
 * devuelve `exists: false`. Cualquier otro error de S3 se propaga.
 */
export async function headObject(
  args: { bucket: string; key: string },
  client: S3 = defaultClient,
): Promise<HeadObjectResult> {
  try {
    const output: HeadObjectCommandOutput = await client.send(
      new HeadObjectCommand({ Bucket: args.bucket, Key: args.key }),
    );
    return {
      exists: true,
      ...(output.ContentType ? { contentType: output.ContentType } : {}),
      ...(typeof output.ContentLength === 'number'
        ? { contentLength: output.ContentLength }
        : {}),
    };
  } catch (error) {
    if (isNotFound(error)) {
      return { exists: false };
    }
    throw error;
  }
}
