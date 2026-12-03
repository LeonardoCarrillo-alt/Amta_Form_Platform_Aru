/**
 * Claves y borradores por tarjeta en localStorage (design.md §6.3):
 *   idempotency:{lote_id}:{indice}  → Idempotency-Key de POST /responses
 *   respuesta_id:{lote_id}:{indice} → UUID generado antes de pedir la URL firmada
 *   draft:{lote_id}:{indice}        → borrador de la tarjeta
 * Se reutilizan en cada reintento y se borran al recibir 201.
 */

export interface CardDraft {
  traduccion: string
  /** `id` es local (estable para la UI y el respaldo del audio); no se envía a la API. */
  variantes: { id: string; texto: string; region: string }[]
  comentario: string
  variantesAbiertas: boolean
}

export const emptyDraft = (): CardDraft => ({
  traduccion: '',
  variantes: [],
  comentario: '',
  variantesAbiertas: false,
})

export function newUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  // Respaldo RFC 4122 v4 para navegadores sin randomUUID (p. ej. http en iOS antiguo).
  const bytes = new Uint8Array(16)
  crypto.getRandomValues(bytes)
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

const keys = (loteId: string, indice: number) => ({
  idem: `idempotency:${loteId}:${indice}`,
  respuesta: `respuesta_id:${loteId}:${indice}`,
  draft: `draft:${loteId}:${indice}`,
})

function get(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function set(key: string, value: string): void {
  try {
    localStorage.setItem(key, value)
  } catch {
    // Almacenamiento lleno o bloqueado: seguimos con el valor en memoria.
  }
}

function getOrCreate(key: string): string {
  const existing = get(key)
  if (existing) return existing
  const value = newUuid()
  set(key, value)
  return value
}

export function getIdempotencyKey(loteId: string, indice: number): string {
  return getOrCreate(keys(loteId, indice).idem)
}

export function getRespuestaId(loteId: string, indice: number): string {
  return getOrCreate(keys(loteId, indice).respuesta)
}

export function loadDraft(loteId: string, indice: number): CardDraft | null {
  const raw = get(keys(loteId, indice).draft)
  if (!raw) return null
  try {
    return { ...emptyDraft(), ...(JSON.parse(raw) as Partial<CardDraft>) }
  } catch {
    return null
  }
}

export function saveDraft(loteId: string, indice: number, draft: CardDraft): void {
  set(keys(loteId, indice).draft, JSON.stringify(draft))
}

/** Se llama al confirmar el guardado (201) de la tarjeta. */
export function clearCard(loteId: string, indice: number): void {
  const k = keys(loteId, indice)
  try {
    localStorage.removeItem(k.idem)
    localStorage.removeItem(k.respuesta)
    localStorage.removeItem(k.draft)
  } catch {
    // ignorar
  }
}
