import { describe, expect, it, vi } from 'vitest'
import {
  MAX_AUDIO_BYTES,
  S3UploadError,
  buildUploadFormData,
  classifyS3Error,
  uploadAudio,
  type PresignedPost,
} from './s3'

const post: PresignedPost = {
  url: 'https://aru-audio-123-dev.s3.amazonaws.com/',
  fields: {
    key: 'audios/spk-1/resp-1.webm',
    'Content-Type': 'audio/webm',
    Policy: 'cG9saWN5',
    'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
    'X-Amz-Credential': 'cred',
    'X-Amz-Date': '20261202T000000Z',
    'X-Amz-Signature': 'sig',
  },
  audio_key: 'audios/spk-1/resp-1.webm',
}

const audio = () => new Blob(['fake-audio-bytes'], { type: 'audio/webm' })

describe('buildUploadFormData', () => {
  it('incluye todos los fields en orden y el archivo al final en "file"', () => {
    const form = buildUploadFormData(post, audio())
    const entries = [...form.entries()]
    const names = entries.map(([name]) => name)
    expect(names).toEqual([...Object.keys(post.fields), 'file'])
    for (const [name, value] of Object.entries(post.fields)) {
      expect(form.get(name)).toBe(value)
    }
    const file = form.get('file') as File
    expect(file).toBeInstanceOf(Blob)
    expect(file.name).toBe('resp-1.webm')
    expect(file.size).toBe(audio().size)
  })
})

describe('uploadAudio', () => {
  it('hace POST a la URL de S3 y devuelve el audio_key con 204', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response(null, { status: 204 }))
    await expect(uploadAudio(post, audio(), { fetchImpl })).resolves.toEqual({ audio_key: post.audio_key })
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    const [url, init] = fetchImpl.mock.calls[0]
    expect(url).toBe(post.url)
    expect(init.method).toBe('POST')
    expect(init.body).toBeInstanceOf(FormData)
  })

  it('rechaza > 10 MB sin llamar a S3', async () => {
    const fetchImpl = vi.fn()
    const big = new Blob([new Uint8Array(MAX_AUDIO_BYTES + 1)])
    await expect(uploadAudio(post, big, { fetchImpl })).rejects.toMatchObject({ code: 'too_large', retryable: false })
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('traduce el 400 EntityTooLarge de S3 a un error claro', async () => {
    const xml = '<Error><Code>EntityTooLarge</Code><Message>Your proposed upload exceeds the maximum allowed size</Message></Error>'
    const fetchImpl = vi.fn().mockResolvedValue(new Response(xml, { status: 400 }))
    const error = await uploadAudio(post, audio(), { fetchImpl }).catch((e) => e)
    expect(error).toBeInstanceOf(S3UploadError)
    expect(error.code).toBe('too_large')
    expect(error.status).toBe(400)
    expect(error.message).toMatch(/10 MB/)
  })

  it('un fallo de red es reintentable y el Blob sigue intacto', async () => {
    const blob = audio()
    const fetchImpl = vi.fn().mockRejectedValueOnce(new TypeError('Failed to fetch'))
    const error = await uploadAudio(post, blob, { fetchImpl }).catch((e) => e)
    expect(error).toMatchObject({ code: 'network', retryable: true })
    expect(blob.size).toBe(16)

    fetchImpl.mockResolvedValueOnce(new Response(null, { status: 204 }))
    await expect(uploadAudio(post, blob, { fetchImpl })).resolves.toEqual({ audio_key: post.audio_key })
  })

  it('detecta la política vencida (403)', () => {
    expect(classifyS3Error(403, '<Code>AccessDenied</Code><Message>Invalid according to Policy: Policy expired.</Message>')).toBe('expired')
    expect(classifyS3Error(403, '<Code>AccessDenied</Code>')).toBe('forbidden')
    expect(classifyS3Error(503, '')).toBe('server')
  })
})
