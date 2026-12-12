import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { ApiError, setAuthTokenProvider } from '../../services/api'
import { useApi } from '../../services/apiContext'
import { defaultAuth, type AuthService } from '../../services/auth'
import { CONSENT_VERSION } from '../../services/types'
import { AuthContext, type AuthContextValue, type AuthState } from './authContext'

interface AuthProviderProps {
  children: ReactNode
  /** Inyectable para tests. `null` = Cognito sin configurar. */
  auth?: AuthService | null
}

/**
 * Flujo de design.md §5.1:
 * sesión (Hosted UI → Google) → GET /me (crea usuario y asigna Collaborators)
 * → fetchAuthSession({ forceRefresh: true }) si el token aún no trae el grupo
 * → la UI decide entre /consent y /batch.
 */
export function AuthProvider({ children, auth = defaultAuth }: AuthProviderProps) {
  const api = useApi()
  const [state, setState] = useState<AuthState>(auth ? { status: 'loading' } : { status: 'unconfigured' })

  const load = useCallback(async () => {
    if (!auth) {
      setState({ status: 'unconfigured' })
      return
    }
    try {
      let session = await auth.getSession()
      if (!session.signedIn) {
        setState({ status: 'signedOut' })
        return
      }
      setAuthTokenProvider(async () => (await auth.getSession()).idToken)
      const me = await api.getMe()
      if (session.groups.length === 0) {
        // Primer login: el grupo se asignó durante GET /me; renovar el token.
        session = await auth.getSession({ forceRefresh: true })
      }
      setState({ status: 'signedIn', me, groups: session.groups })
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setState({ status: 'signedOut' })
      } else if (error instanceof ApiError && error.code === 'network') {
        setState({ status: 'error', message: 'No pudimos conectar con el servidor. Revisa tu conexión e inténtalo de nuevo.' })
      } else {
        setState({ status: 'error', message: 'No pudimos cargar tu cuenta. Inténtalo de nuevo en unos minutos.' })
      }
    }
  }, [api, auth])

  useEffect(() => {
    // Carga asíncrona: el estado cambia después de los await.
    // oxlint-disable-next-line react/set-state-in-effect
    void load()
  }, [load])

  const value = useMemo<AuthContextValue>(
    () => ({
      state,
      reload: load,
      async signIn(asGroups, options) {
        if (!auth) return
        await auth.signIn(asGroups, options)
      },
      async signOut() {
        if (!auth) return
        setAuthTokenProvider(async () => null)
        await auth.signOut()
        setState({ status: 'signedOut' })
      },
      async acceptConsent() {
        await api.postConsent(CONSENT_VERSION)
        setState((prev) =>
          prev.status === 'signedIn' ? { ...prev, me: { ...prev.me, consentimiento_aceptado: true } } : prev,
        )
      },
    }),
    [api, auth, load, state],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
