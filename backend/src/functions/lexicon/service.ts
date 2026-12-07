/**
 * T2.4 — Lambda `lexicon` (design.md §4.4).
 *
 * Listado paginado, alta individual, importación CSV/Excel con validación por
 * fila y cambio de estado para excluir elementos del banco.
 */

import { randomUUID } from 'node:crypto';
import { ApiError, NotFoundError, ValidationError } from '../../lib/errors';
import {
  batchWrite,
  ddb,
  isConditionalCheckFailed,
  putItem,
  query,
  scan,
  table,
  updateItem,
  type DocumentClient,
} from '../../lib/dynamo';
import { decodeNextToken, encodeNextToken } from '../../lib/pagination';
import { parseArchivoLexico, type FilaLexicoCruda } from '../../lib/tabular';
import type { EstadoLexico, LexicoItem, TipoLexico } from '../../lib/types';

const TAMANO_ESCRITURA = 25;
const MAX_REINTENTOS_ESCRITURA = 3;
const MAX_TEXTO = 500;
const MAX_CATEGORIA = 100;

export interface LexiconDeps {
  client?: DocumentClient;
  now?: () => Date;
  newId?: () => string;
}

export interface ListarLexicoParams {
  estado?: EstadoLexico;
  tipo?: TipoLexico;
  categoria?: string;
  limit: number;
  nextToken?: string;
}

export interface LexicoPublico {
  palabra_id: string;
  texto_es: string;
  tipo: TipoLexico;
  categoria: string;
  estado: EstadoLexico;
  aprobadas_texto: number;
  aprobadas_audio: number;
  reservas_activas: number;
  creado_en: string;
}

export interface ListarLexicoResult {
  items: LexicoPublico[];
  next_token: string | null;
}

export interface CrearPalabraInput {
  texto_es: string;
  tipo: TipoLexico;
  categoria: string;
}

export interface CambiarEstadoResult {
  palabra_id: string;
  estado: EstadoLexico;
}

export interface ErrorImportacion {
  fila: number;
  campo: string;
  motivo: string;
}

export interface ImportarLexicoResult {
  importadas: number;
  rechazadas: number;
  errores: ErrorImportacion[];
}

export interface ArchivoImportacion {
  buffer: Buffer;
  filename: string;
  mimeType: string;
}

function nuevoId(deps: LexiconDeps): string {
  return deps.newId ? deps.newId() : randomUUID();
}

function ahora(deps: LexiconDeps): string {
  return (deps.now ? deps.now() : new Date()).toISOString();
}

function aPublico(item: LexicoItem): LexicoPublico {
  return {
    palabra_id: item.palabra_id,
    texto_es: item.texto_es,
    tipo: item.tipo,
    categoria: item.categoria,
    estado: item.estado,
    aprobadas_texto: item.aprobadas_texto ?? 0,
    aprobadas_audio: item.aprobadas_audio ?? 0,
    reservas_activas: item.reservas_activas ?? 0,
    creado_en: item.creado_en,
  };
}

function filtrosOpcionales(
  params: Pick<ListarLexicoParams, 'tipo' | 'categoria'>,
): { expresion?: string; nombres?: Record<string, string>; valores: Record<string, unknown> } {
  const partes: string[] = [];
  const nombres: Record<string, string> = {};
  const valores: Record<string, unknown> = {};

  if (params.tipo) {
    nombres['#tipo'] = 'tipo';
    valores[':tipo'] = params.tipo;
    partes.push('#tipo = :tipo');
  }
  if (params.categoria) {
    nombres['#categoria'] = 'categoria';
    valores[':categoria'] = params.categoria;
    partes.push('#categoria = :categoria');
  }

  return {
    ...(partes.length > 0 ? { expresion: partes.join(' AND ') } : {}),
    ...(partes.length > 0 ? { nombres } : {}),
    valores,
  };
}

export async function listarLexico(
  params: ListarLexicoParams,
  deps: LexiconDeps = {},
): Promise<ListarLexicoResult> {
  const client = deps.client ?? ddb;
  const exclusiveStartKey = decodeNextToken(params.nextToken);
  const filtros = filtrosOpcionales(params);

  if (params.estado) {
    const resultado = await query<LexicoItem>(
      {
        TableName: table('lexico'),
        IndexName: 'estado-creado_en-index',
        KeyConditionExpression: 'estado = :estado',
        ExpressionAttributeValues: { ':estado': params.estado, ...filtros.valores },
        Limit: params.limit,
        ScanIndexForward: false,
        ...(filtros.expresion ? { FilterExpression: filtros.expresion } : {}),
        ...(filtros.nombres ? { ExpressionAttributeNames: filtros.nombres } : {}),
        ...(exclusiveStartKey ? { ExclusiveStartKey: exclusiveStartKey } : {}),
      },
      client,
    );

    return {
      items: resultado.items.map(aPublico),
      next_token: encodeNextToken(resultado.lastEvaluatedKey),
    };
  }

  const resultado = await scan<LexicoItem>(
    {
      TableName: table('lexico'),
      Limit: params.limit,
      ...(filtros.expresion ? { FilterExpression: filtros.expresion } : {}),
      ...(filtros.nombres ? { ExpressionAttributeNames: filtros.nombres } : {}),
      ...(Object.keys(filtros.valores).length > 0
        ? { ExpressionAttributeValues: filtros.valores }
        : {}),
      ...(exclusiveStartKey ? { ExclusiveStartKey: exclusiveStartKey } : {}),
    },
    client,
  );

  return {
    items: resultado.items.map(aPublico),
    next_token: encodeNextToken(resultado.lastEvaluatedKey),
  };
}

export async function crearPalabra(
  input: CrearPalabraInput,
  deps: LexiconDeps = {},
): Promise<{ palabra_id: string }> {
  const texto = input.texto_es.trim();
  const categoria = input.categoria.trim();

  if (!texto) {
    throw new ValidationError('Datos de entrada inválidos.', {
      texto_es: 'El texto en español es obligatorio.',
    });
  }
  if (texto.length > MAX_TEXTO) {
    throw new ValidationError('Datos de entrada inválidos.', {
      texto_es: `Máximo ${MAX_TEXTO} caracteres.`,
    });
  }
  if (!categoria) {
    throw new ValidationError('Datos de entrada inválidos.', {
      categoria: 'La categoría es obligatoria.',
    });
  }
  if (categoria.length > MAX_CATEGORIA) {
    throw new ValidationError('Datos de entrada inválidos.', {
      categoria: `Máximo ${MAX_CATEGORIA} caracteres.`,
    });
  }
  if (input.tipo !== 'palabra' && input.tipo !== 'frase') {
    throw new ValidationError('Datos de entrada inválidos.', {
      tipo: 'Debe ser "palabra" o "frase".',
    });
  }

  const item: LexicoItem = {
    palabra_id: nuevoId(deps),
    texto_es: texto,
    tipo: input.tipo,
    categoria,
    estado: 'pendiente',
    aprobadas_texto: 0,
    aprobadas_audio: 0,
    reservas_activas: 0,
    creado_en: ahora(deps),
  };

  await putItem({ TableName: table('lexico'), Item: item }, deps.client ?? ddb);
  return { palabra_id: item.palabra_id };
}

export async function cambiarEstado(
  palabraId: string,
  estado: EstadoLexico,
  deps: LexiconDeps = {},
): Promise<CambiarEstadoResult> {
  try {
    await updateItem(
      {
        TableName: table('lexico'),
        Key: { palabra_id: palabraId },
        UpdateExpression: 'SET estado = :estado',
        ConditionExpression: 'attribute_exists(palabra_id)',
        ExpressionAttributeValues: { ':estado': estado },
      },
      deps.client ?? ddb,
    );
  } catch (error) {
    if (isConditionalCheckFailed(error)) {
      throw new NotFoundError('La palabra o frase no existe.', 'palabra_no_encontrada');
    }
    throw error;
  }

  return { palabra_id: palabraId, estado };
}

function validarFila(fila: FilaLexicoCruda): LexicoItem | ErrorImportacion {
  const texto = fila.valores.texto_es.trim();
  const tipo = fila.valores.tipo.trim().toLowerCase();
  const categoria = fila.valores.categoria.trim();

  if (!texto) {
    return { fila: fila.fila, campo: 'texto_es', motivo: 'El texto en español es obligatorio.' };
  }
  if (texto.length > MAX_TEXTO) {
    return { fila: fila.fila, campo: 'texto_es', motivo: `Máximo ${MAX_TEXTO} caracteres.` };
  }
  if (tipo !== 'palabra' && tipo !== 'frase') {
    return { fila: fila.fila, campo: 'tipo', motivo: 'Debe ser "palabra" o "frase".' };
  }
  if (!categoria) {
    return { fila: fila.fila, campo: 'categoria', motivo: 'La categoría es obligatoria.' };
  }
  if (categoria.length > MAX_CATEGORIA) {
    return { fila: fila.fila, campo: 'categoria', motivo: `Máximo ${MAX_CATEGORIA} caracteres.` };
  }

  return {
    palabra_id: '',
    texto_es: texto,
    tipo: tipo as TipoLexico,
    categoria,
    estado: 'pendiente',
    aprobadas_texto: 0,
    aprobadas_audio: 0,
    reservas_activas: 0,
    creado_en: '',
  };
}

function esError(fila: LexicoItem | ErrorImportacion): fila is ErrorImportacion {
  return 'motivo' in fila;
}

async function escribirBloque(
  bloque: Array<{ item: LexicoItem; fila: number }>,
  client: DocumentClient,
): Promise<Array<{ item: LexicoItem; fila: number }>> {
  let pendientes = bloque;

  for (let intento = 0; intento <= MAX_REINTENTOS_ESCRITURA && pendientes.length > 0; intento++) {
    const respuesta = await batchWrite(
      {
        RequestItems: {
          [table('lexico')]: pendientes.map(({ item }) => ({ PutRequest: { Item: item } })),
        },
      },
      client,
    );

    const sinProcesar = (respuesta?.[table('lexico')] ?? []) as Array<{
      PutRequest?: { Item?: LexicoItem };
    }>;
    if (sinProcesar.length === 0) {
      return [];
    }

    const ids = new Set(
      sinProcesar
        .map((solicitud) => solicitud.PutRequest?.Item?.palabra_id)
        .filter((id): id is string => typeof id === 'string'),
    );
    pendientes = pendientes.filter(({ item }) => ids.has(item.palabra_id));
  }

  return pendientes;
}

export async function importarLexico(
  archivo: ArchivoImportacion,
  deps: LexiconDeps = {},
): Promise<ImportarLexicoResult> {
  const client = deps.client ?? ddb;
  const filas = await parseArchivoLexico(archivo.buffer, archivo.filename, archivo.mimeType);
  const creadoEn = ahora(deps);

  const errores: ErrorImportacion[] = [];
  const validas: Array<{ item: LexicoItem; fila: number }> = [];

  for (const fila of filas) {
    const resultado = validarFila(fila);
    if (esError(resultado)) {
      errores.push(resultado);
      continue;
    }
    validas.push({
      fila: fila.fila,
      item: { ...resultado, palabra_id: nuevoId(deps), creado_en: creadoEn },
    });
  }

  let importadas = 0;
  for (let i = 0; i < validas.length; i += TAMANO_ESCRITURA) {
    const bloque = validas.slice(i, i + TAMANO_ESCRITURA);
    const fallidas = await escribirBloque(bloque, client);
    importadas += bloque.length - fallidas.length;
    for (const { fila } of fallidas) {
      errores.push({
        fila,
        campo: 'archivo',
        motivo: `No se pudo guardar la fila tras ${MAX_REINTENTOS_ESCRITURA} reintentos.`,
      });
    }
  }

  if (importadas === 0 && errores.length === 0) {
    throw new ApiError(400, 'sin_filas', 'El archivo no contiene filas de datos.');
  }

  return { importadas, rechazadas: errores.length, errores };
}
