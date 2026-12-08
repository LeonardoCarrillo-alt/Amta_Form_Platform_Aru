import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useOptionalAuth } from '../../hooks/useAuth'
import '../../styles/ui.css'
import './AppShell.css'

/** Chakana (cruz andina escalonada) del logo. */
export function Chakana({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="var(--aru-granate)"
        fillRule="evenodd"
        d="M8 0h8v4h4v4h4v8h-4v4h-4v4H8v-4H4v-4H0V8h4V4h4V0Zm2 10v4h4v-4h-4Z"
      />
    </svg>
  )
}

interface AppShellProps {
  children: ReactNode
  /** Texto corto junto al logo (en móvil). */
  tagline?: string
  /** Contenido extra a la derecha del encabezado. */
  headerExtra?: ReactNode
}

function UserMenu() {
  const auth = useOptionalAuth()
  if (auth?.state.status !== 'signedIn') return null
  const isTeam = auth.state.groups.includes('Admins') || auth.state.groups.includes('Reviewers')
  return (
    <div className="aru-shell__user">
      {isTeam && (
        <Link to="/admin" className="aru-link">
          Panel
        </Link>
      )}
      <button type="button" className="aru-link" onClick={() => void auth.signOut()}>
        Cerrar sesión
      </button>
    </div>
  )
}

export function AppShell({ children, tagline = 'Una lengua viva. Un futuro compartido.', headerExtra }: AppShellProps) {
  return (
    <div className="aru-shell">
      <div className="aru-franja" aria-hidden="true" />
      <header className="aru-shell__header">
        <Link to="/" className="aru-shell__brand" aria-label="Aru, inicio">
          <Chakana />
          <span className="aru-shell__name">Aru</span>
        </Link>
        <span className="aru-shell__tagline">{tagline}</span>
        <nav className="aru-shell__nav" aria-label="Idiomas">
          <span>Español</span>
          <span aria-hidden="true">/</span>
          <span>Aymara boliviano</span>
        </nav>
        {headerExtra}
        <UserMenu />
      </header>
      <main className="aru-shell__main">{children}</main>
      <footer className="aru-shell__footer">
        <span>Aru · Una iniciativa para la investigación del aymara</span>
        <span className="aru-shell__footer-links">
          <Link to="/privacy">Privacidad</Link>
          <span aria-hidden="true">·</span>
          <span>Contacto</span>
        </span>
      </footer>
    </div>
  )
}
