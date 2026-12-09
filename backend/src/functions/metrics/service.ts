/**
 * Lambda `metrics`: métricas del dashboard (design.md §4.6).
 */

import { queryAll, table, type DocumentClient } from '../../lib/dynamo';
import type { RespuestaItem } from '../../lib/types';

export const TOTAL_MUESTRAS_META = 100_000;
export const VENTANA_ACTIVOS_MS = 24 * 60 * 60 * 1000;

/**
 * Atributos que realmente usa cada consulta. Reducen la transferencia y la
 * memoria de la Lambda (no las RCU: DynamoDB cobra la lectura del ítem
 * completo aunque se proyecten menos atributos).
 */
export const PROYECCION_APROBADAS = 'variante_dialectal, categoria, tipo, duracion_audio_seg';
export const PROYECCION_PENDIENTES = 'respuesta_id';
export const PROYECCION_ACTIVOS = 'speaker_uuid';

export interface MetricsDeps {
  client?: DocumentClient;
  now?: () => Date;
}

export interface MetricsResult {
  total_muestras_meta: number;
  aprobadas: number;
  pendientes_revision: number;
  colaboradores_activos_hoy: number;
  duracion_total_audio_seg: number;
  por_variante: Record<string, number>;
  por_categoria: Record<string, number>;
  por_tipo: Record<string, number>;
}

function inc(map: Record<string, number>, key: string | undefined): void {
  if (!key) return;
  map[key] = (map[key] ?? 0) + 1;
}

export async function obtenerMetricas(deps: MetricsDeps = {}): Promise<MetricsResult> {
  const client = deps.client;
  const now = deps.now ? deps.now() : new Date();
  const desde = new Date(now.getTime() - VENTANA_ACTIVOS_MS).toISOString();

  // Totales y desgloses: todas las aprobadas y pendientes.
  // Activos: tres Queries separadas con la ventana deslizante en la SK.
  const [aprobadas, pendientes, ...activasPorEstado] = await Promise.all([
    queryAll<RespuestaItem>(
      {
        TableName: table('respuestas'),
        IndexName: 'estado_revision-timestamp-index',
        KeyConditionExpression: 'estado_revision = :estado',
        ExpressionAttributeValues: { ':estado': 'aprobada' },
        ProjectionExpression: PROYECCION_APROBADAS,
      },
      client,
    ),
    queryAll<RespuestaItem>(
      {
        TableName: table('respuestas'),
        IndexName: 'estado_revision-timestamp-index',
        KeyConditionExpression: 'estado_revision = :estado',
        ExpressionAttributeValues: { ':estado': 'pendiente' },
        ProjectionExpression: PROYECCION_PENDIENTES,
      },
      client,
    ),
    ...(['aprobada', 'pendiente', 'rechazada'] as const).map((estado) =>
      queryAll<RespuestaItem>(
        {
          TableName: table('respuestas'),
          IndexName: 'estado_revision-timestamp-index',
          KeyConditionExpression: 'estado_revision = :estado AND #timestamp >= :desde',
          ExpressionAttributeNames: { '#timestamp': 'timestamp' },
          ProjectionExpression: PROYECCION_ACTIVOS,
          ExpressionAttributeValues: { ':estado': estado, ':desde': desde },
        },
        client,
      ),
    ),
  ]);

  const activos = new Set<string>();
  for (const item of activasPorEstado.flat()) {
    if (item.speaker_uuid) activos.add(item.speaker_uuid);
  }

  const porVariante: Record<string, number> = {};
  const porCategoria: Record<string, number> = {};
  const porTipo: Record<string, number> = {};
  let duracion = 0;
  for (const item of aprobadas) {
    inc(porVariante, item.variante_dialectal);
    inc(porCategoria, item.categoria);
    inc(porTipo, item.tipo);
    duracion += item.duracion_audio_seg ?? 0;
  }

  return {
    total_muestras_meta: TOTAL_MUESTRAS_META,
    aprobadas: aprobadas.length,
    pendientes_revision: pendientes.length,
    colaboradores_activos_hoy: activos.size,
    duracion_total_audio_seg: duracion,
    por_variante: porVariante,
    por_categoria: porCategoria,
    por_tipo: porTipo,
  };
}
