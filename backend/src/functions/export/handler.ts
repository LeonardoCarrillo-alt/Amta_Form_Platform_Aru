/**
 * Handler de la Lambda `export` (design.md §4.7).
 * Atiende HTTP (POST/GET) y eventos SQS del procesamiento asíncrono.
 */

import { z } from 'zod';
import { requireGroup } from '../../lib/auth';
import { NotFoundError, jsonResponse, toHttpResponse, type HttpResponse } from '../../lib/errors';
import { parseBody } from '../../lib/validation';
import {
  crearExportJob,
  obtenerExportJob,
  procesarExportJob,
  type ExportDeps,
} from './service';

const crearSchema = z.object({
  formato: z.enum(['csv', 'jsonl']),
  solo_aprobadas: z.boolean().default(true),
});

interface EventoHttp {
  requestContext?: { http?: { method?: string } };
  httpMethod?: string;
  rawPath?: string;
  path?: string;
  Records?: Array<{ eventSource?: string; EventSource?: string; body?: string }>;
}

function metodo(event: unknown): string {
  const e = event as EventoHttp | undefined;
  return (e?.requestContext?.http?.method ?? e?.httpMethod ?? 'GET').toUpperCase();
}

function ruta(event: unknown): string {
  const e = event as EventoHttp | undefined;
  return e?.rawPath ?? e?.path ?? '';
}

function esSqs(event: unknown): boolean {
  const records = (event as EventoHttp | undefined)?.Records;
  return Array.isArray(records) && (records[0]?.eventSource ?? records[0]?.EventSource) === 'aws:sqs';
}

export function createExportHandler(deps: ExportDeps = {}) {
  return async (event: unknown): Promise<HttpResponse> => {
    // SQS: los errores se propagan para que la cola reintente y termine en la DLQ.
    if (esSqs(event)) {
      for (const record of (event as EventoHttp).Records ?? []) {
        const body = JSON.parse(record.body ?? '{}') as { job_id?: string };
        if (body.job_id) await procesarExportJob(body.job_id, deps);
      }
      return jsonResponse({ ok: true });
    }

    try {
      requireGroup(event, 'Admins');
      const method = metodo(event);
      const path = ruta(event);

      if (method === 'POST' && path === '/admin/export') {
        const body = parseBody(event, crearSchema);
        return jsonResponse(await crearExportJob(body, deps), 202);
      }

      const match = /^\/admin\/export\/([^/]+)$/.exec(path);
      if (method === 'GET' && match) {
        return jsonResponse(await obtenerExportJob(match[1], deps));
      }

      throw new NotFoundError('Ruta no encontrada.', 'ruta_no_encontrada');
    } catch (error) {
      console.error(
        JSON.stringify({
          level: 'error',
          msg: 'export: fallo',
          error: error instanceof Error ? error.message : String(error),
          stack: error instanceof Error ? error.stack : undefined,
        }),
      );
      return toHttpResponse(error);
    }
  };
}

export const handler = createExportHandler();
