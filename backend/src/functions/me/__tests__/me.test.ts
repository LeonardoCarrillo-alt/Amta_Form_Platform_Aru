import { beforeAll, describe, expect, it, jest } from '@jest/globals';
import { fakeClient } from '../../__tests__/fakes';
import type { UsuarioItem } from '../../../lib/types';
import { aceptarConsentimiento, obtenerPerfil } from '../service';

const USER_ID = '11111111-1111-4111-8111-111111111111';

beforeAll(() => {
  process.env.TABLE_USUARIOS = 'Usuarios';
  process.env.TABLE_LOTES = 'Lotes';
});

function usuario(overrides: Partial<UsuarioItem> = {}): UsuarioItem {
  return {
    user_id: USER_ID,
    cognito_sub: 'sub-1',
    grupo: 'Collaborators',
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

describe('me', () => {
  it('crea el usuario al primer login y no expone datos personales', async () => {
    const addToGroup = jest.fn(async () => undefined);
    const { client } = fakeClient({ query: () => ({ Items: [] }), put: () => ({}) });

    const perfil = await obtenerPerfil(
      { cognitoSub: 'sub-1', groups: [] },
      { client, newId: () => USER_ID, addToGroup },
    );

    expect(perfil.user_id).toBe(USER_ID);
    expect(perfil.grupo).toBe('Collaborators');
    expect(perfil.lote_activo).toBeNull();
    expect(perfil).not.toHaveProperty('email');
    expect(perfil).not.toHaveProperty('nombre');
    expect(perfil).not.toHaveProperty('cognito_sub');
    expect(addToGroup).toHaveBeenCalledWith('sub-1');
  });

  it('es idempotente al aceptar la misma versión de consentimiento', async () => {
    const { client, send } = fakeClient({ query: () => ({ Items: [usuario()] }) });

    const resultado = await aceptarConsentimiento(
      { cognitoSub: 'sub-1', groups: ['Collaborators'] },
      '1.0',
      { client },
    );

    expect(resultado).toEqual({ fecha: '2026-12-01T10:00:00.000Z', yaExistia: true });
    expect(send).toHaveBeenCalledTimes(1);
  });
});
