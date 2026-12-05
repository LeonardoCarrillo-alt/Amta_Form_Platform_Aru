/**
 * Handler de la Lambda `lexicon` (design.md §4.4).
 */

import { z } from 'zod';
import { requireGroup } from '../../lib/auth';
import { NotFoundError, ValidationError, jsonResponse, toHttpResponse, type HttpResponse } from '../../lib/errors';
import { parseBody, parseQuery } from '../../lib/validation';
import {
  ESTADOS_LEXICO,
  TIPOS_LEXICO,
  actualizarEstadoLexico,
  crearLexico,
  importarLexico,
  listarLexico,
  type LexiconDeps,
} from './service';

const listQuerySchema = z.object({
  estado: z.enum(ESTADOS_LEXICO as unknown as [string, ...string[]]).optional(),
  tipo: z.enum(TIPOS_LEXICO as unknown as [string, ...string[]]).optional(),
  categoria: z.string().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  next_token: z.string().min(1).optional(),
});

const crearSchema = z.object({
  texto_es: z.string().min(1),
  tipo: z.enum(TIPOS_LEXICO as unknown as [string, ...string[]]),
  categoria: z.string().min(1),
});

const estadoSchema = z.object({
  estado: z.enum(ESTADOS_LEXICO as unknown as [string, ...string[]]),
});

interface EventoHttp {
  requestContext?: { http?: { method?: string } };
  httpMethod?: string;
  rawPath?: string;
  path?: string;
  body?: string | null;
  isBase64Encoded?: boolean;
  headers?: Record<string, string | undefined> | null;
}

function metodo(event: unknown): string {
  const e = event as EventoHttp | undefined;
  return (e?.requestContext?.http?.method ?? e?.httpMethod ?? 'GET').toUpperCase();
}

function ruta(event: unknown): string {
  const e = event as EventoHttp | undefined;
  return e?.rawPath ?? e?.path ?? '';
}

function header(event: unknown, name: string): string | undefined {
  const headers = (event as EventoHttp | undefined)?.headers ?? {};
  const target = name.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === target) return value;
  }
  return undefined;
}

async function extraerArchivo(event: unknown): Promise<{ buffer: Buffer; filename: string }> {
  const e = event as EventoHttp | undefined;
  const raw = e?.body ?? '';
  const buffer = Buffer.from(raw, e?.isBase64Encoded ? 'base64' : 'utf8');
  const contentType = header(event, 'content-type') ?? '';

  if (contentType.includes('multipart/form-data')) {
    const request = new Request('http://localhost/import', {
      method: 'POST',
      headers: { 'content-type': contentType },
      body: buffer,
    });
    const form = await request.formData();
    const file = form.get('file');
    if (!(file instanceof Blob)) {
      throw new ValidationError('Falta el archivo en el campo file.', { file: 'Archivo requerido.' });
    }
    return { buffer: Buffer.from(await file.arrayBuffer()), filename: file.name || 'import.csv' };
  }

  return { buffer, filename: 'import.csv' };
}

export function createLexiconHandler(deps: LexiconDeps = {}) {
  return async (event: unknown): Promise<HttpResponse> => {
    try {
      requireGroup(event, 'Admins');
      const method = metodo(event);
      const path = ruta(event);

      if (method === 'GET' && path === '/admin/lexicon') {
        const query = parseQuery(event, listQuerySchema);
        return jsonResponse(
          await listarLexico(
            {
              estado: query.estado as never,
              tipo: query.tipo as never,
              categoria: query.categoria,
              limit: query.limit,
              next_token: query.next_token,
            },
            deps,
          ),
        );
      }

      if (method === 'POST' && path === '/admin/lexicon') {
        const body = parseBody(event, crearSchema);
        return jsonResponse(await crearLexico({ ...body, tipo: body.tipo as never }, deps), 201);
      }

      if (method === 'POST' && path === '/admin/lexicon/import') {
        const archivo = await extraerArchivo(event);
        return jsonResponse(await importarLexico(archivo.buffer, archivo.filename, deps));
      }

      const match = /^\/admin\/lexicon\/([^/]+)$/.exec(path);
      if (method === 'PUT' && match) {
        const body = parseBody(event, estadoSchema);
        return jsonResponse(await actualizarEstadoLexico(match[1], body.estado as never, deps));
      }

      throw new NotFoundError('Ruta no encontrada.', 'ruta_no_encontrada');
    } catch (error) {
      return toHttpResponse(error);
    }
  };
}

export const handler = createLexiconHandler();
