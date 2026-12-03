import { beforeEach, describe, expect, it } from 'vitest'
import { clearCard, getIdempotencyKey, getRespuestaId, loadDraft, newUuid, saveDraft } from './idempotency'

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

describe('idempotency', () => {
  beforeEach(() => localStorage.clear())

  it('genera UUID v4', () => {
    expect(newUuid()).toMatch(UUID_V4)
  })

  it('reutiliza la misma clave y respuesta_id en cada reintento de la misma tarjeta', () => {
    const key = getIdempotencyKey('lote-1', 2)
    expect(getIdempotencyKey('lote-1', 2)).toBe(key)
    expect(getIdempotencyKey('lote-1', 3)).not.toBe(key)
    expect(getRespuestaId('lote-1', 2)).toBe(getRespuestaId('lote-1', 2))
    expect(localStorage.getItem('idempotency:lote-1:2')).toBe(key)
  })

  it('guarda y recupera el borrador, y limpia todo al confirmar', () => {
    saveDraft('lote-1', 6, { traduccion: 'uma', variantes: [], comentario: 'x', variantesAbiertas: false })
    expect(loadDraft('lote-1', 6)?.traduccion).toBe('uma')
    getIdempotencyKey('lote-1', 6)
    clearCard('lote-1', 6)
    expect(loadDraft('lote-1', 6)).toBeNull()
    expect(localStorage.getItem('idempotency:lote-1:6')).toBeNull()
  })
})
