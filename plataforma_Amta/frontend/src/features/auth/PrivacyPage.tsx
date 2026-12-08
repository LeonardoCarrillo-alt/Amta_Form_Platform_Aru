import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { AppShell } from '../../components/layout/AppShell'
import { useAuth } from '../../hooks/useAuth'
import {
  IDENTITY_TEXT,
  PRIVACY_POINTS,
  VOLUNTARY_TEXT,
  VOLUNTARY_TITLE,
  WITHDRAW_TEXT,
} from './consentText'
import './AuthPages.css'

export function PrivacyPage() {
  const { state, acceptConsent, signOut } = useAuth()
  const navigate = useNavigate()
  const [checked, setChecked] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const accept = async () => {
    setSaving(true)
    setError(null)
    try {
      await acceptConsent()
      navigate('/batch', { replace: true })
    } catch {
      setSaving(false)
      setError('No pudimos guardar tu consentimiento. Revisa tu conexión e inténtalo de nuevo.')
    }
  }

  return (
    <AppShell tagline="Sesión iniciada" desktopTagline="Sesión iniciada con Google">
      <div className="aru-privacy">
        <section className="aru-privacy__intro">
          <p className="aru-eyebrow">Antes de empezar</p>
          <h1 className="aru-privacy__title">Consentimiento informado y privacidad</h1>
          <p className="aru-privacy__lead">Lee con calma cómo cuidamos y usamos lo que aportas a Aru.</p>
          <div className="aru-consent__box">
            <p className="aru-consent__box-title">{VOLUNTARY_TITLE}</p>
            <p>{VOLUNTARY_TEXT}</p>
          </div>
        </section>

        <section className="aru-card aru-card--franja aru-privacy__card" aria-label="Consentimiento y privacidad">
          <div className="aru-privacy__card-body">
            <ol className="aru-points">
              {PRIVACY_POINTS.map((p, i) => (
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

            <div className="aru-privacy__identity">
              <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  d="M7 11V8a5 5 0 0 1 10 0v3M6 11h12a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1Z"
                />
              </svg>
              <div>
                <h3>Tu identidad está protegida</h3>
                <p>{IDENTITY_TEXT}</p>
              </div>
            </div>

            <label className="aru-check">
              <input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} />
              <span>He leído y acepto participar en esta investigación.</span>
            </label>

            {error && (
              <p className="aru-alert aru-alert--error" role="alert">
                {error}
              </p>
            )}

            <button
              type="button"
              className="aru-btn aru-btn--primary aru-btn--block"
              disabled={!checked || saving || state.status !== 'signedIn'}
              onClick={() => void accept()}
            >
              {saving ? 'Guardando…' : 'Aceptar y continuar'}
            </button>
            <button type="button" className="aru-link aru-privacy__decline" onClick={() => void signOut()} disabled={saving}>
              No acepto / Salir
            </button>
            <p className="aru-privacy__withdraw">{WITHDRAW_TEXT}</p>
          </div>
        </section>
      </div>
    </AppShell>
  )
}
