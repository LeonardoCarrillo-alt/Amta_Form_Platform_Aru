/**
 * Datos del lote guardados en el navegador:
 * - copia del último lote recibido, para seguir mostrando la tarjeta (y no
 *   perder el borrador) si la API no responde al recargar;
 * - resumen del lote para la pantalla 05.
 */
import type { CurrentBatch } from '../../services/types'

const CACHE_KEY = 'aru:ultimo-lote'
const summaryKey = (loteId: string) => `aru:resumen:${loteId}`
const LAST_SUMMARY_KEY = 'aru:ultimo-resumen'

export interface BatchSummary {
  lote_id: string
  total: number
  traducidas: number
  audios: number
  variantes: number
  saltadas: number
}

function read<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : null
  } catch {
    return null
  }
}

function write(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // ignorar
  }
}

export function cacheBatch(batch: CurrentBatch | null): void {
  if (batch) write(CACHE_KEY, batch)
  else
    try {
      localStorage.removeItem(CACHE_KEY)
    } catch {
      // ignorar
    }
}

export function loadCachedBatch(): CurrentBatch | null {
  return read<CurrentBatch>(CACHE_KEY)
}

export function loadSummary(loteId: string, total: number): BatchSummary {
  return (
    read<BatchSummary>(summaryKey(loteId)) ?? {
      lote_id: loteId,
      total,
      traducidas: 0,
      audios: 0,
      variantes: 0,
      saltadas: 0,
    }
  )
}

export function addToSummary(
  loteId: string,
  total: number,
  delta: Partial<Omit<BatchSummary, 'lote_id' | 'total'>>,
): BatchSummary {
  const current = loadSummary(loteId, total)
  const next: BatchSummary = {
    ...current,
    total,
    traducidas: current.traducidas + (delta.traducidas ?? 0),
    audios: current.audios + (delta.audios ?? 0),
    variantes: current.variantes + (delta.variantes ?? 0),
    saltadas: current.saltadas + (delta.saltadas ?? 0),
  }
  write(summaryKey(loteId), next)
  return next
}

/** Al terminar el lote: guarda el resumen final para la pantalla 05 y limpia el del lote. */
export function finishSummary(summary: BatchSummary): void {
  write(LAST_SUMMARY_KEY, summary)
  try {
    localStorage.removeItem(summaryKey(summary.lote_id))
  } catch {
    // ignorar
  }
}

export function loadLastSummary(): BatchSummary | null {
  return read<BatchSummary>(LAST_SUMMARY_KEY)
}
