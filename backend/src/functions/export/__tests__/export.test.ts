import { beforeAll, describe, expect, it, jest } from '@jest/globals';
import type { S3Client } from '@aws-sdk/client-s3';
import type { SQSClient } from '@aws-sdk/client-sqs';
import type { DocumentClient } from '../../../lib/dynamo';
import type { RespuestaItem } from '../../../lib/types';
import {
  crearExportJob,
  MIN_PART_BYTES,
  obtenerExportJob,
  procesarExportJob,
  type ExportJob,
  type ExportPart,
} from '../service';
import { createExportHandler } from '../handler';

beforeAll(() => {
  process.env.TABLE_RESPUESTAS = 'Respuestas';
  process.env.AUDIO_BUCKET_NAME = 'aru-audio-test';
  process.env.EXPORT_QUEUE_URL = 'https://sqs.example/queue';
});

const JOB_ID = '11111111-1111-4111-8111-111111111111';
const JOB_KEY = `exports/jobs/${JOB_ID}.json`;

function respuesta(id: string, overrides: Partial<RespuestaItem> = {}): RespuestaItem {
  return {
    respuesta_id: id,
    palabra_id: `p-${id}`,
    speaker_uuid: 'speaker-1',
    lote_id: 'lote-1',
    texto_es: 'agua',
    traduccion_aymara: 'uma',
    audio_key: `audios/${id}.webm`,
    duracion_audio_seg: 3,
    variantes: [],
    saltada: false,
    estado_revision: 'aprobada',
    variante_dialectal: 'La Paz',
    categoria: 'naturaleza',
    tipo: 'palabra',
    timestamp: '2026-12-01T10:00:00.000Z',
    ...overrides,
  };
}

function job(overrides: Partial<ExportJob> = {}): ExportJob {
  return {
    job_id: JOB_ID,
    formato: 'csv',
    solo_aprobadas: true,
    estado: 'pendiente',
    creado_en: '2026-12-01T10:00:00.000Z',
    ...overrides,
  };
}

interface S3Mundo {
  jobs: Map<string, ExportJob>;
  outputs: Map<string, string>;
  parts: Array<{ partNumber: number; body: string }>;
  completedParts?: ExportPart[];
  aborted: boolean;
}

function fakeS3(initial?: ExportJob, opciones: { fallarUpload?: boolean } = {}) {
  const mundo: S3Mundo = {
    jobs: new Map(),
    outputs: new Map(),
    parts: [],
    aborted: false,
  };
  if (initial) mundo.jobs.set(JOB_KEY, initial);

  const send = jest.fn(async (command: any): Promise<unknown> => {
    const input = command.input ?? {};
    switch (command.constructor.name) {
      case 'GetObjectCommand': {
        const guardado = mundo.jobs.get(String(input.Key));
        if (!guardado) {
          throw Object.assign(new Error('NoSuchKey'), { name: 'NoSuchKey' });
        }
        return {
          Body: {
            transformToByteArray: async () => Buffer.from(JSON.stringify(guardado)),
          },
        };
      }
      case 'PutObjectCommand': {
        const key = String(input.Key);
        if (key.endsWith('.json')) {
          mundo.jobs.set(key, JSON.parse(String(input.Body)) as ExportJob);
        } else {
          mundo.outputs.set(key, String(input.Body ?? ''));
        }
        return {};
      }
      case 'CreateMultipartUploadCommand':
        return { UploadId: 'upload-1' };
      case 'UploadPartCommand': {
        if (opciones.fallarUpload) throw new Error('fallo simulado de UploadPart');
        mundo.parts.push({ partNumber: input.PartNumber, body: String(input.Body ?? '') });
        return { ETag: `etag-${input.PartNumber}` };
      }
      case 'CompleteMultipartUploadCommand':
        mundo.completedParts = input.MultipartUpload?.Parts as ExportPart[];
        return {};
      case 'AbortMultipartUploadCommand':
        mundo.aborted = true;
        return {};
      default:
        return {};
    }
  });

  return { s3: { send } as unknown as S3Client, send, mundo };
}

function fakeSqs() {
  const mensajes: unknown[] = [];
  const send = jest.fn(async (command: any) => {
    mensajes.push(JSON.parse(String(command.input?.MessageBody ?? '{}')));
    return {};
  });
  return { sqs: { send } as unknown as SQSClient, send, mensajes };
}

function fakeClient(query: jest.Mock): DocumentClient {
  return { send: query } as unknown as DocumentClient;
}

describe('T6.2 exportación', () => {
  it('crea el job, lo guarda en S3 y encola el mensaje', async () => {
    const s3 = fakeS3();
    const sqs = fakeSqs();

    const result = await crearExportJob(
      { formato: 'csv', solo_aprobadas: true },
      {
        s3: s3.s3,
        sqs: sqs.sqs,
        newId: () => JOB_ID,
        now: () => new Date('2026-12-01T10:00:00.000Z'),
      },
    );

    expect(result).toEqual({ job_id: JOB_ID, estado: 'pendiente' });
    expect(s3.mundo.jobs.get(JOB_KEY)).toMatchObject({
      job_id: JOB_ID,
      estado: 'pendiente',
      solo_aprobadas: true,
    });
    expect(sqs.mensajes).toEqual([
      { job_id: JOB_ID, formato: 'csv', solo_aprobadas: true },
    ]);
  });

  it('genera una URL nueva en cada consulta de un job completado', async () => {
    const s3 = fakeS3(
      job({
        estado: 'completado',
        s3_key: `exports/${JOB_ID}.csv`,
        total_registros: 3,
      }),
    );
    const presign = jest
      .fn<(_: string) => Promise<string>>()
      .mockResolvedValueOnce('https://signed/1')
      .mockResolvedValueOnce('https://signed/2');

    const primero = await obtenerExportJob(JOB_ID, { s3: s3.s3, presign });
    const segundo = await obtenerExportJob(JOB_ID, { s3: s3.s3, presign });

    expect(primero.download_url).toBe('https://signed/1');
    expect(segundo.download_url).toBe('https://signed/2');
    expect(primero.s3_key).toBe(`exports/${JOB_ID}.csv`);
    expect(primero.total_registros).toBe(3);
  });

  it('exporta solo aprobadas, sin PII y con cabecera CSV una sola vez', async () => {
    const s3 = fakeS3(job());
    const sqs = fakeSqs();
    const query = jest.fn(async (command: any) => {
      const input = command.input;
      return input.ExpressionAttributeValues?.[':estado'] === 'aprobada'
        ? { Items: [respuesta('r-1'), respuesta('r-2')] }
        : { Items: [] };
    });

    await procesarExportJob(JOB_ID, {
      s3: s3.s3,
      sqs: sqs.sqs,
      client: fakeClient(query),
      now: () => new Date('2026-12-01T10:00:00.000Z'),
    });

    const guardado = s3.mundo.jobs.get(JOB_KEY)!;
    expect(guardado.estado).toBe('completado');
    expect(guardado.total_registros).toBe(2);
    expect(guardado.s3_key).toBe(`exports/${JOB_ID}.csv`);
    expect(s3.mundo.parts).toHaveLength(1);
    expect(s3.mundo.parts[0].body.startsWith('respuesta_id,texto_es')).toBe(true);
    expect(s3.mundo.parts[0].body).not.toMatch(/email|nombre|cognito_sub/i);

    const estadosConsultados = query.mock.calls.map(
      ([command]: any[]) => command.input.ExpressionAttributeValues?.[':estado'],
    );
    expect(estadosConsultados).toEqual(['aprobada']);
  });

  it('reanuda desde el checkpoint y no repite la cabecera CSV', async () => {
    const s3 = fakeS3(job());
    const sqs = fakeSqs();
    const query = jest.fn(async (command: any) => {
      const input = command.input;
      if (input.ExpressionAttributeValues?.[':estado'] !== 'aprobada') return { Items: [] };
      if (input.ExclusiveStartKey) {
        return { Items: [respuesta('r-2')] };
      }
      return {
        Items: [respuesta('r-1')],
        LastEvaluatedKey: { respuesta_id: 'r-1', estado_revision: 'aprobada' },
      };
    });
    const deps = {
      s3: s3.s3,
      sqs: sqs.sqs,
      client: fakeClient(query),
      now: () => new Date('2026-12-01T10:00:00.000Z'),
      // Umbral pequeño para forzar varias partes con pocos datos de prueba.
      minPartBytes: 1,
    };

    await procesarExportJob(JOB_ID, deps);

    const checkpoint = s3.mundo.jobs.get(JOB_KEY)!;
    expect(checkpoint.estado).toBe('procesando');
    expect(checkpoint.last_evaluated_key).toBeTruthy();
    expect(checkpoint.parts).toHaveLength(1);
    expect(sqs.mensajes).toEqual([{ job_id: JOB_ID, continuacion: true }]);

    await procesarExportJob(JOB_ID, deps);

    const completado = s3.mundo.jobs.get(JOB_KEY)!;
    expect(completado.estado).toBe('completado');
    expect(completado.total_registros).toBe(2);
    expect(s3.mundo.parts).toHaveLength(2);
    expect(s3.mundo.parts[0].body.startsWith('respuesta_id,texto_es')).toBe(true);
    expect(s3.mundo.parts[1].body.startsWith('respuesta_id,texto_es')).toBe(false);

    const partesCompletadas = s3.mundo.completedParts!;
    expect(partesCompletadas.map((p) => p.PartNumber)).toEqual([1, 2]);
    expect(new Set(partesCompletadas.map((p) => p.PartNumber)).size).toBe(2);

    // Una tercera entrega del mismo job completado no sube partes nuevas.
    await procesarExportJob(JOB_ID, deps);
    expect(s3.mundo.parts).toHaveLength(2);
  });

  it('aborta el multipart y marca el job como error si falla', async () => {
    const s3 = fakeS3(job(), { fallarUpload: true });
    const sqs = fakeSqs();
    const query = jest.fn(async () => ({ Items: [respuesta('r-1')] }));

    await expect(
      procesarExportJob(JOB_ID, {
        s3: s3.s3,
        sqs: sqs.sqs,
        client: fakeClient(query),
        now: () => new Date('2026-12-01T10:00:00.000Z'),
      }),
    ).rejects.toThrow('fallo simulado de UploadPart');

    expect(s3.mundo.aborted).toBe(true);
    const fallido = s3.mundo.jobs.get(JOB_KEY)!;
    expect(fallido).toMatchObject({
      estado: 'error',
      mensaje: 'fallo simulado de UploadPart',
      parts: [],
    });
    expect(fallido.upload_id).toBeUndefined();
  });

  it('exporta un archivo vacío sin crear partes', async () => {
    const s3 = fakeS3(job());
    const sqs = fakeSqs();
    const query = jest.fn(async () => ({ Items: [] }));

    await procesarExportJob(JOB_ID, {
      s3: s3.s3,
      sqs: sqs.sqs,
      client: fakeClient(query),
    });

    const guardado = s3.mundo.jobs.get(JOB_KEY)!;
    expect(guardado.estado).toBe('completado');
    expect(guardado.total_registros).toBe(0);
    expect(s3.mundo.parts).toHaveLength(0);
    expect(s3.mundo.outputs.get(`exports/${JOB_ID}.csv`)).toBe('');
  });

  it('propaga errores de SQS para que la cola reintente y use la DLQ', async () => {
    const s3 = fakeS3(job(), { fallarUpload: true });
    const sqs = fakeSqs();
    const query = jest.fn(async () => ({ Items: [respuesta('r-1')] }));
    const handler = createExportHandler({
      s3: s3.s3,
      sqs: sqs.sqs,
      client: fakeClient(query),
      now: () => new Date('2026-12-01T10:00:00.000Z'),
    });

    const evento = {
      Records: [{ eventSource: 'aws:sqs', body: JSON.stringify({ job_id: JOB_ID }) }],
    };

    await expect(handler(evento)).rejects.toThrow('fallo simulado de UploadPart');
    expect(s3.mundo.aborted).toBe(true);
    expect(s3.mundo.jobs.get(JOB_KEY)!.estado).toBe('error');
  });

  it('sube partes de al menos 5 MiB salvo la última al exportar muchos registros', async () => {
    const s3 = fakeS3(job());
    const sqs = fakeSqs();
    const primeraPagina = Array.from({ length: 1000 }, (_, i) =>
      respuesta(`r-${i}`, { texto_es: 'x'.repeat(6000) }),
    );
    const segundaPagina = Array.from({ length: 100 }, (_, i) =>
      respuesta(`s-${i}`, { texto_es: 'x'.repeat(6000) }),
    );
    const query = jest.fn(async (command: any) => {
      if (command.input.ExclusiveStartKey) return { Items: segundaPagina };
      return {
        Items: primeraPagina,
        LastEvaluatedKey: { respuesta_id: 'r-999', estado_revision: 'aprobada' },
      };
    });
    const deps = {
      s3: s3.s3,
      sqs: sqs.sqs,
      client: fakeClient(query),
      now: () => new Date('2026-12-01T10:00:00.000Z'),
    };

    await procesarExportJob(JOB_ID, deps);

    expect(s3.mundo.jobs.get(JOB_KEY)!.estado).toBe('procesando');
    expect(sqs.mensajes).toEqual([{ job_id: JOB_ID, continuacion: true }]);

    await procesarExportJob(JOB_ID, deps);

    expect(s3.mundo.jobs.get(JOB_KEY)!.estado).toBe('completado');
    expect(s3.mundo.jobs.get(JOB_KEY)!.total_registros).toBe(1100);
    expect(s3.mundo.parts).toHaveLength(2);
    expect(Buffer.byteLength(s3.mundo.parts[0].body, 'utf8')).toBeGreaterThanOrEqual(MIN_PART_BYTES);
    expect(Buffer.byteLength(s3.mundo.parts[1].body, 'utf8')).toBeLessThan(MIN_PART_BYTES);
    expect(s3.mundo.parts[0].body.startsWith('respuesta_id,texto_es')).toBe(true);
    expect(s3.mundo.parts[1].body.startsWith('respuesta_id,texto_es')).toBe(false);
  });
});
