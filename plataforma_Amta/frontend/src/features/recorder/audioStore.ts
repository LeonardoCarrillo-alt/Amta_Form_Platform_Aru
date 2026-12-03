/**
 * Respaldo del audio en IndexedDB (tasks.md T3.6): la grabación se guarda
 * antes de subirla para que no se pierda si el navegador se cierra o la
 * subida falla. Si IndexedDB no está disponible (modo privado de algunos
 * navegadores), todas las funciones resuelven sin error y el Blob queda solo
 * en memoria, como pide el diseño.
 */

import type { RecordingResult } from './recorderMachine'

const DB_NAME = 'aru-audio'
const STORE = 'recordings'
const VERSION = 1

interface StoredRecording extends RecordingResult {
  savedAt: number
}

/** Clave alineada con idempotency.ts: `audio:{lote_id}:{indice}` (+ `_v{n}` para variantes). */
export function pendingAudioKey(loteId: string, indice: number, varianteIndex?: number | null): string {
  const base = `audio:${loteId}:${indice}`
  return varianteIndex == null ? base : `${base}_v${varianteIndex}`
}

function getIndexedDB(): IDBFactory | null {
  try {
    return typeof indexedDB === 'undefined' ? null : indexedDB
  } catch {
    return null
  }
}

let dbPromise: Promise<IDBDatabase | null> | null = null

function openDb(): Promise<IDBDatabase | null> {
  const idb = getIndexedDB()
  if (!idb) return Promise.resolve(null)
  if (!dbPromise) {
    dbPromise = new Promise((resolve) => {
      try {
        const request = idb.open(DB_NAME, VERSION)
        request.onupgradeneeded = () => {
          if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE)
        }
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => resolve(null)
        request.onblocked = () => resolve(null)
      } catch {
        resolve(null)
      }
    })
  }
  return dbPromise
}

function run<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest): Promise<T | null> {
  return openDb().then(
    (db) =>
      new Promise<T | null>((resolve) => {
        if (!db) return resolve(null)
        try {
          const request = action(db.transaction(STORE, mode).objectStore(STORE))
          request.onsuccess = () => resolve((request.result as T) ?? null)
          request.onerror = () => resolve(null)
        } catch {
          resolve(null)
        }
      }),
  )
}

/** Guarda la grabación. Devuelve `true` si quedó persistida. */
export async function saveRecording(key: string, recording: RecordingResult): Promise<boolean> {
  const value: StoredRecording = { ...recording, savedAt: Date.now() }
  const result = await run<IDBValidKey>('readwrite', (store) => store.put(value, key))
  return result !== null
}

export async function loadRecording(key: string): Promise<RecordingResult | null> {
  const stored = await run<StoredRecording>('readonly', (store) => store.get(key))
  if (!stored || !(stored.blob instanceof Blob)) return null
  return { blob: stored.blob, durationSeg: stored.durationSeg, contentType: stored.contentType }
}

/** Se llama al recibir 201 de POST /responses. */
export async function deleteRecording(key: string): Promise<void> {
  await run('readwrite', (store) => store.delete(key))
}

/** Solo para tests. */
export function __resetAudioStoreForTests(): void {
  dbPromise = null
}
