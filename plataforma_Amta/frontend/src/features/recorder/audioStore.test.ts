// @vitest-environment node
// En jsdom, structuredClone convierte el Blob en un objeto plano; los navegadores reales
// y Node guardan Blobs en IndexedDB sin problema, así que esta prueba usa el entorno node.
import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  __resetAudioStoreForTests,
  deleteRecording,
  loadRecording,
  pendingAudioKey,
  saveRecording,
} from './audioStore'

describe('audioStore (IndexedDB)', () => {
  beforeEach(() => __resetAudioStoreForTests())

  it('arma las claves por lote, índice y variante', () => {
    expect(pendingAudioKey('lote-1', 7)).toBe('audio:lote-1:7')
    expect(pendingAudioKey('lote-1', 7, 0)).toBe('audio:lote-1:7_v0')
  })

  it('guarda, recupera y borra una grabación', async () => {
    const key = pendingAudioKey('lote-1', 3)
    const blob = new Blob(['abc'], { type: 'audio/mp4' })
    expect(await saveRecording(key, { blob, durationSeg: 2.5, contentType: 'audio/mp4' })).toBe(true)

    const loaded = await loadRecording(key)
    expect(loaded?.durationSeg).toBe(2.5)
    expect(loaded?.contentType).toBe('audio/mp4')
    expect(loaded?.blob.size).toBe(3)

    await deleteRecording(key)
    expect(await loadRecording(key)).toBeNull()
  })
})
