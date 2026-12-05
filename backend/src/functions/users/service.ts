/**
 * T2.5 — Lambda `users` (design.md §4.8).
 *
 * Listado de colaboradores sin datos personales y cambios independientes de
 * verificación y estado de cuenta. Revertir la verificación inicia un ciclo
 * nuevo (F10.6).
 */

import { NotFoundError, ValidationError } from '../../lib/errors';
import {
  ddb,
  isConditionalCheckFailed,
  query,
  scan,
  table,
  updateItem,
  type DocumentClient,
} from '../../lib/dynamo';
import { decodeNextToken, encodeNextToken } from '../../lib/pagination';
import type {
  EstadoCuenta,
  EstadoVerificacion,
  UsuarioItem,
} from '../../lib/types';

export interface UsersDeps {
  client?: DocumentClient;
}

export interface ListarUsuariosParams {
  estadoVerificacion?: EstadoVerificacion;
  estadoCuenta?: EstadoCuenta;
  limit: number;
  nextToken?: string;
}

export interface UsuarioPublico {
  user_id: string;
  grupo: string;
  variante_dialectal: string | null;
  estado_verificacion: EstadoVerificacion;
  estado_cuenta: EstadoCuenta;
  total_aportes: number;
  total_aprobados: number;
}

export interface ListarUsuariosResult {
  items: UsuarioPublico[];
  next_token: string | null;
}

export interface CambiosUsuario {
  estado_verificacion?: EstadoVerificacion;
  estado_cuenta?: EstadoCuenta;
}

export interface ActualizarUsuarioResult {
  user_id: string;
  estado_verificacion: EstadoVerificacion;
  estado_cuenta: EstadoCuenta;
}

function aPublico(usuario: UsuarioItem): UsuarioPublico {
  return {
    user_id: usuario.user_id,
    grupo: usuario.grupo,
    variante_dialectal: usuario.variante_dialectal ?? null,
    estado_verificacion: usuario.estado_verificacion,
    estado_cuenta: usuario.estado_cuenta,
    total_aportes: usuario.total_aportes ?? 0,
    total_aprobados: usuario.total_aprobados ?? 0,
  };
}

export async function listarUsuarios(
  params: ListarUsuariosParams,
  deps: UsersDeps = {},
): Promise<ListarUsuariosResult> {
  const client = deps.client ?? ddb;
  const exclusiveStartKey = decodeNextToken(params.nextToken);

  if (params.estadoVerificacion) {
    const filtros: string[] = [];
    const nombres: Record<string, string> = {};
    const valores: Record<string, unknown> = { ':estado': params.estadoVerificacion };

    if (params.estadoCuenta) {
      nombres['#cuenta'] = 'estado_cuenta';
      valores[':cuenta'] = params.estadoCuenta;
      filtros.push('#cuenta = :cuenta');
    }

    const resultado = await query<UsuarioItem>(
      {
        TableName: table('usuarios'),
        IndexName: 'estado_verificacion-index',
        KeyConditionExpression: 'estado_verificacion = :estado',
        ExpressionAttributeValues: valores,
        Limit: params.limit,
        ...(filtros.length > 0 ? { FilterExpression: filtros.join(' AND ') } : {}),
        ...(filtros.length > 0 ? { ExpressionAttributeNames: nombres } : {}),
        ...(exclusiveStartKey ? { ExclusiveStartKey: exclusiveStartKey } : {}),
      },
      client,
    );

    return {
      items: resultado.items.map(aPublico),
      next_token: encodeNextToken(resultado.lastEvaluatedKey),
    };
  }

  const filtros: string[] = [];
  const nombres: Record<string, string> = {};
  const valores: Record<string, unknown> = {};

  if (params.estadoCuenta) {
    nombres['#cuenta'] = 'estado_cuenta';
    valores[':cuenta'] = params.estadoCuenta;
    filtros.push('#cuenta = :cuenta');
  }

  const resultado = await scan<UsuarioItem>(
    {
      TableName: table('usuarios'),
      Limit: params.limit,
      ...(filtros.length > 0 ? { FilterExpression: filtros.join(' AND ') } : {}),
      ...(filtros.length > 0 ? { ExpressionAttributeNames: nombres } : {}),
      ...(filtros.length > 0 ? { ExpressionAttributeValues: valores } : {}),
      ...(exclusiveStartKey ? { ExclusiveStartKey: exclusiveStartKey } : {}),
    },
    client,
  );

  return {
    items: resultado.items.map(aPublico),
    next_token: encodeNextToken(resultado.lastEvaluatedKey),
  };
}

export async function actualizarUsuario(
  userId: string,
  cambios: CambiosUsuario,
  deps: UsersDeps = {},
): Promise<ActualizarUsuarioResult> {
  const asignaciones: string[] = [];
  const valores: Record<string, unknown> = {};

  if (cambios.estado_verificacion) {
    asignaciones.push('estado_verificacion = :estado_verificacion');
    valores[':estado_verificacion'] = cambios.estado_verificacion;
  }
  if (cambios.estado_cuenta) {
    asignaciones.push('estado_cuenta = :estado_cuenta');
    valores[':estado_cuenta'] = cambios.estado_cuenta;
  }

  if (cambios.estado_verificacion === 'nuevo') {
    asignaciones.push(
      'primeras_revisiones_completadas = :cero',
      'primeras_aprobadas = :cero',
      'orden_verificacion_ciclo = if_not_exists(orden_verificacion_ciclo, :uno) + :uno',
    );
    valores[':cero'] = 0;
    valores[':uno'] = 1;
  }

  if (asignaciones.length === 0) {
    throw new ValidationError('Datos de entrada inválidos.', {
      body: 'Indica al menos estado_verificacion o estado_cuenta.',
    });
  }

  try {
    const resultado = await updateItem(
      {
        TableName: table('usuarios'),
        Key: { user_id: userId },
        UpdateExpression: `SET ${asignaciones.join(', ')}`,
        ConditionExpression: 'attribute_exists(user_id)',
        ExpressionAttributeValues: valores,
        ReturnValues: 'ALL_NEW',
      },
      deps.client ?? ddb,
    );

    const attributes = (resultado.Attributes ?? {}) as Partial<UsuarioItem>;
    return {
      user_id: userId,
      estado_verificacion:
        attributes.estado_verificacion ?? (cambios.estado_verificacion as EstadoVerificacion),
      estado_cuenta:
        attributes.estado_cuenta ?? (cambios.estado_cuenta as EstadoCuenta),
    };
  } catch (error) {
    if (isConditionalCheckFailed(error)) {
      throw new NotFoundError('El colaborador no existe.', 'usuario_no_encontrado');
    }
    throw error;
  }
}
