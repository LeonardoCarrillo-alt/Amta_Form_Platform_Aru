/**
 * Lambda `responses`: POST /responses.
 */

import { z } from 'zod';
import { ApiError, ForbiddenError, NotFoundError, jsonResponse, toHttpResponse, type HttpResponse } from '../../lib/errors';
import { requireGroup } from '../../lib/auth';
import { getHeader, isUuidV4, parseBody, uuidV4Schema } from '../../lib/validation';
import { getUsuarioByCognitoSub } from '../../lib/usuarios';
import { guardarRespuesta, type RespuestaInput, type ResponsesDeps } from './service';

const varianteSchema = z.object({
  texto: z.string().min(1),
  region: z.string().optional(),
  audio_key: z.string().optional(),
  duracion_audio_seg: z.number().nonnegative().optional(),
});

const respuestaSchema = z.object({
  respuesta_id: uuidV4Schema,
  palabra_id: uuidV4Schema,
  lote_id: uuidV4Schema,
  traduccion_aymara: z.string().optional(),
  audio_key: z.string().optional(),
  duracion_audio_seg: z.number().nonnegative().optional(),
  variantes: z.array(varianteSchema).optional(),
  comentario: z.string().max(2000).optional(),
  saltada: z.boolean(),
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

export function createResponsesHandler(deps: ResponsesDeps = {}) {
  return async (event: unknown): Promise<HttpResponse> => {
    try {
      const auth = requireGroup(event, 'Collaborators');
      const usuario = await getUsuarioByCognitoSub(auth.cognitoSub, deps.client);
      if (!usuario) {
        throw new ForbiddenError('Tu cuenta aún no está registrada.', 'usuario_no_registrado');
      }

      if (metodo(event) !== 'POST' || ruta(event) !== '/responses') {
        throw new NotFoundError('Ruta no encontrada.', 'ruta_no_encontrada');
      }

      const idempotencyKey = getHeader(event, 'Idempotency-Key');
      if (!idempotencyKey || !isUuidV4(idempotencyKey)) {
        throw new ApiError(
          400,
          'idempotency_key_requerida',
          'Falta el header Idempotency-Key (UUID v4).',
        );
      }

      const body = parseBody(event, respuestaSchema) as RespuestaInput;
      const resultado = await guardarRespuesta(usuario, idempotencyKey, body, deps);
      return jsonResponse(resultado, resultado.ya_existia ? 200 : 201);
    } catch (error) {
      return toHttpResponse(error);
    }
  };
}

export const handler = createResponsesHandler();
