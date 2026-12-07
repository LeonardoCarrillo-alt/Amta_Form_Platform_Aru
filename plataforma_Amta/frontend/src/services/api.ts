/**
 * Cliente HTTP de la API (design.md §6.3 `api.ts`).
 * - baseURL desde VITE_API_BASE_URL.
 * - Token JWT en Authorization: Bearer. T3.4 registra el proveedor real con
 *   `setAuthTokenProvider(() => fetchAuthSession()...)`.
 * - Reintenta ante 5xx o fallo de red: 3 intentos más, con espera 1 s, 2 s, 4 s.
 */
import { uploadAudio } from './s3'
import type {
  AruApi,
  BatchSize,
  Me,
  CreatedBatch,
  CurrentBatch,
  ResponsePayload,
  SavedResponse,
  UploadUrlRequest,
} from './types'
import type { PresignedPost } from './s3'

export class ApiError extends Error {
  readonly status: number
  readonly code: string

  constructor(status: number, code: string, message?: string) {
    super(message ?? code)
    this.name = 'ApiError'
    this.status = status
    this.code = code
  }
}

type TokenProvider = () => Promise<string | null>
let tokenProvider: TokenProvider = async () => null

export function setAuthTokenProvider(provider: TokenProvider): void {
  tokenProvider = provider
}

export const RETRY_DELAYS_MS = [1000, 2000, 4000]

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT'
  body?: unknown
  headers?: Record<string, string>
  fetchImpl?: typeof fetch
  sleep?: (ms: number) => Promise<void>
  baseUrl?: string
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const {
    method = 'GET',
    body,
    headers = {},
    fetchImpl = fetch,
    sleep = defaultSleep,
    baseUrl = import.meta.env.VITE_API_BASE_URL ?? '',
  } = options

  const token = await tokenProvider()
  const init: RequestInit = {
    method,
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  }

  for (let attempt = 0; ; attempt++) {
    let response: Response
    try {
      response = await fetchImpl(`${baseUrl}${path}`, init)
    } catch {
      if (attempt < RETRY_DELAYS_MS.length) {
        await sleep(RETRY_DELAYS_MS[attempt])
        continue
      }
      throw new ApiError(0, 'network', 'No hay conexión con el servidor.')
    }

    if (response.status >= 500 && attempt < RETRY_DELAYS_MS.length) {
      await sleep(RETRY_DELAYS_MS[attempt])
      continue
    }

    const text = await response.text()
    const data = text ? safeJson(text) : null
    if (!response.ok) {
      const code = (data as { error?: string } | null)?.error ?? `http_${response.status}`
      throw new ApiError(response.status, code, (data as { message?: string } | null)?.message)
    }
    return data as T
  }
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

/** Implementación real contra API Gateway. */
export const httpApi: AruApi = {
  getMe() {
    return apiRequest<Me>('/me')
  },
  postConsent(version: string) {
    return apiRequest<{ fecha: string }>('/consent', { method: 'POST', body: { version } })
  },
  async getCurrentBatch() {
    try {
      return await apiRequest<CurrentBatch>('/batches/current')
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) return null
      throw error
    }
  },
  createBatch(tamano: BatchSize) {
    return apiRequest<CreatedBatch>('/batches', { method: 'POST', body: { tamano } })
  },
  getUploadUrl(request: UploadUrlRequest) {
    return apiRequest<PresignedPost>('/audio-upload-url', { method: 'POST', body: request })
  },
  uploadAudio(post: PresignedPost, blob: Blob) {
    return uploadAudio(post, blob)
  },
  postResponse(payload: ResponsePayload, idempotencyKey: string) {
    return apiRequest<SavedResponse>('/responses', {
      method: 'POST',
      body: payload,
      headers: { 'Idempotency-Key': idempotencyKey },
    })
  },
}
