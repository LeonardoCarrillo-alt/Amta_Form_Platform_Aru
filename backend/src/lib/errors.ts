/**
 * Errores tipados y formato de respuesta HTTP estándar.
 *
 * Contrato (design.md §2.2):
 *   Éxito:  { "data": { ... } }
 *   Error:  { "error": "mensaje legible", "code": "codigo_maquina" }
 */

export interface HttpResponse {
  statusCode: number;
  headers: Record<string, string>;
  body: string;
}

const JSON_HEADERS: Record<string, string> = {
  'Content-Type': 'application/json',
};

/** Respuesta de éxito con el sobre `{ data }`. */
export function success<T>(data: T, statusCode = 200): HttpResponse {
  return {
    statusCode,
    headers: { ...JSON_HEADERS },
    body: JSON.stringify({ data }),
  };
}

/**
 * Respuesta JSON directa, sin sobre `{ data }`.
 * Se usa en los contratos de design.md §4 (batches, responses), que el
 * frontend consume tal cual.
 */
export function jsonResponse<T>(data: T, statusCode = 200): HttpResponse {
  return {
    statusCode,
    headers: { ...JSON_HEADERS },
    body: JSON.stringify(data),
  };
}

/** Respuesta 204 sin cuerpo. */
export function noContent(): HttpResponse {
  return {
    statusCode: 204,
    headers: { ...JSON_HEADERS },
    body: '',
  };
}

/**
 * Error de aplicación con código HTTP y código de máquina.
 * `campos` permite devolver errores de validación por campo.
 */
export class ApiError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly campos?: Record<string, string>;

  constructor(statusCode: number, code: string, message: string, campos?: Record<string, string>) {
    super(message);
    this.name = new.target.name;
    this.statusCode = statusCode;
    this.code = code;
    if (campos) {
      this.campos = campos;
    }
    // Mantiene el instanceof correcto al transpilar a ES5/ES2022.
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export class ValidationError extends ApiError {
  constructor(message = 'Datos de entrada inválidos.', campos?: Record<string, string>) {
    super(400, 'validacion', message, campos);
  }
}

export class UnauthorizedError extends ApiError {
  constructor(message = 'Autenticación requerida.', code = 'no_autenticado') {
    super(401, code, message);
  }
}

export class ForbiddenError extends ApiError {
  constructor(message = 'No tienes permisos para esta operación.', code = 'prohibido') {
    super(403, code, message);
  }
}

export class NotFoundError extends ApiError {
  constructor(message = 'Recurso no encontrado.', code = 'no_encontrado') {
    super(404, code, message);
  }
}

export class ConflictError extends ApiError {
  constructor(message = 'La operación entra en conflicto con el estado actual.', code = 'conflicto') {
    super(409, code, message);
  }
}

export interface ErrorBody {
  error: string;
  code: string;
  campos?: Record<string, string>;
}

/** Convierte cualquier error en una respuesta HTTP sin filtrar detalles internos. */
export function toHttpResponse(error: unknown): HttpResponse {
  if (error instanceof ApiError) {
    const body: ErrorBody = { error: error.message, code: error.code };
    if (error.campos) {
      body.campos = error.campos;
    }
    return {
      statusCode: error.statusCode,
      headers: { ...JSON_HEADERS },
      body: JSON.stringify(body),
    };
  }

  const body: ErrorBody = {
    error: 'Error interno del servidor.',
    code: 'interno',
  };
  return {
    statusCode: 500,
    headers: { ...JSON_HEADERS },
    body: JSON.stringify(body),
  };
}
