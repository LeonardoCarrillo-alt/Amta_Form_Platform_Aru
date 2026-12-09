import { beforeAll, describe, expect, it } from '@jest/globals';
import { QueryCommand, ScanCommand } from '@aws-sdk/lib-dynamodb';
import type { QueryCommandInput } from '@aws-sdk/lib-dynamodb';
import { fakeClient } from '../../__tests__/fakes';
import type { RespuestaItem } from '../../../lib/types';
import { obtenerMetricas } from '../service';

beforeAll(() => {
  process.env.TABLE_RESPUESTAS = 'Respuestas';
});

const AHORA = '2026-12-01T12:00:00.000Z';
const DESDE = '2026-11-30T12:00:00.000Z';

function respuesta(overrides: Partial<RespuestaItem> = {}): RespuestaItem {
  return {
    respuesta_id: 'r-1',
    palabra_id: 'p-1',
    speaker_uuid: 'speaker-1',
    lote_id: 'l-1',
    texto_es: 'agua',
    traduccion_aymara: 'uma',
    audio_key: 'audios/a.webm',
    duracion_audio_seg: 3,
    saltada: false,
    estado_revision: 'aprobada',
    variante_dialectal: 'La Paz',
    categoria: 'naturaleza',
    tipo: 'palabra',
    timestamp: '2026-12-01T11:00:00.000Z',
    ...overrides,
  };
}

const DATOS: RespuestaItem[] = [
  respuesta({ respuesta_id: 'ap-1', speaker_uuid: 'speaker-1', timestamp: '2026-12-01T11:00:00.000Z' }),
  respuesta({
    respuesta_id: 'ap-2',
    speaker_uuid: 'speaker-2',
    timestamp: '2026-11-29T10:00:00.000Z',
    duracion_audio_seg: 5,
    variante_dialectal: 'Oruro',
    categoria: 'familia',
    tipo: 'frase',
  }),
  respuesta({
    respuesta_id: 'pe-1',
    speaker_uuid: 'speaker-1',
    estado_revision: 'pendiente',
    timestamp: '2026-12-01T10:00:00.000Z',
  }),
  respuesta({
    respuesta_id: 'pe-2',
    speaker_uuid: 'speaker-3',
    estado_revision: 'pendiente',
    timestamp: '2026-11-30T10:00:00.000Z',
  }),
  respuesta({
    respuesta_id: 're-1',
    speaker_uuid: 'speaker-4',
    estado_revision: 'rechazada',
    timestamp: '2026-12-01T09:00:00.000Z',
  }),
  respuesta({
    respuesta_id: 're-2',
    speaker_uuid: 'speaker-5',
    estado_revision: 'rechazada',
    timestamp: '2026-11-28T09:00:00.000Z',
  }),
];

describe('T6.1 métricas', () => {
  it('calcula totales, desgloses y activos con ventana deslizante', async () => {
    const queries: QueryCommandInput[] = [];
    const fake = fakeClient({
      query: (input) => {
        queries.push(input);
        const estado = input.ExpressionAttributeValues?.[':estado'];
        const conVentana = String(input.KeyConditionExpression).includes('#timestamp');
        const desde = input.ExpressionAttributeValues?.[':desde'];
        const items = DATOS.filter(
          (item) =>
            item.estado_revision === estado &&
            (!conVentana || (desde !== undefined && item.timestamp >= String(desde))),
        );
        return { Items: items };
      },
    });

    const resultado = await obtenerMetricas({
      client: fake.client,
      now: () => new Date(AHORA),
    });

    expect(resultado).toMatchObject({
      total_muestras_meta: 100_000,
      aprobadas: 2,
      pendientes_revision: 2,
      colaboradores_activos_hoy: 2,
      duracion_total_audio_seg: 8,
      por_variante: { 'La Paz': 1, Oruro: 1 },
      por_categoria: { naturaleza: 1, familia: 1 },
      por_tipo: { palabra: 1, frase: 1 },
    });

    expect(queries).toHaveLength(5);
    const activas = queries.filter((q) => String(q.KeyConditionExpression).includes('#timestamp'));
    expect(activas).toHaveLength(3);
    expect(activas.map((q) => q.ExpressionAttributeValues?.[':estado']).sort()).toEqual([
      'aprobada',
      'pendiente',
      'rechazada',
    ]);
    for (const query of activas) {
      expect(query.KeyConditionExpression).toBe(
        'estado_revision = :estado AND #timestamp >= :desde',
      );
      expect(query.ExpressionAttributeValues?.[':desde']).toBe(DESDE);
    }

    // Solo se piden los atributos que se usan (menos transferencia y memoria).
    const porEstado = (estado: string) =>
      queries.find(
        (q) =>
          q.ExpressionAttributeValues?.[':estado'] === estado &&
          !String(q.KeyConditionExpression).includes('#timestamp'),
      );
    expect(porEstado('aprobada')?.ProjectionExpression).toBe(
      'variante_dialectal, categoria, tipo, duracion_audio_seg',
    );
    expect(porEstado('pendiente')?.ProjectionExpression).toBe('respuesta_id');
    for (const query of activas) expect(query.ProjectionExpression).toBe('speaker_uuid');

    const comandos = (fake.send.mock.calls as unknown[][]).map(([cmd]) => cmd);
    expect(comandos.some((cmd) => cmd instanceof ScanCommand)).toBe(false);
    expect(comandos.filter((cmd) => cmd instanceof QueryCommand)).toHaveLength(5);
  });

  it('devuelve ceros y mapas vacíos sin datos', async () => {
    const { client } = fakeClient({ query: () => ({ Items: [] }) });

    const resultado = await obtenerMetricas({
      client,
      now: () => new Date(AHORA),
    });

    expect(resultado).toEqual({
      total_muestras_meta: 100_000,
      aprobadas: 0,
      pendientes_revision: 0,
      colaboradores_activos_hoy: 0,
      duracion_total_audio_seg: 0,
      por_variante: {},
      por_categoria: {},
      por_tipo: {},
    });
  });

  it('no cuenta la misma persona dos veces si tiene varios estados activos', async () => {
    const { client } = fakeClient({
      query: (input) => {
        const estado = input.ExpressionAttributeValues?.[':estado'];
        if (estado === 'aprobada') {
          return { Items: [respuesta({ speaker_uuid: 'speaker-1' })] };
        }
        if (estado === 'pendiente') {
          return {
            Items: [
              respuesta({
                respuesta_id: 'p-2',
                speaker_uuid: 'speaker-1',
                estado_revision: 'pendiente',
              }),
            ],
          };
        }
        return { Items: [] };
      },
    });

    const resultado = await obtenerMetricas({
      client,
      now: () => new Date(AHORA),
    });

    expect(resultado.colaboradores_activos_hoy).toBe(1);
  });
});
