import { describe, expect, it } from '@jest/globals';
import { z } from 'zod';
import { ValidationError } from '../errors';
import {
  formatZodError,
  getHeader,
  isUuidV4,
  parseBody,
  parseJsonBody,
  parseQuery,
} from '../validation';

const VALID_UUID = '3f1b2c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d';

describe('isUuidV4', () => {
  it('acepta un UUID v4 válido', () => {
    expect(isUuidV4(VALID_UUID)).toBe(true);
  });

  it('rechaza UUID v1, cadenas y valores no string', () => {
    expect(isUuidV4('3f1b2c4d-5e6f-1a7b-8c9d-0e1f2a3b4c5d')).toBe(false);
    expect(isUuidV4('no-es-uuid')).toBe(false);
    expect(isUuidV4(123)).toBe(false);
    expect(isUuidV4(null)).toBe(false);
  });
});

describe('parseJsonBody', () => {
  it('devuelve {} si no hay body', () => {
    expect(parseJsonBody({})).toEqual({});
    expect(parseJsonBody({ body: null })).toEqual({});
    expect(parseJsonBody({ body: '' })).toEqual({});
  });

  it('parsea un body JSON', () => {
    expect(parseJsonBody({ body: '{"a":1}' })).toEqual({ a: 1 });
  });

  it('decodifica un body base64', () => {
    const encoded = Buffer.from('{"b":2}', 'utf8').toString('base64');
    expect(parseJsonBody({ body: encoded, isBase64Encoded: true })).toEqual({ b: 2 });
  });

  it('lanza ValidationError con JSON inválido', () => {
    expect(() => parseJsonBody({ body: '{a:1' })).toThrow(ValidationError);
  });
});

describe('parseBody / parseQuery', () => {
  const schema = z.object({
    respuesta_id: z.string(),
    tamano: z.number().int().positive(),
  });

  it('valida y devuelve el body tipado', () => {
    const result = parseBody(
      { body: JSON.stringify({ respuesta_id: VALID_UUID, tamano: 20 }) },
      schema,
    );
    expect(result).toEqual({ respuesta_id: VALID_UUID, tamano: 20 });
  });

  it('lanza ValidationError con campos por cada error', () => {
    try {
      parseBody({ body: JSON.stringify({ tamano: -1 }) }, schema);
      throw new Error('debió lanzar');
    } catch (error) {
      expect(error).toBeInstanceOf(ValidationError);
      const campos = (error as ValidationError).campos ?? {};
      expect(Object.keys(campos)).toEqual(expect.arrayContaining(['respuesta_id', 'tamano']));
    }
  });

  it('valida query params', () => {
    const querySchema = z.object({ limit: z.coerce.number().int().min(1).max(100) });
    expect(parseQuery({ queryStringParameters: { limit: '25' } }, querySchema)).toEqual({
      limit: 25,
    });
  });
});

describe('formatZodError', () => {
  it('toma el primer mensaje por campo', () => {
    const result = z.object({ a: z.string(), b: z.number() }).safeParse({});
    expect(result.success).toBe(false);
    if (!result.success) {
      const formatted = formatZodError(result.error);
      expect(Object.keys(formatted)).toEqual(expect.arrayContaining(['a', 'b']));
      expect(typeof formatted.a).toBe('string');
    }
  });
});

describe('getHeader', () => {
  it('lee headers sin distinguir mayúsculas', () => {
    const event = { headers: { 'idempotency-key': 'abc', 'Content-Type': 'application/json' } };
    expect(getHeader(event, 'Idempotency-Key')).toBe('abc');
    expect(getHeader(event, 'content-type')).toBe('application/json');
    expect(getHeader(event, 'X-Inexistente')).toBeUndefined();
  });
});
