import { describe, expect, it } from '@jest/globals';
import {
  ApiError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
  ValidationError,
  noContent,
  success,
  toHttpResponse,
} from '../errors';

describe('success', () => {
  it('envuelve los datos en { data } con estado 200', () => {
    const response = success({ ok: true });
    expect(response.statusCode).toBe(200);
    expect(response.headers['Content-Type']).toBe('application/json');
    expect(JSON.parse(response.body)).toEqual({ data: { ok: true } });
  });

  it('permite un estado personalizado (201)', () => {
    expect(success({ respuesta_id: 'x' }, 201).statusCode).toBe(201);
  });
});

describe('noContent', () => {
  it('devuelve 204 sin cuerpo', () => {
    const response = noContent();
    expect(response.statusCode).toBe(204);
    expect(response.body).toBe('');
  });
});

describe('toHttpResponse', () => {
  it('serializa un ValidationError con campos', () => {
    const error = new ValidationError('Datos inválidos.', { texto_es: 'Requerido.' });
    const response = toHttpResponse(error);
    const body = JSON.parse(response.body);

    expect(response.statusCode).toBe(400);
    expect(body).toEqual({
      error: 'Datos inválidos.',
      code: 'validacion',
      campos: { texto_es: 'Requerido.' },
    });
  });

  it('serializa códigos HTTP y de máquina de cada ApiError', () => {
    const cases: Array<[ApiError, number, string]> = [
      [new UnauthorizedError(), 401, 'no_autenticado'],
      [new ForbiddenError(), 403, 'prohibido'],
      [new NotFoundError(), 404, 'no_encontrado'],
      [new ConflictError('lote activo', 'lote_activo_existente'), 409, 'lote_activo_existente'],
    ];

    for (const [error, status, code] of cases) {
      const response = toHttpResponse(error);
      expect(response.statusCode).toBe(status);
      expect(JSON.parse(response.body).code).toBe(code);
    }
  });

  it('no filtra detalles internos de un error desconocido', () => {
    const response = toHttpResponse(new Error('password=secreto en la base'));
    const body = JSON.parse(response.body);

    expect(response.statusCode).toBe(500);
    expect(body.code).toBe('interno');
    expect(body.error).not.toContain('secreto');
    expect(JSON.stringify(body)).not.toContain('password');
  });
});

describe('ApiError', () => {
  it('conserva el prototipo (instanceof) y el nombre', () => {
    const error = new ValidationError();
    expect(error).toBeInstanceOf(ValidationError);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('ValidationError');
  });
});
