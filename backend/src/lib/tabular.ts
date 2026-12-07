/**
 * Lectura de archivos tabulares para la importación del léxico.
 *
 * Soporta CSV (coma, punto y coma o tabulador, con encabezados en cualquier
 * orden) y Excel moderno `.xlsx`/`.xlsm`. Devuelve filas crudas; la validación
 * de negocio vive en el servicio de la Lambda `lexicon`.
 */

import ExcelJS from 'exceljs';
import { ValidationError } from './errors';

export const COLUMNAS_LEXICO = ['texto_es', 'tipo', 'categoria'] as const;

export interface FilaLexicoCruda {
  /** Número de fila del archivo, contando el encabezado como fila 1. */
  fila: number;
  valores: Record<(typeof COLUMNAS_LEXICO)[number], string>;
}

const MAX_FILAS = 5000;

function detectarDelimitador(texto: string): string {
  const primeraLinea = texto.split(/\r?\n/, 1)[0] ?? '';
  const contar = (caracter: string) => primeraLinea.split(caracter).length - 1;
  const candidatos: Array<[string, number]> = [
    [',', contar(',')],
    [';', contar(';')],
    ['\t', contar('\t')],
  ];
  candidatos.sort((a, b) => b[1] - a[1]);
  return candidatos[0][1] > 0 ? candidatos[0][0] : ',';
}

/** Parser CSV con comillas, comillas escapadas y saltos dentro de comillas. */
export function parseCsv(texto: string, delimitador: string): string[][] {
  const limpio = texto.replace(/^\uFEFF/, '');
  const filas: string[][] = [];
  let fila: string[] = [];
  let campo = '';
  let enComillas = false;

  for (let i = 0; i < limpio.length; i++) {
    const caracter = limpio[i];

    if (enComillas) {
      if (caracter === '"') {
        if (limpio[i + 1] === '"') {
          campo += '"';
          i++;
        } else {
          enComillas = false;
        }
      } else {
        campo += caracter;
      }
      continue;
    }

    if (caracter === '"') {
      enComillas = true;
    } else if (caracter === delimitador) {
      fila.push(campo);
      campo = '';
    } else if (caracter === '\n') {
      fila.push(campo);
      filas.push(fila);
      fila = [];
      campo = '';
    } else if (caracter !== '\r') {
      campo += caracter;
    }
  }

  if (campo.length > 0 || fila.length > 0) {
    fila.push(campo);
    filas.push(fila);
  }

  return filas;
}

function construirFilas(matriz: string[][]): FilaLexicoCruda[] {
  if (matriz.length === 0) {
    throw new ValidationError('El archivo está vacío.', { file: 'No hay filas para importar.' });
  }

  const encabezados = matriz[0].map((valor) => valor.replace(/^\uFEFF/, '').trim().toLowerCase());
  const indices = new Map<string, number>();
  for (const columna of COLUMNAS_LEXICO) {
    const indice = encabezados.indexOf(columna);
    if (indice === -1) {
      throw new ValidationError(
        `Falta la columna obligatoria "${columna}".`,
        { [columna]: 'Columna obligatoria.' },
      );
    }
    indices.set(columna, indice);
  }

  if (matriz.length - 1 > MAX_FILAS) {
    throw new ValidationError(`El archivo supera el máximo de ${MAX_FILAS} filas.`, {
      file: `Máximo ${MAX_FILAS} filas.`,
    });
  }

  const filas: FilaLexicoCruda[] = [];
  for (let i = 1; i < matriz.length; i++) {
    const celdas = matriz[i];
    if (celdas.every((celda) => (celda ?? '').trim() === '')) {
      continue;
    }
    filas.push({
      fila: i + 1,
      valores: {
        texto_es: celdas[indices.get('texto_es')!] ?? '',
        tipo: celdas[indices.get('tipo')!] ?? '',
        categoria: celdas[indices.get('categoria')!] ?? '',
      },
    });
  }

  return filas;
}

async function parseXlsx(buffer: Buffer): Promise<string[][]> {
  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(buffer as unknown as Parameters<typeof workbook.xlsx.load>[0]);
  } catch {
    throw new ValidationError('No se pudo leer el archivo Excel.', {
      file: 'Verifica que el archivo sea un .xlsx válido.',
    });
  }
  const hoja = workbook.worksheets[0];
  if (!hoja) {
    throw new ValidationError('El archivo Excel no contiene hojas.', {
      file: 'Agrega al menos una hoja con datos.',
    });
  }

  if (hoja.rowCount - 1 > MAX_FILAS) {
    throw new ValidationError(`El archivo supera el máximo de ${MAX_FILAS} filas.`, {
      file: `Máximo ${MAX_FILAS} filas.`,
    });
  }

  const columnas = Math.max(hoja.columnCount, COLUMNAS_LEXICO.length);
  const matriz: string[][] = [];

  for (let numeroFila = 1; numeroFila <= hoja.rowCount; numeroFila++) {
    const fila = hoja.getRow(numeroFila);
    const celdas: string[] = [];
    for (let numeroColumna = 1; numeroColumna <= columnas; numeroColumna++) {
      const celda = fila.getCell(numeroColumna);
      celdas.push(celda.text ?? '');
    }
    matriz.push(celdas);
  }

  return matriz;
}

/** Parsea el archivo y devuelve las filas de datos (sin el encabezado). */
export async function parseArchivoLexico(
  buffer: Buffer,
  filename: string,
  mimeType = '',
): Promise<FilaLexicoCruda[]> {
  const nombre = filename.toLowerCase();
  const tipo = mimeType.toLowerCase();

  if (nombre.endsWith('.csv') || tipo === 'text/csv') {
    const texto = buffer.toString('utf8');
    return construirFilas(parseCsv(texto, detectarDelimitador(texto)));
  }

  if (
    nombre.endsWith('.xlsx') ||
    nombre.endsWith('.xlsm') ||
    tipo.includes('spreadsheetml')
  ) {
    return construirFilas(await parseXlsx(buffer));
  }

  throw new ValidationError('Formato de archivo no soportado.', {
    file: 'Usa un archivo CSV o Excel (.xlsx).',
  });
}
