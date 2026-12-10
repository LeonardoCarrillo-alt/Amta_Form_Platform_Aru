/**
 * Parseo de `multipart/form-data` para la importación del léxico.
 *
 * API Gateway entrega el body como string UTF-8 o base64. Se acepta un único
 * archivo en el campo indicado y se aplica un límite de tamaño antes de
 * intentar descomprimir/parsear Excel.
 */

import { Busboy, type BusboyFileStream } from '@fastify/busboy';
import { ValidationError } from './errors';
import { getHeader } from './validation';

export const MAX_IMPORT_BYTES = 5 * 1024 * 1024; // 5 MB

export interface ArchivoSubido {
  filename: string;
  mimeType: string;
  buffer: Buffer;
}

interface EventoConBody {
  body?: string | null;
  isBase64Encoded?: boolean;
}

/** Extrae el primer archivo de un evento HTTP con multipart/form-data. */
export function parseMultipartFile(event: unknown, field = 'file'): Promise<ArchivoSubido> {
  const contentType = getHeader(event, 'content-type') ?? '';
  if (!contentType.toLowerCase().startsWith('multipart/form-data')) {
    throw new ValidationError('Se esperaba un archivo multipart/form-data.', {
      file: 'Envía el archivo en el campo "file".',
    });
  }

  const { body, isBase64Encoded } = (event as EventoConBody | undefined) ?? {};
  if (!body) {
    throw new ValidationError('Falta el archivo a importar.', {
      file: 'El cuerpo de la solicitud está vacío.',
    });
  }

  // El proxy local reenvía multipart como base64 para no perder bytes binarios.
  const encodingProxy = getHeader(event, 'x-aru-body-encoding');
  const buffer =
    encodingProxy === 'base64'
      ? Buffer.from(body, 'base64')
      : Buffer.from(body, isBase64Encoded ? 'base64' : 'utf8');

  return new Promise<ArchivoSubido>((resolve, reject) => {
    let settled = false;
    let archivo: ArchivoSubido | undefined;

    const fail = (error: unknown) => {
      if (settled) {
        return;
      }
      settled = true;
      reject(error);
    };

    const busboy = new Busboy({
      headers: { 'content-type': contentType },
      limits: {
        fileSize: MAX_IMPORT_BYTES,
        files: 1,
        fields: 5,
        parts: 10,
        fieldSize: 1024,
      },
    });

    busboy.on('file', (name, stream: BusboyFileStream, filename, _encoding, mimeType) => {
      if (name !== field || archivo) {
        stream.resume();
        return;
      }

      const chunks: Buffer[] = [];
      stream.on('data', (chunk: Buffer) => chunks.push(chunk));
      stream.on('limit', () => {
        fail(
          new ValidationError('El archivo supera el límite de 5 MB.', {
            file: 'El archivo es demasiado grande.',
          }),
        );
        stream.resume();
      });
      stream.on('end', () => {
        if (stream.truncated) {
          return;
        }
        archivo = {
          filename: filename || 'import.csv',
          mimeType: mimeType || 'application/octet-stream',
          buffer: Buffer.concat(chunks),
        };
      });
    });

    busboy.on('filesLimit', () => {
      fail(new ValidationError('Solo se permite un archivo por importación.', { file: 'Un solo archivo.' }));
    });

    busboy.on('error', () => {
      fail(new ValidationError('No se pudo leer el archivo multipart.', { file: 'Archivo inválido.' }));
    });

    busboy.on('finish', () => {
      if (settled) {
        return;
      }
      if (!archivo) {
        fail(
          new ValidationError('No se encontró el archivo en el campo "file".', {
            file: 'Adjunta un archivo CSV o Excel.',
          }),
        );
        return;
      }
      settled = true;
      resolve(archivo);
    });

    busboy.end(buffer);
  });
}
