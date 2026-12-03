import { describe, expect, it, jest } from '@jest/globals';
import { GetCommand, PutCommand } from '@aws-sdk/lib-dynamodb';
import {
  acquireIdempotency,
  hashRequestBody,
  stableStringify,
} from '../idempotency';
import type { DocumentClient } from '../dynamo';
import type { IdempotencyItem } from '../types';

const TABLE = 'IdempotencyTest';
const KEY = '3f1b2c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d';
const RESP_ID = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';
const BODY = { palabra_id: 'p1', traduccion_aymara: 'uma' };

function conditionalError(): Error {
  return Object.assign(new Error('The conditional request failed'), {
    name: 'ConditionalCheckFailedException',
  });
}

function fakeClient(handler: (command: unknown) => unknown): DocumentClient {
  const send = jest.fn(async (command: unknown) => handler(command));
  return { send } as unknown as DocumentClient;
}

describe('stableStringify / hashRequestBody', () => {
  it('produce el mismo hash sin importar el orden de claves', () => {
    expect(hashRequestBody({ b: 2, a: 1 })).toBe(hashRequestBody({ a: 1, b: 2 }));
  });

  it('ordena claves anidadas de forma determinista', () => {
    expect(stableStringify({ z: { b: 2, a: 1 }, a: 1 })).toBe('{"a":1,"z":{"a":1,"b":2}}');
  });

  it('cambia el hash si cambia el contenido', () => {
    expect(hashRequestBody({ a: 1 })).not.toBe(hashRequestBody({ a: 2 }));
  });
});

describe('acquireIdempotency', () => {
  it('adquiere la clave la primera vez y escribe TTL numérico', async () => {
    let putInput: Record<string, unknown> | undefined;
    const client = fakeClient((command) => {
      if (command instanceof PutCommand) {
        putInput = command.input as Record<string, unknown>;
        return {};
      }
      throw new Error('no debió llamar Get');
    });

    const now = new Date('2026-12-01T10:00:00.000Z');
    const outcome = await acquireIdempotency({
      key: KEY,
      respuestaId: RESP_ID,
      requestBody: BODY,
      tableName: TABLE,
      client,
      now,
    });

    expect(outcome.status).toBe('acquired');
    expect(putInput?.TableName).toBe(TABLE);
    expect(putInput?.ConditionExpression).toBe('attribute_not_exists(idempotency_key)');

    const item = putInput?.Item as IdempotencyItem;
    expect(item.request_hash).toBe(hashRequestBody(BODY));
    expect(typeof item.expires_at).toBe('number');
    expect(item.expires_at).toBe(Math.floor(now.getTime() / 1000) + 24 * 60 * 60);
  });

  it('hace replay cuando la clave existe con el mismo body', async () => {
    const stored: IdempotencyItem = {
      idempotency_key: KEY,
      respuesta_id: RESP_ID,
      request_hash: hashRequestBody(BODY),
      expires_at: 1,
    };

    const client = fakeClient((command) => {
      if (command instanceof PutCommand) {
        throw conditionalError();
      }
      if (command instanceof GetCommand) {
        return { Item: stored };
      }
      throw new Error('comando no esperado');
    });

    const outcome = await acquireIdempotency({
      key: KEY,
      respuestaId: 'otro-id',
      requestBody: BODY,
      tableName: TABLE,
      client,
    });

    expect(outcome).toEqual({ status: 'replay', respuestaId: RESP_ID });
  });

  it('devuelve conflicto cuando la clave existe con otro body', async () => {
    const stored: IdempotencyItem = {
      idempotency_key: KEY,
      respuesta_id: RESP_ID,
      request_hash: hashRequestBody({ otro: 'contenido' }),
      expires_at: 1,
    };

    const client = fakeClient((command) => {
      if (command instanceof PutCommand) {
        throw conditionalError();
      }
      if (command instanceof GetCommand) {
        return { Item: stored };
      }
      throw new Error('comando no esperado');
    });

    const outcome = await acquireIdempotency({
      key: KEY,
      respuestaId: RESP_ID,
      requestBody: BODY,
      tableName: TABLE,
      client,
    });

    expect(outcome.status).toBe('conflict');
    expect(outcome.respuestaId).toBe(RESP_ID);
  });

  it('propaga errores que no son de condición', async () => {
    const client = fakeClient(() => {
      throw new Error('ThrottlingException');
    });

    await expect(
      acquireIdempotency({
        key: KEY,
        respuestaId: RESP_ID,
        requestBody: BODY,
        tableName: TABLE,
        client,
      }),
    ).rejects.toThrow('ThrottlingException');
  });
});
