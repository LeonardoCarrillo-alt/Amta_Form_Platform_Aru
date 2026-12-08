/**
 * API simulada para desarrollar y presentar el frontend mientras el backend
 * (T3.1, T3.3, T2.3) no está desplegado. Respeta los mismos contratos que
 * `httpApi` y guarda su estado en localStorage, así que el avance sobrevive a
 * recargar o cerrar el navegador, igual que con el backend real.
 *
 * Incluye un interruptor "API caída" para la demostración de la Entrega 1:
 * mientras está activo, todas las llamadas fallan como si no hubiera conexión.
 */
import { saveRecording } from '../features/recorder/audioStore'
import { MOCK_AUDIO_PREFIX, createMockAdminApi, resetMockAdmin, type MockResponseRecord } from './admin/mockAdminApi'
import { ApiError } from './api'
import { mockAddGroup } from './auth/mockAuth'
import type { PresignedPost } from './s3'
import type {
  AruApi,
  BatchSize,
  Card,
  CreatedBatch,
  CurrentBatch,
  Me,
  ResponsePayload,
  SavedResponse,
  UploadUrlRequest,
} from './types'

const DB_KEY = 'aru-mock:db'
const DOWN_KEY = 'aru-mock:api-caida'
const DELAY_MS = 350

export const MOCK_BANK: Card[] = [
  ['Buenos días.', 'Saludos', 'frase'],
  ['¿Cómo estás?', 'Saludos', 'frase'],
  ['Gracias por tu ayuda.', 'Saludos', 'frase'],
  ['Hasta mañana.', 'Saludos', 'frase'],
  ['casa', 'Hogar', 'palabra'],
  ['¿Dónde está tu casa?', 'Hogar', 'frase'],
  ['La puerta está abierta.', 'Hogar', 'frase'],
  ['Mi madre cocina papa.', 'Familia', 'frase'],
  ['Mi hermano trabaja en el campo.', 'Familia', 'frase'],
  ['abuela', 'Familia', 'palabra'],
  ['agua', 'Naturaleza', 'palabra'],
  ['El sol sale temprano.', 'Naturaleza', 'frase'],
  ['Hoy hace mucho frío.', 'Naturaleza', 'frase'],
  ['montaña', 'Naturaleza', 'palabra'],
  ['El lago es muy grande.', 'Naturaleza', 'frase'],
  ['Quiero comer quinua.', 'Comida', 'frase'],
  ['El pan está caliente.', 'Comida', 'frase'],
  ['chuño', 'Comida', 'palabra'],
  ['¿Cuánto cuesta esto?', 'Vida cotidiana', 'frase'],
  ['Vamos al mercado.', 'Vida cotidiana', 'frase'],
  ['Mañana iremos a la feria.', 'Vida cotidiana', 'frase'],
  ['No entiendo, repite por favor.', 'Vida cotidiana', 'frase'],
  ['Los niños juegan en la escuela.', 'Vida cotidiana', 'frase'],
  ['caminar', 'Verbos', 'palabra'],
  ['dormir', 'Verbos', 'palabra'],
  ['Estoy cansado.', 'Vida cotidiana', 'frase'],
  ['La llama come pasto.', 'Naturaleza', 'frase'],
  ['Mi padre teje un aguayo.', 'Familia', 'frase'],
  ['Tengo tres hijos.', 'Familia', 'frase'],
  ['Va a llover esta tarde.', 'Naturaleza', 'frase'],
].map(([texto_es, categoria, tipo], i) => ({
  palabra_id: `mock-${String(i + 1).padStart(3, '0')}`,
  texto_es,
  categoria,
  tipo: tipo as Card['tipo'],
}))

interface MockLote {
  lote_id: string
  palabra_ids: string[]
  requested_size: number
  indice_actual: number
}

interface MockDb {
  usuario: { user_id: string; consentimiento_version: string | null; consentimiento_fecha: string | null } | null
  lote: MockLote | null
  usados: string[]
  respuestas: Record<string, { payload: ResponsePayload; respuesta_id: string; timestamp?: string }>
}

const emptyDb = (): MockDb => ({ usuario: null, lote: null, usados: [], respuestas: {} })

function readDb(): MockDb {
  try {
    const raw = localStorage.getItem(DB_KEY)
    return raw ? { ...emptyDb(), ...(JSON.parse(raw) as MockDb) } : emptyDb()
  } catch {
    return emptyDb()
  }
}

function writeDb(db: MockDb): void {
  try {
    localStorage.setItem(DB_KEY, JSON.stringify(db))
  } catch {
    // Sin almacenamiento: la simulación funciona solo en memoria de esta pestaña.
  }
}

export function isMockApiDown(): boolean {
  try {
    return localStorage.getItem(DOWN_KEY) === '1'
  } catch {
    return false
  }
}

export function setMockApiDown(down: boolean): void {
  try {
    if (down) localStorage.setItem(DOWN_KEY, '1')
    else localStorage.removeItem(DOWN_KEY)
  } catch {
    // ignorar
  }
}

/** Borra el estado simulado (lotes y respuestas). */
export function resetMockApi(): void {
  try {
    localStorage.removeItem(DB_KEY)
    localStorage.removeItem(DOWN_KEY)
    localStorage.removeItem('aru-mock:sesion')
    resetMockAdmin()
  } catch {
    // ignorar
  }
}

/** Respuestas guardadas en la simulación (para depurar o mostrar en la demo). */
export function getMockResponses(): ResponsePayload[] {
  return Object.values(readDb().respuestas).map((r) => r.payload)
}

async function simulateNetwork(delayMs: number): Promise<void> {
  await new Promise((r) => setTimeout(r, delayMs))
  if (isMockApiDown()) throw new ApiError(0, 'network', 'No hay conexión con el servidor.')
}

const uuid = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(16)}-${Math.random().toString(16).slice(2)}`

function collaboratorResponses(): MockResponseRecord[] {
  const db = readDb()
  const speaker = db.usuario?.user_id ?? 'usuario-demo'
  return Object.values(db.respuestas).map((r) => ({
    respuesta_id: r.respuesta_id,
    speaker_uuid: speaker,
    payload: r.payload,
    timestamp: r.timestamp ?? new Date().toISOString(),
  }))
}

export function createMockApi({ delayMs = DELAY_MS }: { delayMs?: number } = {}): AruApi {
  const admin = createMockAdminApi({
    delayMs,
    simulateNetwork,
    bank: MOCK_BANK,
    collaboratorResponses,
    activeBatchIds: () => readDb().lote?.palabra_ids ?? [],
    newId: uuid,
    reviewerId: () => `revisor-${readDb().usuario?.user_id.slice(0, 8) ?? 'demo'}`,
  })
  return {
    ...admin,
    async getMe(): Promise<Me> {
      await simulateNetwork(delayMs)
      const db = readDb()
      if (!db.usuario) {
        db.usuario = { user_id: uuid(), consentimiento_version: null, consentimiento_fecha: null }
        writeDb(db)
      }
      // Equivale a AdminAddUserToGroup("Collaborators") de la Lambda me.
      mockAddGroup('Collaborators')
      const lote = db.lote
      return {
        user_id: db.usuario.user_id,
        grupo: 'Collaborators',
        variante_dialectal: null,
        consentimiento_aceptado: Boolean(db.usuario.consentimiento_version),
        estado_cuenta: 'activo',
        lote_activo: lote
          ? {
              lote_id: lote.lote_id,
              total: lote.palabra_ids.length,
              partial: lote.palabra_ids.length < lote.requested_size,
              indice_actual: lote.indice_actual,
            }
          : null,
      }
    },

    async postConsent(version: string): Promise<{ fecha: string }> {
      await simulateNetwork(delayMs)
      const db = readDb()
      if (!db.usuario) throw new ApiError(404, 'usuario_no_encontrado')
      if (db.usuario.consentimiento_version !== version || !db.usuario.consentimiento_fecha) {
        db.usuario = { ...db.usuario, consentimiento_version: version, consentimiento_fecha: new Date().toISOString() }
        writeDb(db)
      }
      return { fecha: db.usuario.consentimiento_fecha! }
    },

    async getCurrentBatch(): Promise<CurrentBatch | null> {
      await simulateNetwork(delayMs)
      const { lote } = readDb()
      if (!lote) return null
      const id = lote.palabra_ids[lote.indice_actual]
      return {
        lote_id: lote.lote_id,
        indice_actual: lote.indice_actual,
        total: lote.palabra_ids.length,
        partial: lote.palabra_ids.length < lote.requested_size,
        tarjeta_actual: MOCK_BANK.find((c) => c.palabra_id === id) ?? null,
      }
    },

    async createBatch(tamano: BatchSize): Promise<CreatedBatch> {
      await simulateNetwork(delayMs)
      const db = readDb()
      if (db.lote) throw new ApiError(409, 'lote_activo_existente')
      let disponibles = MOCK_BANK.filter((c) => !db.usados.includes(c.palabra_id))
      if (disponibles.length === 0) {
        // En la simulación el banco se recicla para poder seguir probando.
        db.usados = []
        disponibles = MOCK_BANK
      }
      const elegidas = disponibles.slice(0, tamano).map((c) => c.palabra_id)
      db.lote = { lote_id: uuid(), palabra_ids: elegidas, requested_size: tamano, indice_actual: 0 }
      db.usados.push(...elegidas)
      writeDb(db)
      return {
        lote_id: db.lote.lote_id,
        total: elegidas.length,
        requested_size: tamano,
        partial: elegidas.length < tamano,
        indice_actual: 0,
      }
    },

    async getUploadUrl(request: UploadUrlRequest): Promise<PresignedPost> {
      await simulateNetwork(delayMs / 2)
      const ext = request.content_type === 'audio/mp4' ? 'mp4' : 'webm'
      const suffix = request.variante_index == null ? '' : `_v${request.variante_index}`
      const key = `audios/speaker-demo/${request.respuesta_id}${suffix}.${ext}`
      return { url: 'mock://s3', fields: { key, 'Content-Type': request.content_type }, audio_key: key }
    },

    async uploadAudio(post: PresignedPost, blob: Blob): Promise<{ audio_key: string }> {
      await simulateNetwork(delayMs)
      // "S3" simulado: el audio queda en IndexedDB para que la auditoría lo reproduzca.
      void saveRecording(MOCK_AUDIO_PREFIX + post.audio_key, {
        blob,
        durationSeg: 0,
        contentType: post.audio_key.endsWith('.mp4') ? 'audio/mp4' : 'audio/webm',
      })
      return { audio_key: post.audio_key }
    },

    async postResponse(payload: ResponsePayload, idempotencyKey: string): Promise<SavedResponse> {
      await simulateNetwork(delayMs)
      const db = readDb()
      const previa = db.respuestas[idempotencyKey]
      if (previa) return { respuesta_id: previa.respuesta_id, ya_existia: true }

      const lote = db.lote
      if (!lote || lote.lote_id !== payload.lote_id) throw new ApiError(404, 'lote_no_encontrado')
      if (lote.palabra_ids[lote.indice_actual] !== payload.palabra_id) {
        throw new ApiError(409, 'tarjeta_fuera_de_orden')
      }
      if (!payload.saltada && (!payload.traduccion_aymara?.trim() || !payload.audio_key)) {
        throw new ApiError(400, 'validacion', 'Faltan la traducción o el audio.')
      }

      db.respuestas[idempotencyKey] = { payload, respuesta_id: payload.respuesta_id, timestamp: new Date().toISOString() }
      lote.indice_actual += 1
      if (lote.indice_actual >= lote.palabra_ids.length) db.lote = null
      writeDb(db)
      return { respuesta_id: payload.respuesta_id }
    },
  }
}
