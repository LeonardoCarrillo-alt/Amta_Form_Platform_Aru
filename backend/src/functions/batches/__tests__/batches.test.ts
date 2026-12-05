import { beforeAll, describe, expect, it } from '@jest/globals';
import { GetCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import type { QueryCommandInput } from '@aws-sdk/lib-dynamodb';
import { crearLote, obtenerLoteActual } from '../service';
import { createBatchesHandler } from '../handler';
import { fakeClient, transactInputs, transactionCanceled } from '../../__tests__/fakes';
import type {
  AsignacionItem,
  LexicoItem,
  LoteItem,
  UsuarioItem,
} from '../../../lib/types';

beforeAll(() => {
  process.env.TABLE_LEXICO = 'Lexico';
  process.env.TABLE_USUARIOS = 'Usuarios';
  process.env.TABLE_LOTES = 'Lotes';
  process.env.TABLE_RESPUESTAS = 'Respuestas';
  process.env.TABLE_REVISIONES = 'Revisiones';
  process.env.TABLE_ASIGNACIONES = 'Asignaciones';
  process.env.TABLE_IDEMPOTENCY = 'Idempotency';
});

function usuarioItem(overrides: Partial<UsuarioItem> = {}): UsuarioItem {
  return {
    user_id: 'u-1',
    cognito_sub: 'sub-1',
    grupo: 'Collaborators',
    consentimiento_version: '1.0',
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

function lexicoItem(i: number, overrides: Partial<LexicoItem> = {}): LexicoItem {
  return {
    palabra_id: `p-${String(i).padStart(3, '0')}`,
    texto_es: `texto ${i}`,
    tipo: 'palabra',
    categoria: 'general',
    estado: 'pendiente',
    aprobadas_texto: 0,
    aprobadas_audio: 0,
    reservas_activas: 0,
    creado_en: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function asignacion(palabraId: string): AsignacionItem {
  return {
    user_id: 'u-1',
    palabra_id: palabraId,
    lote_id: 'lote-viejo',
    estado: 'respondida',
    asignado_en: '2026-01-01T00:00:00.000Z',
  };
}

function queryHandler(lexico: LexicoItem[], asignaciones: AsignacionItem[] = []) {
  return (input: QueryCommandInput): { Items: unknown[] } => {
    if (input.IndexName === 'estado-creado_en-index') {
      const estado = input.ExpressionAttributeValues?.[':estado'];
      return { Items: lexico.filter((item) => item.estado === estado) };
    }
    return { Items: asignaciones };
  };
}

const deps = {
  now: () => new Date('2026-12-01T10:00:00.000Z'),
  newId: () => 'lote-1',
  random: () => 0.5,
  nMax: 5,
};

describe('T3.1 crearLote', () => {
  it('crea un lote parcial con todos los disponibles', async () => {
    const lexico = Array.from({ length: 15 }, (_, i) => lexicoItem(i));
    const { client, send } = fakeClient({
      query: queryHandler(lexico),
      transactWrite: () => ({}),
    });

    const resultado = await crearLote(usuarioItem(), 20, { ...deps, client });

    expect(resultado).toEqual({
      lote_id: 'lote-1',
      total: 15,
      requested_size: 20,
      partial: true,
      indice_actual: 0,
    });

    const transacciones = transactInputs(send);
    expect(transacciones).toHaveLength(1);
    expect(transacciones[0].TransactItems).toHaveLength(2 + 2 * 15);

    const bloqueo = transacciones[0].TransactItems?.[1] as {
      Update: { ConditionExpression: string };
    };
    expect(bloqueo.Update.ConditionExpression).toContain('attribute_not_exists(active_batch_id)');

    // DynamoDB no admite aritmética en ConditionExpression: la reserva usa
    // límites precalculados y una expresión válida.
    const reserva = transacciones[0].TransactItems?.[3] as {
      Update: {
        ConditionExpression: string;
        ExpressionAttributeValues: Record<string, unknown>;
      };
    };
    expect(reserva.Update.ConditionExpression).not.toContain('+');
    expect(reserva.Update.ConditionExpression).toBe(
      'reservas_activas < :maxTexto AND reservas_activas < :maxAudio',
    );
    expect(reserva.Update.ExpressionAttributeValues).toMatchObject({
      ':maxTexto': 5,
      ':maxAudio': 5,
    });
  });

  it('devuelve 400 sin_elementos_disponibles si el banco está vacío', async () => {
    const { client } = fakeClient({ query: queryHandler([]) });

    await expect(crearLote(usuarioItem(), 10, { ...deps, client })).rejects.toMatchObject({
      statusCode: 400,
      code: 'sin_elementos_disponibles',
    });
  });

  it('con dos peticiones simultáneas solo una obtiene el lote', async () => {
    const { client } = fakeClient({
      query: queryHandler([lexicoItem(0)]),
      transactWrite: () => {
        throw transactionCanceled(['None', 'ConditionalCheckFailed']);
      },
      get: () => ({ Item: usuarioItem({ active_batch_id: 'lote-existente' }) }),
    });

    await expect(crearLote(usuarioItem(), 10, { ...deps, client })).rejects.toMatchObject({
      statusCode: 409,
      code: 'lote_activo_existente',
    });
  });

  it('crea un lote de 500 sin superar las 100 acciones por transacción', async () => {
    const lexico = Array.from({ length: 500 }, (_, i) => lexicoItem(i));
    const { client, send } = fakeClient({
      query: queryHandler(lexico),
      transactWrite: () => ({}),
      update: () => ({}),
    });

    const resultado = await crearLote(usuarioItem(), 500, { ...deps, client });
    expect(resultado.total).toBe(500);

    const transacciones = transactInputs(send);
    const inicial = transacciones[0];
    const bloques = transacciones.slice(1);

    expect(inicial.TransactItems).toHaveLength(2);
    expect(bloques).toHaveLength(Math.ceil(500 / 49));
    for (const bloque of bloques) {
      expect((bloque.TransactItems ?? []).length).toBeLessThanOrEqual(100);
    }
    const accionesBloques = bloques.reduce(
      (total, bloque) => total + (bloque.TransactItems ?? []).length,
      0,
    );
    expect(accionesBloques).toBe(2 * 500);

    const updates = (send.mock.calls as unknown[][])
      .map(([command]) => command)
      .filter((command): command is UpdateCommand => command instanceof UpdateCommand)
      .map((command) => command.input);
    expect(updates.some((u) => u.UpdateExpression?.includes('estado = :activo'))).toBe(true);
  });

  it('si falla la fase 2 deja el lote en fallido y conserva el bloqueo', async () => {
    const lexico = Array.from({ length: 100 }, (_, i) => lexicoItem(i));
    let llamadas = 0;
    const { client, send } = fakeClient({
      query: queryHandler(lexico),
      transactWrite: () => {
        llamadas += 1;
        if (llamadas >= 2) {
          throw new Error('fallo simulado en bloque');
        }
        return {};
      },
      update: () => ({}),
    });

    await expect(crearLote(usuarioItem(), 100, { ...deps, client })).rejects.toMatchObject({
      statusCode: 500,
      code: 'transaccion_fallida',
    });

    const updates = (send.mock.calls as unknown[][])
      .map(([command]) => command)
      .filter((command): command is UpdateCommand => command instanceof UpdateCommand)
      .map((command) => command.input);
    expect(updates.some((u) => u.UpdateExpression?.includes('estado = :fallido'))).toBe(true);

    // No se limpia active_batch_id: lo hace batch-cleanup tras compensar (T3.2).
    const gets = (send.mock.calls as unknown[][])
      .map(([command]) => command)
      .filter((command): command is GetCommand => command instanceof GetCommand);
    expect(gets).toHaveLength(0);
  });

  it('excluye elementos ya asignados y los que alcanzaron N_máx', async () => {
    const lexico = [
      lexicoItem(0),
      lexicoItem(1, { aprobadas_texto: 5 }),
      lexicoItem(2, { aprobadas_audio: 4, reservas_activas: 1 }),
      lexicoItem(3, { reservas_activas: 2 }),
    ];
    const { client } = fakeClient({
      query: queryHandler(lexico, [asignacion('p-000')]),
      transactWrite: () => ({}),
    });

    const resultado = await crearLote(usuarioItem(), 10, { ...deps, client });
    expect(resultado.total).toBe(1);
    expect(resultado.partial).toBe(true);
  });
});

describe('T3.1 obtenerLoteActual', () => {
  it('devuelve la tarjeta actual y marca partial', async () => {
    const lote: LoteItem = {
      lote_id: 'lote-1',
      user_id: 'u-1',
      palabra_ids: ['p-000', 'p-001'],
      requested_size: 20,
      palabras_adquiridas: 2,
      indice_actual: 1,
      estado: 'activo',
      ultima_actividad: '2026-12-01T10:00:00.000Z',
      creado_en: '2026-12-01T09:00:00.000Z',
    };
    const { client } = fakeClient({
      get: (input) => {
        if (input.TableName === 'Lotes') return { Item: lote };
        if (input.TableName === 'Lexico') return { Item: lexicoItem(1) };
        return {};
      },
    });

    const resultado = await obtenerLoteActual(
      usuarioItem({ active_batch_id: 'lote-1' }),
      { client },
    );

    expect(resultado).toMatchObject({
      lote_id: 'lote-1',
      indice_actual: 1,
      total: 2,
      partial: true,
      tarjeta_actual: { palabra_id: 'p-001' },
    });
  });

  it('devuelve 404 si no hay lote activo', async () => {
    const { client } = fakeClient({});
    await expect(obtenerLoteActual(usuarioItem(), { client })).rejects.toMatchObject({
      statusCode: 404,
      code: 'sin_lote_activo',
    });
  });
});

describe('T3.1 handler', () => {
  function evento(opciones: {
    method?: string;
    path?: string;
    body?: unknown;
    groups?: string;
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
      rawPath: opciones.path ?? '/batches',
      headers: {},
      body: opciones.body === undefined ? undefined : JSON.stringify(opciones.body),
    };
  }

  function queryUsuariosYLexico(lexico: LexicoItem[]) {
    return (input: QueryCommandInput): { Items: unknown[] } => {
      if (input.IndexName === 'cognito_sub-index') {
        return { Items: [usuarioItem()] };
      }
      if (input.IndexName === 'estado-creado_en-index') {
        const estado = input.ExpressionAttributeValues?.[':estado'];
        return { Items: lexico.filter((item) => item.estado === estado) };
      }
      return { Items: [] };
    };
  }

  it('POST /batches responde 201 con el contrato directo', async () => {
    const { client } = fakeClient({
      query: queryUsuariosYLexico([lexicoItem(0)]),
      transactWrite: () => ({}),
    });
    const handler = createBatchesHandler({ ...deps, client });

    const response = await handler(evento({ body: { tamano: 10 } }));

    expect(response.statusCode).toBe(201);
    expect(JSON.parse(response.body)).toEqual({
      lote_id: 'lote-1',
      total: 1,
      requested_size: 10,
      partial: true,
      indice_actual: 0,
    });
  });

  it('rechaza un tamaño no permitido con 400', async () => {
    const { client } = fakeClient({ query: queryUsuariosYLexico([]) });
    const handler = createBatchesHandler({ ...deps, client });

    const response = await handler(evento({ body: { tamano: 15 } }));

    expect(response.statusCode).toBe(400);
    expect(JSON.parse(response.body).code).toBe('validacion');
  });

  it('rechaza a un usuario que no es Collaborator', async () => {
    const { client } = fakeClient({});
    const handler = createBatchesHandler({ ...deps, client });

    const response = await handler(evento({ body: { tamano: 10 }, groups: '[Admins]' }));

    expect(response.statusCode).toBe(403);
    expect(JSON.parse(response.body).code).toBe('prohibido');
  });
});
