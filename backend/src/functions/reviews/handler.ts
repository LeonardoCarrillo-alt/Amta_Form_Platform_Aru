/**
 * Handler de la Lambda `reviews` (design.md §4.5).
 */

import { z } from 'zod';
import { requireGroup } from '../../lib/auth';
import {
  NotFoundError,
  jsonResponse,
  noContent,
  toHttpResponse,
  type HttpResponse,
} from '../../lib/errors';
import { parseBody, parseQuery, uuidV4Schema } from '../../lib/validation';
import {
  crearRevision,
  listarRevisiones,
  obtenerMuestra,
  obtenerSiguienteMuestra,
  reservarMuestra,
  type ReviewsDeps,
} from './service';

const decisionSchema = z.enum(['aprobada', 'rechazada']);
const motivoSchema = z.enum([
  'audio inaudible o con ruido',
  'error en el texto',
  'no corresponde a la frase',
  'otro',
]);

const crearSchema = z.object({
  respuesta_id: uuidV4Schema,
  decision: decisionSchema,
  motivo: motivoSchema.optional(),
  comentario: z.string().max(2000).optional(),
});

const listQuerySchema = z.object({
  revisor_id: z.string().min(1).optional(),
  decision: decisionSchema.optional(),
  motivo: motivoSchema.optional(),
  categoria: z.string().min(1).optional(),
  fecha_desde: z.string().min(1).optional(),
  fecha_hasta: z.string().min(1).optional(),
  respuesta_id: z.string().min(1).optional(),
  busqueda_frase: z.string().min(1).optional(),
  colaborador_id: z.string().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  next_token: z.string().min(1).optional(),
});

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

export function createReviewsHandler(deps: ReviewsDeps = {}) {
  return async (event: unknown): Promise<HttpResponse> => {
    try {
      const auth = requireGroup(event, ['Reviewers', 'Admins']);
      const method = metodo(event);
      const path = ruta(event);

      if (method === 'GET' && path === '/review/next') {
        const muestra = await obtenerSiguienteMuestra(auth.cognitoSub, deps);
        return muestra ? jsonResponse(muestra) : noContent();
      }

      const reserveMatch = /^\/reviews\/([^/]+)\/reserve$/.exec(path);
      if (method === 'POST' && reserveMatch) {
        return jsonResponse(await reservarMuestra(reserveMatch[1], auth.cognitoSub, deps));
      }

      // Solo lectura (Historial): no reserva ni modifica la muestra.
      const sampleMatch = /^\/reviews\/([^/]+)\/sample$/.exec(path);
      if (method === 'GET' && sampleMatch) {
        return jsonResponse(await obtenerMuestra(sampleMatch[1], deps));
      }

      if (method === 'POST' && path === '/reviews') {
        const body = parseBody(event, crearSchema);
        return jsonResponse(await crearRevision(auth.cognitoSub, body, deps), 201);
      }

      if (method === 'GET' && path === '/reviews') {
        const query = parseQuery(event, listQuerySchema);
        return jsonResponse(await listarRevisiones(query, deps));
      }

      throw new NotFoundError('Ruta no encontrada.', 'ruta_no_encontrada');
    } catch (error) {
      return toHttpResponse(error);
    }
  };
}

export const handler = createReviewsHandler();
