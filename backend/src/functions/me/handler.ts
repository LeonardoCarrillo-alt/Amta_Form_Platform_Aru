/**
 * Handler de la Lambda `me` (design.md §4.1).
 */

import { z } from 'zod';
import { extractAuthContext, requireGroup } from '../../lib/auth';
import { NotFoundError, jsonResponse, toHttpResponse, type HttpResponse } from '../../lib/errors';
import { parseBody } from '../../lib/validation';
import { aceptarConsentimiento, actualizarPerfil, obtenerPerfil, type MeDeps } from './service';

const consentSchema = z.object({ version: z.string().min(1) });
const perfilSchema = z.object({
  variante_dialectal: z.string().min(1).optional(),
  forma_aprendizaje: z.string().min(1).optional(),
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

export function createMeHandler(deps: MeDeps = {}) {
  return async (event: unknown): Promise<HttpResponse> => {
    try {
      const method = metodo(event);
      const path = ruta(event);

      if (method === 'GET' && path === '/me') {
        return jsonResponse(await obtenerPerfil(extractAuthContext(event), deps));
      }

      if (method === 'POST' && path === '/consent') {
        const auth = requireGroup(event, 'Collaborators');
        const body = parseBody(event, consentSchema);
        const result = await aceptarConsentimiento(auth, body.version, deps);
        return jsonResponse({ fecha: result.fecha }, result.yaExistia ? 200 : 201);
      }

      if (method === 'PUT' && path === '/me/profile') {
        const auth = requireGroup(event, 'Collaborators');
        const body = parseBody(event, perfilSchema);
        return jsonResponse(await actualizarPerfil(auth, body, deps));
      }

      throw new NotFoundError('Ruta no encontrada.', 'ruta_no_encontrada');
    } catch (error) {
      return toHttpResponse(error);
    }
  };
}

export const handler = createMeHandler();
