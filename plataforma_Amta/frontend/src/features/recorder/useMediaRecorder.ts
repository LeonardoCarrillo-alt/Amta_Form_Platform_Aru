import { useCallback, useEffect, useReducer, useRef, useState } from 'react'
import { detectAudioFormat } from './codec'
import {
  MAX_SECONDS,
  initialRecorderState,
  recorderReducer,
  type RecorderErrorCode,
  type RecordingResult,
} from './recorderMachine'

export interface UseMediaRecorderOptions {
  /** Corte automático en segundos (por defecto 30). */
  maxSeconds?: number
  /** Se llama cuando hay una grabación nueva lista para enviar. */
  onRecordingReady?: (recording: RecordingResult) => void
  /** Se llama cuando el usuario descarta la grabación ("Volver a grabar"). */
  onReset?: () => void
  /** Grabación previa a mostrar (p. ej. recuperada tras un fallo de subida). */
  initialRecording?: RecordingResult | null
}

const TICK_MS = 200
/** Cantidad de barras de nivel que se conservan para dibujar la onda. */
export const LEVEL_BARS = 40

type AudioContextCtor = typeof AudioContext

function getAudioContextCtor(): AudioContextCtor | undefined {
  const w = globalThis as unknown as { AudioContext?: AudioContextCtor; webkitAudioContext?: AudioContextCtor }
  return w.AudioContext ?? w.webkitAudioContext
}

function mapGetUserMediaError(error: unknown): RecorderErrorCode {
  const name = (error as { name?: string } | null)?.name
  if (name === 'NotAllowedError' || name === 'SecurityError' || name === 'PermissionDeniedError') {
    return 'permission_denied'
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || name === 'OverconstrainedError') {
    return 'no_microphone'
  }
  return 'unknown'
}

/**
 * Hook que encapsula getUserMedia + MediaRecorder + reproducción.
 * La duración se mide por diferencia de tiempo entre el inicio y el fin de
 * la grabación (no se confía en los metadatos del archivo, que Chrome no
 * escribe en WebM).
 */
export function useMediaRecorder(options: UseMediaRecorderOptions = {}) {
  const { maxSeconds = MAX_SECONDS, initialRecording = null } = options
  const [state, dispatch] = useReducer(recorderReducer, initialRecorderState)
  const [levels, setLevels] = useState<number[]>([])

  const onReadyRef = useRef(options.onRecordingReady)
  const onResetRef = useRef(options.onReset)
  useEffect(() => {
    onReadyRef.current = options.onRecordingReady
    onResetRef.current = options.onReset
  })

  const streamRef = useRef<MediaStream | null>(null)
  const recorderRef = useRef<MediaRecorder | null>(null)
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const startedAtRef = useRef(0)
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const objectUrlRef = useRef<string | null>(null)
  const audioCtxRef = useRef<AudioContext | null>(null)
  const analyserRef = useRef<AnalyserNode | null>(null)
  const mountedRef = useRef(true)

  const clearTimer = () => {
    if (intervalRef.current !== null) {
      clearInterval(intervalRef.current)
      intervalRef.current = null
    }
  }

  const releaseInput = () => {
    clearTimer()
    streamRef.current?.getTracks().forEach((t) => t.stop())
    streamRef.current = null
    analyserRef.current = null
    const ctx = audioCtxRef.current
    audioCtxRef.current = null
    if (ctx && ctx.state !== 'closed') void ctx.close().catch(() => undefined)
  }

  const stopPlaybackInternal = () => {
    if (audioRef.current) {
      audioRef.current.onended = null
      audioRef.current.pause()
      audioRef.current = null
    }
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current)
      objectUrlRef.current = null
    }
  }

  const sampleLevel = () => {
    const analyser = analyserRef.current
    if (!analyser) return
    const data = new Uint8Array(analyser.fftSize)
    analyser.getByteTimeDomainData(data)
    let sum = 0
    for (const v of data) {
      const centered = (v - 128) / 128
      sum += centered * centered
    }
    const rms = Math.sqrt(sum / data.length)
    const level = Math.min(1, rms * 4)
    setLevels((prev) => [...prev, level].slice(-LEVEL_BARS))
  }

  const stop = useCallback(() => {
    clearTimer()
    const recorder = recorderRef.current
    if (recorder && recorder.state !== 'inactive') recorder.stop()
  }, [])

  const start = useCallback(async () => {
    const format = detectAudioFormat()
    if (!format || !navigator.mediaDevices?.getUserMedia || window.isSecureContext === false) {
      dispatch({ type: 'FAIL', code: 'unsupported' })
      return
    }
    stopPlaybackInternal()
    dispatch({ type: 'REQUEST' })

    let stream: MediaStream
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
      })
    } catch (error) {
      if (mountedRef.current) dispatch({ type: 'FAIL', code: mapGetUserMediaError(error) })
      return
    }
    if (!mountedRef.current) {
      stream.getTracks().forEach((t) => t.stop())
      return
    }
    streamRef.current = stream

    let recorder: MediaRecorder
    try {
      recorder = new MediaRecorder(stream, { mimeType: format.mimeType })
    } catch {
      releaseInput()
      dispatch({ type: 'FAIL', code: 'unsupported' })
      return
    }
    recorderRef.current = recorder

    // Medidor de nivel opcional: si AudioContext no existe, no hay onda en vivo.
    try {
      const Ctor = getAudioContextCtor()
      if (Ctor) {
        const ctx = new Ctor()
        const source = ctx.createMediaStreamSource(stream)
        const analyser = ctx.createAnalyser()
        analyser.fftSize = 512
        source.connect(analyser)
        audioCtxRef.current = ctx
        analyserRef.current = analyser
      }
    } catch {
      analyserRef.current = null
    }

    const chunks: Blob[] = []
    recorder.ondataavailable = (event: BlobEvent) => {
      if (event.data && event.data.size > 0) chunks.push(event.data)
    }
    recorder.onerror = () => {
      releaseInput()
      if (mountedRef.current) dispatch({ type: 'FAIL', code: 'unknown' })
    }
    recorder.onstop = () => {
      const durationSeg = Math.round(((performance.now() - startedAtRef.current) / 1000) * 10) / 10
      releaseInput()
      recorderRef.current = null
      if (!mountedRef.current) return
      const blob = new Blob(chunks, { type: format.contentType })
      if (blob.size === 0) {
        dispatch({ type: 'FAIL', code: 'empty_recording' })
        return
      }
      const recording: RecordingResult = {
        blob,
        durationSeg: Math.min(durationSeg, maxSeconds),
        contentType: format.contentType,
      }
      dispatch({ type: 'STOPPED', recording })
      onReadyRef.current?.(recording)
    }

    setLevels([])
    recorder.start(1000)
    startedAtRef.current = performance.now()
    dispatch({ type: 'STARTED' })

    intervalRef.current = setInterval(() => {
      const elapsedMs = performance.now() - startedAtRef.current
      dispatch({ type: 'TICK', elapsedMs })
      sampleLevel()
      if (elapsedMs >= maxSeconds * 1000) stop()
    }, TICK_MS)
  }, [maxSeconds, stop])

  const play = useCallback(() => {
    if (state.status !== 'stopped') return
    stopPlaybackInternal()
    const url = URL.createObjectURL(state.recording.blob)
    objectUrlRef.current = url
    const audio = new Audio(url)
    audioRef.current = audio
    audio.onended = () => {
      stopPlaybackInternal()
      if (mountedRef.current) dispatch({ type: 'PLAYBACK_ENDED' })
    }
    dispatch({ type: 'PLAY' })
    void audio.play().catch(() => {
      stopPlaybackInternal()
      if (mountedRef.current) dispatch({ type: 'PLAYBACK_ENDED' })
    })
  }, [state])

  const pause = useCallback(() => {
    stopPlaybackInternal()
    dispatch({ type: 'PLAYBACK_ENDED' })
  }, [])

  const reset = useCallback(() => {
    stopPlaybackInternal()
    setLevels([])
    dispatch({ type: 'RESET' })
    onResetRef.current?.()
  }, [])

  // Restaurar una grabación previa (solo al montar o si cambia la referencia).
  useEffect(() => {
    if (initialRecording) dispatch({ type: 'RESTORE', recording: initialRecording })
  }, [initialRecording])

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      const recorder = recorderRef.current
      if (recorder && recorder.state !== 'inactive') recorder.stop()
      releaseInput()
      stopPlaybackInternal()
    }
  }, [])

  return { state, levels, start, stop, play, pause, reset, maxSeconds }
}
