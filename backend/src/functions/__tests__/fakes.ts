/**
 * Fake de DocumentClient para tests: despacha por tipo de comando.
 */

import { jest } from '@jest/globals';
import {
  BatchWriteCommand,
  GetCommand,
  PutCommand,
  QueryCommand,
  ScanCommand,
  TransactWriteCommand,
  UpdateCommand,
} from '@aws-sdk/lib-dynamodb';
import type {
  BatchWriteCommandInput,
  GetCommandInput,
  PutCommandInput,
  QueryCommandInput,
  ScanCommandInput,
  TransactWriteCommandInput,
  UpdateCommandInput,
} from '@aws-sdk/lib-dynamodb';
import type { DocumentClient } from '../../lib/dynamo';

type MaybePromise<T> = T | Promise<T>;

export interface FakeHandlers {
  get?: (input: GetCommandInput) => MaybePromise<unknown>;
  put?: (input: PutCommandInput) => MaybePromise<unknown>;
  query?: (input: QueryCommandInput) => MaybePromise<unknown>;
  scan?: (input: ScanCommandInput) => MaybePromise<unknown>;
  update?: (input: UpdateCommandInput) => MaybePromise<unknown>;
  batchWrite?: (input: BatchWriteCommandInput) => MaybePromise<unknown>;
  transactWrite?: (input: TransactWriteCommandInput) => MaybePromise<unknown>;
}

export interface FakeClient {
  client: DocumentClient;
  send: jest.Mock;
}

export function fakeClient(handlers: FakeHandlers): FakeClient {
  const send = jest.fn(async (command: unknown): Promise<unknown> => {
    if (command instanceof GetCommand) {
      return handlers.get ? handlers.get(command.input) : {};
    }
    if (command instanceof PutCommand) {
      return handlers.put ? handlers.put(command.input) : {};
    }
    if (command instanceof QueryCommand) {
      return handlers.query ? handlers.query(command.input) : { Items: [] };
    }
    if (command instanceof ScanCommand) {
      return handlers.scan ? handlers.scan(command.input) : { Items: [] };
    }
    if (command instanceof UpdateCommand) {
      return handlers.update ? handlers.update(command.input) : {};
    }
    if (command instanceof BatchWriteCommand) {
      return handlers.batchWrite ? handlers.batchWrite(command.input) : { UnprocessedItems: {} };
    }
    if (command instanceof TransactWriteCommand) {
      return handlers.transactWrite ? handlers.transactWrite(command.input) : {};
    }
    throw new Error(`Comando no esperado: ${(command as object)?.constructor?.name}`);
  });

  return {
    client: { send } as unknown as DocumentClient,
    send,
  };
}

/** Construye una `TransactionCanceledException` con los códigos indicados. */
export function transactionCanceled(codes: string[]): Error {
  return Object.assign(new Error('Transaction cancelled'), {
    name: 'TransactionCanceledException',
    CancellationReasons: codes.map((code) => ({ Code: code })),
  });
}

/** Todos los inputs de `TransactWriteCommand` enviados, en orden. */
export function transactInputs(send: FakeClient['send']): TransactWriteCommandInput[] {
  const calls = send.mock.calls as unknown[][];
  return calls
    .map(([command]) => command)
    .filter((command): command is TransactWriteCommand => command instanceof TransactWriteCommand)
    .map((command) => command.input);
}

/** Todos los inputs de `BatchWriteCommand` enviados, en orden. */
export function batchInputs(send: FakeClient['send']): BatchWriteCommandInput[] {
  const calls = send.mock.calls as unknown[][];
  return calls
    .map(([command]) => command)
    .filter((command): command is BatchWriteCommand => command instanceof BatchWriteCommand)
    .map((command) => command.input);
}
