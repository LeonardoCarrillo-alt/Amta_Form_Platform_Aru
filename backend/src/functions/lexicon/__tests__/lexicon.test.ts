import { beforeAll, describe, expect, it } from '@jest/globals';
import ExcelJS from 'exceljs';
import { PutCommand, QueryCommand, ScanCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import type {
  BatchWriteCommandInput,
  PutCommandInput,
  QueryCommandInput,
  ScanCommandInput,
  UpdateCommandInput,
} from '@aws-sdk/lib-dynamodb';
import { createLexiconHandler } from '../handler';
import { importarLexico } from '../service';
import { batchInputs, fakeClient, type FakeClient } from '../../__tests__/fakes';
import type { LexicoItem } from '../../../lib/types';

beforeAll(() => {
  process.env.TABLE_LEXICO = 'Lexico';
});

const PALABRA_ID = '2a3b4c5d-6e7f-4a8b-9c0d-1e2f3a4b5c6d';
const BOUNDARY = '----aru-lexicon-test';

function lexicoItem(overrides: Partial<LexicoItem> = {}): LexicoItem {
  return {
    palabra_id: PALABRA_ID,
    texto_es: 'luna',
    tipo: 'palabra',
    categoria: 'naturaleza',
    estado: 'pendiente',
    aprobadas_texto: 0,
    aprobadas_audio: 0,
    reservas_activas: 0,
    creado_en: '2026-12-01T10:00:00.000Z',
    ...overrides,
  };
}

function evento(opciones: {
  method?: string;
  path?: string;
  body?: unknown;
  rawBody?: string;
  query?: Record<string, string>;
  headers?: Record<string, string>;
  groups?: string;
}): unknown {
  return {
    requestContext: {
      http: { method: opciones.method ?? 'GET', path: opciones.path ?? '/admin/lexicon' },
      authorizer: {
        jwt: {
          claims: { sub: 'sub-admin', 'cognito:groups': opciones.groups ?? '[Admins]' },
        },
      },
    },
    rawPath: opciones.path ?? '/admin/lexicon',
    queryStringParameters: opciones.query,
    headers: opciones.headers ?? {},
    body:
      opciones.rawBody !== undefined
        ? opciones.rawBody
        : opciones.body !== undefined
          ? JSON.stringify(opciones.body)
          : undefined,
  };
}

function multipartCsv(csv: string): { rawBody: string; headers: Record<string, string> } {
  return {
    rawBody: [
      `--${BOUNDARY}`,
      'Content-Disposition: form-data; name="file"; filename="lexico.csv"',
      'Content-Type: text/csv',
      '',
      csv,
      `--${BOUNDARY}--`,
      '',
    ].join('\r\n'),
    headers: { 'content-type': `multipart/form-data; boundary=${BOUNDARY}` },
  };
}

function ultimoInput<T>(
  send: FakeClient['send'],
  tipo: 'put' | 'query' | 'scan' | 'update',
): T {
  const calls = send.mock.calls as unknown[][];
  for (let i = calls.length - 1; i >= 0; i--) {
    const comando = calls[i][0];
    if (tipo === 'put' && comando instanceof PutCommand) return (comando as PutCommand).input as T;
    if (tipo === 'query' && comando instanceof QueryCommand) return (comando as QueryCommand).input as T;
    if (tipo === 'scan' && comando instanceof ScanCommand) return (comando as ScanCommand).input as T;
    if (tipo === 'update' && comando instanceof UpdateCommand) return (comando as UpdateCommand).input as T;
  }
  throw new Error(`No se envió un comando ${tipo}.`);
}

function idsSecuenciales(): () => string {
  let n = 0;
  return () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
}

describe('T2.4 GET /admin/lexicon', () => {
  it('consulta el GSI por estado y devuelve next_token', async () => {
    const fake = fakeClient({
      query: () => ({
        Items: [lexicoItem()],
        LastEvaluatedKey: { palabra_id: PALABRA_ID, estado: 'pendiente' },
      }),
    });
    const handler = createLexiconHandler({ client: fake.client });

    const respuesta = await handler(
      evento({ query: { estado: 'pendiente', limit: '2', tipo: 'palabra' } }),
    );

    expect(respuesta.statusCode).toBe(200);
    const body = JSON.parse(respuesta.body) as {
      items: Array<Record<string, unknown>>;
      next_token: string;
    };
    expect(body.items).toHaveLength(1);
    expect(body.items[0]).toMatchObject({
      palabra_id: PALABRA_ID,
      texto_es: 'luna',
      estado: 'pendiente',
      aprobadas_texto: 0,
      aprobadas_audio: 0,
    });
    expect(typeof body.next_token).toBe('string');

    const input = ultimoInput<QueryCommandInput>(fake.send, 'query');
    expect(input.IndexName).toBe('estado-creado_en-index');
    expect(input.KeyConditionExpression).toBe('estado = :estado');
    expect(input.Limit).toBe(2);
    expect(input.FilterExpression).toBe('#tipo = :tipo');
  });

  it('usa Scan y filtra por tipo y categoría cuando no hay estado', async () => {
    const fake = fakeClient({ scan: () => ({ Items: [lexicoItem({ tipo: 'frase' })] }) });
    const handler = createLexiconHandler({ client: fake.client });

    const respuesta = await handler(
      evento({ query: { tipo: 'frase', categoria: 'saludos' } }),
    );

    expect(respuesta.statusCode).toBe(200);
    const input = ultimoInput<ScanCommandInput>(fake.send, 'scan');
    expect(input.FilterExpression).toBe('#tipo = :tipo AND #categoria = :categoria');
    expect(input.ExpressionAttributeValues).toEqual({ ':tipo': 'frase', ':categoria': 'saludos' });
  });

  it('rechaza un next_token inválido con 400', async () => {
    const fake = fakeClient({});
    const handler = createLexiconHandler({ client: fake.client });

    const respuesta = await handler(evento({ query: { next_token: 'no-es-base64-json' } }));

    expect(respuesta.statusCode).toBe(400);
    expect(JSON.parse(respuesta.body)).toMatchObject({ code: 'validacion' });
  });

  it('devuelve 403 a un Reviewer', async () => {
    const fake = fakeClient({});
    const handler = createLexiconHandler({ client: fake.client });

    const respuesta = await handler(evento({ groups: '[Reviewers]' }));

    expect(respuesta.statusCode).toBe(403);
    expect(JSON.parse(respuesta.body)).toMatchObject({ code: 'prohibido' });
  });
});

describe('T2.4 POST /admin/lexicon', () => {
  it('crea una palabra pendiente con contadores en cero', async () => {
    const fake = fakeClient({ put: () => ({}) });
    const handler = createLexiconHandler({
      client: fake.client,
      newId: () => PALABRA_ID,
      now: () => new Date('2026-12-05T12:00:00.000Z'),
    });

    const respuesta = await handler(
      evento({
        method: 'POST',
        body: { texto_es: '  luna  ', tipo: 'palabra', categoria: '  naturaleza ' },
      }),
    );

    expect(respuesta.statusCode).toBe(201);
    expect(JSON.parse(respuesta.body)).toEqual({ palabra_id: PALABRA_ID });

    const input = ultimoInput<PutCommandInput>(fake.send, 'put');
    expect(input.Item).toMatchObject({
      palabra_id: PALABRA_ID,
      texto_es: 'luna',
      categoria: 'naturaleza',
      tipo: 'palabra',
      estado: 'pendiente',
      aprobadas_texto: 0,
      aprobadas_audio: 0,
      reservas_activas: 0,
      creado_en: '2026-12-05T12:00:00.000Z',
    });
  });

  it('rechaza texto vacío con 400 y campo texto_es', async () => {
    const fake = fakeClient({});
    const handler = createLexiconHandler({ client: fake.client });

    const respuesta = await handler(
      evento({ method: 'POST', body: { texto_es: '   ', tipo: 'palabra', categoria: 'x' } }),
    );

    expect(respuesta.statusCode).toBe(400);
    expect(JSON.parse(respuesta.body)).toMatchObject({
      code: 'validacion',
      campos: { texto_es: 'El texto en español es obligatorio.' },
    });
  });
});

describe('T2.4 PUT /admin/lexicon/{palabra_id}', () => {
  it('marca una palabra como rechazada', async () => {
    const fake = fakeClient({ update: () => ({}) });
    const handler = createLexiconHandler({ client: fake.client });

    const respuesta = await handler(
      evento({
        method: 'PUT',
        path: `/admin/lexicon/${PALABRA_ID}`,
        body: { estado: 'rechazada' },
      }),
    );

    expect(respuesta.statusCode).toBe(200);
    expect(JSON.parse(respuesta.body)).toEqual({
      palabra_id: PALABRA_ID,
      estado: 'rechazada',
    });

    const input = ultimoInput<UpdateCommandInput>(fake.send, 'update');
    expect(input.UpdateExpression).toBe('SET estado = :estado');
    expect(input.ConditionExpression).toBe('attribute_exists(palabra_id)');
    expect(input.ExpressionAttributeValues).toEqual({ ':estado': 'rechazada' });
  });

  it('devuelve 404 si la palabra no existe', async () => {
    const fake = fakeClient({
      update: () => {
        throw Object.assign(new Error('condición'), {
          name: 'ConditionalCheckFailedException',
        });
      },
    });
    const handler = createLexiconHandler({ client: fake.client });

    const respuesta = await handler(
      evento({
        method: 'PUT',
        path: `/admin/lexicon/${PALABRA_ID}`,
        body: { estado: 'rechazada' },
      }),
    );

    expect(respuesta.statusCode).toBe(404);
    expect(JSON.parse(respuesta.body)).toMatchObject({ code: 'palabra_no_encontrada' });
  });

  it('rechaza un estado no permitido con 400', async () => {
    const fake = fakeClient({});
    const handler = createLexiconHandler({ client: fake.client });

    const respuesta = await handler(
      evento({
        method: 'PUT',
        path: `/admin/lexicon/${PALABRA_ID}`,
        body: { estado: 'completada' },
      }),
    );

    expect(respuesta.statusCode).toBe(400);
  });
});

describe('T2.4 POST /admin/lexicon/import', () => {
  it('importa 3 filas válidas y reporta 2 rechazos con fila y campo', async () => {
    const fake = fakeClient({ batchWrite: () => ({ UnprocessedItems: {} }) });
    const handler = createLexiconHandler({
      client: fake.client,
      newId: idsSecuenciales(),
      now: () => new Date('2026-12-05T12:00:00.000Z'),
    });

    const csv = [
      'texto_es,tipo,categoria',
      'luna,palabra,naturaleza',
      'sol,palabra,naturaleza',
      'buenos días,frase,saludos',
      'malo,invalido,otra',
      ',palabra,naturaleza',
    ].join('\n');

    const { rawBody, headers } = multipartCsv(csv);
    const respuesta = await handler(
      evento({ method: 'POST', path: '/admin/lexicon/import', rawBody, headers }),
    );

    expect(respuesta.statusCode).toBe(200);
    const body = JSON.parse(respuesta.body) as {
      importadas: number;
      rechazadas: number;
      errores: Array<{ fila: number; campo: string; motivo: string }>;
    };
    expect(body.importadas).toBe(3);
    expect(body.rechazadas).toBe(2);
    expect(body.errores).toEqual([
      { fila: 5, campo: 'tipo', motivo: 'Debe ser "palabra" o "frase".' },
      { fila: 6, campo: 'texto_es', motivo: 'El texto en español es obligatorio.' },
    ]);

    const lotes = batchInputs(fake.send);
    expect(lotes).toHaveLength(1);
    expect(lotes[0].RequestItems?.Lexico).toHaveLength(3);
  });

  it('escribe en bloques de 25 y reintenta UnprocessedItems', async () => {
    let llamadas = 0;
    const fake = fakeClient({
      batchWrite: (input) => {
        llamadas++;
        if (llamadas === 1) {
          const primero = input.RequestItems?.Lexico?.[0]?.PutRequest?.Item;
          return { UnprocessedItems: { Lexico: [{ PutRequest: { Item: primero } }] } };
        }
        return { UnprocessedItems: {} };
      },
    });

    const csv = ['texto_es,tipo,categoria'];
    for (let i = 1; i <= 30; i++) {
      csv.push(`frase ${i},frase,categoria ${i}`);
    }

    const resultado = await importarLexico(
      { buffer: Buffer.from(csv.join('\n'), 'utf8'), filename: 'lote.csv', mimeType: 'text/csv' },
      { client: fake.client, newId: idsSecuenciales() },
    );

    expect(resultado.importadas).toBe(30);
    expect(resultado.rechazadas).toBe(0);
    const lotes = batchInputs(fake.send);
    expect(lotes).toHaveLength(3); // 25 + 5, más el reintento del primer bloque
    expect(lotes[0].RequestItems?.Lexico).toHaveLength(25);
    expect(lotes[2].RequestItems?.Lexico).toHaveLength(5);
  });

  it('reporta la fila si BatchWriteItem deja elementos sin procesar tras 3 reintentos', async () => {
    let llamadas = 0;
    const fake = fakeClient({
      batchWrite: (input: BatchWriteCommandInput) => {
        llamadas++;
        const item = input.RequestItems?.Lexico?.[0]?.PutRequest?.Item;
        return { UnprocessedItems: { Lexico: [{ PutRequest: { Item: item } }] } };
      },
    });

    const resultado = await importarLexico(
      {
        buffer: Buffer.from('texto_es,tipo,categoria\nluna,palabra,naturaleza', 'utf8'),
        filename: 'lote.csv',
        mimeType: 'text/csv',
      },
      { client: fake.client, newId: () => PALABRA_ID },
    );

    expect(llamadas).toBe(4); // intento inicial + 3 reintentos
    expect(resultado).toMatchObject({ importadas: 0, rechazadas: 1 });
    expect(resultado.errores[0]).toMatchObject({ fila: 2, campo: 'archivo' });
  });

  it('importa un archivo Excel .xlsx', async () => {
    const workbook = new ExcelJS.Workbook();
    const hoja = workbook.addWorksheet('Léxico');
    hoja.addRow(['categoria', 'texto_es', 'tipo']);
    hoja.addRow(['naturaleza', 'luna', 'palabra']);
    hoja.addRow(['saludos', 'buenos días', 'frase']);
    const buffer = Buffer.from((await workbook.xlsx.writeBuffer()) as ArrayBuffer);

    const fake = fakeClient({ batchWrite: () => ({ UnprocessedItems: {} }) });
    const resultado = await importarLexico(
      { buffer, filename: 'lexico.xlsx', mimeType: '' },
      { client: fake.client, newId: idsSecuenciales() },
    );

    expect(resultado).toMatchObject({ importadas: 2, rechazadas: 0 });
  });

  it('importa un .xlsx cuando el proxy local envía el multipart en base64', async () => {
    const workbook = new ExcelJS.Workbook();
    const hoja = workbook.addWorksheet('Léxico');
    hoja.addRow(['texto_es', 'tipo', 'categoria']);
    hoja.addRow(['luna', 'palabra', 'naturaleza']);
    hoja.addRow(['buenos días', 'frase', 'saludos']);
    const xlsx = Buffer.from((await workbook.xlsx.writeBuffer()) as ArrayBuffer);

    const raw = Buffer.concat([
      Buffer.from(
        `--${BOUNDARY}\r\nContent-Disposition: form-data; name="file"; filename="lexico.xlsx"\r\n` +
          'Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet\r\n\r\n',
      ),
      xlsx,
      Buffer.from(`\r\n--${BOUNDARY}--\r\n`),
    ]);

    const fake = fakeClient({ batchWrite: () => ({ UnprocessedItems: {} }) });
    const handler = createLexiconHandler({ client: fake.client, newId: idsSecuenciales() });

    const respuesta = await handler(
      evento({
        method: 'POST',
        path: '/admin/lexicon/import',
        rawBody: raw.toString('base64'),
        headers: {
          'content-type': `multipart/form-data; boundary=${BOUNDARY}`,
          'x-aru-body-encoding': 'base64',
        },
      }),
    );

    expect(respuesta.statusCode).toBe(200);
    expect(JSON.parse(respuesta.body)).toMatchObject({ importadas: 2, rechazadas: 0 });
  });

  it('rechaza un formato no soportado con 400', async () => {
    const fake = fakeClient({});
    const resultado = importarLexico(
      { buffer: Buffer.from('x'), filename: 'lexico.txt', mimeType: 'text/plain' },
      { client: fake.client },
    );

    await expect(resultado).rejects.toMatchObject({ statusCode: 400, code: 'validacion' });
  });

  it('devuelve 403 a un Reviewer', async () => {
    const fake = fakeClient({});
    const handler = createLexiconHandler({ client: fake.client });

    const respuesta = await handler(
      evento({ method: 'POST', path: '/admin/lexicon/import', groups: '[Reviewers]' }),
    );

    expect(respuesta.statusCode).toBe(403);
  });
});
