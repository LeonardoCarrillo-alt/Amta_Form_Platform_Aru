/**
 * Lambda `users`: gestión de colaboradores desde el panel de administración.
 *
 * GET /admin/users
 * PUT /admin/users/{user_id}
 */

import { z } from 'zod';
import { requireGroup } from '../../lib/auth';
import { NotFoundError, ValidationError, jsonResponse, toHttpResponse, type HttpResponse } from '../../lib/errors';
import { paginationSchema } from '../../lib/pagination';
import { isUuidV4, parseBody, parseQuery } from '../../lib/validation';
import type { EstadoCuenta, EstadoVerificacion } from '../../lib/types';
import { actualizarUsuario, listarUsuarios, type UsersDeps } from './service';

const listarSchema = paginationSchema.extend({
  estado_verificacion: z.enum(['nuevo', 'verificado']).optional(),
  estado_cuenta: z.enum(['activo', 'suspendido']).optional(),
});

const actualizarSchema = z
  .object({
    estado_verificacion: z.enum(['nuevo', 'verificado']).optional(),
    estado_cuenta: z.enum(['activo', 'suspendido']).optional(),
  })
  .refine(
    (body) => body.estado_verificacion !== undefined || body.estado_cuenta !== undefined,
    { message: 'Indica al menos estado_verificacion o estado_cuenta.' },
  );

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
        const query = parseQuery(event, listarSchema);
        return jsonResponse(
          await listarUsuarios(
            {
              ...(query.estado_verificacion
                ? { estadoVerificacion: query.estado_verificacion as EstadoVerificacion }
                : {}),
              ...(query.estado_cuenta
                ? { estadoCuenta: query.estado_cuenta as EstadoCuenta }
                : {}),
              limit: query.limit,
              ...(query.next_token ? { nextToken: query.next_token } : {}),
            },
            deps,
          ),
        );
      }

      const coincidencia = /^\/admin\/users\/([^/]+)$/.exec(path);
      if (method === 'PUT' && coincidencia) {
        const userId = coincidencia[1];
        if (!isUuidV4(userId)) {
          throw new ValidationError('Datos de entrada inválidos.', {
            user_id: 'Debe ser un UUID v4 válido.',
          });
        }
        const body = parseBody(event, actualizarSchema);
        return jsonResponse(await actualizarUsuario(userId, body, deps));
      }

      throw new NotFoundError('Ruta no encontrada.', 'ruta_no_encontrada');
    } catch (error) {
      return toHttpResponse(error);
    }
  };
}

export const handler = createUsersHandler();
