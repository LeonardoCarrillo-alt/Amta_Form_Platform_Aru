/**
 * Subida directa de audio a S3 con presigned POST (design.md §4.3 y §6.3).
 *
 * Flujo: POST /audio-upload-url devuelve `{ url, fields, audio_key }`; aquí se
 * arma un FormData con TODOS los `fields` primero y el Blob al final en el
 * campo `file` (S3 ignora los campos que vienen después del archivo) y se
 * envía con fetch directamente al bucket. Esta función nunca modifica ni
 * descarta el Blob: si falla, quien llama lo conserva para reintentar.
 */

export interface PresignedPost {
  url: string
  fields: Record<string, string>
  audio_key: string
}

/** Límite de la política de la presigned POST (`content-length-range` 1–10 MB). */
export const MAX_AUDIO_BYTES = 10 * 1024 * 1024

export type S3UploadErrorCode =
  | 'too_large'
  | 'empty'
  | 'expired'
  | 'forbidden'
  | 'rejected'
  | 'server'
  | 'network'
  | 'aborted'

export const S3_UPLOAD_ERROR_MESSAGES: Record<S3UploadErrorCode, string> = {
  too_large: 'El audio pesa más de 10 MB y no se puede subir. Graba de nuevo una versión más corta.',
  empty: 'El audio está vacío. Graba de nuevo.',
  expired: 'El permiso para subir el audio venció. Pulsa «Reintentar» para pedir uno nuevo.',
  forbidden: 'El servidor rechazó la subida del audio. Pulsa «Reintentar».',
  rejected: 'El servidor rechazó el audio. Pulsa «Reintentar» o vuelve a grabar.',
  server: 'El servidor de audios no respondió bien. Tu grabación sigue guardada: pulsa «Reintentar».',
  network: 'No hay conexión. Tu grabación sigue guardada: pulsa «Reintentar» cuando vuelva la señal.',
  aborted: 'La subida se canceló.',
}

export class S3UploadError extends Error {
  readonly code: S3UploadErrorCode
  readonly status?: number
  /** Verdadero si tiene sentido reintentar con el mismo Blob. */
  readonly retryable: boolean

  constructor(code: S3UploadErrorCode, status?: number) {
    super(S3_UPLOAD_ERROR_MESSAGES[code])
    this.name = 'S3UploadError'
    this.code = code
    this.status = status
    this.retryable = code !== 'too_large' && code !== 'empty' && code !== 'aborted'
  }
}

/** Construye el FormData: `fields` en el orden recibido y luego `file`. */
export function buildUploadFormData(post: PresignedPost, blob: Blob): FormData {
  const form = new FormData()
  for (const [name, value] of Object.entries(post.fields)) {
    form.append(name, value)
  }
  const fileName = post.audio_key.split('/').pop() || 'audio'
  form.append('file', blob, fileName)
  return form
}

/** Traduce la respuesta de error XML de S3 a un código propio. */
export function classifyS3Error(status: number, body: string): S3UploadErrorCode {
  if (/EntityTooLarge/i.test(body)) return 'too_large'
  if (/EntityTooSmall/i.test(body)) return 'empty'
  if (status === 403 && /expired/i.test(body)) return 'expired'
  if (status === 403) return 'forbidden'
  if (status >= 500) return 'server'
  return 'rejected'
}

export interface UploadOptions {
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}

/**
 * Sube el Blob a S3. Resuelve con el `audio_key` (para POST /responses) o
 * lanza `S3UploadError`. S3 responde 204 por defecto en una POST correcta.
 */
export async function uploadAudio(
  post: PresignedPost,
  blob: Blob,
  { signal, fetchImpl = fetch }: UploadOptions = {},
): Promise<{ audio_key: string }> {
  if (blob.size === 0) throw new S3UploadError('empty')
  if (blob.size > MAX_AUDIO_BYTES) throw new S3UploadError('too_large')

  let response: Response
  try {
    response = await fetchImpl(post.url, {
      method: 'POST',
      body: buildUploadFormData(post, blob),
      signal,
    })
  } catch (error) {
    if ((error as { name?: string } | null)?.name === 'AbortError') throw new S3UploadError('aborted')
    throw new S3UploadError('network')
  }

  if (response.ok) return { audio_key: post.audio_key }

  let body = ''
  try {
    body = await response.text()
  } catch {
    body = ''
  }
  throw new S3UploadError(classifyS3Error(response.status, body), response.status)
}
