import { useNavigate } from 'react-router-dom'
import { AppShell } from '../../components/layout/AppShell'
import { CONSENT_POINTS } from './consentText'
import { CONSENT_VERSION } from '../../services/types'
import './AuthPages.css'

export function PrivacyPage() {
  const navigate = useNavigate()
  return (
    <AppShell tagline="Privacidad">
      <div className="aru-privacy">
        <section>
          <p className="aru-eyebrow">Consentimiento v{CONSENT_VERSION}</p>
          <h1 className="aru-privacy__title">Consentimiento informado y privacidad de datos</h1>
          <p className="aru-privacy__lead">
            Así cuidamos y usamos lo que aportas. Tu participación ayuda a que la inteligencia artificial aprenda aymara.
          </p>
          <div className="aru-card aru-card--franja">
            <ol className="aru-points aru-privacy__points">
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
          </div>
        </section>

        <aside className="aru-privacy__aside">
          <div className="aru-privacy__identity">
            <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                d="M7 11V8a5 5 0 0 1 10 0v3M6 11h12a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1Z"
              />
            </svg>
            <h2>Tu identidad está protegida</h2>
            <p>
              Se utiliza un código anónimo (UUID). Tu nombre y correo electrónico de Google nunca serán publicados ni
              vinculados a tus audios.
            </p>
          </div>
          <div className="aru-privacy__withdraw">
            <h2>Retirar tu consentimiento</h2>
            <p>Puedes retirar tu consentimiento en cualquier momento escribiendo al equipo de investigación.</p>
          </div>
          <button type="button" className="aru-btn aru-btn--secondary aru-btn--block" onClick={() => navigate(-1)}>
            Volver
          </button>
        </aside>
      </div>
    </AppShell>
  )
}
