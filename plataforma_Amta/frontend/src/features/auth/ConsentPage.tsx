import { useState } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { AppShell } from '../../components/layout/AppShell'
import { useAuth } from '../../hooks/useAuth'
import { RETURN_TO_KEY } from './authContext'
import { CONSENT_POINTS } from './consentText'
import './AuthPages.css'

function takeReturnPath(): string {
  try {
    const path = sessionStorage.getItem(RETURN_TO_KEY)
    sessionStorage.removeItem(RETURN_TO_KEY)
    if (path && path.startsWith('/batch')) return path
  } catch {
    // ignorar
  }
  return '/batch'
}

export function ConsentPage() {
  const { state, acceptConsent, signOut } = useAuth()
  const navigate = useNavigate()
  const [checked, setChecked] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (state.status === 'signedIn' && state.me.consentimiento_aceptado && !saving) {
    return <Navigate to="/batch" replace />
  }

  const accept = async () => {
    setSaving(true)
    setError(null)
    try {
      await acceptConsent()
      navigate(takeReturnPath(), { replace: true })
    } catch {
      setSaving(false)
      setError('No pudimos guardar tu consentimiento. Revisa tu conexión e inténtalo de nuevo.')
    }
  }

  return (
    <AppShell tagline="Tu aporte cuenta">
      <div className="aru-consent">
        <section className="aru-consent__intro">
          <p className="aru-eyebrow">Antes de empezar · Consentimiento informado</p>
          <h1 className="aru-consent__title">
            Tu aporte,
            <br />
            tu decisión.
          </h1>
          <p className="aru-consent__lead">Lee cómo cuidamos y compartimos lo que aportas a Aru.</p>
          <div className="aru-consent__box">
            <p className="aru-consent__box-title">Puedes retirarte cuando quieras</p>
            <p>
              Si decides dejar de participar o retirar tus aportes, escribe al equipo de investigación. Más detalles en
              la <Link to="/privacy">política de privacidad</Link>.
            </p>
          </div>
        </section>

        <section className="aru-card aru-card--franja aru-consent__card" aria-labelledby="consent-titulo">
          <div className="aru-consent__card-body">
            <h2 id="consent-titulo" className="aru-consent__card-title">
              Construyamos con confianza
            </h2>
            <p className="aru-consent__card-sub">Esto es lo que debes saber sobre tu colaboración.</p>
            <ol className="aru-points">
              {CONSENT_POINTS.map((p, i) => (
                <li key={p.titulo}>
                  <span className="aru-points__n" aria-hidden="true">
                    {String(i + 1).padStart(2, '0')}
                  </span>
                  <span>
                    <strong>{p.titulo}</strong>
                    <span>{p.texto}</span>
                  </span>
                </li>
              ))}
            </ol>

            <label className="aru-check">
              <input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} />
              <span>He leído y acepto participar de forma voluntaria en esta investigación.</span>
            </label>

            {error && (
              <p className="aru-alert aru-alert--error" role="alert">
                {error}
              </p>
            )}

            <button
              type="button"
              className="aru-btn aru-btn--primary aru-btn--block"
              disabled={!checked || saving}
              onClick={() => void accept()}
            >
              {saving ? 'Guardando…' : 'Aceptar y continuar'}
            </button>
            <button type="button" className="aru-link aru-consent__decline" onClick={() => void signOut()} disabled={saving}>
              No acepto / Salir
            </button>
          </div>
        </section>
      </div>
    </AppShell>
  )
}
