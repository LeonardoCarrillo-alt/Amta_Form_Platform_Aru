/**
 * Acceso a Usuarios. El user_id sale del token (cognito_sub), nunca del body.
 */

import { ddb, getItem, query, table, type DocumentClient } from './dynamo';
import type { UsuarioItem } from './types';

export async function getUsuarioById(
  userId: string,
  client: DocumentClient = ddb,
): Promise<UsuarioItem | undefined> {
  return getItem<UsuarioItem>(
    {
      TableName: table('usuarios'),
      Key: { user_id: userId },
      ConsistentRead: true,
    },
    client,
  );
}

/** Busca un usuario por el `sub` de Cognito (GSI `cognito_sub-index`). */
export async function getUsuarioByCognitoSub(
  cognitoSub: string,
  client: DocumentClient = ddb,
): Promise<UsuarioItem | undefined> {
  const result = await query<UsuarioItem>(
    {
      TableName: table('usuarios'),
      IndexName: 'cognito_sub-index',
      KeyConditionExpression: 'cognito_sub = :sub',
      ExpressionAttributeValues: { ':sub': cognitoSub },
      Limit: 1,
    },
    client,
  );
  return result.items[0];
}
