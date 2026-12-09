/**
 * Lambda `me`: GET /me, POST /consent y PUT /me/profile (design.md §4.1).
 */

import { CognitoIdentityProviderClient, AdminAddUserToGroupCommand } from '@aws-sdk/client-cognito-identity-provider';
import { ForbiddenError, ValidationError } from '../../lib/errors';
import { getItem, putItem, updateItem, table, type DocumentClient } from '../../lib/dynamo';
import { getUsuarioByCognitoSub } from '../../lib/usuarios';
import { isLocalMode } from '../../lib/local';
import type { AuthContext } from '../../lib/auth';
import { VARIANTES_DIALECTALES, type LoteItem, type UsuarioItem, type VarianteDialectal } from '../../lib/types';

export interface MeDeps {
  client?: DocumentClient;
  now?: () => Date;
  newId?: () => string;
  addToGroup?: (auth: AuthContext) => Promise<void>;
}

const cognito = new CognitoIdentityProviderClient({});

async function addUserToCollaborators(auth: AuthContext): Promise<void> {
  // En SAM Local no hay Cognito; el bypass local ya envía x-local-groups.
  if (isLocalMode()) return;
  const userPoolId = process.env.USER_POOL_ID;
  if (!userPoolId) {
    throw new Error('Falta la variable de entorno USER_POOL_ID.');
  }
  await cognito.send(
    new AdminAddUserToGroupCommand({
      UserPoolId: userPoolId,
      // En usuarios federados el `sub` no siempre es el username de Cognito.
      Username: auth.username ?? auth.cognitoSub,
      GroupName: 'Collaborators',
    }),
  );
}

export interface PerfilResponse {
  user_id: string;
  grupo: string;
  variante_dialectal: string | null;
  consentimiento_aceptado: boolean;
  estado_cuenta: string;
  lote_activo: {
    lote_id: string;
    total: number;
    partial: boolean;
    indice_actual: number;
  } | null;
}

function nuevoUsuario(cognitoSub: string, id: string, now: string): UsuarioItem {
  return {
    user_id: id,
    cognito_sub: cognitoSub,
    grupo: 'Collaborators',
    estado_verificacion: 'nuevo',
    estado_cuenta: 'activo',
    active_batch_id: null,
    primeras_revisiones_completadas: 0,
    primeras_aprobadas: 0,
    orden_verificacion_ciclo: 1,
    total_aportes: 0,
    total_aprobados: 0,
    muestreo_contador: 0,
  };
}

async function obtenerOCrearUsuario(
  auth: AuthContext,
  deps: MeDeps,
): Promise<{ usuario: UsuarioItem; creado: boolean }> {
  const client = deps.client;
  const existente = await getUsuarioByCognitoSub(auth.cognitoSub, client);
  if (existente) {
    return { usuario: existente, creado: false };
  }

  const id = deps.newId ? deps.newId() : crypto.randomUUID();
  const now = (deps.now ? deps.now() : new Date()).toISOString();
  const usuario = nuevoUsuario(auth.cognitoSub, id, now);
  // Primero el grupo en Cognito: si falla, no queda un usuario sin grupo.
  await (deps.addToGroup ?? addUserToCollaborators)(auth);
  await putItem({ TableName: table('usuarios'), Item: usuario, ConditionExpression: 'attribute_not_exists(user_id)' }, client);
  return { usuario, creado: true };
}

async function loteActivo(usuario: UsuarioItem, deps: MeDeps): Promise<PerfilResponse['lote_activo']> {
  if (!usuario.active_batch_id) return null;
  const lote = await getItem<LoteItem>(
    { TableName: table('lotes'), Key: { lote_id: usuario.active_batch_id } },
    deps.client,
  );
  if (!lote || lote.estado !== 'activo') return null;
  const total = lote.palabra_ids.length;
  return {
    lote_id: lote.lote_id,
    total,
    partial: total < (lote.requested_size ?? total),
    indice_actual: lote.indice_actual,
  };
}

export async function obtenerPerfil(auth: AuthContext, deps: MeDeps = {}): Promise<PerfilResponse> {
  const { usuario } = await obtenerOCrearUsuario(auth, deps);
  return {
    user_id: usuario.user_id,
    grupo: usuario.grupo,
    variante_dialectal: usuario.variante_dialectal ?? null,
    consentimiento_aceptado: Boolean(usuario.consentimiento_version),
    estado_cuenta: usuario.estado_cuenta,
    lote_activo: await loteActivo(usuario, deps),
  };
}

export async function aceptarConsentimiento(
  auth: AuthContext,
  version: string,
  deps: MeDeps = {},
): Promise<{ fecha: string; yaExistia: boolean }> {
  const usuario = await getUsuarioByCognitoSub(auth.cognitoSub, deps.client);
  if (!usuario) {
    throw new ForbiddenError('Tu cuenta aún no está registrada.', 'usuario_no_registrado');
  }
  if (usuario.consentimiento_version === version && usuario.consentimiento_fecha) {
    return { fecha: usuario.consentimiento_fecha, yaExistia: true };
  }
  const fecha = (deps.now ? deps.now() : new Date()).toISOString();
  await updateItem(
    {
      TableName: table('usuarios'),
      Key: { user_id: usuario.user_id },
      UpdateExpression: 'SET consentimiento_version = :version, consentimiento_fecha = :fecha',
      ExpressionAttributeValues: { ':version': version, ':fecha': fecha },
    },
    deps.client,
  );
  return { fecha, yaExistia: false };
}

export async function actualizarPerfil(
  auth: AuthContext,
  datos: { variante_dialectal?: VarianteDialectal; forma_aprendizaje?: string },
  deps: MeDeps = {},
): Promise<PerfilResponse> {
  const usuario = await getUsuarioByCognitoSub(auth.cognitoSub, deps.client);
  if (!usuario) {
    throw new ForbiddenError('Tu cuenta aún no está registrada.', 'usuario_no_registrado');
  }

  if (
    datos.variante_dialectal !== undefined &&
    !(VARIANTES_DIALECTALES as readonly string[]).includes(datos.variante_dialectal)
  ) {
    throw new ValidationError('Datos de entrada inválidos.', {
      variante_dialectal: `Debe ser una de: ${VARIANTES_DIALECTALES.join(', ')}.`,
    });
  }

  const sets: string[] = [];
  const values: Record<string, unknown> = {};
  if (datos.variante_dialectal !== undefined) {
    sets.push('variante_dialectal = :variante');
    values[':variante'] = datos.variante_dialectal;
  }
  if (datos.forma_aprendizaje !== undefined) {
    const forma = datos.forma_aprendizaje.trim();
    if (!forma) {
      throw new ValidationError('Datos de entrada inválidos.', {
        forma_aprendizaje: 'No puede estar vacío.',
      });
    }
    sets.push('forma_aprendizaje = :forma');
    values[':forma'] = forma;
  }
  if (sets.length > 0) {
    await updateItem(
      {
        TableName: table('usuarios'),
        Key: { user_id: usuario.user_id },
        UpdateExpression: `SET ${sets.join(', ')}`,
        ExpressionAttributeValues: values,
      },
      deps.client,
    );
  }
  return obtenerPerfil(auth, deps);
}
