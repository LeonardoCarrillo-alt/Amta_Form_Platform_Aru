import { beforeAll, describe, expect, it } from '@jest/globals';
import { QueryCommand, ScanCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import type {
  QueryCommandInput,
  ScanCommandInput,
  UpdateCommandInput,
} from '@aws-sdk/lib-dynamodb';
import { createUsersHandler } from '../handler';
import { fakeClient, type FakeClient } from '../../__tests__/fakes';
import { encodeNextToken } from '../../../lib/pagination';
import type { UsuarioItem } from '../../../lib/types';

beforeAll(() => {
  process.env.TABLE_USUARIOS = 'Usuarios';
});

const USER_ID = '11111111-1111-4111-8111-111111111111';
const USER_ID_2 = '22222222-2222-4222-8222-222222222222';

function usuarioItem(overrides: Partial<UsuarioItem> = {}): UsuarioItem {
  return {
    user_id: USER_ID,
    cognito_sub: 'sub-secreto',
    email: 'persona@example.com',
    nombre: 'Nombre Personal',
    grupo: 'Collaborators',
    variante_dialectal: 'La Paz',
    consentimiento_version: '1.0',
    estado_verificacion: 'nuevo',
    estado_cuenta: 'activo',
    active_batch_id: null,
    primeras_revisiones_completadas: 7,
    primeras_aprobadas: 6,
    orden_verificacion_ciclo: 1,
    total_aportes: 12,
    total_aprobados: 9,
    muestreo_contador: 3,
    ...overrides,
  };
}

function evento(opciones: {
  method?: string;
  path?: string;
  body?: unknown;
  query?: Record<string, string>;
  groups?: string;
}): unknown {
  return {
    requestContext: {
      http: { method: opciones.method ?? 'GET', path: opciones.path ?? '/admin/users' },
      authorizer: {
        jwt: {
          claims: { sub: 'sub-admin', 'cognito:groups': opciones.groups ?? '[Admins]' },
        },
      },
    },
    rawPath: opciones.path ?? '/admin/users',
    queryStringParameters: opciones.query,
    headers: {},
    body: opciones.body === undefined ? undefined : JSON.stringify(opciones.body),
  };
}

function ultimoInput<T>(
  send: FakeClient['send'],
  tipo: 'query' | 'scan' | 'update',
): T {
  const calls = send.mock.calls as unknown[][];
  for (let i = calls.length - 1; i >= 0; i--) {
    const comando = calls[i][0];
    if (tipo === 'query' && comando instanceof QueryCommand) return (comando as QueryCommand).input as T;
    if (tipo === 'scan' && comando instanceof ScanCommand) return (comando as ScanCommand).input as T;
    if (tipo === 'update' && comando instanceof UpdateCommand) return (comando as UpdateCommand).input as T;
  }
  throw new Error(`No se envió un comando ${tipo}.`);
}

describe('T2.5 GET /admin/users', () => {
  it('lista con Scan y nunca expone datos personales', async () => {
    const fake = fakeClient({ scan: () => ({ Items: [usuarioItem()] }) });
    const handler = createUsersHandler({ client: fake.client });

    const respuesta = await handler(evento({}));

    expect(respuesta.statusCode).toBe(200);
    const body = JSON.parse(respuesta.body) as { items: Array<Record<string, unknown>> };
    expect(body.items).toEqual([
      {
        user_id: USER_ID,
        grupo: 'Collaborators',
        variante_dialectal: 'La Paz',
        estado_verificacion: 'nuevo',
        estado_cuenta: 'activo',
        total_aportes: 12,
        total_aprobados: 9,
      },
    ]);
    expect(body.items[0]).not.toHaveProperty('email');
    expect(body.items[0]).not.toHaveProperty('nombre');
    expect(body.items[0]).not.toHaveProperty('cognito_sub');

    const input = ultimoInput<ScanCommandInput>(fake.send, 'scan');
    expect(input.TableName).toBe('Usuarios');
    expect(input.Limit).toBe(50);
  });

  it('consulta el GSI estado_verificacion-index y filtra por cuenta', async () => {
    const fake = fakeClient({ query: () => ({ Items: [usuarioItem()] }) });
    const handler = createUsersHandler({ client: fake.client });

    const respuesta = await handler(
      evento({ query: { estado_verificacion: 'nuevo', estado_cuenta: 'activo', limit: '10' } }),
    );

    expect(respuesta.statusCode).toBe(200);
    const input = ultimoInput<QueryCommandInput>(fake.send, 'query');
    expect(input.IndexName).toBe('estado_verificacion-index');
    expect(input.KeyConditionExpression).toBe('estado_verificacion = :estado');
    expect(input.FilterExpression).toBe('#cuenta = :cuenta');
    expect(input.Limit).toBe(10);
  });

  it('filtra solo por estado_cuenta con Scan', async () => {
    const fake = fakeClient({ scan: () => ({ Items: [] }) });
    const handler = createUsersHandler({ client: fake.client });

    const respuesta = await handler(evento({ query: { estado_cuenta: 'suspendido' } }));

    expect(respuesta.statusCode).toBe(200);
    const input = ultimoInput<ScanCommandInput>(fake.send, 'scan');
    expect(input.FilterExpression).toBe('#cuenta = :cuenta');
    expect(input.ExpressionAttributeValues).toEqual({ ':cuenta': 'suspendido' });
  });

  it('pagina con next_token opaco', async () => {
    const clave = { user_id: USER_ID };
    const fake = fakeClient({
      scan: () => ({ Items: [usuarioItem()], LastEvaluatedKey: clave }),
    });
    const handler = createUsersHandler({ client: fake.client });

    const primera = await handler(evento({ query: { limit: '1' } }));
    const body = JSON.parse(primera.body) as { next_token: string };
    expect(typeof body.next_token).toBe('string');
    expect(body.next_token).toBe(encodeNextToken(clave));

    await handler(evento({ query: { limit: '1', next_token: body.next_token } }));
    const input = ultimoInput<ScanCommandInput>(fake.send, 'scan');
    expect(input.ExclusiveStartKey).toEqual(clave);
  });

  it('devuelve 403 a un Reviewer', async () => {
    const fake = fakeClient({});
    const handler = createUsersHandler({ client: fake.client });

    const respuesta = await handler(evento({ groups: '[Reviewers]' }));

    expect(respuesta.statusCode).toBe(403);
    expect(JSON.parse(respuesta.body)).toMatchObject({ code: 'prohibido' });
  });
});

describe('T2.5 PUT /admin/users/{user_id}', () => {
  it('suspende la cuenta sin tocar estado_verificacion', async () => {
    const fake = fakeClient({
      update: () => ({
        Attributes: usuarioItem({ estado_cuenta: 'suspendido', estado_verificacion: 'verificado' }),
      }),
    });
    const handler = createUsersHandler({ client: fake.client });

    const respuesta = await handler(
      evento({
        method: 'PUT',
        path: `/admin/users/${USER_ID}`,
        body: { estado_cuenta: 'suspendido' },
      }),
    );

    expect(respuesta.statusCode).toBe(200);
    expect(JSON.parse(respuesta.body)).toEqual({
      user_id: USER_ID,
      estado_verificacion: 'verificado',
      estado_cuenta: 'suspendido',
    });

    const input = ultimoInput<UpdateCommandInput>(fake.send, 'update');
    expect(input.UpdateExpression).toBe('SET estado_cuenta = :estado_cuenta');
    expect(input.UpdateExpression).not.toContain('estado_verificacion');
    expect(input.ConditionExpression).toBe('attribute_exists(user_id)');
    expect(input.ReturnValues).toBe('ALL_NEW');
  });

  it('revertir la verificación reinicia contadores e incrementa el ciclo', async () => {
    const fake = fakeClient({
      update: () => ({
        Attributes: usuarioItem({
          estado_verificacion: 'nuevo',
          primeras_revisiones_completadas: 0,
          primeras_aprobadas: 0,
          orden_verificacion_ciclo: 2,
        }),
      }),
    });
    const handler = createUsersHandler({ client: fake.client });

    const respuesta = await handler(
      evento({
        method: 'PUT',
        path: `/admin/users/${USER_ID}`,
        body: { estado_verificacion: 'nuevo' },
      }),
    );

    expect(respuesta.statusCode).toBe(200);
    expect(JSON.parse(respuesta.body)).toEqual({
      user_id: USER_ID,
      estado_verificacion: 'nuevo',
      estado_cuenta: 'activo',
    });

    const input = ultimoInput<UpdateCommandInput>(fake.send, 'update');
    expect(input.UpdateExpression).toContain('primeras_revisiones_completadas = :cero');
    expect(input.UpdateExpression).toContain('primeras_aprobadas = :cero');
    expect(input.UpdateExpression).toContain(
      'orden_verificacion_ciclo = if_not_exists(orden_verificacion_ciclo, :uno) + :uno',
    );
    expect(input.ExpressionAttributeValues).toMatchObject({
      ':estado_verificacion': 'nuevo',
      ':cero': 0,
      ':uno': 1,
    });
  });

  it('permite cambiar verificación y cuenta en la misma petición', async () => {
    const fake = fakeClient({
      update: () => ({
        Attributes: usuarioItem({ estado_verificacion: 'verificado', estado_cuenta: 'activo' }),
      }),
    });
    const handler = createUsersHandler({ client: fake.client });

    const respuesta = await handler(
      evento({
        method: 'PUT',
        path: `/admin/users/${USER_ID_2}`,
        body: { estado_verificacion: 'verificado', estado_cuenta: 'activo' },
      }),
    );

    expect(respuesta.statusCode).toBe(200);
    const input = ultimoInput<UpdateCommandInput>(fake.send, 'update');
    expect(input.UpdateExpression).toContain('estado_verificacion = :estado_verificacion');
    expect(input.UpdateExpression).toContain('estado_cuenta = :estado_cuenta');
    expect(input.Key).toEqual({ user_id: USER_ID_2 });
  });

  it('devuelve 404 si el colaborador no existe', async () => {
    const fake = fakeClient({
      update: () => {
        throw Object.assign(new Error('condición'), {
          name: 'ConditionalCheckFailedException',
        });
      },
    });
    const handler = createUsersHandler({ client: fake.client });

    const respuesta = await handler(
      evento({
        method: 'PUT',
        path: `/admin/users/${USER_ID}`,
        body: { estado_cuenta: 'suspendido' },
      }),
    );

    expect(respuesta.statusCode).toBe(404);
    expect(JSON.parse(respuesta.body)).toMatchObject({ code: 'usuario_no_encontrado' });
  });

  it('rechaza un body vacío o un estado inválido con 400', async () => {
    const fake = fakeClient({});
    const handler = createUsersHandler({ client: fake.client });

    const vacio = await handler(
      evento({ method: 'PUT', path: `/admin/users/${USER_ID}`, body: {} }),
    );
    const invalido = await handler(
      evento({
        method: 'PUT',
        path: `/admin/users/${USER_ID}`,
        body: { estado_cuenta: 'bloqueado' },
      }),
    );

    expect(vacio.statusCode).toBe(400);
    expect(invalido.statusCode).toBe(400);
  });

  it('rechaza un user_id que no es UUID v4', async () => {
    const fake = fakeClient({});
    const handler = createUsersHandler({ client: fake.client });

    const respuesta = await handler(
      evento({
        method: 'PUT',
        path: '/admin/users/u1',
        body: { estado_cuenta: 'suspendido' },
      }),
    );

    expect(respuesta.statusCode).toBe(400);
    expect(JSON.parse(respuesta.body)).toMatchObject({
      code: 'validacion',
      campos: { user_id: 'Debe ser un UUID v4 válido.' },
    });
  });
});
