/**
 * Detección del formato de audio que el navegador puede grabar.
 *
 * El backend (POST /audio-upload-url) solo acepta `audio/webm` o `audio/mp4`
 * como `content_type`. Chrome/Android graban WebM con Opus y Safari/iOS
 * graban MP4 con AAC, así que probamos en ese orden y devolvemos tanto el
 * mimeType exacto para MediaRecorder como el tipo base que espera la API.
 */

export type AudioContentType = 'audio/webm' | 'audio/mp4'

export interface AudioFormat {
  /** Valor que se pasa a `new MediaRecorder(stream, { mimeType })`. */
  mimeType: string
  /** Tipo base aceptado por la API y usado como Content-Type en S3. */
  contentType: AudioContentType
  /** Extensión de archivo correspondiente. */
  extension: 'webm' | 'mp4'
}

const CANDIDATES: AudioFormat[] = [
  { mimeType: 'audio/webm;codecs=opus', contentType: 'audio/webm', extension: 'webm' },
  { mimeType: 'audio/webm', contentType: 'audio/webm', extension: 'webm' },
  { mimeType: 'audio/mp4;codecs=mp4a.40.2', contentType: 'audio/mp4', extension: 'mp4' },
  { mimeType: 'audio/mp4', contentType: 'audio/mp4', extension: 'mp4' },
]

interface MediaRecorderLike {
  isTypeSupported?: (mimeType: string) => boolean
}

/**
 * Devuelve el primer formato soportado o `null` si el navegador no puede
 * grabar audio (sin MediaRecorder o sin ninguno de los formatos aceptados).
 */
export function detectAudioFormat(
  recorder: MediaRecorderLike | undefined = globalThis.MediaRecorder,
): AudioFormat | null {
  if (!recorder || typeof recorder.isTypeSupported !== 'function') return null
  for (const candidate of CANDIDATES) {
    try {
      if (recorder.isTypeSupported(candidate.mimeType)) return candidate
    } catch {
      // Algunos navegadores lanzan con mimeTypes desconocidos: seguimos probando.
    }
  }
  return null
}

/**
 * Normaliza un mimeType arbitrario (p. ej. `audio/webm;codecs=opus` o
 * `audio/x-m4a`) al tipo base aceptado por la API, o `null` si no aplica.
 */
export function toContentType(mimeType: string): AudioContentType | null {
  const base = mimeType.split(';')[0].trim().toLowerCase()
  if (base === 'audio/webm' || base === 'video/webm') return 'audio/webm'
  if (base === 'audio/mp4' || base === 'video/mp4' || base === 'audio/x-m4a' || base === 'audio/aac') {
    return 'audio/mp4'
  }
  return null
}

/** Indica si el navegador permite grabar (contexto seguro + APIs disponibles). */
export function isRecordingSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    window.isSecureContext !== false &&
    typeof navigator !== 'undefined' &&
    !!navigator.mediaDevices?.getUserMedia &&
    detectAudioFormat() !== null
  )
}
