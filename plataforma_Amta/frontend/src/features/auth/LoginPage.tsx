import { useState } from 'react'
import { Navigate } from 'react-router-dom'
import { AppShell } from '../../components/layout/AppShell'
import { useAuth } from '../../hooks/useAuth'
import { useMediaQuery } from '../../hooks/useMediaQuery'
import { defaultAuth, type Group, type SignInOptions } from '../../services/auth'
import { googleSignInEnabled } from '../../services/auth/cognitoAuth'
import './AuthPages.css'

const PASOS = [
  { n: '01', titulo: 'Lee', texto: 'Una frase en español.' },
  { n: '02', titulo: 'Escribe', texto: 'Tu traducción al aymara.' },
  { n: '03', titulo: 'Graba', texto: 'Dale voz a tus palabras.' },
]

/** Solo sin Cognito (API simulada o SAM Local): entrar directamente con un rol. */
const DEMO_ROLES: { label: string; groups: Group[] }[] = [
  { label: 'Colaborador', groups: [] },
  { label: 'Revisor', groups: ['Reviewers'] },
  { label: 'Administrador', groups: ['Admins', 'Reviewers'] },
]
const isDemoAuth = defaultAuth?.kind === 'mock' || defaultAuth?.kind === 'local'
const showGoogle = defaultAuth?.kind === 'cognito' && googleSignInEnabled()

const GoogleIcon = () => (
  <svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true">
    <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
    <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
    <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
    <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
  </svg>
)

export function LoginPage() {
  const { state, signIn } = useAuth()
  const [redirecting, setRedirecting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const isMobile = useMediaQuery('(max-width: 900px)')
  // El proxy local vuelve con ?auth=error si Google rechaza o falla el intercambio.
  const oauthError = new URLSearchParams(window.location.search).get('auth') === 'error'

  if (state.status === 'signedIn') return <Navigate to="/" replace />

  const start = async (asGroups?: Group[], options?: SignInOptions) => {
    setRedirecting(true)
    setError(null)
    try {
      await signIn(asGroups, options)
    } catch {
      setRedirecting(false)
      setError('No pudimos abrir el inicio de sesión. Inténtalo de nuevo.')
    }
  }

  const disabled = redirecting || state.status === 'loading' || state.status === 'unconfigured'

  // Cognito Hosted UI: registro e ingreso con correo y contraseña (y Google
  // si el despliegue lo habilitó). No hay formularios propios de login.
  const googleButton = (
    <div className="aru-login__actions">
      <button
        type="button"
        className="aru-btn aru-btn--primary aru-btn--block"
        onClick={() => void start()}
        disabled={disabled}
      >
        {redirecting ? 'Abriendo…' : 'Ingresar o crear cuenta'}
      </button>
      {showGoogle && (
        <button
          type="button"
          className="aru-btn aru-btn--secondary aru-btn--block aru-login__google"
          onClick={() => void start(undefined, { provider: 'Google' })}
          disabled={disabled}
        >
          <GoogleIcon />
          Continuar con Google
        </button>
      )}
      {!isDemoAuth && (
        <p className="aru-login__hint">Con tu correo y una contraseña{showGoogle ? ', o con tu cuenta de Google' : ''}.</p>
      )}
    </div>
  )

  const alerts = (
    <>
      {state.status === 'unconfigured' && (
        <p className="aru-alert aru-alert--warning" role="alert">
          El inicio de sesión todavía no está configurado en este entorno.
        </p>
      )}
      {(error || oauthError || state.status === 'error') && (
        <p className="aru-alert aru-alert--error" role="alert">
          {error ??
            (oauthError
              ? 'No pudimos completar el inicio de sesión con Google. Inténtalo de nuevo.'
              : state.status === 'error'
                ? state.message
                : '')}
        </p>
      )}
    </>
  )

  const demoRoles = isDemoAuth ? (
    <div className="aru-login__demo" role="group" aria-labelledby="login-demo">
      <p id="login-demo" className="aru-login__demo-title">
        Entrar como (solo pruebas, sin Google)
      </p>
      <div className="aru-login__demo-roles">
        {DEMO_ROLES.map((r) => (
          <button
            key={r.label}
            type="button"
            className="aru-btn aru-btn--secondary"
            onClick={() => void start(r.groups.length ? r.groups : undefined)}
            disabled={redirecting || state.status === 'loading'}
          >
            {r.label}
          </button>
        ))}
      </div>
    </div>
  ) : null

  if (isMobile) {
    return (
      <AppShell tagline="Aymara boliviano">
        <div className="aru-login aru-login--mobile">
          <section className="aru-login__hero">
            <p className="aru-login__eyebrow">Tu voz abre camino</p>
            <h1 className="aru-login__title">Ayúdanos a enseñarle aymara a la IA</h1>
            <p className="aru-login__text">
              Comparte tu lengua, por escrito y con tu voz. Cada frase suma.
            </p>
          </section>

          <section className="aru-card aru-card--franja aru-login__card" aria-labelledby="login-titulo">
            <div className="aru-login__card-body">
              <h2 id="login-titulo" className="aru-login__card-title">
                Comienza a colaborar
              </h2>
              {googleButton}
              {alerts}
              {demoRoles}

              <h3 className="aru-login__steps-title">Así de sencillo</h3>
              <ol className="aru-steps">
                {PASOS.map((p) => (
                  <li key={p.n}>
                    <span className="aru-steps__n" aria-hidden="true">
                      {p.n}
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

          <p className="aru-login__mobile-note">Para hablantes de aymara boliviano.</p>
          <p className="aru-login__mobile-note">Tu identidad será anónima.</p>
        </div>
      </AppShell>
    )
  }

  return (
    <AppShell tagline="Aymara boliviano">
      <div className="aru-login">
        <section className="aru-login__hero">
          <p className="aru-login__eyebrow">Aymara boliviano</p>
          <h1 className="aru-login__title">
            Tu lengua.
            <br />
            Tu voz.
            <br />
            Nuestro futuro.
          </h1>
          <p className="aru-login__lead">Ayúdanos a enseñarle aymara a la IA</p>
          <p className="aru-login__text">
            Construyamos un recurso abierto para que el aymara también forme parte de la tecnología.
          </p>
          <div className="aru-franja aru-login__franja" aria-hidden="true" />
          <p className="aru-login__quote">Cada frase guarda una forma de ver el mundo.</p>
        </section>

        <section className="aru-card aru-card--franja aru-login__card" aria-labelledby="login-titulo">
          <div className="aru-login__card-body">
            <h2 id="login-titulo" className="aru-login__card-title">
              Bienvenido a Aru
            </h2>
            <p className="aru-login__card-sub">Colaborar toma solo unos minutos.</p>

            {googleButton}
            {alerts}
            {demoRoles}

            <h3 className="aru-login__steps-title">Tres pasos, un gran aporte</h3>
            <ol className="aru-steps">
              {PASOS.map((p) => (
                <li key={p.n}>
                  <span className="aru-steps__n" aria-hidden="true">
                    {p.n}
                  </span>
                  <span>
                    <strong>{p.titulo}</strong>
                    <span>{p.texto}</span>
                  </span>
                </li>
              ))}
            </ol>
            <p className="aru-login__note">Tu identidad será anónima. Tu aporte, compartido.</p>
          </div>
        </section>
      </div>
    </AppShell>
  )
}
