import { describe, expect, it, vi } from 'vitest'
import { ApiError, RETRY_DELAYS_MS, apiRequest } from './api'

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })

describe('apiRequest', () => {
  it('reintenta ante 5xx con espera 1 s, 2 s, 4 s', async () => {
    const sleep = vi.fn().mockResolvedValue(undefined)
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(json(503, {}))
      .mockResolvedValueOnce(json(500, {}))
      .mockResolvedValueOnce(json(200, { ok: true }))
    await expect(apiRequest('/x', { fetchImpl, sleep, baseUrl: '' })).resolves.toEqual({ ok: true })
    expect(fetchImpl).toHaveBeenCalledTimes(3)
    expect(sleep.mock.calls.map((c) => c[0])).toEqual(RETRY_DELAYS_MS.slice(0, 2))
  })

  it('se rinde tras 3 reintentos y no reintenta 4xx', async () => {
    const sleep = vi.fn().mockResolvedValue(undefined)
    const down = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'))
    await expect(apiRequest('/x', { fetchImpl: down, sleep, baseUrl: '' })).rejects.toMatchObject({ code: 'network' })
    expect(down).toHaveBeenCalledTimes(4)

    const bad = vi.fn().mockResolvedValue(json(409, { error: 'lote_activo_existente' }))
    const error = await apiRequest('/x', { fetchImpl: bad, sleep, baseUrl: '' }).catch((e) => e)
    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ status: 409, code: 'lote_activo_existente' })
    expect(bad).toHaveBeenCalledTimes(1)
  })

  it('envía el Idempotency-Key y el cuerpo JSON', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(json(201, { respuesta_id: 'r1' }))
    await apiRequest('/responses', { method: 'POST', body: { a: 1 }, headers: { 'Idempotency-Key': 'k1' }, fetchImpl, baseUrl: 'https://api' })
    const [url, init] = fetchImpl.mock.calls[0]
    expect(url).toBe('https://api/responses')
    expect(init.headers['Idempotency-Key']).toBe('k1')
    expect(JSON.parse(init.body)).toEqual({ a: 1 })
  })
})
