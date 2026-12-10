/**
 * Tipos de dominio y del modelo de datos de DynamoDB.
 *
 * Fuente: specs/design.md §3 (7 tablas) y specs/requirements.md.
 * No contiene lógica: solo enums, constantes y las formas de cada ítem.
 */

// ---------------------------------------------------------------------------
// Enums y constantes de dominio
// ---------------------------------------------------------------------------

export type Grupo = 'Admins' | 'Reviewers' | 'Collaborators';

export const GRUPOS: readonly Grupo[] = ['Admins', 'Reviewers', 'Collaborators'] as const;

/** Tamaños permitidos para un lote (F2.1). */
export const TAMANOS_LOTE = [10, 20, 50, 100, 500] as const;

export type TamanoLote = (typeof TAMANOS_LOTE)[number];

export type TipoLexico = 'palabra' | 'frase';

export type EstadoLexico = 'pendiente' | 'asignada' | 'completada' | 'rechazada';

export type EstadoVerificacion = 'nuevo' | 'verificado';

export type EstadoCuenta = 'activo' | 'suspendido';

export type EstadoLote =
  | 'provisionando'
  | 'activo'
  | 'completado'
  | 'vencido'
  | 'fallido'
  | 'fallido_compensado';

export type EstadoAsignacion = 'asignada' | 'respondida' | 'saltada' | 'liberada';

export type EstadoRevision = 'pendiente' | 'aprobada' | 'rechazada';

export type DecisionRevision = 'aprobada' | 'rechazada';

export type TipoRevision = 'manual' | 'automatica';

export type MotivoRechazo =
  | 'audio inaudible o con ruido'
  | 'error en el texto'
  | 'no corresponde a la frase'
  | 'otro';

export const MOTIVOS_RECHAZO: readonly MotivoRechazo[] = [
  'audio inaudible o con ruido',
  'error en el texto',
  'no corresponde a la frase',
  'otro',
] as const;

export const VARIANTES_DIALECTALES = ['La Paz', 'Oruro', 'Potosí', 'Cochabamba', 'otra'] as const;

export type VarianteDialectal = (typeof VARIANTES_DIALECTALES)[number];

/** Fecha en formato ISO 8601 UTC, por ejemplo `2026-12-01T10:00:00.000Z`. */
export type IsoDateString = string;

/** Marcador de autor para las aprobaciones automáticas (DP-8). */
export const REVISOR_SISTEMA = 'SYSTEM';

// ---------------------------------------------------------------------------
// Tabla Lexico_Base — PK: palabra_id
// ---------------------------------------------------------------------------

export interface LexicoItem {
  palabra_id: string;
  texto_es: string;
  tipo: TipoLexico;
  categoria: string;
  estado: EstadoLexico;
  /** Respuestas de texto con estado_revision = "aprobada". */
  aprobadas_texto: number;
  /** Respuestas de audio con estado_revision = "aprobada". */
  aprobadas_audio: number;
  /** Reservas vigentes (asignaciones en estado "asignada"). */
  reservas_activas: number;
  creado_en: IsoDateString;
}

// ---------------------------------------------------------------------------
// Tabla Usuarios — PK: user_id (= Speaker_UUID)
// ---------------------------------------------------------------------------

export interface UsuarioItem {
  user_id: string;
  cognito_sub: string;
  /** Dato personal. Nunca sale de esta tabla hacia la API/exportación. */
  email?: string;
  /** Dato personal. Nunca sale de esta tabla hacia la API/exportación. */
  nombre?: string;
  grupo: Grupo;
  variante_dialectal?: VarianteDialectal | string | null;
  forma_aprendizaje?: string | null;
  consentimiento_version?: string | null;
  consentimiento_fecha?: IsoDateString | null;
  estado_verificacion: EstadoVerificacion;
  estado_cuenta: EstadoCuenta;
  /** lote_id del lote activo; se usa como bloqueo atómico. */
  active_batch_id: string | null;
  primeras_revisiones_completadas: number;
  primeras_aprobadas: number;
  /** Contador de ciclos de verificación; inicia en 1 (F10.6). */
  orden_verificacion_ciclo: number;
  total_aportes: number;
  total_aprobados: number;
  /** Contador cíclico 0-9 para el muestreo de colaboradores verificados. */
  muestreo_contador: number;
}

// ---------------------------------------------------------------------------
// Tabla Lotes — PK: lote_id
// ---------------------------------------------------------------------------

export interface LoteItem {
  lote_id: string;
  user_id: string;
  palabra_ids: string[];
  /** Tamaño solicitado por el colaborador; permite calcular `partial` (F2.4). */
  requested_size: number;
  /** Cantidad de elementos cuya reserva ya fue adquirida en Lexico_Base. */
  palabras_adquiridas: number;
  /** Índice 0-based de la próxima tarjeta pendiente. */
  indice_actual: number;
  estado: EstadoLote;
  ultima_actividad: IsoDateString;
  creado_en: IsoDateString;
}

// ---------------------------------------------------------------------------
// Tabla Asignaciones — PK: user_id · SK: palabra_id
// ---------------------------------------------------------------------------

export interface AsignacionItem {
  user_id: string;
  palabra_id: string;
  lote_id: string;
  estado: EstadoAsignacion;
  asignado_en: IsoDateString;
}

// ---------------------------------------------------------------------------
// Tabla Respuestas — PK: respuesta_id (UUID v4 generado por el frontend)
// ---------------------------------------------------------------------------

export interface VarianteRespuesta {
  texto: string;
  region?: string;
  audio_key?: string;
  duracion_audio_seg?: number;
}

export interface RespuestaItem {
  respuesta_id: string;
  palabra_id: string;
  speaker_uuid: string;
  lote_id: string;
  texto_es: string;
  /** Ausente si saltada = true. */
  traduccion_aymara?: string;
  /** Ausente si saltada = true. */
  audio_key?: string;
  /** Ausente si saltada = true. */
  duracion_audio_seg?: number;
  variantes?: VarianteRespuesta[];
  comentario?: string;
  saltada: boolean;
  /** Ausente si saltada = true. */
  estado_revision?: EstadoRevision;
  /** Expiración de la reserva de auditoría (ISO 8601). */
  en_revision_hasta?: IsoDateString;
  /** Speaker_UUID del revisor que tiene la reserva. */
  en_revision_por?: string;
  /** Desnormalizado de Usuarios.variante_dialectal. */
  variante_dialectal?: string;
  /** Desnormalizado de Lexico_Base.tipo. */
  tipo?: TipoLexico;
  /** Desnormalizado de Lexico_Base.categoria. */
  categoria?: string;
  /** Secuencia de la respuesta para el colaborador (1, 2, 3…). */
  orden_colaborador?: number;
  /** Ciclo de verificación al que pertenece la respuesta. */
  ciclo_verificacion?: number;
  /** true si ya se contabilizó en la verificación inicial (F10.2). */
  contada_en_verificacion?: boolean;
  timestamp: IsoDateString;
}

// ---------------------------------------------------------------------------
// Tabla Revisiones — PK: revision_id (solo inserción)
// ---------------------------------------------------------------------------

export interface RevisionItem {
  revision_id: string;
  respuesta_id: string;
  /** Speaker_UUID del revisor, o "SYSTEM" para aprobaciones automáticas. */
  revisor_id: string;
  decision: DecisionRevision;
  tipo_revision: TipoRevision;
  /** Obligatorio si decision = "rechazada". */
  motivo?: MotivoRechazo;
  /** Obligatorio si rechazada, opcional si aprobada. */
  comentario?: string;
  /** Estado de la respuesta antes de esta decisión. */
  estado_anterior?: EstadoRevision;
  fecha: IsoDateString;
  /** Desnormalizado de Respuestas.categoria para filtros del historial. */
  categoria?: string;
  /** Desnormalizado de Respuestas.texto_es para búsqueda por frase. */
  texto_es?: string;
  /** Desnormalizado de Respuestas.speaker_uuid para filtrar por colaborador. */
  speaker_uuid?: string;
}

// ---------------------------------------------------------------------------
// Tabla Idempotency — PK: idempotency_key
// ---------------------------------------------------------------------------

export interface IdempotencyItem {
  idempotency_key: string;
  respuesta_id: string;
  /** SHA-256 hexadecimal del body de la solicitud. */
  request_hash: string;
  /** Unix epoch seconds. DynamoDB TTL exige tipo numérico. */
  expires_at: number;
}

// ---------------------------------------------------------------------------
// Nombres lógicos de las tablas
// ---------------------------------------------------------------------------

export type NombreTabla =
  | 'lexico'
  | 'usuarios'
  | 'lotes'
  | 'respuestas'
  | 'revisiones'
  | 'asignaciones'
  | 'idempotency';
