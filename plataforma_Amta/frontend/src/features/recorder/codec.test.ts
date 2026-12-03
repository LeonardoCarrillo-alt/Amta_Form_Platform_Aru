import { describe, expect, it } from 'vitest'
import { detectAudioFormat, toContentType } from './codec'

const recorderSupporting = (supported: string[]) => ({
  isTypeSupported: (t: string) => supported.includes(t),
})

describe('detectAudioFormat', () => {
  it('Chrome/Android: elige WebM con Opus', () => {
    const format = detectAudioFormat(recorderSupporting(['audio/webm;codecs=opus', 'audio/webm']))
    expect(format).toEqual({ mimeType: 'audio/webm;codecs=opus', contentType: 'audio/webm', extension: 'webm' })
  })

  it('Safari/iOS: elige MP4 (AAC)', () => {
    const format = detectAudioFormat(recorderSupporting(['audio/mp4']))
    expect(format?.contentType).toBe('audio/mp4')
    expect(format?.extension).toBe('mp4')
  })

  it('devuelve null sin MediaRecorder o sin formatos aceptados', () => {
    expect(detectAudioFormat(undefined)).toBeNull()
    expect(detectAudioFormat(recorderSupporting(['audio/ogg']))).toBeNull()
  })

  it('sigue probando si isTypeSupported lanza', () => {
    const format = detectAudioFormat({
      isTypeSupported: (t: string) => {
        if (t.includes('webm')) throw new Error('boom')
        return t === 'audio/mp4'
      },
    })
    expect(format?.contentType).toBe('audio/mp4')
  })
})

describe('toContentType', () => {
  it('normaliza al tipo base que acepta la API', () => {
    expect(toContentType('audio/webm;codecs=opus')).toBe('audio/webm')
    expect(toContentType('audio/mp4; codecs="mp4a.40.2"')).toBe('audio/mp4')
    expect(toContentType('audio/x-m4a')).toBe('audio/mp4')
    expect(toContentType('audio/ogg')).toBeNull()
  })
})
