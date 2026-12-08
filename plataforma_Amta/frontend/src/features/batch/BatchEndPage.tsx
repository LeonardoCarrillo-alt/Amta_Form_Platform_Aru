import { useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { AppShell } from '../../components/layout/AppShell'
import { ApiError } from '../../services/api'
import { useApi } from '../../services/apiContext'
import { type BatchSize } from '../../services/types'
import { useMediaQuery } from '../../hooks/useMediaQuery'
import { loadLastSummary, type BatchSummary } from './batchStorage'
import './BatchPages.css'

const NEXT_SIZES: BatchSize[] = [10, 20, 50]

export function BatchEndPage() {
  const api = useApi()
  const navigate = useNavigate()
  const location = useLocation()
  const summary = (location.state as BatchSummary | null) ?? loadLastSummary()
  const [size, setSize] = useState<BatchSize>(20)
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [exited, setExited] = useState(false)
  const isMobile = useMediaQuery('(max-width: 900px)')

  const another = async () => {
    setCreating(true)
    setError(null)
    try {
      await api.createBatch(size)
      navigate('/batch/card')
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) navigate('/batch/card')
      else if (e instanceof ApiError && e.code === 'sin_elementos_disponibles')
        setError('Por ahora no hay más frases disponibles. ¡Gracias por tu aporte!')
      else setError('No pudimos crear el nuevo lote. Revisa tu conexión e inténtalo de nuevo.')
    } finally {
      setCreating(false)
    }
  }

  return (
    <AppShell tagline="Juntos hacemos Aru">
      <div className="aru-end">
        <div className="aru-end__intro">
          <div className="aru-end__check" aria-hidden="true">
            <svg width="30" height="30" viewBox="0 0 24 24">
              <path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </div>
          <h1 className="aru-end__title">¡Jallalla! Terminaste</h1>
          <p className="aru-end__text">
            {isMobile
              ? 'Tu voz ayuda a construir el futuro del aymara. Gracias por ser parte.'
              : 'Tu voz ayuda a construir el futuro del aymara. Gracias por ser parte de este esfuerzo compartido.'}
          </p>

          <div className="aru-card aru-card--franja aru-end__summary">
            <p className="aru-label">Tu aporte en este lote</p>
            <div className="aru-end__stats">
              <div>
                <span className="aru-end__stat aru-end__stat--granate">{summary?.traducidas ?? '—'}</span>
                <span>frases traducidas</span>
              </div>
              <div>
                <span className="aru-end__stat aru-end__stat--azul">{summary?.audios ?? '—'}</span>
                <span>audios compartidos</span>
              </div>
            </div>
            {summary && (summary.variantes > 0 || summary.saltadas > 0) && (
              <p className="aru-end__extra">
                {summary.variantes > 0 && `${summary.variantes} variante${summary.variantes === 1 ? '' : 's'} extra`}
                {summary.variantes > 0 && summary.saltadas > 0 && ' · '}
                {summary.saltadas > 0 && `${summary.saltadas} saltada${summary.saltadas === 1 ? '' : 's'}`}
              </p>
            )}
          </div>
          <p className="aru-end__saved">✓ Todo tu aporte está guardado.</p>
        </div>

        <div className="aru-card aru-card--franja aru-end__next">
          {exited ? (
            <div className="aru-end__bye" role="status">
              <p className="aru-eyebrow">Yuspajara</p>
              <h2>¡Hasta pronto!</h2>
              <p>Tu aporte está guardado. Puedes cerrar esta ventana o volver cuando quieras.</p>
              <button type="button" className="aru-btn aru-btn--secondary aru-btn--block" onClick={() => navigate('/batch')}>
                Volver al inicio
              </button>
            </div>
          ) : (
            <>
              <p className="aru-eyebrow">Cada frase cuenta</p>
              <h2 className="aru-end__next-title">¿Seguir colaborando?</h2>
              <p className="aru-end__next-text">
                {isMobile
                  ? 'Elige un nuevo lote, a tu ritmo.'
                  : 'Elige un nuevo lote. Puedes volver siempre que quieras.'}
              </p>
              <div className="aru-end__sizes" role="radiogroup" aria-label="Tamaño del nuevo lote">
                {NEXT_SIZES.map((n) => (
                  <button
                    key={n}
                    type="button"
                    role="radio"
                    aria-checked={size === n}
                    aria-label={`${n} frases`}
                    className={`aru-end__size${size === n ? ' is-selected' : ''}`}
                    onClick={() => setSize(n)}
                    disabled={creating}
                  >
                    <strong>{n}</strong>
                    <span>frases</span>
                  </button>
                ))}
              </div>
              {error && (
                <div className="aru-alert aru-alert--error" role="alert">
                  <p>{error}</p>
                </div>
              )}
              <button type="button" className="aru-btn aru-btn--primary aru-btn--block" onClick={() => void another()} disabled={creating}>
                {creating ? 'Preparando…' : `Seguir con ${size} frases`}
              </button>
              <button type="button" className="aru-btn aru-btn--secondary aru-btn--block" onClick={() => setExited(true)} disabled={creating}>
                Guardar y salir
              </button>
              <p className="aru-end__foot">Tu lengua merece estar en el futuro.</p>
            </>
          )}
        </div>
      </div>
    </AppShell>
  )
}
