/**
 * Lambda `export`: exportación asíncrona del dataset (design.md §4.7).
 *
 * El handler HTTP crea/consulta jobs; el mismo handler procesa eventos SQS.
 */

import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
  UploadPartCommand,
} from '@aws-sdk/client-s3';
import { SendMessageCommand, SQSClient } from '@aws-sdk/client-sqs';
import { ValidationError } from '../../lib/errors';
import { nowIso, query, table, type DocumentClient } from '../../lib/dynamo';
import { isLocalMode, LOCALSTACK_ENDPOINT } from '../../lib/local';
import { createAudioDownloadUrl } from '../../lib/s3';
import type { RespuestaItem } from '../../lib/types';

export type FormatoExport = 'csv' | 'jsonl';
export type EstadoExport = 'pendiente' | 'procesando' | 'completado' | 'error';

export interface ExportPart {
  PartNumber: number;
  ETag: string;
}

export interface ExportJob {
  job_id: string;
  formato: FormatoExport;
  solo_aprobadas: boolean;
  estado: EstadoExport;
  creado_en: string;
  actualizado_en?: string;
  progreso?: number;
  s3_key?: string;
  total_registros?: number;
  mensaje?: string;
  estado_idx?: number;
  last_evaluated_key?: Record<string, unknown>;
  upload_id?: string;
  parts?: ExportPart[];
  registros_procesados?: number;
}

export interface ExportDeps {
  client?: DocumentClient;
  s3?: S3Client;
  sqs?: SQSClient;
  now?: () => Date;
  newId?: () => string;
  presign?: (key: string) => Promise<string>;
  /** Tamaño mínimo de parte multipart; inyectable en pruebas. */
  minPartBytes?: number;
}

export const EXPORT_PRESIGN_TTL_SECONDS = 3600;
// S3 exige >= 5 MiB por parte salvo la última.
export const MIN_PART_BYTES = 5 * 1024 * 1024;
export const QUERY_PAGE_SIZE = 1000;

const localEndpoint = isLocalMode() ? LOCALSTACK_ENDPOINT : undefined;
const s3Endpoint = process.env.S3_ENDPOINT || localEndpoint;
const sqsEndpoint = process.env.SQS_ENDPOINT || localEndpoint;
const s3Default = new S3Client(
  s3Endpoint
    ? {
        endpoint: s3Endpoint,
        forcePathStyle: true,
        requestChecksumCalculation: 'WHEN_REQUIRED',
        responseChecksumValidation: 'WHEN_REQUIRED',
      }
    : {},
);
const sqsDefault = new SQSClient(sqsEndpoint ? { endpoint: sqsEndpoint } : {});

function bucketName(): string {
  const bucket = process.env.AUDIO_BUCKET_NAME;
  if (!bucket) throw new Error('Falta la variable de entorno AUDIO_BUCKET_NAME.');
  return bucket;
}

function queueUrl(): string {
  const url = process.env.EXPORT_QUEUE_URL;
  if (!url) throw new Error('Falta la variable de entorno EXPORT_QUEUE_URL.');
  return url;
}

function jobKey(jobId: string): string {
  return `exports/jobs/${jobId}.json`;
}

function outputKey(job: ExportJob): string {
  return `exports/${job.job_id}.${job.formato}`;
}

async function leerJob(jobId: string, deps: ExportDeps): Promise<ExportJob | undefined> {
  try {
    const result = await (deps.s3 ?? s3Default).send(
      new GetObjectCommand({ Bucket: bucketName(), Key: jobKey(jobId) }),
    );
    const bytes = await result.Body?.transformToByteArray();
    return bytes ? (JSON.parse(Buffer.from(bytes).toString('utf8')) as ExportJob) : undefined;
  } catch (error) {
    if ((error as { name?: string }).name === 'NoSuchKey') return undefined;
    throw error;
  }
}

async function guardarJob(job: ExportJob, deps: ExportDeps): Promise<void> {
  await (deps.s3 ?? s3Default).send(
    new PutObjectCommand({
      Bucket: bucketName(),
      Key: jobKey(job.job_id),
      Body: JSON.stringify(job),
      ContentType: 'application/json',
    }),
  );
}

export async function crearExportJob(
  input: { formato: FormatoExport; solo_aprobadas: boolean },
  deps: ExportDeps = {},
): Promise<{ job_id: string; estado: EstadoExport }> {
  const jobId = deps.newId ? deps.newId() : crypto.randomUUID();
  const job: ExportJob = {
    job_id: jobId,
    formato: input.formato,
    solo_aprobadas: input.solo_aprobadas,
    estado: 'pendiente',
    creado_en: (deps.now ? deps.now() : new Date()).toISOString(),
  };
  await guardarJob(job, deps);
  await (deps.sqs ?? sqsDefault).send(
    new SendMessageCommand({
      QueueUrl: queueUrl(),
      MessageBody: JSON.stringify({
        job_id: jobId,
        formato: input.formato,
        solo_aprobadas: input.solo_aprobadas,
      }),
    }),
  );
  return { job_id: jobId, estado: 'pendiente' };
}

export async function obtenerExportJob(
  jobId: string,
  deps: ExportDeps = {},
): Promise<{
  estado: EstadoExport;
  download_url?: string;
  s3_key?: string;
  total_registros?: number;
  progreso?: number;
  mensaje?: string;
}> {
  const job = await leerJob(jobId, deps);
  if (!job) throw new ValidationError('Job de exportación no encontrado.', { job_id: 'No existe.' });

  if (job.estado === 'completado' && job.s3_key) {
    const presign =
      deps.presign ??
      ((key: string) =>
        createAudioDownloadUrl({
          bucket: bucketName(),
          key,
          expiresInSeconds: EXPORT_PRESIGN_TTL_SECONDS,
        }));
    return {
      estado: job.estado,
      download_url: await presign(job.s3_key),
      s3_key: job.s3_key,
      ...(job.total_registros !== undefined ? { total_registros: job.total_registros } : {}),
    };
  }

  return {
    estado: job.estado,
    ...(job.progreso !== undefined ? { progreso: job.progreso } : {}),
    ...(job.mensaje ? { mensaje: job.mensaje } : {}),
  };
}

const CAMPOS_EXPORT = [
  'respuesta_id',
  'texto_es',
  'traduccion_aymara',
  'variantes',
  'audio_key',
  'region',
  'speaker_uuid',
  'timestamp',
] as const;

function proyectar(item: RespuestaItem): Record<string, unknown> {
  return {
    respuesta_id: item.respuesta_id,
    texto_es: item.texto_es,
    traduccion_aymara: item.traduccion_aymara ?? '',
    variantes: item.variantes ?? [],
    audio_key: item.audio_key ?? '',
    region: item.variante_dialectal ?? '',
    speaker_uuid: item.speaker_uuid,
    timestamp: item.timestamp,
  };
}

function csvEscape(value: unknown): string {
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  return `"${(text ?? '').replace(/"/g, '""')}"`;
}

function serializar(items: RespuestaItem[], formato: FormatoExport, incluirCabecera: boolean): string {
  if (formato === 'jsonl') {
    return items.map((item) => JSON.stringify(proyectar(item))).join('\n') + (items.length ? '\n' : '');
  }
  const rows = items.map((item) => CAMPOS_EXPORT.map((campo) => csvEscape(proyectar(item)[campo])).join(','));
  const lineas = [...(incluirCabecera && items.length > 0 ? [CAMPOS_EXPORT.join(',')] : []), ...rows];
  return lineas.length ? lineas.join('\n') + '\n' : '';
}

async function consultarPagina(
  estadoIdx: number,
  estados: readonly ('aprobada' | 'pendiente' | 'rechazada')[],
  exclusive: Record<string, unknown> | undefined,
  limit: number,
  deps: ExportDeps,
): Promise<{ items: RespuestaItem[]; lastKey?: Record<string, unknown>; nextEstadoIdx: number }> {
  const result = await query<RespuestaItem>(
    {
      TableName: table('respuestas'),
      IndexName: 'estado_revision-timestamp-index',
      KeyConditionExpression: 'estado_revision = :estado',
      ExpressionAttributeValues: { ':estado': estados[estadoIdx] },
      Limit: limit,
      ...(exclusive ? { ExclusiveStartKey: exclusive } : {}),
    },
    deps.client,
  );
  return {
    items: result.items,
    ...(result.lastEvaluatedKey ? { lastKey: result.lastEvaluatedKey } : {}),
    nextEstadoIdx: result.lastEvaluatedKey ? estadoIdx : estadoIdx + 1,
  };
}

async function procesarExportJobInterno(jobId: string, deps: ExportDeps = {}): Promise<void> {
  const s3 = deps.s3 ?? s3Default;
  const job = await leerJob(jobId, deps);
  if (!job || job.estado === 'completado') return;

  const estados = job.solo_aprobadas
    ? (['aprobada'] as const)
    : (['aprobada', 'pendiente', 'rechazada'] as const);

  job.estado = 'procesando';
  job.estado_idx = job.estado_idx ?? 0;
  job.parts = job.parts ?? [];
  job.registros_procesados = job.registros_procesados ?? 0;
  job.actualizado_en = (deps.now ? deps.now() : new Date()).toISOString();

  if (!job.upload_id) {
    const creado = await s3.send(
      new CreateMultipartUploadCommand({
        Bucket: bucketName(),
        Key: outputKey(job),
        ContentType: job.formato === 'csv' ? 'text/csv' : 'application/x-ndjson',
      }),
    );
    job.upload_id = creado.UploadId;
    // Persistir el upload_id antes de subir la primera parte: si falla,
    // marcarError puede abortar el multipart y un reintento empieza limpio.
    await guardarJob(job, deps);
  }

  let estadoIdx = job.estado_idx;
  let exclusive = job.last_evaluated_key;
  const items: RespuestaItem[] = [];
  const incluirCabecera = job.parts.length === 0;
  const minPartBytes = deps.minPartBytes ?? MIN_PART_BYTES;
  let body = '';

  // Acumula páginas hasta alcanzar el mínimo de parte (o agotar los datos).
  // Así ninguna parte intermedia queda por debajo de los 5 MiB de S3.
  while (estadoIdx < estados.length) {
    const pagina = await consultarPagina(estadoIdx, estados, exclusive, QUERY_PAGE_SIZE, deps);
    items.push(...pagina.items);
    estadoIdx = pagina.nextEstadoIdx;
    exclusive = pagina.lastKey;

    body = serializar(items, job.formato, incluirCabecera);
    if (Buffer.byteLength(body, 'utf8') >= minPartBytes) break;
  }

  if (body.length > 0) {
    const partNumber = job.parts.length + 1;
    const uploaded = await s3.send(
      new UploadPartCommand({
        Bucket: bucketName(),
        Key: outputKey(job),
        UploadId: job.upload_id,
        PartNumber: partNumber,
        Body: body,
      }),
    );
    if (uploaded.ETag) job.parts.push({ PartNumber: partNumber, ETag: uploaded.ETag });
  }

  job.registros_procesados += items.length;
  job.estado_idx = estadoIdx;
  job.last_evaluated_key = exclusive;
  job.progreso = estadoIdx >= estados.length ? 1 : undefined;
  job.actualizado_en = (deps.now ? deps.now() : new Date()).toISOString();

  const terminado = estadoIdx >= estados.length;
  if (!terminado) {
    await guardarJob(job, deps);
    await (deps.sqs ?? sqsDefault).send(
      new SendMessageCommand({
        QueueUrl: queueUrl(),
        MessageBody: JSON.stringify({ job_id: jobId, continuacion: true }),
      }),
    );
    return;
  }

  if (!job.upload_id || job.parts.length === 0) {
    await s3.send(
      new PutObjectCommand({
        Bucket: bucketName(),
        Key: outputKey(job),
        Body: '',
        ContentType: job.formato === 'csv' ? 'text/csv' : 'application/x-ndjson',
      }),
    );
    if (job.upload_id) {
      try {
        await s3.send(
          new AbortMultipartUploadCommand({
            Bucket: bucketName(),
            Key: outputKey(job),
            UploadId: job.upload_id,
          }),
        );
      } catch {
        // El upload vacío puede no existir; no impide completar el job.
      }
    }
  } else {
    const partes = [...new Map(job.parts.map((parte) => [parte.PartNumber, parte])).values()].sort(
      (a, b) => a.PartNumber - b.PartNumber,
    );
    await s3.send(
      new CompleteMultipartUploadCommand({
        Bucket: bucketName(),
        Key: outputKey(job),
        UploadId: job.upload_id,
        MultipartUpload: { Parts: partes },
      }),
    );
  }

  job.estado = 'completado';
  job.s3_key = outputKey(job);
  job.total_registros = job.registros_procesados;
  job.actualizado_en = (deps.now ? deps.now() : new Date()).toISOString();
  await guardarJob(job, deps);
}

async function marcarError(jobId: string, error: unknown, deps: ExportDeps): Promise<void> {
  const s3 = deps.s3 ?? s3Default;
  const job = await leerJob(jobId, deps).catch(() => undefined);
  if (!job || job.estado === 'completado') return;

  if (job.upload_id) {
    try {
      await s3.send(
        new AbortMultipartUploadCommand({
          Bucket: bucketName(),
          Key: outputKey(job),
          UploadId: job.upload_id,
        }),
      );
    } catch {
      // El upload pudo haber fallado antes de crearse; no impide registrar el error.
    }
  }

  job.estado = 'error';
  job.mensaje = (error instanceof Error ? error.message : String(error)).slice(0, 500);
  job.actualizado_en = (deps.now ? deps.now() : new Date()).toISOString();
  // Un reintento de SQS empieza un upload nuevo desde el inicio.
  job.upload_id = undefined;
  job.parts = [];
  job.last_evaluated_key = undefined;
  job.estado_idx = 0;
  job.registros_procesados = 0;
  job.progreso = undefined;
  await guardarJob(job, deps).catch(() => undefined);
}

export async function procesarExportJob(jobId: string, deps: ExportDeps = {}): Promise<void> {
  try {
    await procesarExportJobInterno(jobId, deps);
  } catch (error) {
    await marcarError(jobId, error, deps);
    throw error;
  }
}

export { nowIso };
