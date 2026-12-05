/**
 * Lambda `lexicon`: gestión del banco de frases (design.md §4.4).
 */

import { ScanCommand } from '@aws-sdk/lib-dynamodb';
import * as XLSX from 'xlsx';
import { ApiError, ValidationError } from '../../lib/errors';
import {
  batchWrite,
  ddb,
  nowIso,
  putItem,
  query,
  updateItem,
  table,
  type DocumentClient,
} from '../../lib/dynamo';
import type { EstadoLexico, LexicoItem, TipoLexico } from '../../lib/types';
import { uuidV4Schema } from '../../lib/validation';

export interface ListarLexicoParams {
  estado?: EstadoLexico;
  tipo?: TipoLexico;
  categoria?: string;
  limit?: number;
  next_token?: string;
}

export interface LexiconDeps {
  client?: DocumentClient;
  now?: () => Date;
  newId?: () => string;
}

export interface ImportError {
  fila: number;
  campo: string;
  motivo: string;
}

export interface ImportResult {
  importadas: number;
  rechazadas: number;
  errores: ImportError[];
}

const ESTADOS: readonly EstadoLexico[] = ['pendiente', 'asignada', 'completada', 'rechazada'];
const TIPOS: readonly TipoLexico[] = ['palabra', 'frase'];

function decodeToken(token: string | undefined): Record<string, unknown> | undefined {
  if (!token) return undefined;
  try {
    return JSON.parse(Buffer.from(token, 'base64').toString('utf8')) as Record<string, unknown>;
  } catch {
    throw new ValidationError('next_token inválido.', { next_token: 'Token inválido.' });
  }
}

function encodeToken(key: Record<string, unknown> | undefined): string | undefined {
  if (!key) return undefined;
  return Buffer.from(JSON.stringify(key), 'utf8').toString('base64');
}

function filtroTipoCategoria(params: ListarLexicoParams) {
  const names: Record<string, string> = {};
  const values: Record<string, unknown> = {};
  const parts: string[] = [];
  if (params.tipo) {
    names['#tipo'] = 'tipo';
    values[':tipo'] = params.tipo;
    parts.push('#tipo = :tipo');
  }
  if (params.categoria) {
    names['#categoria'] = 'categoria';
    values[':categoria'] = params.categoria;
    parts.push('#categoria = :categoria');
  }
  return {
    ...(parts.length > 0 ? { FilterExpression: parts.join(' AND ') } : {}),
    ...(Object.keys(names).length > 0 ? { ExpressionAttributeNames: names } : {}),
    ...(Object.keys(values).length > 0 ? { ExpressionAttributeValues: values } : {}),
  };
}

export async function listarLexico(
  params: ListarLexicoParams,
  deps: LexiconDeps = {},
): Promise<{ items: LexicoItem[]; next_token?: string }> {
  const client = deps.client ?? ddb;
  const limit = Math.min(Math.max(params.limit ?? 50, 1), 100);
  const exclusive = decodeToken(params.next_token);
  const filtro = filtroTipoCategoria(params);

  if (params.estado) {
    const result = await query<LexicoItem>(
      {
        TableName: table('lexico'),
        IndexName: 'estado-creado_en-index',
        KeyConditionExpression: '#estado = :estado',
        ExpressionAttributeNames: { '#estado': 'estado', ...(filtro.ExpressionAttributeNames ?? {}) },
        ExpressionAttributeValues: { ':estado': params.estado, ...(filtro.ExpressionAttributeValues ?? {}) },
        ...(filtro.FilterExpression ? { FilterExpression: filtro.FilterExpression } : {}),
        Limit: limit,
        ...(exclusive ? { ExclusiveStartKey: exclusive } : {}),
      },
      client,
    );
    return { items: result.items, next_token: encodeToken(result.lastEvaluatedKey) };
  }

  const result = await client.send(
    new ScanCommand({
      TableName: table('lexico'),
      Limit: limit,
      ...filtro,
      ...(exclusive ? { ExclusiveStartKey: exclusive } : {}),
    }),
  );
  return {
    items: (result.Items ?? []) as LexicoItem[],
    next_token: encodeToken(result.LastEvaluatedKey as Record<string, unknown> | undefined),
  };
}

export async function crearLexico(
  input: { texto_es: string; tipo: TipoLexico; categoria: string },
  deps: LexiconDeps = {},
): Promise<{ palabra_id: string }> {
  const palabraId = deps.newId ? deps.newId() : crypto.randomUUID();
  const item: LexicoItem = {
    palabra_id: palabraId,
    texto_es: input.texto_es.trim(),
    tipo: input.tipo,
    categoria: input.categoria.trim(),
    estado: 'pendiente',
    aprobadas_texto: 0,
    aprobadas_audio: 0,
    reservas_activas: 0,
    creado_en: (deps.now ? deps.now() : new Date()).toISOString(),
  };
  await putItem({ TableName: table('lexico'), Item: item }, deps.client);
  return { palabra_id: palabraId };
}

export async function actualizarEstadoLexico(
  palabraId: string,
  estado: EstadoLexico,
  deps: LexiconDeps = {},
): Promise<{ palabra_id: string; estado: EstadoLexico }> {
  if (!uuidV4Schema.safeParse(palabraId).success) {
    throw new ValidationError('palabra_id inválido.', { palabra_id: 'Debe ser un UUID v4.' });
  }
  if (!ESTADOS.includes(estado)) {
    throw new ValidationError('estado inválido.', { estado: 'Estado no permitido.' });
  }
  await updateItem(
    {
      TableName: table('lexico'),
      Key: { palabra_id: palabraId },
      UpdateExpression: 'SET estado = :estado',
      ConditionExpression: 'attribute_exists(palabra_id)',
      ExpressionAttributeValues: { ':estado': estado },
    },
    deps.client,
  );
  return { palabra_id: palabraId, estado };
}

function parseCsv(text: string): Record<string, string>[] {
  const lines = text.replace(/\r\n/g, '\n').split('\n').filter((line) => line.trim() !== '');
  if (lines.length === 0) return [];
  const headers = lines[0].split(',').map((h) => h.trim().replace(/^"|"$/g, ''));
  return lines.slice(1).map((line) => {
    const values: string[] = [];
    let current = '';
    let quoted = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (quoted && line[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          quoted = !quoted;
        }
      } else if (ch === ',' && !quoted) {
        values.push(current);
        current = '';
      } else {
        current += ch;
      }
    }
    values.push(current);
    const row: Record<string, string> = {};
    headers.forEach((header, index) => {
      row[header] = (values[index] ?? '').trim();
    });
    return row;
  });
}

function parseArchivo(buffer: Buffer, filename: string): Record<string, unknown>[] {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.xlsx') || lower.endsWith('.xls')) {
    const workbook = XLSX.read(buffer, { type: 'buffer' });
    const sheet = workbook.Sheets[workbook.SheetNames[0]];
    return sheet ? (XLSX.utils.sheet_to_json(sheet, { defval: '' }) as Record<string, unknown>[]) : [];
  }
  return parseCsv(buffer.toString('utf8'));
}

export async function importarLexico(
  buffer: Buffer,
  filename: string,
  deps: LexiconDeps = {},
): Promise<ImportResult> {
  const client = deps.client ?? ddb;
  const filas = parseArchivo(buffer, filename);
  const validos: LexicoItem[] = [];
  const errores: ImportError[] = [];
  const now = (deps.now ? deps.now() : new Date()).toISOString();

  filas.forEach((fila, index) => {
    const numeroFila = index + 2;
    const texto = String(fila.texto_es ?? '').trim();
    const tipo = String(fila.tipo ?? '').trim();
    const categoria = String(fila.categoria ?? '').trim();
    let valida = true;
    if (!texto) {
      errores.push({ fila: numeroFila, campo: 'texto_es', motivo: 'Texto vacío.' });
      valida = false;
    }
    if (!TIPOS.includes(tipo as TipoLexico)) {
      errores.push({ fila: numeroFila, campo: 'tipo', motivo: 'Debe ser palabra o frase.' });
      valida = false;
    }
    if (!categoria) {
      errores.push({ fila: numeroFila, campo: 'categoria', motivo: 'Categoría vacía.' });
      valida = false;
    }
    if (!valida) return;
    validos.push({
      palabra_id: deps.newId ? deps.newId() : crypto.randomUUID(),
      texto_es: texto,
      tipo: tipo as TipoLexico,
      categoria,
      estado: 'pendiente',
      aprobadas_texto: 0,
      aprobadas_audio: 0,
      reservas_activas: 0,
      creado_en: now,
    });
  });

  let importadas = 0;
  for (let i = 0; i < validos.length; i += 25) {
    let pendientes = validos.slice(i, i + 25).map((item) => ({
      PutRequest: { Item: item as unknown as Record<string, unknown> },
    }));
    for (let intento = 0; intento <= 3 && pendientes.length > 0; intento++) {
      const unprocessed = await batchWrite(
        { RequestItems: { [table('lexico')]: pendientes } },
        client,
      );
      if (!unprocessed) {
        pendientes = [];
        break;
      }
      const restantes = (unprocessed[table('lexico')] ?? []) as typeof pendientes;
      if (restantes.length === 0) {
        pendientes = [];
        break;
      }
      pendientes = restantes;
    }
    if (pendientes.length > 0) {
      throw new ApiError(500, 'importacion_incompleta', 'No se pudieron importar todos los elementos.');
    }
    importadas += Math.min(25, validos.length - i);
  }

  return { importadas, rechazadas: errores.length, errores };
}

export { ESTADOS as ESTADOS_LEXICO, TIPOS as TIPOS_LEXICO };
