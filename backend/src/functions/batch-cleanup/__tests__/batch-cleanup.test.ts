import { beforeAll, describe, expect, it, jest } from '@jest/globals';
import {
  QueryCommand,
  TransactWriteCommand,
  UpdateCommand,
} from '@aws-sdk/lib-dynamodb';
import type {
  QueryCommandInput,
  TransactWriteCommandInput,
} from '@aws-sdk/lib-dynamodb';
import { limpiarLotesVencidos } from '../service';
import { createBatchCleanupHandler } from '../handler';
import { transactionCanceled } from '../../__tests__/fakes';
import type { DocumentClient } from '../../../lib/dynamo';
import type { LoteItem } from '../../../lib/types';

beforeAll(() => {
  process.env.TABLE_LOTES = 'Lotes';
  process.env.TABLE_USUARIOS = 'Usuarios';
  process.env.TABLE_ASIGNACIONES = 'Asignaciones';
  process.env.TABLE_LEXICO = 'Lexico';
});

const NOW = new Date('2026-12-04T00:00:00.000Z');

function horasAtras(horas: number): string {
  return new Date(NOW.getTime() - horas * 60 * 60 * 1000).toISOString();
}

function loteItem(overrides: Partial<LoteItem> = {}): LoteItem {
  return {
    lote_id: 'lote-1',
    user_id: 'u-1',
    palabra_ids: ['p-1'],
    requested_size: 10,
    palabras_adquiridas: 1,
    indice_actual: 0,
    estado: 'activo',
    ultima_actividad: horasAtras(73),
    creado_en: '2026-11-01T00:00:00.000Z',
    ...overrides,
  };
}

interface FakeState {
  lotes: LoteItem[];
  asignaciones: Map<string, string>;
  reservas: Map<string, number>;
  usuarios: Map<string, string | null>;
}

interface FakeOptions {
  fallarTransacciones?: boolean;
}

function clave(userId: string, palabraId: string): string {
  return `${userId}|${palabraId}`;
}

function conditionalError(): Error {
  return Object.assign(new Error('condition failed'), {
    name: 'ConditionalCheckFailedException',
  });
}

function crearFake(inicial: FakeState, opciones: FakeOptions = {}) {
  const state = inicial;
  const queries: QueryCommandInput[] = [];
  const transacciones: TransactWriteCommandInput[] = [];

  const send = jest.fn(async (command: unknown): Promise<unknown> => {
    if (command instanceof QueryCommand) {
      const input = command.input;
      queries.push(input);
      const estado = input.ExpressionAttributeValues?.[':estado'] as string;
      const cutoff = input.ExpressionAttributeValues?.[':cutoff'] as string | undefined;
      const items = state.lotes.filter(
        (lote) => lote.estado === estado && (!cutoff || lote.ultima_actividad < cutoff),
      );
      return { Items: items };
    }

    if (command instanceof TransactWriteCommand) {
      transacciones.push(command.input);
      if (opciones.fallarTransacciones) {
        throw new Error('fallo simulado de DynamoDB');
      }

      const items = command.input.TransactItems ?? [];
      const razones: string[] = [];
      const pendientes: Array<() => void> = [];

      for (const item of items) {
        if (item.Update?.TableName === 'Asignaciones') {
          const key = item.Update.Key as { user_id: string; palabra_id: string };
          const actual = state.asignaciones.get(clave(key.user_id, key.palabra_id));
          if (actual !== 'asignada') {
            razones.push('ConditionalCheckFailed');
            continue;
          }
          const nuevo = item.Update.ExpressionAttributeValues?.[':liberada'] as string;
          pendientes.push(() => state.asignaciones.set(clave(key.user_id, key.palabra_id), nuevo));
          razones.push('None');
          continue;
        }

        if (item.Update?.TableName === 'Lexico') {
          const key = item.Update.Key as { palabra_id: string };
          const actual = state.reservas.get(key.palabra_id) ?? 0;
          if (actual < 1) {
            razones.push('ConditionalCheckFailed');
            continue;
          }
          pendientes.push(() => state.reservas.set(key.palabra_id, actual - 1));
          razones.push('None');
          continue;
        }

        throw new Error('Acción de transacción no esperada.');
      }

      if (razones.includes('ConditionalCheckFailed')) {
        throw transactionCanceled(razones);
      }
      for (const aplicar of pendientes) {
        aplicar();
      }
      return {};
    }

    if (command instanceof UpdateCommand) {
      const input = command.input;

      if (input.TableName === 'Usuarios') {
        const userId = input.Key?.user_id as string;
        const esperado = input.ExpressionAttributeValues?.[':lote'];
        if (state.usuarios.get(userId) !== esperado) {
          throw conditionalError();
        }
        state.usuarios.set(userId, input.ExpressionAttributeValues?.[':nulo'] as null);
        return {};
      }

      if (input.TableName === 'Lotes') {
        const loteId = input.Key?.lote_id as string;
        const lote = state.lotes.find((item) => item.lote_id === loteId);
        const esperado = input.ExpressionAttributeValues?.[':anterior'];
        if (!lote || lote.estado !== esperado) {
          throw conditionalError();
        }
        lote.estado = input.ExpressionAttributeValues?.[':nuevo'] as LoteItem['estado'];
        return {};
      }

      throw new Error('Update no esperado.');
    }

    throw new Error('Comando no esperado.');
  });

  return {
    client: { send } as unknown as DocumentClient,
    state,
    queries,
    transacciones,
  };
}

describe('T3.2 limpieza de lotes vencidos', () => {
  it('marca vencido un lote con 73 h y libera solo las asignaciones activas', async () => {
    const lote = loteItem({
      palabra_ids: ['p-1', 'p-2', 'p-3'],
      palabras_adquiridas: 3,
    });
    const fake = crearFake({
      lotes: [lote],
      asignaciones: new Map([
        [clave('u-1', 'p-1'), 'asignada'],
        [clave('u-1', 'p-2'), 'respondida'],
        [clave('u-1', 'p-3'), 'asignada'],
      ]),
      reservas: new Map([
        ['p-1', 1],
        ['p-2', 0],
        ['p-3', 1],
      ]),
      usuarios: new Map([['u-1', 'lote-1']]),
    });

    const resultado = await limpiarLotesVencidos({ client: fake.client, now: () => NOW });

    expect(resultado).toEqual({
      lotes_revisados: 1,
      vencidos: 1,
      fallidos_compensados: 0,
      reservas_liberadas: 2,
      errores: 0,
    });
    expect(fake.state.lotes[0].estado).toBe('vencido');
    expect(fake.state.usuarios.get('u-1')).toBeNull();
    expect(fake.state.asignaciones.get(clave('u-1', 'p-1'))).toBe('liberada');
    expect(fake.state.asignaciones.get(clave('u-1', 'p-2'))).toBe('respondida');
    expect(fake.state.asignaciones.get(clave('u-1', 'p-3'))).toBe('liberada');
    expect(fake.state.reservas.get('p-1')).toBe(0);
    expect(fake.state.reservas.get('p-2')).toBe(0);
    expect(fake.state.reservas.get('p-3')).toBe(0);
  });

  it('no toca un lote con menos de 72 h de inactividad', async () => {
    const lote = loteItem({ ultima_actividad: horasAtras(71) });
    const fake = crearFake({
      lotes: [lote],
      asignaciones: new Map([[clave('u-1', 'p-1'), 'asignada']]),
      reservas: new Map([['p-1', 1]]),
      usuarios: new Map([['u-1', 'lote-1']]),
    });

    const resultado = await limpiarLotesVencidos({ client: fake.client, now: () => NOW });

    expect(resultado.lotes_revisados).toBe(0);
    expect(resultado.vencidos).toBe(0);
    expect(fake.state.lotes[0].estado).toBe('activo');
    expect(fake.state.usuarios.get('u-1')).toBe('lote-1');
    expect(fake.state.reservas.get('p-1')).toBe(1);
  });

  it('es idempotente: una segunda ejecución no vuelve a decrementar', async () => {
    const lote = loteItem({ palabra_ids: ['p-1'], palabras_adquiridas: 1 });
    const fake = crearFake({
      lotes: [lote],
      asignaciones: new Map([[clave('u-1', 'p-1'), 'asignada']]),
      reservas: new Map([['p-1', 1]]),
      usuarios: new Map([['u-1', 'lote-1']]),
    });

    const primera = await limpiarLotesVencidos({ client: fake.client, now: () => NOW });
    const segunda = await limpiarLotesVencidos({ client: fake.client, now: () => NOW });

    expect(primera.reservas_liberadas).toBe(1);
    expect(segunda.lotes_revisados).toBe(0);
    expect(fake.state.reservas.get('p-1')).toBe(0);
    expect(fake.state.asignaciones.get(clave('u-1', 'p-1'))).toBe('liberada');
  });

  it('pasa un lote fallido a fallido_compensado', async () => {
    const lote = loteItem({
      estado: 'fallido',
      palabra_ids: ['p-1'],
      palabras_adquiridas: 1,
    });
    const fake = crearFake({
      lotes: [lote],
      asignaciones: new Map([[clave('u-1', 'p-1'), 'asignada']]),
      reservas: new Map([['p-1', 1]]),
      usuarios: new Map([['u-1', 'lote-1']]),
    });

    const resultado = await limpiarLotesVencidos({ client: fake.client, now: () => NOW });

    expect(resultado.fallidos_compensados).toBe(1);
    expect(fake.state.lotes[0].estado).toBe('fallido_compensado');
    expect(fake.state.usuarios.get('u-1')).toBeNull();
  });

  it('si la compensación falla no limpia active_batch_id', async () => {
    const lote = loteItem({ palabra_ids: ['p-1'], palabras_adquiridas: 1 });
    const fake = crearFake(
      {
        lotes: [lote],
        asignaciones: new Map([[clave('u-1', 'p-1'), 'asignada']]),
        reservas: new Map([['p-1', 1]]),
        usuarios: new Map([['u-1', 'lote-1']]),
      },
      { fallarTransacciones: true },
    );

    const resultado = await limpiarLotesVencidos({ client: fake.client, now: () => NOW });

    expect(resultado.errores).toBe(1);
    expect(resultado.vencidos).toBe(0);
    expect(fake.state.lotes[0].estado).toBe('activo');
    expect(fake.state.usuarios.get('u-1')).toBe('lote-1');
    expect(fake.state.reservas.get('p-1')).toBe(1);
  });

  it('hace tres consultas separadas por estado', async () => {
    const fake = crearFake({
      lotes: [],
      asignaciones: new Map(),
      reservas: new Map(),
      usuarios: new Map(),
    });

    await limpiarLotesVencidos({ client: fake.client, now: () => NOW });

    const estados = fake.queries.map(
      (query) => query.ExpressionAttributeValues?.[':estado'] as string,
    );
    expect(estados.sort()).toEqual(['activo', 'fallido', 'provisionando']);

    const conCutoff = fake.queries.filter(
      (query) => query.ExpressionAttributeValues?.[':cutoff'] !== undefined,
    );
    expect(conCutoff.map((query) => query.ExpressionAttributeValues?.[':estado']).sort()).toEqual([
      'activo',
      'provisionando',
    ]);
  });

  it('procesa los pares en sub-bloques de 24', async () => {
    const palabraIds = Array.from({ length: 30 }, (_, i) => `p-${i + 1}`);
    const lote = loteItem({ palabra_ids: palabraIds, palabras_adquiridas: 30 });
    const asignaciones = new Map(palabraIds.map((id) => [clave('u-1', id), 'asignada']));
    const reservas = new Map(palabraIds.map((id) => [id, 1]));
    const fake = crearFake({
      lotes: [lote],
      asignaciones,
      reservas,
      usuarios: new Map([['u-1', 'lote-1']]),
    });

    const resultado = await limpiarLotesVencidos({ client: fake.client, now: () => NOW });

    expect(resultado.reservas_liberadas).toBe(30);
    for (const transaccion of fake.transacciones) {
      expect((transaccion.TransactItems ?? []).length).toBeLessThanOrEqual(48);
    }
  });

  it('el handler responde 200 con el resumen', async () => {
    const fake = crearFake({
      lotes: [],
      asignaciones: new Map(),
      reservas: new Map(),
      usuarios: new Map(),
    });
    const handler = createBatchCleanupHandler({ client: fake.client, now: () => NOW });

    const response = await handler({ source: 'aws.events' });

    expect(response.statusCode).toBe(200);
    expect(JSON.parse(response.body)).toMatchObject({ lotes_revisados: 0 });
  });
});
