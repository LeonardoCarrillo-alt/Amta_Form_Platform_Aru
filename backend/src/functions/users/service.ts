/**
 * Lambda `users`: administración de colaboradores (design.md §4.8).
 */

import { ScanCommand } from '@aws-sdk/lib-dynamodb';
import { NotFoundError, ValidationError } from '../../lib/errors';
import { ddb, getItem, query, table, updateItem, type DocumentClient } from '../../lib/dynamo';
import type { EstadoCuenta, EstadoVerificacion, UsuarioItem } from '../../lib/types';

export interface UsersDeps {
  client?: DocumentClient;
}

export interface UsuarioPublico {
  user_id: string;
  grupo: string;
  variante_dialectal: string | null;
  estado_verificacion: string;
  estado_cuenta: string;
  total_aportes: number;
  total_aprobados: number;
}

export interface ListarUsuariosParams {
  estado_verificacion?: EstadoVerificacion;
  estado_cuenta?: EstadoCuenta;
  limit?: number;
  next_token?: string;
}

function sanitizar(usuario: UsuarioItem): UsuarioPublico {
  return {
    user_id: usuario.user_id,
    grupo: usuario.grupo,
    variante_dialectal: usuario.variante_dialectal ?? null,
    estado_verificacion: usuario.estado_verificacion,
    estado_cuenta: usuario.estado_cuenta,
    total_aportes: usuario.total_aportes,
    total_aprobados: usuario.total_aprobados,
  };
}

function decodeToken(token: string | undefined): Record<string, unknown> | undefined {
  if (!token) return undefined;
  try {
    return JSON.parse(Buffer.from(token, 'base64').toString('utf8')) as Record<string, unknown>;
  } catch {
    throw new ValidationError('next_token inválido.', { next_token: 'Token inválido.' });
  }
}

function encodeToken(key: Record<string, unknown> | undefined): string | undefined {
  return key ? Buffer.from(JSON.stringify(key), 'utf8').toString('base64') : undefined;
}

export async function listarUsuarios(
  params: ListarUsuariosParams,
  deps: UsersDeps = {},
): Promise<{ items: UsuarioPublico[]; next_token?: string }> {
  const client = deps.client ?? ddb;
  const limit = Math.min(Math.max(params.limit ?? 50, 1), 100);
  const exclusive = decodeToken(params.next_token);

  if (params.estado_verificacion) {
    const result = await query<UsuarioItem>(
      {
        TableName: table('usuarios'),
        IndexName: 'estado_verificacion-index',
        KeyConditionExpression: 'estado_verificacion = :estado',
        ...(params.estado_cuenta
          ? {
              FilterExpression: 'estado_cuenta = :cuenta',
              ExpressionAttributeValues: {
                ':estado': params.estado_verificacion,
                ':cuenta': params.estado_cuenta,
              },
            }
          : { ExpressionAttributeValues: { ':estado': params.estado_verificacion } }),
        Limit: limit,
        ...(exclusive ? { ExclusiveStartKey: exclusive } : {}),
      },
      client,
    );
    return {
      items: result.items.map(sanitizar),
      next_token: encodeToken(result.lastEvaluatedKey),
    };
  }

  const result = await client.send(
    new ScanCommand({
      TableName: table('usuarios'),
      Limit: limit,
      ...(params.estado_cuenta
        ? {
            FilterExpression: 'estado_cuenta = :cuenta',
            ExpressionAttributeValues: { ':cuenta': params.estado_cuenta },
          }
        : {}),
      ...(exclusive ? { ExclusiveStartKey: exclusive } : {}),
    }),
  );
  return {
    items: ((result.Items ?? []) as UsuarioItem[]).map(sanitizar),
    next_token: encodeToken(result.LastEvaluatedKey as Record<string, unknown> | undefined),
  };
}

export interface ActualizarUsuarioInput {
  estado_verificacion?: EstadoVerificacion;
  estado_cuenta?: EstadoCuenta;
}

export async function actualizarUsuario(
  userId: string,
  input: ActualizarUsuarioInput,
  deps: UsersDeps = {},
): Promise<UsuarioPublico> {
  if (input.estado_verificacion === undefined && input.estado_cuenta === undefined) {
    throw new ValidationError('Debes indicar estado_verificacion o estado_cuenta.');
  }

  const actual = await getItem<UsuarioItem>(
    { TableName: table('usuarios'), Key: { user_id: userId } },
    deps.client,
  );
  if (!actual) throw new NotFoundError('Usuario no encontrado.', 'usuario_no_encontrado');

  if (input.estado_verificacion !== undefined) {
    if (input.estado_verificacion === 'nuevo') {
      await updateItem(
        {
          TableName: table('usuarios'),
          Key: { user_id: userId },
          UpdateExpression:
            'SET estado_verificacion = :estado, primeras_revisiones_completadas = :cero, primeras_aprobadas = :cero, orden_verificacion_ciclo = if_not_exists(orden_verificacion_ciclo, :cero) + :uno',
          ExpressionAttributeValues: {
            ':estado': 'nuevo',
            ':cero': 0,
            ':uno': 1,
          },
        },
        deps.client,
      );
    } else {
      await updateItem(
        {
          TableName: table('usuarios'),
          Key: { user_id: userId },
          UpdateExpression: 'SET estado_verificacion = :estado',
          ExpressionAttributeValues: { ':estado': input.estado_verificacion },
        },
        deps.client,
      );
    }
  }

  if (input.estado_cuenta !== undefined) {
    await updateItem(
      {
        TableName: table('usuarios'),
        Key: { user_id: userId },
        UpdateExpression: 'SET estado_cuenta = :estado',
        ExpressionAttributeValues: { ':estado': input.estado_cuenta },
      },
      deps.client,
    );
  }

  const actualizado = await getItem<UsuarioItem>(
    { TableName: table('usuarios'), Key: { user_id: userId } },
    deps.client,
  );
  if (!actualizado) throw new NotFoundError('Usuario no encontrado.', 'usuario_no_encontrado');
  return sanitizar(actualizado);
}
