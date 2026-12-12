import { createContext } from 'react'
import type { Group, SignInOptions } from '../../services/auth'
import type { Me } from '../../services/types'

export type AuthState =
  | { status: 'loading' }
  | { status: 'unconfigured' }
  | { status: 'signedOut' }
  | { status: 'error'; message: string }
  | { status: 'signedIn'; me: Me; groups: Group[] }

export interface AuthContextValue {
  state: AuthState
  signIn: (asGroups?: Group[], options?: SignInOptions) => Promise<void>
  signOut: () => Promise<void>
  /** POST /consent con la versión vigente y marca el consentimiento como aceptado. */
  acceptConsent: () => Promise<void>
  /** Vuelve a cargar sesión y perfil (p. ej. tras un error de red). */
  reload: () => Promise<void>
}

export const AuthContext = createContext<AuthContextValue | null>(null)

/** Ruta a la que volver después del login o del consentimiento. */
export const RETURN_TO_KEY = 'aru:volver-a'
