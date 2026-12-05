import { beforeAll, describe, expect, it, jest } from '@jest/globals';
import { HeadObjectCommand } from '@aws-sdk/client-s3';
import { guardarRespuesta } from '../service';
import { createResponsesHandler } from '../handler';
import { hashRequestBody } from '../../../lib/idempotency';
import { fakeClient, transactInputs, transactionCanceled } from '../../__tests__/fakes';
import type { LexicoItem, LoteItem, UsuarioItem } from '../../../lib/types';
import type { S3 } from '../../../lib/s3';

beforeAll(() => {
  process.env.TABLE_LEXICO = 'Lexico';
  process.env.TABLE_USUARIOS = 'Usuarios';
  process.env.TABLE_LOTES = 'Lotes';
  process.env.TABLE_RESPUESTAS = 'Respuestas';
  process.env.TABLE_REVISIONES = 'Revisiones';
  process.env.TABLE_ASIGNACIONES = 'Asignaciones';
  process.env.TABLE_IDEMPOTENCY = 'Idempotency';
  process.env.AUDIO_BUCKET_NAME = 'aru-audio-env-test';
});

const RESP_ID = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';
const LOTE_ID = '1f2e3d4c-5b6a-4978-8abc-def012345678';
const PALABRA_ID = '2a3b4c5d-6e7f-4a8b-9c0d-1e2f3a4b5c6d';
const KEY = '3c4d5e6f-7a8b-4c9d-8e0f-1a2b3c4d5e6f';

function usuarioItem(overrides: Partial<UsuarioItem> = {}): UsuarioItem {
  return {
    user_id: 'u-1',
    cognito_sub: 'sub-1',
    grupo: 'Collaborators',
    consentimiento_version: '1.0',
    variante_dialectal: 'La Paz',
    estado_verificacion: 'nuevo',
    estado_cuenta: 'activo',
    active_batch_id: LOTE_ID,
    primeras_revisiones_completadas: 0,
    primeras_aprobadas: 0,
    orden_verificacion_ciclo: 2,
    total_aportes: 4,
    total_aprobados: 0,
    muestreo_contador: 0,
    ...overrides,
  };
}

function loteItem(overrides: Partial<LoteItem> = {}): LoteItem {
  return {
    lote_id: LOTE_ID,
    user_id: 'u-1',
    palabra_ids: [PALABRA_ID, 'otra-tarjeta'],
    requested_size: 10,
    palabras_adquiridas: 2,
    indice_actual: 0,
    estado: 'activo',
    ultima_actividad: '2026-12-01T09:00:00.000Z',
    creado_en: '2026-12-01T09:00:00.000Z',
    ...overrides,
  };
}

function lexicoItem(overrides: Partial<LexicoItem> = {}): LexicoItem {
  return {
    palabra_id: PALABRA_ID,
    texto_es: 'agua',
    tipo: 'palabra',
    categoria: 'naturaleza',
    estado: 'asignada',
    aprobadas_texto: 0,
    aprobadas_audio: 0,
    reservas_activas: 1,
    creado_en: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function cuerpo(overrides: Record<string, unknown> = {}) {
  return {
    respuesta_id: RESP_ID,
    palabra_id: PALABRA_ID,
    lote_id: LOTE_ID,
    traduccion_aymara: 'uma',
    audio_key: `audios/u-1/${RESP_ID}.webm`,
    duracion_audio_seg: 4.2,
    variantes: [],
    saltada: false,
    ...overrides,
  };
}

function fakeS3(resultado: 'ok' | 'missing' = 'ok') {
  const send = jest.fn(async (_command: unknown): Promise<unknown> => {
    if (resultado === 'missing') {
      throw Object.assign(new Error('NotFound'), {
        name: 'NotFound',
        $metadata: { httpStatusCode: 404 },
      });
    }
    return {};
  });
  return { s3: { send } as unknown as S3, send };
}

function getHandler(overrides: {
  idempotency?: unknown;
  idempotencySequence?: () => unknown;
  lote?: LoteItem;
  lexico?: LexicoItem;
} = {}) {
  return (input: { TableName?: string }): unknown => {
    if (input.TableName === 'Idempotency') {
      if (overrides.idempotencySequence) return overrides.idempotencySequence();
      return overrides.idempotency ? { Item: overrides.idempotency } : {};
    }
    if (input.TableName === 'Lotes') return { Item: overrides.lote ?? loteItem() };
    if (input.TableName === 'Lexico') return { Item: overrides.lexico ?? lexicoItem() };
    return {};
  };
}

function deps(client: ReturnType<typeof fakeClient>['client'], s3?: S3) {
  return {
    client,
    s3,
    bucket: 'aru-audio-test',
    now: () => new Date('2026-12-01T10:00:00.000Z'),
  };
}

/** Busca una acción de transacción por tabla y operación. */
function accion(
  inputs: ReturnType<typeof transactInputs>,
  tabla: string,
  op: 'Put' | 'Update',
): Record<string, any> | undefined {
  const items = inputs[0].TransactItems ?? [];
  return items.find((item) => {
    const entry = (item as Record<string, unknown>)[op] as { TableName?: string } | undefined;
    return entry?.TableName === tabla;
  }) as Record<string, any> | undefined;
}

describe('T3.3 guardarRespuesta', () => {
  it('guarda una respuesta, libera la reserva y avanza el lote', async () => {
    const { client, send } = fakeClient({ get: getHandler(), transactWrite: () => ({}) });
    const s3 = fakeS3('ok');

    const resultado = await guardarRespuesta(usuarioItem(), KEY, cuerpo(), deps(client, s3.s3));

    expect(resultado).toEqual({ respuesta_id: RESP_ID, ya_existia: false });

    const transacciones = transactInputs(send);
    expect(transacciones).toHaveLength(1);
    expect(transacciones[0].TransactItems).toHaveLength(6);

    const respuesta = accion(transacciones, 'Respuestas', 'Put')?.Put.Item;
    expect(respuesta).toMatchObject({
      respuesta_id: RESP_ID,
      estado_revision: 'pendiente',
      orden_colaborador: 5,
      ciclo_verificacion: 2,
      variante_dialectal: 'La Paz',
      audio_key: `audios/u-1/${RESP_ID}.webm`,
    });

    const asignacion = accion(transacciones, 'Asignaciones', 'Update')?.Update as {
      UpdateExpression: string;
      ConditionExpression: string;
      ExpressionAttributeValues: Record<string, unknown>;
    };
    expect(asignacion.UpdateExpression).toContain('estado = :estado');
    expect(asignacion.ConditionExpression).toBe('estado = :asignada');
    expect(asignacion.ExpressionAttributeValues[':estado']).toBe('respondida');

    const lexico = accion(transacciones, 'Lexico', 'Update')?.Update as {
      UpdateExpression: string;
      ConditionExpression: string;
    };
    expect(lexico.UpdateExpression).toContain('reservas_activas - :uno');
    expect(lexico.ConditionExpression).toBe('reservas_activas >= :uno');

    const lote = accion(transacciones, 'Lotes', 'Update')?.Update as {
      UpdateExpression: string;
      ConditionExpression: string;
    };
    expect(lote.UpdateExpression).toContain('indice_actual = indice_actual + :uno');
    expect(lote.ConditionExpression).toBe('indice_actual = :esperado AND estado = :activo');

    const usuario = accion(transacciones, 'Usuarios', 'Update')?.Update as {
      UpdateExpression: string;
    };
    expect(usuario.UpdateExpression).toContain('total_aportes');

    const [headCommand] = s3.send.mock.calls[0] as unknown[];
    expect(headCommand).toBeInstanceOf(HeadObjectCommand);
    expect((headCommand as HeadObjectCommand).input).toEqual({
      Bucket: 'aru-audio-test',
      Key: `audios/u-1/${RESP_ID}.webm`,
    });
  });

  it('usa AUDIO_BUCKET_NAME cuando no se inyecta el bucket', async () => {
    const { client } = fakeClient({ get: getHandler(), transactWrite: () => ({}) });
    const s3 = fakeS3('ok');

    await guardarRespuesta(usuarioItem(), KEY, cuerpo(), {
      client,
      s3: s3.s3,
      now: () => new Date('2026-12-01T10:00:00.000Z'),
    });

    const [headCommand] = s3.send.mock.calls[0] as unknown[];
    expect((headCommand as HeadObjectCommand).input.Bucket).toBe('aru-audio-env-test');
  });

  it('devuelve replay 200 si la clave ya existe con el mismo body', async () => {
    const { client, send } = fakeClient({
      get: getHandler({
        idempotency: {
          idempotency_key: KEY,
          respuesta_id: 'respuesta-original',
          request_hash: hashRequestBody(cuerpo()),
          expires_at: 1,
        },
      }),
    });

    const resultado = await guardarRespuesta(usuarioItem(), KEY, cuerpo(), deps(client));

    expect(resultado).toEqual({ respuesta_id: 'respuesta-original', ya_existia: true });
    expect(transactInputs(send)).toHaveLength(0);
  });

  it('devuelve 409 si la clave existe con otro body', async () => {
    const { client } = fakeClient({
      get: getHandler({
        idempotency: {
          idempotency_key: KEY,
          respuesta_id: RESP_ID,
          request_hash: hashRequestBody({ otro: 'cuerpo' }),
          expires_at: 1,
        },
      }),
    });

    await expect(guardarRespuesta(usuarioItem(), KEY, cuerpo(), deps(client))).rejects.toMatchObject({
      statusCode: 409,
      code: 'idempotency_key_conflicto',
    });
  });

  it('resuelve la carrera de idempotencia dentro de la transacción', async () => {
    let lecturas = 0;
    const { client } = fakeClient({
      get: getHandler({
        idempotencySequence: () => {
          lecturas += 1;
          return lecturas === 1
            ? {}
            : {
                Item: {
                  idempotency_key: KEY,
                  respuesta_id: 'respuesta-ganadora',
                  request_hash: hashRequestBody(cuerpo()),
                  expires_at: 1,
                },
              };
        },
      }),
      transactWrite: () => {
        throw transactionCanceled([
          'ConditionalCheckFailed',
          'None',
          'None',
          'None',
          'None',
          'None',
        ]);
      },
    });

    const resultado = await guardarRespuesta(
      usuarioItem(),
      KEY,
      cuerpo(),
      deps(client, fakeS3('ok').s3),
    );
    expect(resultado).toEqual({ respuesta_id: 'respuesta-ganadora', ya_existia: true });
  });

  it('devuelve 500 y no registra la clave si falla otra acción', async () => {
    const { client } = fakeClient({
      get: getHandler(),
      transactWrite: () => {
        throw transactionCanceled([
          'None',
          'None',
          'ConditionalCheckFailed',
          'None',
          'None',
          'None',
        ]);
      },
    });

    await expect(
      guardarRespuesta(usuarioItem(), KEY, cuerpo(), deps(client, fakeS3('ok').s3)),
    ).rejects.toMatchObject({
      statusCode: 500,
      code: 'transaccion_fallida',
    });
  });

  it('devuelve 400 si el audio no existe en S3', async () => {
    const { client } = fakeClient({ get: getHandler(), transactWrite: () => ({}) });
    const s3 = fakeS3('missing');

    await expect(
      guardarRespuesta(usuarioItem(), KEY, cuerpo(), deps(client, s3.s3)),
    ).rejects.toMatchObject({ statusCode: 400, code: 'audio_no_encontrado' });
  });

  it('devuelve 400 si la clave de audio no pertenece al colaborador', async () => {
    const { client } = fakeClient({ get: getHandler(), transactWrite: () => ({}) });
    const s3 = fakeS3('ok');

    await expect(
      guardarRespuesta(
        usuarioItem(),
        KEY,
        cuerpo({ audio_key: 'audios/otro-usuario/audio.webm' }),
        deps(client, s3.s3),
      ),
    ).rejects.toMatchObject({ statusCode: 400, code: 'audio_key_invalida' });
    expect(s3.send).not.toHaveBeenCalled();
  });

  it('rechaza a un colaborador suspendido', async () => {
    const { client } = fakeClient({});
    await expect(
      guardarRespuesta(
        usuarioItem({ estado_cuenta: 'suspendido' }),
        KEY,
        cuerpo(),
        deps(client),
      ),
    ).rejects.toMatchObject({ statusCode: 403, code: 'cuenta_suspendida' });
  });

  it('guarda una tarjeta saltada sin audio ni traducción', async () => {
    const { client, send } = fakeClient({ get: getHandler(), transactWrite: () => ({}) });

    const resultado = await guardarRespuesta(
      usuarioItem(),
      KEY,
      cuerpo({
        saltada: true,
        traduccion_aymara: undefined,
        audio_key: undefined,
        duracion_audio_seg: undefined,
        variantes: undefined,
      }),
      deps(client),
    );

    expect(resultado).toEqual({ respuesta_id: RESP_ID, ya_existia: false });
    const transacciones = transactInputs(send);
    expect(transacciones[0].TransactItems).toHaveLength(5);

    const respuesta = accion(transacciones, 'Respuestas', 'Put')?.Put.Item;
    expect(respuesta).toMatchObject({ saltada: true });
    expect(respuesta?.estado_revision).toBeUndefined();
    expect(respuesta?.orden_colaborador).toBeUndefined();

    const asignacion = accion(transacciones, 'Asignaciones', 'Update')?.Update as {
      ExpressionAttributeValues: Record<string, unknown>;
    };
    expect(asignacion.ExpressionAttributeValues[':estado']).toBe('saltada');
  });

  it('al completar el lote marca completado y limpia active_batch_id', async () => {
    const { client, send } = fakeClient({
      get: getHandler({ lote: loteItem({ palabra_ids: [PALABRA_ID] }) }),
      transactWrite: () => ({}) ,
    });

    await guardarRespuesta(
      usuarioItem(),
      KEY,
      cuerpo({
        saltada: true,
        traduccion_aymara: undefined,
        audio_key: undefined,
        duracion_audio_seg: undefined,
        variantes: undefined,
      }),
      deps(client),
    );

    const transacciones = transactInputs(send);
    expect(transacciones[0].TransactItems).toHaveLength(6);

    const lote = accion(transacciones, 'Lotes', 'Update')?.Update as { UpdateExpression: string };
    expect(lote.UpdateExpression).toContain('estado = :completado');

    const usuario = accion(transacciones, 'Usuarios', 'Update')?.Update as {
      UpdateExpression: string;
      ConditionExpression: string;
      ExpressionAttributeValues: Record<string, unknown>;
    };
    expect(usuario.UpdateExpression).toContain('active_batch_id = :nulo');
    expect(usuario.ConditionExpression).toBe('active_batch_id = :lote');
    expect(usuario.ExpressionAttributeValues[':incremento']).toBe(0);
  });

  it('con DP-8 deshabilitado deja pendiente incluso a un verificado', async () => {
    const { client, send } = fakeClient({ get: getHandler(), transactWrite: () => ({}) });
    const s3 = fakeS3('ok');

    await guardarRespuesta(
      usuarioItem({ estado_verificacion: 'verificado', muestreo_contador: 1 }),
      KEY,
      cuerpo(),
      deps(client, s3.s3),
    );

    const respuesta = accion(transactInputs(send), 'Respuestas', 'Put')?.Put.Item;
    expect(respuesta?.estado_revision).toBe('pendiente');
  });
});

describe('T3.3 handler', () => {
  function evento(opciones: {
    method?: string;
    path?: string;
    body?: unknown;
    groups?: string;
    headers?: Record<string, string>;
  }): unknown {
    return {
      requestContext: {
        http: { method: opciones.method ?? 'POST' },
        authorizer: {
          jwt: {
            claims: {
              sub: 'sub-1',
              'cognito:groups': opciones.groups ?? '[Collaborators]',
            },
          },
        },
      },
      rawPath: opciones.path ?? '/responses',
      headers: opciones.headers ?? {},
      body: opciones.body === undefined ? undefined : JSON.stringify(opciones.body),
    };
  }

  function queryUsuario() {
    return (): { Items: unknown[] } => ({ Items: [usuarioItem()] });
  }

  it('POST /responses responde 201 con el contrato directo', async () => {
    const { client } = fakeClient({
      query: queryUsuario(),
      get: getHandler(),
      transactWrite: () => ({}),
    });
    const handler = createResponsesHandler(deps(client));

    const response = await handler(
      evento({
        headers: { 'Idempotency-Key': KEY },
        body: cuerpo({
          saltada: true,
          traduccion_aymara: undefined,
          audio_key: undefined,
          duracion_audio_seg: undefined,
          variantes: undefined,
        }),
      }),
    );

    expect(response.statusCode).toBe(201);
    expect(JSON.parse(response.body)).toEqual({ respuesta_id: RESP_ID, ya_existia: false });
  });

  it('exige el header Idempotency-Key', async () => {
    const { client } = fakeClient({ query: queryUsuario() });
    const handler = createResponsesHandler(deps(client));

    const response = await handler(evento({ body: cuerpo() }));

    expect(response.statusCode).toBe(400);
    expect(JSON.parse(response.body).code).toBe('idempotency_key_requerida');
  });

  it('valida la combinación traducción/audio', async () => {
    const { client } = fakeClient({ query: queryUsuario() });
    const handler = createResponsesHandler(deps(client));

    const response = await handler(
      evento({
        headers: { 'Idempotency-Key': KEY },
        body: cuerpo({ traduccion_aymara: undefined, audio_key: undefined }),
      }),
    );

    expect(response.statusCode).toBe(400);
    expect(JSON.parse(response.body).code).toBe('validacion');
  });

  it('rechaza a un usuario que no es Collaborator', async () => {
    const { client } = fakeClient({});
    const handler = createResponsesHandler(deps(client));

    const response = await handler(
      evento({
        headers: { 'Idempotency-Key': KEY },
        body: cuerpo(),
        groups: '[Admins]',
      }),
    );

    expect(response.statusCode).toBe(403);
    expect(JSON.parse(response.body).code).toBe('prohibido');
  });
});
