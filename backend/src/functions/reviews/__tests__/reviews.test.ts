import { beforeAll, describe, expect, it, jest } from '@jest/globals';
import { fakeClient } from '../../__tests__/fakes';
import type { RespuestaItem } from '../../../lib/types';
import { crearRevision, reservarMuestra } from '../service';

beforeAll(() => {
  process.env.TABLE_RESPUESTAS = 'Respuestas';
  process.env.TABLE_REVISIONES = 'Revisiones';
  process.env.TABLE_LEXICO = 'Lexico';
  process.env.TABLE_USUARIOS = 'Usuarios';
});

const RESP_ID = '11111111-1111-4111-8111-111111111111';
const REVISOR = 'reviewer-1';

function respuesta(overrides: Partial<RespuestaItem> = {}): RespuestaItem {
  return {
    respuesta_id: RESP_ID,
    palabra_id: '22222222-2222-4222-8222-222222222222',
    speaker_uuid: 'speaker-1',
    lote_id: '33333333-3333-4333-8333-333333333333',
    texto_es: 'agua',
    traduccion_aymara: 'uma',
    audio_key: 'audios/speaker-1/resp.webm',
    duracion_audio_seg: 3,
    variantes: [],
    saltada: false,
    estado_revision: 'pendiente',
    categoria: 'naturaleza',
    tipo: 'palabra',
    orden_colaborador: 21,
    ciclo_verificacion: 1,
    timestamp: '2026-12-01T10:00:00.000Z',
    ...overrides,
  };
}

describe('reviews', () => {
  it('reserva una muestra y devuelve la URL del audio', async () => {
    const { client, send } = fakeClient({
      get: () => ({ Item: respuesta() }),
      update: () => ({}),
    });
    const presignAudio = jest.fn(async () => 'https://s3.example/audio');

    const result = await reservarMuestra(RESP_ID, REVISOR, {
      client,
      presignAudio,
      now: () => new Date('2026-12-01T10:00:00.000Z'),
    });

    expect(result.audio_url).toBe('https://s3.example/audio');
    expect(send.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it('rechaza una revisión negativa sin motivo ni comentario', async () => {
    const { client } = fakeClient({
      get: () => ({
        Item: respuesta({
          en_revision_por: REVISOR,
          en_revision_hasta: '2026-12-01T10:10:00.000Z',
        }),
      }),
    });

    await expect(
      crearRevision(
        REVISOR,
        { respuesta_id: RESP_ID, decision: 'rechazada' },
        { client, now: () => new Date('2026-12-01T10:00:00.000Z') },
      ),
    ).rejects.toMatchObject({ code: 'validacion' });
  });
});
