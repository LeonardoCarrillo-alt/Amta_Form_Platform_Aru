import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { AppShell } from '../../components/layout/AppShell'
import { ApiError } from '../../services/api'
import { useApi } from '../../services/apiContext'
import { BATCH_SIZES, BATCH_TIME_ESTIMATE, type BatchSize, type CreatedBatch, type CurrentBatch } from '../../services/types'
import { cacheBatch } from './batchStorage'
import './BatchPages.css'

export function BatchSelectPage() {
  const api = useApi()
  const navigate = useNavigate()
  const [current, setCurrent] = useState<CurrentBatch | null>(null)
  const [checking, setChecking] = useState(true)
  const [size, setSize] = useState<BatchSize>(20)
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [partial, setPartial] = useState<CreatedBatch | null>(null)

  useEffect(() => {
    let cancelled = false
    api
      .getCurrentBatch()
      .then((batch) => {
        if (cancelled) return
        setCurrent(batch)
        cacheBatch(batch)
      })
      .catch(() => {
        if (!cancelled) setError('No pudimos revisar si tienes un lote en curso. Revisa tu conexión.')
      })
      .finally(() => {
        if (!cancelled) setChecking(false)
      })
    return () => {
      cancelled = true
    }
  }, [api])

  const start = async () => {
    setCreating(true)
    setError(null)
    try {
      const created = await api.createBatch(size)
      if (created.partial) {
        setPartial(created)
      } else {
        navigate('/batch/card')
      }
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        setError('Ya tienes un lote en curso. Termínalo antes de pedir otro.')
      } else if (e instanceof ApiError && e.code === 'sin_elementos_disponibles') {
        setError('Por ahora no hay frases disponibles para traducir. ¡Gracias! Vuelve a intentarlo más tarde.')
      } else {
        setError('No pudimos crear tu lote. Revisa tu conexión e inténtalo de nuevo.')
      }
    } finally {
      setCreating(false)
    }
  }

  return (
    <AppShell tagline="Tu aporte cuenta">
      <div className="aru-batch">
        {current?.tarjeta_actual && (
          <div className="aru-alert aru-alert--info aru-batch__resume">
            <div>
              <p className="aru-batch__resume-eyebrow">Tienes un lote en curso</p>
              <p className="aru-batch__resume-text">
                Vas en la frase {current.indice_actual + 1} de {current.total}
              </p>
            </div>
            <button type="button" className="aru-link" onClick={() => navigate('/batch/card')}>
              Continuar →
            </button>
          </div>
        )}

        <p className="aru-eyebrow">Elige tu aporte</p>
        <h1 className="aru-batch__title">¿Con cuántas frases nos ayudas hoy?</h1>
        <p className="aru-batch__subtitle">Tú eliges el ritmo. Cada frase cuenta.</p>

        {partial ? (
          <div className="aru-alert aru-alert--warning aru-batch__partial" role="status">
            <p>
              Pediste {partial.requested_size} frases, pero por ahora solo hay <strong>{partial.total}</strong>{' '}
              disponibles. Tu lote tiene {partial.total} frases.
            </p>
            <button type="button" className="aru-btn aru-btn--primary" onClick={() => navigate('/batch/card')}>
              Ir a la primera frase
            </button>
          </div>
        ) : (
          <>
            <div className="aru-batch__options" role="radiogroup" aria-label="Tamaño del lote">
              {BATCH_SIZES.map((n) => (
                <button
                  key={n}
                  type="button"
                  role="radio"
                  aria-checked={size === n}
                  aria-label={`${n} frases, ${BATCH_TIME_ESTIMATE[n]}`}
                  className={`aru-batch__option${size === n ? ' is-selected' : ''}`}
                  onClick={() => setSize(n)}
                  disabled={creating || !!current?.tarjeta_actual}
                >
                  <span className="aru-batch__option-n">{n}</span>
                  <span className="aru-batch__option-label">frases</span>
                  <span className="aru-batch__option-time">{BATCH_TIME_ESTIMATE[n]}</span>
                  <span className="aru-batch__option-dot" aria-hidden="true" />
                </button>
              ))}
            </div>

            {error && (
              <div className="aru-alert aru-alert--error" role="alert">
                <p>{error}</p>
              </div>
            )}

            <div className="aru-batch__footer">
              <p className="aru-batch__note">
                {current?.tarjeta_actual
                  ? 'Termina tu lote en curso para elegir uno nuevo.'
                  : 'Tu avance se guarda automáticamente.'}
              </p>
              <button
                type="button"
                className="aru-btn aru-btn--primary aru-batch__start"
                onClick={() => void start()}
                disabled={checking || creating || !!current?.tarjeta_actual}
              >
                {creating ? 'Preparando tu lote…' : `Empezar con ${size} frases`}
              </button>
            </div>
          </>
        )}
      </div>
    </AppShell>
  )
}
