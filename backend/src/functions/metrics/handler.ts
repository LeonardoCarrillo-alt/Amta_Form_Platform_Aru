/**
 * Handler de la Lambda `metrics` (design.md §4.6).
 */

import { requireGroup } from '../../lib/auth';
import { NotFoundError, jsonResponse, toHttpResponse, type HttpResponse } from '../../lib/errors';
import { obtenerMetricas, type MetricsDeps } from './service';

interface EventoHttp {
  requestContext?: { http?: { method?: string } };
  httpMethod?: string;
  rawPath?: string;
  path?: string;
}

function metodo(event: unknown): string {
  const e = event as EventoHttp | undefined;
  return (e?.requestContext?.http?.method ?? e?.httpMethod ?? 'GET').toUpperCase();
}

function ruta(event: unknown): string {
  const e = event as EventoHttp | undefined;
  return e?.rawPath ?? e?.path ?? '';
}

export function createMetricsHandler(deps: MetricsDeps = {}) {
  return async (event: unknown): Promise<HttpResponse> => {
    try {
      requireGroup(event, 'Admins');
      if (metodo(event) !== 'GET' || ruta(event) !== '/admin/metrics') {
        throw new NotFoundError('Ruta no encontrada.', 'ruta_no_encontrada');
      }
      return jsonResponse(await obtenerMetricas(deps));
    } catch (error) {
      return toHttpResponse(error);
    }
  };
}

export const handler = createMetricsHandler();
