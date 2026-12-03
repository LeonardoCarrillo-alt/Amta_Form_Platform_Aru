/**
 * Lambda `batches`: POST /batches y GET /batches/current.
 */

import { z } from 'zod';
import { requireGroup } from '../../lib/auth';
import { ForbiddenError, NotFoundError, jsonResponse, toHttpResponse, type HttpResponse } from '../../lib/errors';
import { parseBody } from '../../lib/validation';
import { getUsuarioByCognitoSub } from '../../lib/usuarios';
import { TAMANOS_LOTE, type TamanoLote } from '../../lib/types';
import { crearLote, obtenerLoteActual, type BatchesDeps } from './service';

const crearLoteSchema = z.object({
  tamano: z
    .number()
    .int()
    .refine((value) => (TAMANOS_LOTE as readonly number[]).includes(value), {
      message: `El tamaño debe ser uno de: ${TAMANOS_LOTE.join(', ')}.`,
    }),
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

export function createBatchesHandler(deps: BatchesDeps = {}) {
  return async (event: unknown): Promise<HttpResponse> => {
    try {
      const auth = requireGroup(event, 'Collaborators');
      const usuario = await getUsuarioByCognitoSub(auth.cognitoSub, deps.client);
      if (!usuario) {
        throw new ForbiddenError('Tu cuenta aún no está registrada.', 'usuario_no_registrado');
      }

      const method = metodo(event);
      const path = ruta(event);

      if (method === 'POST' && path === '/batches') {
        const body = parseBody(event, crearLoteSchema);
        const resultado = await crearLote(usuario, body.tamano as TamanoLote, deps);
        return jsonResponse(resultado, 201);
      }

      if (method === 'GET' && path === '/batches/current') {
        return jsonResponse(await obtenerLoteActual(usuario, deps));
      }

      throw new NotFoundError('Ruta no encontrada.', 'ruta_no_encontrada');
    } catch (error) {
      return toHttpResponse(error);
    }
  };
}

export const handler = createBatchesHandler();
