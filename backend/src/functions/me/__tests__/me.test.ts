import { beforeAll, describe, expect, it, jest } from '@jest/globals';
import { PutCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import type { PutCommandInput, UpdateCommandInput } from '@aws-sdk/lib-dynamodb';
import { createMeHandler } from '../handler';
import { aceptarConsentimiento, actualizarPerfil, obtenerPerfil } from '../service';
import { fakeClient, type FakeClient } from '../../__tests__/fakes';
import type { AuthContext } from '../../../lib/auth';
import type { LoteItem, UsuarioItem } from '../../../lib/types';

beforeAll(() => {
  process.env.TABLE_USUARIOS = 'Usuarios';
  process.env.TABLE_LOTES = 'Lotes';
});

const USER_ID = '11111111-1111-4111-8111-111111111111';
const LOTE_ID = '22222222-2222-4222-8222-222222222222';

function auth(overrides: Partial<AuthContext> = {}): AuthContext {
  return {
    cognitoSub: 'sub-1',
    username: 'user-1',
    groups: ['Collaborators'],
    ...overrides,
  };
}

function usuario(overrides: Partial<UsuarioItem> = {}): UsuarioItem {
  return {
    user_id: USER_ID,
    cognito_sub: 'sub-1',
    email: 'persona@example.com',
    nombre: 'Nombre Personal',
    grupo: 'Collaborators',
    variante_dialectal: 'La Paz',
    consentimiento_version: '1.0',
    consentimiento_fecha: '2026-12-01T10:00:00.000Z',
    estado_verificacion: 'nuevo',
    estado_cuenta: 'activo',
    active_batch_id: null,
    primeras_revisiones_completadas: 0,
    primeras_aprobadas: 0,
    orden_verificacion_ciclo: 1,
    total_aportes: 0,
    total_aprobados: 0,
    muestreo_contador: 0,
    ...overrides,
  };
}

function lote(overrides: Partial<LoteItem> = {}): LoteItem {
  return {
    lote_id: LOTE_ID,
    user_id: USER_ID,
    palabra_ids: Array.from({ length: 20 }, (_, i) => `palabra-${i}`),
    requested_size: 20,
    palabras_adquiridas: 20,
    indice_actual: 7,
    estado: 'activo',
    ultima_actividad: '2026-12-05T10:00:00.000Z',
    creado_en: '2026-12-05T10:00:00.000Z',
    ...overrides,
  };
}

function evento(opciones: {
  method?: string;
  path?: string;
  body?: unknown;
  groups?: string;
  username?: string;
}): unknown {
  const claims: Record<string, string> = { sub: 'sub-1' };
  claims['cognito:groups'] = opciones.groups ?? '[Collaborators]';
  if (opciones.username !== undefined) {
    claims['cognito:username'] = opciones.username;
  }
  return {
    requestContext: {
      http: { method: opciones.method ?? 'GET', path: opciones.path ?? '/me' },
      authorizer: { jwt: { claims } },
    },
    rawPath: opciones.path ?? '/me',
    headers: {},
    body: opciones.body === undefined ? undefined : JSON.stringify(opciones.body),
  };
}

function ultimoInput<T>(send: FakeClient['send'], tipo: 'put' | 'update'): T {
  const calls = send.mock.calls as unknown[][];
  for (let i = calls.length - 1; i >= 0; i--) {
    const comando = calls[i][0];
    if (tipo === 'put' && comando instanceof PutCommand) return (comando as PutCommand).input as T;
    if (tipo === 'update' && comando instanceof UpdateCommand) return (comando as UpdateCommand).input as T;
  }
  throw new Error(`No se envió un comando ${tipo}.`);
}

describe('T2.2 GET /me', () => {
  it('crea el usuario al primer login con los campos por defecto y sin PII', async () => {
    const addToGroup = jest.fn(async () => undefined);
    const { client, send } = fakeClient({ query: () => ({ Items: [] }), put: () => ({}) });

    const perfil = await obtenerPerfil(auth({ groups: [] }), {
      client,
      newId: () => USER_ID,
      now: () => new Date('2026-12-05T12:00:00.000Z'),
      addToGroup,
    });

    expect(perfil).toEqual({
      user_id: USER_ID,
      grupo: 'Collaborators',
      variante_dialectal: null,
      consentimiento_aceptado: false,
      estado_cuenta: 'activo',
      lote_activo: null,
    });
    expect(perfil).not.toHaveProperty('email');
    expect(perfil).not.toHaveProperty('nombre');
    expect(perfil).not.toHaveProperty('cognito_sub');

    expect(addToGroup).toHaveBeenCalledWith(
      expect.objectContaining({ cognitoSub: 'sub-1', username: 'user-1' }),
    );

    const input = ultimoInput<PutCommandInput>(send, 'put');
    expect(input.Item).toMatchObject({
      user_id: USER_ID,
      cognito_sub: 'sub-1',
      grupo: 'Collaborators',
      estado_verificacion: 'nuevo',
      estado_cuenta: 'activo',
      active_batch_id: null,
      primeras_revisiones_completadas: 0,
      primeras_aprobadas: 0,
      orden_verificacion_ciclo: 1,
    });
  });

  it('en modo local crea el usuario sin llamar a Cognito', async () => {
    const { client } = fakeClient({ query: () => ({ Items: [] }), put: () => ({}) });
    const anteriorSam = process.env.AWS_SAM_LOCAL;
    const anteriorEntorno = process.env.ENVIRONMENT;
    process.env.AWS_SAM_LOCAL = 'true';
    process.env.ENVIRONMENT = 'local';
    try {
      const perfil = await obtenerPerfil(auth({ groups: [] }), {
        client,
        newId: () => USER_ID,
        now: () => new Date('2026-12-05T12:00:00.000Z'),
      });
      expect(perfil.user_id).toBe(USER_ID);
      expect(perfil.consentimiento_aceptado).toBe(false);
    } finally {
      if (anteriorSam === undefined) delete process.env.AWS_SAM_LOCAL;
      else process.env.AWS_SAM_LOCAL = anteriorSam;
      if (anteriorEntorno === undefined) delete process.env.ENVIRONMENT;
      else process.env.ENVIRONMENT = anteriorEntorno;
    }
  });

  it('no vuelve a crear ni a asignar grupo si el usuario ya existe', async () => {
    const addToGroup = jest.fn(async () => undefined);
    const { client, send } = fakeClient({ query: () => ({ Items: [usuario()] }) });

    const perfil = await obtenerPerfil(auth(), { client, addToGroup });

    expect(perfil.user_id).toBe(USER_ID);
    expect(perfil.consentimiento_aceptado).toBe(true);
    expect(addToGroup).not.toHaveBeenCalled();
    const puts = (send.mock.calls as unknown[][]).filter(([c]) => c instanceof PutCommand);
    expect(puts).toHaveLength(0);
  });

  it('no crea el usuario si falla la asignación al grupo de Cognito', async () => {
    const addToGroup = jest.fn(async () => {
      throw new Error('Cognito no disponible');
    });
    const { client, send } = fakeClient({ query: () => ({ Items: [] }), put: () => ({}) });

    await expect(
      obtenerPerfil(auth({ groups: [] }), { client, addToGroup }),
    ).rejects.toThrow('Cognito no disponible');

    const puts = (send.mock.calls as unknown[][]).filter(([c]) => c instanceof PutCommand);
    expect(puts).toHaveLength(0);
  });

  it('incluye el lote activo y marca partial cuando corresponde', async () => {
    const { client } = fakeClient({
      query: () => ({ Items: [usuario({ active_batch_id: LOTE_ID })] }),
      get: () => ({ Item: lote({ palabra_ids: Array.from({ length: 15 }, (_, i) => `p-${i}`), requested_size: 20 }) }),
    });

    const perfil = await obtenerPerfil(auth(), { client });

    expect(perfil.lote_activo).toEqual({
      lote_id: LOTE_ID,
      total: 15,
      partial: true,
      indice_actual: 7,
    });
  });

  it('devuelve lote_activo null si el lote no existe o no está activo', async () => {
    const { client } = fakeClient({
      query: () => ({ Items: [usuario({ active_batch_id: LOTE_ID })] }),
      get: () => ({ Item: lote({ estado: 'vencido' }) }),
    });

    const perfil = await obtenerPerfil(auth(), { client });

    expect(perfil.lote_activo).toBeNull();
  });

  it('responde 200 en GET /me sin exigir el grupo Collaborators (primer login)', async () => {
    const { client } = fakeClient({ query: () => ({ Items: [] }), put: () => ({}) });
    const handler = createMeHandler({
      client,
      newId: () => USER_ID,
      addToGroup: async () => undefined,
    });

    const respuesta = await handler(evento({ groups: '' }));

    expect(respuesta.statusCode).toBe(200);
    const body = JSON.parse(respuesta.body) as Record<string, unknown>;
    expect(body.user_id).toBe(USER_ID);
    expect(body).not.toHaveProperty('email');
    expect(body).not.toHaveProperty('nombre');
    expect(body).not.toHaveProperty('cognito_sub');
  });
});

describe('T2.2 POST /consent', () => {
  it('registra el consentimiento la primera vez con 201', async () => {
    const { client, send } = fakeClient({
      query: () => ({
        Items: [usuario({ consentimiento_version: undefined, consentimiento_fecha: undefined })],
      }),
      update: () => ({}),
    });
    const handler = createMeHandler({
      client,
      now: () => new Date('2026-12-05T12:00:00.000Z'),
    });

    const respuesta = await handler(
      evento({ method: 'POST', path: '/consent', body: { version: '1.0' } }),
    );

    expect(respuesta.statusCode).toBe(201);
    expect(JSON.parse(respuesta.body)).toEqual({ fecha: '2026-12-05T12:00:00.000Z' });

    const input = ultimoInput<UpdateCommandInput>(send, 'update');
    expect(input.UpdateExpression).toContain('consentimiento_version = :version');
    expect(input.ExpressionAttributeValues).toMatchObject({
      ':version': '1.0',
      ':fecha': '2026-12-05T12:00:00.000Z',
    });
  });

  it('es idempotente con la misma versión: 200 y fecha original', async () => {
    const { client, send } = fakeClient({ query: () => ({ Items: [usuario()] }) });
    const handler = createMeHandler({ client });

    const respuesta = await handler(
      evento({ method: 'POST', path: '/consent', body: { version: '1.0' } }),
    );

    expect(respuesta.statusCode).toBe(200);
    expect(JSON.parse(respuesta.body)).toEqual({ fecha: '2026-12-01T10:00:00.000Z' });
    const updates = (send.mock.calls as unknown[][]).filter(([c]) => c instanceof UpdateCommand);
    expect(updates).toHaveLength(0);
  });

  it('actualiza la fecha cuando cambia la versión', async () => {
    const { client } = fakeClient({ query: () => ({ Items: [usuario()] }), update: () => ({}) });

    const resultado = await aceptarConsentimiento(auth(), '2.0', {
      client,
      now: () => new Date('2026-12-05T12:00:00.000Z'),
    });

    expect(resultado).toEqual({ fecha: '2026-12-05T12:00:00.000Z', yaExistia: false });
  });

  it('devuelve 403 si el usuario aún no está registrado', async () => {
    const { client } = fakeClient({ query: () => ({ Items: [] }) });
    const handler = createMeHandler({ client });

    const respuesta = await handler(
      evento({ method: 'POST', path: '/consent', body: { version: '1.0' } }),
    );

    expect(respuesta.statusCode).toBe(403);
    expect(JSON.parse(respuesta.body)).toMatchObject({ code: 'usuario_no_registrado' });
  });

  it('devuelve 403 a un Reviewer', async () => {
    const { client } = fakeClient({});
    const handler = createMeHandler({ client });

    const respuesta = await handler(
      evento({ method: 'POST', path: '/consent', body: { version: '1.0' }, groups: '[Reviewers]' }),
    );

    expect(respuesta.statusCode).toBe(403);
    expect(JSON.parse(respuesta.body)).toMatchObject({ code: 'prohibido' });
  });
});

describe('T2.2 PUT /me/profile', () => {
  it('actualiza variante y forma de aprendizaje y devuelve el perfil sin PII', async () => {
    let actual = usuario();
    const { client, send } = fakeClient({
      query: () => ({ Items: [actual] }),
      update: () => {
        actual = usuario({ variante_dialectal: 'Oruro', forma_aprendizaje: 'nativo' });
        return {};
      },
    });
    const handler = createMeHandler({ client });

    const respuesta = await handler(
      evento({
        method: 'PUT',
        path: '/me/profile',
        body: { variante_dialectal: 'Oruro', forma_aprendizaje: 'nativo' },
      }),
    );

    expect(respuesta.statusCode).toBe(200);
    const body = JSON.parse(respuesta.body) as Record<string, unknown>;
    expect(body).toMatchObject({ variante_dialectal: 'Oruro' });
    expect(body).not.toHaveProperty('email');
    expect(body).not.toHaveProperty('nombre');
    expect(body).not.toHaveProperty('cognito_sub');

    const input = ultimoInput<UpdateCommandInput>(send, 'update');
    expect(input.UpdateExpression).toContain('variante_dialectal = :variante');
    expect(input.UpdateExpression).toContain('forma_aprendizaje = :forma');
  });

  it('rechaza una variante dialectal no permitida con 400', async () => {
    const { client } = fakeClient({ query: () => ({ Items: [usuario()] }) });
    const handler = createMeHandler({ client });

    const respuesta = await handler(
      evento({
        method: 'PUT',
        path: '/me/profile',
        body: { variante_dialectal: 'Lima' },
      }),
    );

    expect(respuesta.statusCode).toBe(400);
    expect(JSON.parse(respuesta.body)).toMatchObject({
      code: 'validacion',
      campos: { variante_dialectal: expect.any(String) },
    });
  });

  it('rechaza una forma de aprendizaje vacía con 400', async () => {
    const { client } = fakeClient({ query: () => ({ Items: [usuario()] }) });
    const handler = createMeHandler({ client });

    const respuesta = await handler(
      evento({
        method: 'PUT',
        path: '/me/profile',
        body: { forma_aprendizaje: '   ' },
      }),
    );

    expect(respuesta.statusCode).toBe(400);
  });

  it('valida la variante también en el servicio', async () => {
    const { client } = fakeClient({ query: () => ({ Items: [usuario()] }) });

    await expect(
      actualizarPerfil(auth(), { variante_dialectal: 'Lima' as never }, { client }),
    ).rejects.toMatchObject({ statusCode: 400, code: 'validacion' });
  });

  it('devuelve 403 a un Reviewer', async () => {
    const { client } = fakeClient({});
    const handler = createMeHandler({ client });

    const respuesta = await handler(
      evento({
        method: 'PUT',
        path: '/me/profile',
        body: { variante_dialectal: 'Oruro' },
        groups: '[Reviewers]',
      }),
    );

    expect(respuesta.statusCode).toBe(403);
  });
});
