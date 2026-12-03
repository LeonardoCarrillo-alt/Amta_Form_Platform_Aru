import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AudioRecorder } from './AudioRecorder'
import type { RecordingResult } from './recorderMachine'

/** MediaRecorder falso: entrega un trozo de audio al detenerse. */
class FakeMediaRecorder {
  static supported = ['audio/webm;codecs=opus', 'audio/webm']
  static isTypeSupported = (t: string) => FakeMediaRecorder.supported.includes(t)
  static last: FakeMediaRecorder | null = null

  state: 'inactive' | 'recording' = 'inactive'
  mimeType: string
  ondataavailable: ((e: { data: Blob }) => void) | null = null
  onstop: (() => void) | null = null
  onerror: (() => void) | null = null

  constructor(_stream: unknown, options: { mimeType: string }) {
    this.mimeType = options.mimeType
    FakeMediaRecorder.last = this
  }
  start() {
    this.state = 'recording'
  }
  stop() {
    if (this.state === 'inactive') return
    this.state = 'inactive'
    this.ondataavailable?.({ data: new Blob(['audio-bytes'], { type: this.mimeType }) })
    this.onstop?.()
  }
}

const trackStop = vi.fn()
const getUserMedia = vi.fn()

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'performance', 'Date'] })
  FakeMediaRecorder.supported = ['audio/webm;codecs=opus', 'audio/webm']
  trackStop.mockReset()
  getUserMedia.mockReset().mockResolvedValue({ getTracks: () => [{ stop: trackStop }] })
  vi.stubGlobal('MediaRecorder', FakeMediaRecorder)
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia } })
  Object.defineProperty(window, 'isSecureContext', { configurable: true, value: true })
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

async function startRecording() {
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Empezar a grabar' }))
  })
}

describe('<AudioRecorder />', () => {
  it('graba, se detiene y emite { blob, durationSeg, contentType }', async () => {
    const onReady = vi.fn<(r: RecordingResult) => void>()
    render(<AudioRecorder onRecordingReady={onReady} />)

    await startRecording()
    expect(getUserMedia).toHaveBeenCalledOnce()
    expect(FakeMediaRecorder.last?.mimeType).toBe('audio/webm;codecs=opus')
    expect(screen.getByRole('button', { name: 'Detener grabación' })).toBeTruthy()

    act(() => {
      vi.advanceTimersByTime(4200)
    })
    expect(screen.getByText('Grabando…')).toBeTruthy()

    act(() => {
      fireEvent.click(screen.getByRole('button', { name: 'Detener grabación' }))
    })

    expect(onReady).toHaveBeenCalledOnce()
    const result = onReady.mock.calls[0][0]
    expect(result.contentType).toBe('audio/webm')
    expect(result.blob.size).toBeGreaterThan(0)
    expect(result.durationSeg).toBeCloseTo(4.2, 1)
    expect(trackStop).toHaveBeenCalled() // micrófono liberado
    expect(screen.getByRole('button', { name: 'Volver a grabar' })).toBeTruthy()
    expect(screen.getByText('00:04')).toBeTruthy()
  })

  it('avisa a los 25 s y corta solo a los 30 s', async () => {
    const onReady = vi.fn()
    render(<AudioRecorder onRecordingReady={onReady} />)
    await startRecording()

    act(() => {
      vi.advanceTimersByTime(25_200)
    })
    expect(screen.getByText(/Quedan 5 s/)).toBeTruthy()
    expect(onReady).not.toHaveBeenCalled()

    act(() => {
      vi.advanceTimersByTime(5_000)
    })
    expect(onReady).toHaveBeenCalledOnce()
    expect(onReady.mock.calls[0][0].durationSeg).toBeLessThanOrEqual(30)
  })

  it('Safari: graba en audio/mp4', async () => {
    FakeMediaRecorder.supported = ['audio/mp4']
    const onReady = vi.fn()
    render(<AudioRecorder onRecordingReady={onReady} />)
    await startRecording()
    act(() => {
      vi.advanceTimersByTime(1000)
      fireEvent.click(screen.getByRole('button', { name: 'Detener grabación' }))
    })
    expect(onReady.mock.calls[0][0].contentType).toBe('audio/mp4')
  })

  it('"Volver a grabar" descarta y avisa al padre', async () => {
    const onReset = vi.fn()
    render(<AudioRecorder onRecordingReady={vi.fn()} onReset={onReset} />)
    await startRecording()
    act(() => {
      vi.advanceTimersByTime(1000)
      fireEvent.click(screen.getByRole('button', { name: 'Detener grabación' }))
    })
    act(() => {
      fireEvent.click(screen.getByRole('button', { name: 'Volver a grabar' }))
    })
    expect(onReset).toHaveBeenCalledOnce()
    expect(screen.getByRole('button', { name: 'Empezar a grabar' })).toBeTruthy()
  })

  it('muestra un error claro si se niega el permiso del micrófono', async () => {
    getUserMedia.mockRejectedValueOnce(Object.assign(new Error('denied'), { name: 'NotAllowedError' }))
    render(<AudioRecorder onRecordingReady={vi.fn()} />)
    await startRecording()
    expect(screen.getByRole('alert').textContent).toMatch(/permiso para usar el micrófono/)
    expect(screen.getByRole('button', { name: 'Intentar de nuevo' })).toBeTruthy()
  })

  it('avisa si el navegador no puede grabar', async () => {
    vi.stubGlobal('MediaRecorder', undefined)
    render(<AudioRecorder onRecordingReady={vi.fn()} />)
    await startRecording()
    expect(screen.getByRole('alert').textContent).toMatch(/no permite grabar audio/)
    expect(getUserMedia).not.toHaveBeenCalled()
  })

  it('muestra una grabación conservada (p. ej. tras un fallo de subida)', () => {
    const kept: RecordingResult = { blob: new Blob(['x']), durationSeg: 7.4, contentType: 'audio/webm' }
    render(<AudioRecorder onRecordingReady={vi.fn()} initialRecording={kept} />)
    expect(screen.getByText('00:07')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Escuchar grabación' })).toBeTruthy()
  })
})
