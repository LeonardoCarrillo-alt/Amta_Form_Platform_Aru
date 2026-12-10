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
import type {
  AdminApi,
  ExportJobStatus,
  ImportResult,
  LexiconItem,
  Metrics,
  Page,
  Revision,
  ReviewSample,
  UserRow,
  UserUpdateResult,
} from './admin/types'

/** Convierte un objeto de filtros en `?a=1&b=2`, omitiendo vacíos. */
export function toQuery(params: object): string {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue
    search.set(key, String(value))
  }
  const text = search.toString()
  return text ? `?${text}` : ''
}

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

type HeadersProvider = () => Record<string, string>
let extraHeadersProvider: HeadersProvider = () => ({})

/** Cabeceras extra en cada petición (modo local: `x-local-sub`, `x-local-groups`). */
export function setExtraHeadersProvider(provider: HeadersProvider): void {
  extraHeadersProvider = provider
}

export const RETRY_DELAYS_MS = [1000, 2000, 4000]

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT'
  body?: unknown
  /** Cuerpo sin serializar (p. ej. FormData); el navegador pone el Content-Type. */
  rawBody?: BodyInit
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
    rawBody,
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
      ...extraHeadersProvider(),
      ...headers,
    },
    body: rawBody ?? (body !== undefined ? JSON.stringify(body) : undefined),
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

/** Rutas de administración (Admins / Reviewers). */
export const httpAdminApi: AdminApi = {
  listLexicon: (query) => apiRequest<Page<LexiconItem>>(`/admin/lexicon${toQuery(query)}`),
  createLexicon: (input) => apiRequest('/admin/lexicon', { method: 'POST', body: input }),
  importLexicon(file) {
    const form = new FormData()
    form.append('file', file, file.name)
    return apiRequest<ImportResult>('/admin/lexicon/import', { method: 'POST', rawBody: form })
  },
  setLexiconState: (palabraId, estado) =>
    apiRequest(`/admin/lexicon/${encodeURIComponent(palabraId)}`, { method: 'PUT', body: { estado } }),

  getNextReview: () => apiRequest<ReviewSample | null>('/review/next'),
  reserveReview: (id) => apiRequest<ReviewSample>(`/reviews/${encodeURIComponent(id)}/reserve`, { method: 'POST' }),
  getReviewSample: (id) => apiRequest<ReviewSample>(`/reviews/${encodeURIComponent(id)}/sample`),
  postReview: (input) => apiRequest<{ revision_id: string }>('/reviews', { method: 'POST', body: input }),
  listReviews: (query) => apiRequest<Page<Revision>>(`/reviews${toQuery(query)}`),

  listUsers: (query) => apiRequest<Page<UserRow>>(`/admin/users${toQuery(query)}`),
  updateUser: (id, change) =>
    apiRequest<UserUpdateResult>(`/admin/users/${encodeURIComponent(id)}`, { method: 'PUT', body: change }),

  getMetrics: () => apiRequest<Metrics>('/admin/metrics'),

  createExport: (input) => apiRequest('/admin/export', { method: 'POST', body: input }),
  getExport: (jobId) => apiRequest<ExportJobStatus>(`/admin/export/${encodeURIComponent(jobId)}`),
}

/** Implementación real contra API Gateway. */
export const httpApi: AruApi = {
  ...httpAdminApi,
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
