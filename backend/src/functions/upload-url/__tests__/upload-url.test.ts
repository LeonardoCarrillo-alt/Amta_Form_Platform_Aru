import { beforeAll, describe, expect, it, jest } from '@jest/globals';
import { fakeClient } from '../../__tests__/fakes';
import type { LoteItem, UsuarioItem } from '../../../lib/types';
import { crearUrlSubida } from '../service';

beforeAll(() => {
  process.env.TABLE_LOTES = 'Lotes';
  process.env.AUDIO_BUCKET_NAME = 'aru-audio-test';
  process.env.AUDIO_PRESIGNED_TTL_SECONDS = '900';
});

const USER_ID = '11111111-1111-4111-8111-111111111111';
const LOTE_ID = '22222222-2222-4222-8222-222222222222';
const PALABRA_ID = '33333333-3333-4333-8333-333333333333';
const RESP_ID = '44444444-4444-4444-8444-444444444444';

const usuario: UsuarioItem = {
  user_id: USER_ID,
  cognito_sub: 'sub-1',
  grupo: 'Collaborators',
  consentimiento_version: '1.0',
  estado_verificacion: 'nuevo',
  estado_cuenta: 'activo',
  active_batch_id: LOTE_ID,
  primeras_revisiones_completadas: 0,
  primeras_aprobadas: 0,
  orden_verificacion_ciclo: 1,
  total_aportes: 0,
  total_aprobados: 0,
  muestreo_contador: 0,
};

const lote: LoteItem = {
  lote_id: LOTE_ID,
  user_id: USER_ID,
  palabra_ids: [PALABRA_ID],
  requested_size: 10,
  palabras_adquiridas: 1,
  indice_actual: 0,
  estado: 'activo',
  ultima_actividad: '2026-12-01T10:00:00.000Z',
  creado_en: '2026-12-01T10:00:00.000Z',
};

describe('upload-url', () => {
  it('genera la clave y la presigned POST para la tarjeta actual', async () => {
    const { client } = fakeClient({ get: () => ({ Item: lote }) });
    const createPost = jest.fn(async (args: { key: string; expiresInSeconds?: number }) => ({
      url: 'https://s3.example/upload',
      fields: { key: args.key, Policy: 'policy' },
    }));

    const result = await crearUrlSubida(
      usuario,
      {
        respuesta_id: RESP_ID,
        lote_id: LOTE_ID,
        palabra_id: PALABRA_ID,
        content_type: 'audio/webm',
        variante_index: null,
      },
      { client, createPost },
    );

    expect(result.audio_key).toBe(`audios/${USER_ID}/${RESP_ID}.webm`);
    expect(result.url).toBe('https://s3.example/upload');
    expect(createPost).toHaveBeenCalledWith(
      expect.objectContaining({
        bucket: 'aru-audio-test',
        key: `audios/${USER_ID}/${RESP_ID}.webm`,
        contentType: 'audio/webm',
        expiresInSeconds: 900,
      }),
    );
  });

  it('rechaza una tarjeta que no es la actual del lote', async () => {
    const { client } = fakeClient({
      get: () => ({ Item: { ...lote, indice_actual: 1, palabra_ids: ['otra', 'otra-mas'] } }),
    });

    await expect(
      crearUrlSubida(
        usuario,
        {
          respuesta_id: RESP_ID,
          lote_id: LOTE_ID,
          palabra_id: PALABRA_ID,
          content_type: 'audio/webm',
        },
        { client, createPost: async () => ({ url: '', fields: {} }) },
      ),
    ).rejects.toMatchObject({ code: 'tarjeta_fuera_de_orden' });
  });
});
