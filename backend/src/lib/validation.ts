/**
 * Validación de entrada con zod y helpers compartidos.
 *
 * Todos los bodies/query params se validan antes de tocar lógica de negocio
 * (design.md §9). Los errores se devuelven como 400 con `campos`.
 */

import { z, type ZodError, type ZodTypeAny } from 'zod';
import { ValidationError } from './errors';

/** UUID v4 en minúsculas o mayúsculas. */
export const UUID_V4_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const uuidV4Schema = z.string().regex(UUID_V4_REGEX, 'Debe ser un UUID v4 válido.');

export function isUuidV4(value: unknown): value is string {
  return typeof value === 'string' && UUID_V4_REGEX.test(value);
}

/** Aplana un ZodError a `{ campo: mensaje }` (primer error por campo). */
export function formatZodError(error: ZodError): Record<string, string> {
  const campos: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.length > 0 ? issue.path.join('.') : '_';
    if (!campos[key]) {
      campos[key] = issue.message;
    }
  }
  return campos;
}

/** Valida un valor contra un esquema zod o lanza ValidationError (400). */
export function parseWithSchema<S extends ZodTypeAny>(schema: S, value: unknown): z.infer<S> {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new ValidationError('Datos de entrada inválidos.', formatZodError(result.error));
  }
  return result.data;
}

interface RequestLike {
  body?: string | null;
  isBase64Encoded?: boolean;
  queryStringParameters?: Record<string, string | undefined> | null;
  headers?: Record<string, string | undefined> | null;
}

/** Parsea el body de un evento de API Gateway (JSON, opcionalmente base64). */
export function parseJsonBody(event: unknown): unknown {
  const raw = (event as RequestLike | undefined)?.body;
  if (raw === undefined || raw === null || raw === '') {
    return {};
  }

  const decoded = (event as RequestLike).isBase64Encoded
    ? Buffer.from(raw, 'base64').toString('utf8')
    : raw;

  try {
    return JSON.parse(decoded);
  } catch {
    throw new ValidationError('El cuerpo de la solicitud no es JSON válido.', {
      body: 'JSON inválido.',
    });
  }
}

/** Parsea y valida el body JSON contra un esquema zod. */
export function parseBody<S extends ZodTypeAny>(event: unknown, schema: S): z.infer<S> {
  return parseWithSchema(schema, parseJsonBody(event));
}

export function getQueryParameters(event: unknown): Record<string, string | undefined> {
  return (event as RequestLike | undefined)?.queryStringParameters ?? {};
}

/** Parsea y valida los query string params contra un esquema zod. */
export function parseQuery<S extends ZodTypeAny>(event: unknown, schema: S): z.infer<S> {
  return parseWithSchema(schema, getQueryParameters(event));
}

/** Lee un header (case-insensitive) del evento. */
export function getHeader(event: unknown, name: string): string | undefined {
  const headers = (event as RequestLike | undefined)?.headers ?? {};
  const target = name.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === target) {
      return value;
    }
  }
  return undefined;
}
