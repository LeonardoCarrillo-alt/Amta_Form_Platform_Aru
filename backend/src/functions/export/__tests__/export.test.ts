import { beforeAll, describe, expect, it, jest } from '@jest/globals';
import type { S3Client } from '@aws-sdk/client-s3';
import type { SQSClient } from '@aws-sdk/client-sqs';
import { crearExportJob, obtenerExportJob, type ExportJob } from '../service';

beforeAll(() => {
  process.env.AUDIO_BUCKET_NAME = 'aru-audio-test';
  process.env.EXPORT_QUEUE_URL = 'https://sqs.example/queue';
});

const JOB_ID = '11111111-1111-4111-8111-111111111111';

function fakeS3(job?: ExportJob) {
  const send = jest.fn(async (command: unknown): Promise<unknown> => {
    if ((command as { constructor: { name: string } }).constructor.name === 'GetObjectCommand') {
      return {
        Body: {
          transformToByteArray: async () => Buffer.from(JSON.stringify(job)),
        },
      };
    }
    return {};
  });
  return { s3: { send } as unknown as S3Client, send };
}

describe('export', () => {
  it('crea el job, lo guarda en S3 y encola el mensaje', async () => {
    const s3 = fakeS3();
    const sqsSend = jest.fn(async () => ({}));

    const result = await crearExportJob(
      { formato: 'csv', solo_aprobadas: true },
      {
        s3: s3.s3,
        sqs: { send: sqsSend } as unknown as SQSClient,
        newId: () => JOB_ID,
        now: () => new Date('2026-12-01T10:00:00.000Z'),
      },
    );

    expect(result).toEqual({ job_id: JOB_ID, estado: 'pendiente' });
    expect(s3.send).toHaveBeenCalledTimes(1);
    expect(sqsSend).toHaveBeenCalledTimes(1);
  });

  it('genera una nueva URL de descarga al consultar un job completado', async () => {
    const s3 = fakeS3({
      job_id: JOB_ID,
      formato: 'csv',
      solo_aprobadas: true,
      estado: 'completado',
      creado_en: '2026-12-01T10:00:00.000Z',
      s3_key: `exports/${JOB_ID}.csv`,
      total_registros: 3,
    });
    const presign = jest.fn(async (key: string) => `https://signed/${key}`);

    const result = await obtenerExportJob(JOB_ID, { s3: s3.s3, presign });

    expect(result.estado).toBe('completado');
    expect(result.download_url).toBe(`https://signed/exports/${JOB_ID}.csv`);
    expect(result.total_registros).toBe(3);
  });
});
