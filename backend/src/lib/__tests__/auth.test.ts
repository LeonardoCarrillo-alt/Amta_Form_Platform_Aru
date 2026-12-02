import { describe, expect, it } from '@jest/globals';
import {
  extractAuthContext,
  hasGroup,
  parseGroups,
  requireActiveAccount,
  requireConsent,
  requireGroup,
} from '../auth';
import { ForbiddenError, UnauthorizedError } from '../errors';

function eventWithClaims(claims: Record<string, unknown>): unknown {
  return { requestContext: { authorizer: { jwt: { claims } } } };
}

describe('parseGroups', () => {
  it('acepta un arreglo de grupos', () => {
    expect(parseGroups(['Admins', 'Reviewers'])).toEqual(['Admins', 'Reviewers']);
  });

  it('acepta el formato entre corchetes que devuelve API Gateway', () => {
    expect(parseGroups('[Admins Reviewers]')).toEqual(['Admins', 'Reviewers']);
  });

  it('acepta grupos separados por coma o espacios', () => {
    expect(parseGroups('Admins,Reviewers, Collaborators')).toEqual([
      'Admins',
      'Reviewers',
      'Collaborators',
    ]);
  });

  it('acepta un único grupo como cadena', () => {
    expect(parseGroups('Collaborators')).toEqual(['Collaborators']);
  });

  it('devuelve arreglo vacío para valores ausentes o inválidos', () => {
    expect(parseGroups(undefined)).toEqual([]);
    expect(parseGroups(null)).toEqual([]);
    expect(parseGroups('')).toEqual([]);
    expect(parseGroups(42)).toEqual([]);
  });
});

describe('extractAuthContext', () => {
  it('extrae sub, email, username y grupos', () => {
    const context = extractAuthContext(
      eventWithClaims({
        sub: 'abc-123',
        email: 'ana@example.com',
        'cognito:username': 'ana',
        'cognito:groups': ['Collaborators'],
      }),
    );

    expect(context.cognitoSub).toBe('abc-123');
    expect(context.email).toBe('ana@example.com');
    expect(context.username).toBe('ana');
    expect(context.groups).toEqual(['Collaborators']);
  });

  it('lanza 401 si no hay claims', () => {
    expect(() => extractAuthContext({})).toThrow(UnauthorizedError);
  });

  it('lanza 401 si falta el sub', () => {
    expect(() => extractAuthContext(eventWithClaims({ email: 'x@example.com' }))).toThrow(
      UnauthorizedError,
    );
  });

  it('soporta el formato de REST API v1 (authorizer.claims)', () => {
    const context = extractAuthContext({
      requestContext: { authorizer: { claims: { sub: 'sub-rest', 'cognito:groups': 'Admins' } } },
    });
    expect(context.cognitoSub).toBe('sub-rest');
    expect(context.groups).toEqual(['Admins']);
  });
});

describe('hasGroup / requireGroup', () => {
  const reviewerEvent = eventWithClaims({ sub: 'sub-1', 'cognito:groups': ['Reviewers'] });

  it('hasGroup detecta pertenencia', () => {
    const context = extractAuthContext(reviewerEvent);
    expect(hasGroup(context, 'Reviewers')).toBe(true);
    expect(hasGroup(context, ['Admins', 'Reviewers'])).toBe(true);
    expect(hasGroup(context, 'Admins')).toBe(false);
  });

  it('requireGroup devuelve el contexto si el grupo está permitido', () => {
    const context = requireGroup(reviewerEvent, ['Reviewers', 'Admins']);
    expect(context.cognitoSub).toBe('sub-1');
  });

  it('requireGroup lanza 403 si el grupo no está permitido', () => {
    try {
      requireGroup(reviewerEvent, 'Admins');
      throw new Error('debió lanzar');
    } catch (error) {
      expect(error).toBeInstanceOf(ForbiddenError);
      expect((error as ForbiddenError).statusCode).toBe(403);
      expect((error as ForbiddenError).code).toBe('prohibido');
    }
  });
});

describe('requireActiveAccount', () => {
  it('no lanza si la cuenta está activa', () => {
    expect(() => requireActiveAccount({ estado_cuenta: 'activo' })).not.toThrow();
  });

  it('lanza 403 con código cuenta_suspendida', () => {
    try {
      requireActiveAccount({ estado_cuenta: 'suspendido' });
      throw new Error('debió lanzar');
    } catch (error) {
      expect(error).toBeInstanceOf(ForbiddenError);
      expect((error as ForbiddenError).code).toBe('cuenta_suspendida');
      expect((error as ForbiddenError).statusCode).toBe(403);
    }
  });

  it('lanza si no se entrega usuario', () => {
    expect(() => requireActiveAccount(undefined)).toThrow(ForbiddenError);
  });
});

describe('requireConsent', () => {
  it('no lanza si el consentimiento está aceptado', () => {
    expect(() => requireConsent({ consentimiento_version: '1.0' })).not.toThrow();
  });

  it('lanza 403 con código consentimiento_requerido si falta', () => {
    try {
      requireConsent({ consentimiento_version: null });
      throw new Error('debió lanzar');
    } catch (error) {
      expect(error).toBeInstanceOf(ForbiddenError);
      expect((error as ForbiddenError).code).toBe('consentimiento_requerido');
    }
  });
});
