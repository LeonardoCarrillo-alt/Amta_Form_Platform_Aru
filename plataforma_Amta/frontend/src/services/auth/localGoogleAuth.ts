/**
 * Login real con Google SOLO para la demo local (sin AWS/Cognito).
 *
 * El proxy de `scripts/local/dev-proxy.mjs` hace el intercambio OAuth y guarda
 * una sesión en una cookie HttpOnly. Aquí solo consultamos `/auth/session` y
 * redirigimos a `/auth/google`. En producción se usa `cognitoAuth.ts`.
 */

import { parseGroups, signedOutSession, type AuthService, type AuthSession } from './types'

interface LocalGoogleSession {
  signedIn: boolean
  user?: { sub: string; email: string; name?: string }
  groups?: string[]
}

/** Origen del proxy local (donde viven `/auth/*`). */
function authOrigin(): string {
  const base = import.meta.env.VITE_API_BASE_URL ?? ''
  try {
    return new URL(base, window.location.origin).origin
  } catch {
    return window.location.origin
  }
}

export function createLocalGoogleAuth(): AuthService {
  const origin = authOrigin()

  return {
    kind: 'local-google',
    async getSession(): Promise<AuthSession> {
      try {
        const response = await fetch(`${origin}/auth/session`, {
          credentials: 'include',
          cache: 'no-store',
          headers: { accept: 'application/json' },
        })
        if (!response.ok) return signedOutSession
        const data = (await response.json()) as LocalGoogleSession
        if (!data.signedIn) return signedOutSession
        return {
          signedIn: true,
          // El proxy inyecta las cabeceras locales; no hay JWT que enviar.
          idToken: null,
          groups: parseGroups(data.groups),
        }
      } catch {
        return signedOutSession
      }
    },
    async signIn() {
      window.location.assign(`${origin}/auth/google`)
    },
    async signOut() {
      try {
        await fetch(`${origin}/auth/logout`, { method: 'POST', credentials: 'include' })
      } catch {
        // La sesión local se cierra igual al recargar.
      }
      window.location.assign('/')
    },
  }
}
