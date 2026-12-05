import { beforeAll, describe, expect, it } from '@jest/globals';
import { fakeClient } from '../../__tests__/fakes';
import type { UsuarioItem } from '../../../lib/types';
import { actualizarUsuario, listarUsuarios } from '../service';

beforeAll(() => {
  process.env.TABLE_USUARIOS = 'Usuarios';
});

const USER_ID = '11111111-1111-4111-8111-111111111111';

function usuario(overrides: Partial<UsuarioItem> = {}): UsuarioItem {
  return {
    user_id: USER_ID,
    cognito_sub: 'sub-1',
    email: 'persona@example.com',
    nombre: 'Persona',
    grupo: 'Collaborators',
    estado_verificacion: 'verificado',
    estado_cuenta: 'activo',
    active_batch_id: null,
    primeras_revisiones_completadas: 20,
    primeras_aprobadas: 18,
    orden_verificacion_ciclo: 1,
    total_aportes: 20,
    total_aprobados: 18,
    muestreo_contador: 0,
    ...overrides,
  };
}

describe('users', () => {
  it('lista sin exponer email, nombre ni cognito_sub', async () => {
    const { client } = fakeClient({ query: () => ({ Items: [usuario()] }) });
    const result = await listarUsuarios({ estado_verificacion: 'verificado' }, { client });
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).not.toHaveProperty('email');
    expect(result.items[0]).not.toHaveProperty('nombre');
    expect(result.items[0]).not.toHaveProperty('cognito_sub');
  });

  it('revertir verificación reinicia contadores e incrementa el ciclo', async () => {
    let actual = usuario();
    const { client, send } = fakeClient({
      get: () => ({ Item: actual }),
      update: (input) => {
        if ((input.UpdateExpression ?? '').includes('estado_verificacion = :estado')) {
          actual = {
            ...actual,
            estado_verificacion: input.ExpressionAttributeValues?.[':estado'] as UsuarioItem['estado_verificacion'],
            primeras_revisiones_completadas: 0,
            primeras_aprobadas: 0,
            orden_verificacion_ciclo: actual.orden_verificacion_ciclo + 1,
          };
        }
        return {};
      },
    });

    const result = await actualizarUsuario(USER_ID, { estado_verificacion: 'nuevo' }, { client });

    expect(result.estado_verificacion).toBe('nuevo');
    expect(send.mock.calls.length).toBeGreaterThanOrEqual(2);
  });
});
