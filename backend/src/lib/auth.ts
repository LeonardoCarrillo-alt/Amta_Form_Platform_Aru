/**
 * Autorización JWT de API Gateway (HTTP API v2).
 *
 * El token lo valida API Gateway antes de invocar la Lambda. Aquí solo se
 * leen los claims (sub, cognito:groups, email) y se aplican las reglas
 * de grupo / cuenta / consentimiento. Nunca se verifica la firma del token.
 */

import { ForbiddenError, UnauthorizedError } from './errors';
import { isLocalMode } from './local';
import type { EstadoCuenta, Grupo, UsuarioItem } from './types';

export interface AuthContext {
  /** `sub` de Cognito. Nunca debe llegar a respuestas ni exportaciones. */
  cognitoSub: string;
  email?: string;
  username?: string;
  /** Grupos normalizados a partir del claim `cognito:groups`. */
  groups: string[];
}

type Claims = Record<string, unknown>;

interface EventLike {
  requestContext?: {
    authorizer?: {
      jwt?: { claims?: Claims };
      claims?: Claims;
    };
  };
  headers?: Record<string, string | undefined> | null;
}

/**
 * Claims sintéticos exclusivos de SAM Local.
 *
 * Requiere AWS_SAM_LOCAL=true (lo inyecta SAM CLI) y ENVIRONMENT=local. En AWS
 * Lambda normal no se cumple la combinación: el parámetro Environment solo
 * admite dev/prod y AWS_SAM_LOCAL no existe.
 */
function localClaims(event: unknown): Claims | undefined {
  if (!isLocalMode()) return undefined;

  const headers = (event as EventLike | undefined)?.headers ?? {};
  const lower = Object.fromEntries(
    Object.entries(headers).map(([key, value]) => [key.toLowerCase(), value]),
  );
  const sub = lower['x-local-sub'] ?? process.env.ARU_LOCAL_AUTH_SUB ?? 'local-user';
  const groups = lower['x-local-groups'] ?? process.env.ARU_LOCAL_AUTH_GROUPS ?? 'Collaborators';
  const email = lower['x-local-email'] ?? process.env.ARU_LOCAL_AUTH_EMAIL;

  return {
    sub,
    'cognito:groups': groups,
    ...(email ? { email } : {}),
  };
}

function readClaims(event: unknown): Claims {
  const local = localClaims(event);
  if (local) {
    return local;
  }

  const authorizer = (event as EventLike | undefined)?.requestContext?.authorizer;
  // HTTP API v2: requestContext.authorizer.jwt.claims
  const fromJwt = authorizer?.jwt?.claims;
  if (fromJwt) {
    return fromJwt;
  }
  // Express/REST API v1: requestContext.authorizer.claims
  const fromRest = authorizer?.claims;
  if (fromRest) {
    return fromRest;
  }
  throw new UnauthorizedError('Falta el token de autenticación.');
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

/**
 * Normaliza el claim cognito:groups, que puede llegar como arreglo o como
 * cadena ("[Admins Reviewers]", "Admins,Reviewers", "Admins").
 */
export function parseGroups(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.filter((item): item is string => typeof item === 'string' && item.length > 0);
  }

  if (typeof value !== 'string') {
    return [];
  }

  const trimmed = value.trim();
  if (trimmed === '') {
    return [];
  }

  const withoutBrackets =
    trimmed.startsWith('[') && trimmed.endsWith(']') ? trimmed.slice(1, -1) : trimmed;

  return withoutBrackets
    .split(/[\s,]+/)
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

/** Extrae el contexto de autenticación o lanza 401. */
export function extractAuthContext(event: unknown): AuthContext {
  const claims = readClaims(event);
  const cognitoSub = asString(claims['sub']);

  if (!cognitoSub) {
    throw new UnauthorizedError('El token no contiene el identificador de usuario.');
  }

  const context: AuthContext = {
    cognitoSub,
    groups: parseGroups(claims['cognito:groups']),
  };

  const email = asString(claims['email']);
  if (email) {
    context.email = email;
  }

  const username = asString(claims['cognito:username']);
  if (username) {
    context.username = username;
  }

  return context;
}

/** True si el contexto pertenece a al menos uno de los grupos indicados. */
export function hasGroup(context: AuthContext, allowed: Grupo | Grupo[]): boolean {
  const list = Array.isArray(allowed) ? allowed : [allowed];
  return context.groups.some((group) => list.includes(group as Grupo));
}

/**
 * Exige que el usuario pertenezca a uno de los grupos indicados.
 * Devuelve el contexto para encadenar la validación.
 */
export function requireGroup(event: unknown, allowed: Grupo | Grupo[]): AuthContext {
  const context = extractAuthContext(event);
  if (!hasGroup(context, allowed)) {
    throw new ForbiddenError('No tienes permisos para esta operación.', 'prohibido');
  }
  return context;
}

/** Exige que la cuenta esté activa (no suspendida). */
export function requireActiveAccount(
  usuario: Pick<UsuarioItem, 'estado_cuenta'> | { estado_cuenta?: EstadoCuenta | string } | undefined,
): void {
  if (!usuario || usuario.estado_cuenta !== 'activo') {
    throw new ForbiddenError('La cuenta está suspendida.', 'cuenta_suspendida');
  }
}

/** Exige que el usuario haya aceptado el consentimiento informado. */
export function requireConsent(
  usuario: Pick<UsuarioItem, 'consentimiento_version'> | { consentimiento_version?: string | null } | undefined,
): void {
  if (!usuario?.consentimiento_version) {
    throw new ForbiddenError(
      'Debes aceptar el consentimiento informado antes de continuar.',
      'consentimiento_requerido',
    );
  }
}
