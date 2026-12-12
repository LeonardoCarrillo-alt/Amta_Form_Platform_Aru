/** Grupos de Cognito (design.md §2.1). */
export type Group = 'Admins' | 'Reviewers' | 'Collaborators'
export const ALL_GROUPS: Group[] = ['Admins', 'Reviewers', 'Collaborators']

export interface AuthSession {
  signedIn: boolean
  /** ID token (JWT). API Gateway valida `aud` = client ID, que solo trae el ID token. */
  idToken: string | null
  groups: Group[]
}

export interface AuthService {
  readonly kind: 'cognito' | 'mock' | 'local' | 'local-google'
  /**
   * Sesión actual. Con `forceRefresh` renueva los tokens (necesario tras el
   * primer GET /me para que el JWT incluya el grupo recién asignado).
   */
  getSession(options?: { forceRefresh?: boolean }): Promise<AuthSession>
  /** Redirige al Hosted UI de Cognito → Google. */
  /** `asGroups` solo lo usan las sesiones simuladas/locales (botones de demo del login). */
  signIn(asGroups?: Group[], options?: SignInOptions): Promise<void>
  /** Cierra la sesión (en Cognito, también en el Hosted UI). */
  signOut(): Promise<void>
}

export const signedOutSession: AuthSession = { signedIn: false, idToken: null, groups: [] }

/** Lee `cognito:groups` del payload del token (arreglo o texto separado por comas). */
export function parseGroups(value: unknown): Group[] {
  const raw = Array.isArray(value)
    ? value
    : typeof value === 'string'
      ? value.replace(/[[\]]/g, '').split(/[,\s]+/)
      : []
  return raw.map(String).filter((g): g is Group => (ALL_GROUPS as string[]).includes(g))
}

/**
 * Cognito: sin `provider` abre el Hosted UI (correo y contraseña, y Google si
 * está habilitado); con `provider: 'Google'` va directo a Google.
 */
export interface SignInOptions {
  provider?: 'Google'
}
