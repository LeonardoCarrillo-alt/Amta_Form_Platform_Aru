/**
 * Contratos de las rutas de administración (design.md §4.4–§4.8), alineados
 * con los tipos reales de las Lambdas en backend/src/functions/*.
 */

// --- Léxico (T2.4) -----------------------------------------------------------
export type EstadoLexico = 'pendiente' | 'asignada' | 'completada' | 'rechazada'
export type TipoLexico = 'palabra' | 'frase'
export const ESTADOS_LEXICO: EstadoLexico[] = ['pendiente', 'asignada', 'completada', 'rechazada']

export interface LexiconItem {
  palabra_id: string
  texto_es: string
  tipo: TipoLexico
  categoria: string
  estado: EstadoLexico
  aprobadas_texto: number
  aprobadas_audio: number
  reservas_activas: number
  creado_en: string
}

export interface Page<T> {
  items: T[]
  next_token: string | null
}

export interface LexiconQuery {
  estado?: EstadoLexico
  tipo?: TipoLexico
  categoria?: string
  limit?: number
  next_token?: string
}

export interface ImportError {
  fila: number
  campo?: string
  motivo: string
}

export interface ImportResult {
  importadas: number
  rechazadas: number
  errores: ImportError[]
}

// --- Revisiones (T4.1) -------------------------------------------------------
export type Decision = 'aprobada' | 'rechazada'
export type EstadoRevision = 'pendiente' | Decision

export type MotivoRechazo = 'audio inaudible o con ruido' | 'error en el texto' | 'no corresponde a la frase' | 'otro'
export const MOTIVOS_RECHAZO: { value: MotivoRechazo; label: string }[] = [
  { value: 'audio inaudible o con ruido', label: 'Audio inaudible o con ruido' },
  { value: 'error en el texto', label: 'Error en el texto' },
  { value: 'no corresponde a la frase', label: 'No corresponde a la frase' },
  { value: 'otro', label: 'Otro' },
]

export interface SampleVariant {
  texto: string
  region?: string
  audio_key?: string
  duracion_audio_seg?: number
  audio_url?: string
}

/** Respuesta de GET /review/next y POST /reviews/{id}/reserve. */
export interface ReviewSample {
  respuesta_id: string
  palabra_id: string
  speaker_uuid: string
  lote_id: string
  texto_es: string
  traduccion_aymara?: string
  audio_key?: string
  audio_url?: string
  duracion_audio_seg?: number
  variantes?: SampleVariant[]
  comentario?: string
  estado_revision?: EstadoRevision
  variante_dialectal?: string
  tipo?: TipoLexico
  categoria?: string
  orden_colaborador?: number
  timestamp: string
  en_revision_hasta?: string
}

export interface ReviewInput {
  respuesta_id: string
  decision: Decision
  motivo?: MotivoRechazo
  comentario?: string
}

/** Fila de GET /reviews (tabla Revisiones). */
export interface Revision {
  revision_id: string
  respuesta_id: string
  revisor_id: string
  decision: Decision
  tipo_revision: 'manual' | 'automatica'
  motivo?: MotivoRechazo
  comentario?: string
  estado_anterior?: EstadoRevision
  fecha: string
  categoria?: string
  texto_es?: string
  speaker_uuid?: string
}

export interface ReviewsQuery {
  revisor_id?: string
  decision?: Decision
  motivo?: MotivoRechazo
  categoria?: string
  fecha_desde?: string
  fecha_hasta?: string
  respuesta_id?: string
  busqueda_frase?: string
  colaborador_id?: string
  limit?: number
  next_token?: string
}

// --- Colaboradores (T2.5) ----------------------------------------------------
export type EstadoVerificacion = 'nuevo' | 'verificado'
export type EstadoCuenta = 'activo' | 'suspendido'

export interface UserRow {
  user_id: string
  grupo: string
  variante_dialectal: string | null
  estado_verificacion: EstadoVerificacion
  estado_cuenta: EstadoCuenta
  total_aportes: number
  total_aprobados: number
}

export interface UsersQuery {
  estado_verificacion?: EstadoVerificacion
  estado_cuenta?: EstadoCuenta
  limit?: number
  next_token?: string
}

export type UserChange = { estado_verificacion: EstadoVerificacion } | { estado_cuenta: EstadoCuenta }

export interface UserUpdateResult {
  user_id: string
  estado_verificacion: EstadoVerificacion
  estado_cuenta: EstadoCuenta
}

// --- Métricas (T6.1) ---------------------------------------------------------
export interface Metrics {
  total_muestras_meta: number
  aprobadas: number
  pendientes_revision: number
  colaboradores_activos_hoy: number
  duracion_total_audio_seg: number
  por_variante: Record<string, number>
  por_categoria: Record<string, number>
  por_tipo: Record<string, number>
}

// --- Exportación (T6.2) ------------------------------------------------------
export type ExportFormat = 'csv' | 'jsonl'
export type ExportState = 'pendiente' | 'procesando' | 'completado' | 'error'

export interface ExportJobStatus {
  estado: ExportState
  download_url?: string
  s3_key?: string
  total_registros?: number
  progreso?: number
  mensaje?: string
}

export interface AdminApi {
  listLexicon(query: LexiconQuery): Promise<Page<LexiconItem>>
  createLexicon(input: { texto_es: string; tipo: TipoLexico; categoria: string }): Promise<{ palabra_id: string }>
  importLexicon(file: File): Promise<ImportResult>
  setLexiconState(palabraId: string, estado: 'pendiente' | 'rechazada'): Promise<{ palabra_id: string; estado: EstadoLexico }>

  /** `null` si no hay muestras pendientes (204). */
  getNextReview(): Promise<ReviewSample | null>
  reserveReview(respuestaId: string): Promise<ReviewSample>
  /** Solo lectura (Historial): la muestra con audio, sin reservarla. */
  getReviewSample(respuestaId: string): Promise<ReviewSample>
  postReview(input: ReviewInput): Promise<{ revision_id: string }>
  listReviews(query: ReviewsQuery): Promise<Page<Revision>>

  listUsers(query: UsersQuery): Promise<Page<UserRow>>
  updateUser(userId: string, change: UserChange): Promise<UserUpdateResult>

  getMetrics(): Promise<Metrics>

  createExport(input: { formato: ExportFormat; solo_aprobadas: boolean }): Promise<{ job_id: string; estado: ExportState }>
  getExport(jobId: string): Promise<ExportJobStatus>
}
