/**
 * Handler de la Lambda `users` (design.md §4.8).
 */

import { z } from 'zod';
import { requireGroup } from '../../lib/auth';
import { NotFoundError, jsonResponse, toHttpResponse, type HttpResponse } from '../../lib/errors';
import { parseBody, parseQuery, uuidV4Schema } from '../../lib/validation';
import { actualizarUsuario, listarUsuarios, type UsersDeps } from './service';

const listQuerySchema = z.object({
  estado_verificacion: z.enum(['nuevo', 'verificado']).optional(),
  estado_cuenta: z.enum(['activo', 'suspendido']).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  next_token: z.string().min(1).optional(),
});

const updateSchema = z
  .object({
    estado_verificacion: z.enum(['nuevo', 'verificado']).optional(),
    estado_cuenta: z.enum(['activo', 'suspendido']).optional(),
  })
  .refine((value) => value.estado_verificacion !== undefined || value.estado_cuenta !== undefined, {
    message: 'Debes indicar estado_verificacion o estado_cuenta.',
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

export function createUsersHandler(deps: UsersDeps = {}) {
  return async (event: unknown): Promise<HttpResponse> => {
    try {
      requireGroup(event, 'Admins');
      const method = metodo(event);
      const path = ruta(event);

      if (method === 'GET' && path === '/admin/users') {
        const query = parseQuery(event, listQuerySchema);
        return jsonResponse(await listarUsuarios(query, deps));
      }

      const match = /^\/admin\/users\/([^/]+)$/.exec(path);
      if (method === 'PUT' && match) {
        const userId = uuidV4Schema.parse(match[1]);
        const body = parseBody(event, updateSchema);
        return jsonResponse(await actualizarUsuario(userId, body, deps));
      }

      throw new NotFoundError('Ruta no encontrada.', 'ruta_no_encontrada');
    } catch (error) {
      return toHttpResponse(error);
    }
  };
}

export const handler = createUsersHandler();
