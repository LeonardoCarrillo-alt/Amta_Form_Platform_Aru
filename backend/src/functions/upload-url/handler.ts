/**
 * Lambda `upload-url`: POST /audio-upload-url.
 */

import { z } from 'zod';
import { requireGroup } from '../../lib/auth';
import {
  ForbiddenError,
  NotFoundError,
  jsonResponse,
  toHttpResponse,
  type HttpResponse,
} from '../../lib/errors';
import { parseBody, uuidV4Schema } from '../../lib/validation';
import { getUsuarioByCognitoSub } from '../../lib/usuarios';
import { solicitarUrlSubida, type SolicitudUrlInput, type UploadUrlDeps } from './service';

const uploadUrlSchema = z.object({
  respuesta_id: uuidV4Schema,
  lote_id: uuidV4Schema,
  palabra_id: uuidV4Schema,
  content_type: z.enum(['audio/webm', 'audio/mp4']),
  variante_index: z.number().int().nonnegative().nullable().optional(),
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

export function createUploadUrlHandler(deps: UploadUrlDeps = {}) {
  return async (event: unknown): Promise<HttpResponse> => {
    try {
      const auth = requireGroup(event, 'Collaborators');
      const usuario = await getUsuarioByCognitoSub(auth.cognitoSub, deps.client);
      if (!usuario) {
        throw new ForbiddenError('Tu cuenta aún no está registrada.', 'usuario_no_registrado');
      }

      if (metodo(event) !== 'POST' || ruta(event) !== '/audio-upload-url') {
        throw new NotFoundError('Ruta no encontrada.', 'ruta_no_encontrada');
      }

      const body = parseBody(event, uploadUrlSchema) as SolicitudUrlInput;
      return jsonResponse(await solicitarUrlSubida(usuario, body, deps));
    } catch (error) {
      return toHttpResponse(error);
    }
  };
}

export const handler = createUploadUrlHandler();
