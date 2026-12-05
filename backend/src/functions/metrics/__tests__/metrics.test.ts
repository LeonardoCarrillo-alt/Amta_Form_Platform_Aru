import { beforeAll, describe, expect, it } from '@jest/globals';
import { fakeClient } from '../../__tests__/fakes';
import type { RespuestaItem } from '../../../lib/types';
import { obtenerMetricas } from '../service';

beforeAll(() => {
  process.env.TABLE_RESPUESTAS = 'Respuestas';
});

function respuesta(overrides: Partial<RespuestaItem>): RespuestaItem {
  return {
    respuesta_id: '11111111-1111-4111-8111-111111111111',
    palabra_id: 'p',
    speaker_uuid: 'speaker-1',
    lote_id: 'l',
    texto_es: 'agua',
    traduccion_aymara: 'uma',
    audio_key: 'audios/a.webm',
    duracion_audio_seg: 3,
    saltada: false,
    estado_revision: 'aprobada',
    variante_dialectal: 'La Paz',
    categoria: 'naturaleza',
    tipo: 'palabra',
    timestamp: '2026-12-01T10:00:00.000Z',
    ...overrides,
  };
}

describe('metrics', () => {
  it('agrega aprobadas, pendientes y colaboradores activos en 24 h', async () => {
    const { client } = fakeClient({
      query: (input) => {
        const estado = input.ExpressionAttributeValues?.[':estado'];
        if (estado === 'aprobada') {
          return {
            Items: [
              respuesta({}),
              respuesta({ respuesta_id: 'r2', speaker_uuid: 'speaker-2', timestamp: '2026-11-01T00:00:00.000Z' }),
            ],
          };
        }
        if (estado === 'pendiente') {
          return { Items: [respuesta({ respuesta_id: 'r3', estado_revision: 'pendiente' })] };
        }
        return { Items: [] };
      },
    });

    const result = await obtenerMetricas({
      client,
      now: () => new Date('2026-12-01T12:00:00.000Z'),
    });

    expect(result.aprobadas).toBe(2);
    expect(result.pendientes_revision).toBe(1);
    expect(result.colaboradores_activos_hoy).toBe(1);
    expect(result.duracion_total_audio_seg).toBe(6);
    expect(result.por_variante).toEqual({ 'La Paz': 2 });
  });
});
