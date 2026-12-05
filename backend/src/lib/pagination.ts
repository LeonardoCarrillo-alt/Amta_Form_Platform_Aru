/**
 * Paginación por `next_token` opaco para los endpoints de administración.
 *
 * El token es el `LastEvaluatedKey` de DynamoDB serializado en base64url.
 * Nunca se expone la clave interna en claro.
 */

import { z } from 'zod';
import { ValidationError } from './errors';

export const paginationSchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  next_token: z.string().min(1).optional(),
});

export type PaginationInput = z.infer<typeof paginationSchema>;

/** Serializa la clave de continuación; `null` si no hay más páginas. */
export function encodeNextToken(key?: Record<string, unknown> | null): string | null {
  if (!key) {
    return null;
  }
  return Buffer.from(JSON.stringify(key), 'utf8').toString('base64url');
}

/** Decodifica y valida el token recibido del cliente. */
export function decodeNextToken(token?: string | null): Record<string, unknown> | undefined {
  if (!token) {
    return undefined;
  }

  try {
    const parsed: unknown = JSON.parse(Buffer.from(token, 'base64url').toString('utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('El token no es un objeto.');
    }
    return parsed as Record<string, unknown>;
  } catch {
    throw new ValidationError('El parámetro next_token no es válido.', {
      next_token: 'Token de paginación inválido.',
    });
  }
}
