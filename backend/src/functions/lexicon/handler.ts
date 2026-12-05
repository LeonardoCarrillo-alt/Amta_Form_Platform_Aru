/**
 * Lambda `lexicon`: administración del banco de palabras y frases.
 *
 * GET    /admin/lexicon
 * POST   /admin/lexicon
 * POST   /admin/lexicon/import
 * PUT    /admin/lexicon/{palabra_id}
 */

import { z } from 'zod';
import { requireGroup } from '../../lib/auth';
import { NotFoundError, ValidationError, jsonResponse, toHttpResponse, type HttpResponse } from '../../lib/errors';
import { parseMultipartFile } from '../../lib/multipart';
import { paginationSchema } from '../../lib/pagination';
import { isUuidV4, parseBody, parseQuery } from '../../lib/validation';
import type { EstadoLexico } from '../../lib/types';
import {
  cambiarEstado,
  crearPalabra,
  importarLexico,
  listarLexico,
  type LexiconDeps,
} from './service';

const listarSchema = paginationSchema.extend({
  estado: z.enum(['pendiente', 'asignada', 'completada', 'rechazada']).optional(),
  tipo: z.enum(['palabra', 'frase']).optional(),
  categoria: z.string().trim().min(1).max(100).optional(),
});

const crearSchema = z.object({
  texto_es: z.string(),
  tipo: z.enum(['palabra', 'frase']),
  categoria: z.string(),
});

const estadoSchema = z.object({
  estado: z.enum(['pendiente', 'rechazada']),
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

export function createLexiconHandler(deps: LexiconDeps = {}) {
  return async (event: unknown): Promise<HttpResponse> => {
    try {
      requireGroup(event, 'Admins');

      const method = metodo(event);
      const path = ruta(event);

      if (method === 'GET' && path === '/admin/lexicon') {
        const query = parseQuery(event, listarSchema);
        return jsonResponse(
          await listarLexico(
            {
              ...(query.estado ? { estado: query.estado } : {}),
              ...(query.tipo ? { tipo: query.tipo } : {}),
              ...(query.categoria ? { categoria: query.categoria } : {}),
              limit: query.limit,
              ...(query.next_token ? { nextToken: query.next_token } : {}),
            },
            deps,
          ),
        );
      }

      if (method === 'POST' && path === '/admin/lexicon/import') {
        const archivo = await parseMultipartFile(event);
        return jsonResponse(await importarLexico(archivo, deps));
      }

      if (method === 'POST' && path === '/admin/lexicon') {
        const body = parseBody(event, crearSchema);
        return jsonResponse(await crearPalabra(body, deps), 201);
      }

      const coincidencia = /^\/admin\/lexicon\/([^/]+)$/.exec(path);
      if (method === 'PUT' && coincidencia) {
        const palabraId = coincidencia[1];
        if (!isUuidV4(palabraId)) {
          throw new ValidationError('Datos de entrada inválidos.', {
            palabra_id: 'Debe ser un UUID v4 válido.',
          });
        }
        const body = parseBody(event, estadoSchema);
        return jsonResponse(await cambiarEstado(palabraId, body.estado as EstadoLexico, deps));
      }

      throw new NotFoundError('Ruta no encontrada.', 'ruta_no_encontrada');
    } catch (error) {
      return toHttpResponse(error);
    }
  };
}

export const handler = createLexiconHandler();
