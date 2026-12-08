import { Navigate } from 'react-router-dom'
import { FullPageStatus } from '../../components/layout/ProtectedRoute'
import { useAuth } from '../../hooks/useAuth'
import { RETURN_TO_KEY } from './authContext'

/**
 * Ruta "/": también es la URL de retorno del login de Cognito. Espera a que
 * termine el intercambio del código y envía a cada usuario a su pantalla.
 */
export function HomeRedirect() {
  const { state, reload } = useAuth()

  if (state.status === 'loading') {
    return (
      <FullPageStatus>
        <p role="status">Iniciando sesión…</p>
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
  if (state.status !== 'signedIn') return <Navigate to="/login" replace />
  const isTeam = state.groups.includes('Admins') || state.groups.includes('Reviewers')
  if (!isTeam && !state.me.consentimiento_aceptado && state.groups.includes('Collaborators')) {
    return <Navigate to="/consent" replace />
  }

  // El equipo (Admins/Reviewers) entra al panel; los colaboradores, a su lote.
  let target = isTeam ? '/admin' : '/batch'
  try {
    const saved = sessionStorage.getItem(RETURN_TO_KEY)
    sessionStorage.removeItem(RETURN_TO_KEY)
    if (saved && saved !== '/' && saved !== '/login') target = saved
  } catch {
    // ignorar
  }
  return <Navigate to={target} replace />
}
