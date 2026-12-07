import type { ReactNode } from 'react'
import { Link, Navigate, useLocation } from 'react-router-dom'
import { RETURN_TO_KEY } from '../../features/auth/authContext'
import { useAuth } from '../../hooks/useAuth'
import type { Group } from '../../services/auth'
import { AppShell } from './AppShell'

interface ProtectedRouteProps {
  children: ReactNode
  /** Grupos permitidos (basta con uno). Sin valor: cualquier usuario con sesión. */
  groups?: Group[]
  /** Si es true y no aceptó el consentimiento, redirige a /consent. */
  requireConsent?: boolean
}

export function FullPageStatus({ children }: { children: ReactNode }) {
  return (
    <AppShell>
      <div className="aru-page-status">{children}</div>
    </AppShell>
  )
}

export function ProtectedRoute({ children, groups, requireConsent = false }: ProtectedRouteProps) {
  const { state, reload } = useAuth()
  const location = useLocation()

  if (state.status === 'loading') {
    return (
      <FullPageStatus>
        <p role="status">Cargando tu cuenta…</p>
      </FullPageStatus>
    )
  }

  if (state.status === 'unconfigured') {
    return (
      <FullPageStatus>
        <div className="aru-alert aru-alert--error" role="alert">
          <p>
            Falta la configuración de inicio de sesión (variables <code>VITE_COGNITO_*</code>). Genérala con{' '}
            <code>scripts/load-env.sh</code>.
          </p>
        </div>
      </FullPageStatus>
    )
  }

  if (state.status === 'error') {
    return (
      <FullPageStatus>
        <div className="aru-alert aru-alert--error" role="alert">
          <p>{state.message}</p>
          <button type="button" className="aru-btn aru-btn--secondary" onClick={() => void reload()}>
            Reintentar
          </button>
        </div>
      </FullPageStatus>
    )
  }

  if (state.status === 'signedOut') {
    try {
      sessionStorage.setItem(RETURN_TO_KEY, location.pathname)
    } catch {
      // ignorar
    }
    return <Navigate to="/login" replace />
  }

  if (state.me.estado_cuenta === 'suspendido') {
    return (
      <FullPageStatus>
        <div className="aru-alert aru-alert--warning" role="alert">
          <p>Tu cuenta está suspendida por ahora. Si crees que es un error, escribe al equipo del proyecto.</p>
        </div>
      </FullPageStatus>
    )
  }

  if (groups && !groups.some((g) => state.groups.includes(g))) {
    return (
      <FullPageStatus>
        <div className="aru-forbidden" role="alert">
          <p className="aru-forbidden__code">403</p>
          <h1>No tienes permiso para ver esta página</h1>
          <p>Esta sección es solo para el equipo del proyecto.</p>
          <Link className="aru-btn aru-btn--primary" to="/">
            Volver al inicio
          </Link>
        </div>
      </FullPageStatus>
    )
  }

  if (requireConsent && !state.me.consentimiento_aceptado) {
    try {
      sessionStorage.setItem(RETURN_TO_KEY, location.pathname)
    } catch {
      // ignorar
    }
    return <Navigate to="/consent" replace />
  }

  return <>{children}</>
}
