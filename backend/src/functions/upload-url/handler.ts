/**
 * Handler de la Lambda `upload-url` (design.md §4.3).
 */

import { requireGroup } from '../../lib/auth';
import { ForbiddenError, NotFoundError, jsonResponse, toHttpResponse, type HttpResponse } from '../../lib/errors';
import { parseBody } from '../../lib/validation';
import { getUsuarioByCognitoSub } from '../../lib/usuarios';
import { crearUrlSubida, uploadUrlSchema, type UploadUrlDeps } from './service';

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
      if (metodo(event) !== 'POST' || ruta(event) !== '/audio-upload-url') {
        throw new NotFoundError('Ruta no encontrada.', 'ruta_no_encontrada');
      }
      const usuario = await getUsuarioByCognitoSub(auth.cognitoSub, deps.client);
      if (!usuario) {
        throw new ForbiddenError('Tu cuenta aún no está registrada.', 'usuario_no_registrado');
      }
      const body = parseBody(event, uploadUrlSchema);
      return jsonResponse(await crearUrlSubida(usuario, body, deps));
    } catch (error) {
      return toHttpResponse(error);
    }
  };
}

export const handler = createUploadUrlHandler();
