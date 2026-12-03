/**
 * Lambda batch-cleanup: invocada por EventBridge cada hora.
 */

import { jsonResponse, toHttpResponse, type HttpResponse } from '../../lib/errors';
import { limpiarLotesVencidos, type BatchCleanupDeps } from './service';

export function createBatchCleanupHandler(deps: BatchCleanupDeps = {}) {
  return async (_event: unknown): Promise<HttpResponse> => {
    try {
      const resultado = await limpiarLotesVencidos(deps);
      console.log(JSON.stringify({ level: 'info', msg: 'batch-cleanup', ...resultado }));
      return jsonResponse(resultado);
    } catch (error) {
      console.error(
        JSON.stringify({
          level: 'error',
          msg: 'batch-cleanup: fallo general',
          error: error instanceof Error ? error.message : String(error),
        }),
      );
      return toHttpResponse(error);
    }
  };
}

export const handler = createBatchCleanupHandler();
