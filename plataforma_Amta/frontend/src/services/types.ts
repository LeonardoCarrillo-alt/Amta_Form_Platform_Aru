/** Tipos de los contratos de la API (specs/design.md §4.2 y §4.3, v1.4). */
import type { AudioContentType } from '../features/recorder/codec'
import type { PresignedPost } from './s3'

export type BatchSize = 10 | 20 | 50 | 100 | 500
export const BATCH_SIZES: BatchSize[] = [10, 20, 50, 100, 500]

/** Tiempo estimado por tamaño de lote (pantalla 03). */
export const BATCH_TIME_ESTIMATE: Record<BatchSize, string> = {
  10: '≈ 5 min',
  20: '≈ 10 min',
  50: '≈ 25 min',
  100: '≈ 50 min',
  500: '≈ 4 h',
}

export interface Card {
  palabra_id: string
  texto_es: string
  tipo: 'palabra' | 'frase'
  categoria: string
}

/** Respuesta de GET /batches/current. */
export interface CurrentBatch {
  lote_id: string
  indice_actual: number
  total: number
  partial: boolean
  tarjeta_actual: Card | null
}

/** Respuesta 201 de POST /batches. */
export interface CreatedBatch {
  lote_id: string
  total: number
  requested_size: number
  partial: boolean
  indice_actual: number
}

export interface UploadUrlRequest {
  respuesta_id: string
  lote_id: string
  palabra_id: string
  content_type: AudioContentType
  variante_index: number | null
}

export interface VariantPayload {
  texto: string
  region?: string
  /**
   * Propuesto: el contrato v1.4 solo define { texto, region }, pero F3.4 permite
   * audio opcional por variante (clave S3 `{respuesta_id}_v{n}`). Pendiente de
   * confirmar con LC; si el backend no lo acepta, se omite.
   */
  audio_key?: string
  duracion_audio_seg?: number
}

/** Body de POST /responses. */
export interface ResponsePayload {
  respuesta_id: string
  palabra_id: string
  lote_id: string
  saltada: boolean
  traduccion_aymara?: string
  audio_key?: string
  duracion_audio_seg?: number
  variantes?: VariantPayload[]
  comentario?: string
}

export interface SavedResponse {
  respuesta_id: string
  ya_existia?: boolean
}

/** Operaciones que necesitan las pantallas 03–05. */
export interface AruApi {
  /** `null` si no hay lote activo (404). */
  getCurrentBatch(): Promise<CurrentBatch | null>
  createBatch(tamano: BatchSize): Promise<CreatedBatch>
  getUploadUrl(request: UploadUrlRequest): Promise<PresignedPost>
  uploadAudio(post: PresignedPost, blob: Blob): Promise<{ audio_key: string }>
  postResponse(payload: ResponsePayload, idempotencyKey: string): Promise<SavedResponse>
}
