import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { formatSeconds } from '../../utils/format'
import './AudioPlayer.css'

export interface AudioPlayerHandle {
  toggle: () => void
}

interface AudioPlayerProps {
  src?: string
  /** Nombre accesible, p. ej. «audio de la traducción». */
  label: string
  /** Duración conocida (s), para mostrarla antes de cargar el archivo. */
  durationHint?: number
  compact?: boolean
}

/** Reproductor sencillo con botón grande (≥ 48 px), barra de progreso y tiempo. */
export const AudioPlayer = forwardRef<AudioPlayerHandle, AudioPlayerProps>(function AudioPlayer(
  { src, label, durationHint, compact = false },
  ref,
) {
  const audioRef = useRef<HTMLAudioElement>(null)
  const [playing, setPlaying] = useState(false)
  const [current, setCurrent] = useState(0)
  const [duration, setDuration] = useState(durationHint ?? 0)
  const [failed, setFailed] = useState(false)

  useImperativeHandle(ref, () => ({ toggle }))

  useEffect(() => {
    const audio = audioRef.current
    return () => audio?.pause()
  }, [src])

  function toggle() {
    const audio = audioRef.current
    if (!audio || !src) return
    if (audio.paused) {
      void audio.play().catch(() => setFailed(true))
    } else {
      audio.pause()
    }
  }

  if (!src) {
    return (
      <div className={`aru-player is-empty${compact ? ' is-compact' : ''}`}>
        <span className="aru-muted">Audio no disponible</span>
      </div>
    )
  }

  const progress = duration > 0 ? Math.min(100, (current / duration) * 100) : 0

  return (
    <div className={`aru-player${compact ? ' is-compact' : ''}`}>
      <audio
        ref={audioRef}
        src={src}
        preload="metadata"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false)
          setCurrent(0)
        }}
        onTimeUpdate={(e) => setCurrent(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration
          if (Number.isFinite(d) && d > 0) setDuration(d)
        }}
        onError={() => setFailed(true)}
      />
      <button
        type="button"
        className="aru-player__btn"
        onClick={toggle}
        aria-label={`${playing ? 'Pausar' : 'Reproducir'} ${label}`}
        aria-pressed={playing}
      >
        {playing ? (
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
            <rect x="6" y="5" width="4" height="14" rx="1" fill="currentColor" />
            <rect x="14" y="5" width="4" height="14" rx="1" fill="currentColor" />
          </svg>
        ) : (
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
            <path fill="currentColor" d="M8 5.5v13a1 1 0 0 0 1.53.85l10.4-6.5a1 1 0 0 0 0-1.7L9.53 4.65A1 1 0 0 0 8 5.5Z" />
          </svg>
        )}
      </button>
      <span className="aru-player__track" aria-hidden="true">
        <span style={{ width: `${progress}%` }} />
      </span>
      <span className="aru-player__time">
        {formatSeconds(current)} / {formatSeconds(duration)}
      </span>
      {failed && <span className="aru-player__error">No se pudo reproducir</span>}
    </div>
  )
})
