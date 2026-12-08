import '../../styles/tokens.css'
import './AudioRecorder.css'
import {
  MAX_SECONDS,
  RECORDER_ERROR_MESSAGES,
  WARNING_SECONDS,
  type RecordingResult,
} from './recorderMachine'
import { LEVEL_BARS, useMediaRecorder } from './useMediaRecorder'
import { formatSeconds } from '../../utils/format'

export interface AudioRecorderProps {
  /** Se emite al terminar cada grabación: `{ blob, durationSeg, contentType }`. */
  onRecordingReady: (recording: RecordingResult) => void
  /** Se emite cuando el usuario descarta la grabación ("Volver a grabar"). */
  onReset?: () => void
  /** Grabación existente a mostrar, p. ej. la conservada tras un fallo de subida. */
  initialRecording?: RecordingResult | null
  /** Etiqueta visible encima del grabador. */
  label?: string
  /** Variante compacta para la fila de variante del frame 04. */
  compact?: boolean
  /** Desactiva el grabador (p. ej. mientras se envía la tarjeta). */
  disabled?: boolean
  maxSeconds?: number
  warningSeconds?: number
}

// Onda de reposo cuando todavía no hay niveles medidos.
const PLACEHOLDER = Array.from({ length: LEVEL_BARS }, (_, i) => 0.18 + 0.12 * Math.abs(Math.sin(i * 0.9)))

const MicIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true" width="22" height="22">
    <path
      fill="currentColor"
      d="M12 14a3 3 0 0 0 3-3V5a3 3 0 1 0-6 0v6a3 3 0 0 0 3 3Zm5-3a1 1 0 1 1 2 0 7 7 0 0 1-6 6.92V20h3a1 1 0 1 1 0 2H8a1 1 0 1 1 0-2h3v-2.08A7 7 0 0 1 5 11a1 1 0 1 1 2 0 5 5 0 0 0 10 0Z"
    />
  </svg>
)
const StopIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true" width="20" height="20">
    <rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" />
  </svg>
)
const PlayIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true" width="20" height="20">
    <path fill="currentColor" d="M8 5.5v13a1 1 0 0 0 1.53.85l10.4-6.5a1 1 0 0 0 0-1.7L9.53 4.65A1 1 0 0 0 8 5.5Z" />
  </svg>
)
const PauseIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true" width="20" height="20">
    <rect x="6" y="5" width="4" height="14" rx="1" fill="currentColor" />
    <rect x="14" y="5" width="4" height="14" rx="1" fill="currentColor" />
  </svg>
)
const RedoIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true" width="16" height="16">
    <path
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M20 11a8 8 0 1 0-2.34 5.66M20 4v7h-7"
    />
  </svg>
)

export function AudioRecorder({
  onRecordingReady,
  onReset,
  initialRecording = null,
  label = 'Tu pronunciación',
  compact = false,
  disabled = false,
  maxSeconds = MAX_SECONDS,
  warningSeconds = WARNING_SECONDS,
}: AudioRecorderProps) {
  const { state, levels, start, stop, play, pause, reset } = useMediaRecorder({
    maxSeconds,
    onRecordingReady,
    onReset,
    initialRecording,
  })

  const status = state.status
  const isRecording = status === 'recording'
  const hasRecording = status === 'stopped' || status === 'playing'
  const elapsed = isRecording ? state.elapsedMs / 1000 : 0
  const nearLimit = isRecording && elapsed >= warningSeconds
  const remaining = Math.max(0, Math.ceil(maxSeconds - elapsed))

  const bars = levels.length > 0 ? padLevels(levels) : PLACEHOLDER
  const filledBars = isRecording ? bars.length : hasRecording && levels.length > 0 ? bars.length : 0

  let mainLabel = 'Empezar a grabar'
  let mainIcon = <MicIcon />
  let onMain: () => void = () => void start()
  if (status === 'requesting') {
    mainLabel = 'Esperando permiso del micrófono'
  } else if (isRecording) {
    mainLabel = 'Detener grabación'
    mainIcon = <StopIcon />
    onMain = stop
  } else if (status === 'stopped') {
    mainLabel = 'Escuchar grabación'
    mainIcon = <PlayIcon />
    onMain = play
  } else if (status === 'playing') {
    mainLabel = 'Pausar reproducción'
    mainIcon = <PauseIcon />
    onMain = pause
  }

  let timeText = formatSeconds(0)
  if (isRecording) timeText = `${formatSeconds(elapsed)} / ${formatSeconds(maxSeconds)}`
  else if (hasRecording) timeText = formatSeconds(state.recording.durationSeg)

  let statusText = ''
  if (status === 'idle') statusText = `Pulsa el micrófono y di la traducción en voz alta (máximo ${maxSeconds} s).`
  else if (status === 'requesting') statusText = 'Permite el acceso al micrófono para empezar.'
  else if (nearLimit) statusText = `Quedan ${remaining} s. La grabación se detendrá sola.`
  else if (isRecording) statusText = 'Grabando…'
  else if (status === 'stopped') statusText = 'Grabación lista. Escúchala antes de guardar.'
  else if (status === 'playing') statusText = 'Reproduciendo…'
  else if (status === 'error') statusText = RECORDER_ERROR_MESSAGES[state.code]

  return (
    <div
      className={`aru-recorder${compact ? ' aru-recorder--compact' : ''}`}
      role="group"
      aria-label={`Grabación de audio: ${label}`}
      data-status={status}
    >
      <span className="aru-recorder__label">{label}</span>

      <div className={`aru-recorder__panel${isRecording ? ' is-recording' : ''}${nearLimit ? ' is-near-limit' : ''}`}>
        <button
          type="button"
          className={`aru-recorder__main${isRecording ? ' is-recording' : ''}`}
          onClick={onMain}
          disabled={disabled || status === 'requesting'}
          aria-label={mainLabel}
          title={mainLabel}
        >
          {mainIcon}
        </button>

        <div className="aru-recorder__wave" aria-hidden="true">
          {bars.map((level, i) => (
            <span
              key={i}
              className={`aru-recorder__bar${i < filledBars ? ' is-filled' : ''}`}
              style={{ height: `${Math.round(12 + level * 88)}%` }}
            />
          ))}
        </div>

        <span className="aru-recorder__time" aria-label={`Duración ${timeText}`}>
          {timeText}
        </span>

        {isRecording && (
          <div
            className="aru-recorder__progress"
            role="progressbar"
            aria-label="Tiempo de grabación"
            aria-valuemin={0}
            aria-valuemax={maxSeconds}
            aria-valuenow={Math.floor(elapsed)}
          >
            <span style={{ width: `${Math.min(100, (elapsed / maxSeconds) * 100)}%` }} />
          </div>
        )}
      </div>

      <div className="aru-recorder__footer">
        <p
          className={`aru-recorder__status${status === 'error' ? ' is-error' : ''}${nearLimit ? ' is-warning' : ''}`}
          role={status === 'error' ? 'alert' : 'status'}
          aria-live="polite"
        >
          {statusText}
        </p>

        {hasRecording && (
          <div className="aru-recorder__actions">
            <button
              type="button"
              className="aru-recorder__link"
              onClick={status === 'playing' ? pause : play}
              disabled={disabled}
            >
              {status === 'playing' ? <PauseIcon /> : <PlayIcon />}
              {status === 'playing' ? 'Pausar' : 'Escuchar'}
            </button>
            <button type="button" className="aru-recorder__link" onClick={reset} disabled={disabled}>
              <RedoIcon />
              Volver a grabar
            </button>
          </div>
        )}

        {status === 'error' && state.code !== 'unsupported' && (
          <div className="aru-recorder__actions">
            <button type="button" className="aru-recorder__link" onClick={() => void start()} disabled={disabled}>
              <RedoIcon />
              Intentar de nuevo
            </button>
          </div>
        )}
      </div>
    </div>
  )
}

/** Rellena por la izquierda con niveles bajos para que la onda crezca hacia la derecha. */
function padLevels(levels: number[]): number[] {
  if (levels.length >= LEVEL_BARS) return levels.slice(-LEVEL_BARS)
  return [...Array.from({ length: LEVEL_BARS - levels.length }, () => 0.05), ...levels]
}

