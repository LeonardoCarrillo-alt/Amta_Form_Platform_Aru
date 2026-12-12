import { isUsingMockApi } from '../apiContext'
import { setExtraHeadersProvider } from '../api'
import { createCognitoAuth, readCognitoConfig } from './cognitoAuth'
import { createLocalGoogleAuth } from './localGoogleAuth'
import { createMockAuth, localSub, mockGetGroups } from './mockAuth'
import type { AuthService } from './types'

export * from './types'

/** ¿La API apunta a esta misma máquina (SAM Local o el proxy de scripts/local)? */
function apiIsLocal(): boolean {
  const base = import.meta.env.VITE_API_BASE_URL ?? ''
  try {
    const host = new URL(base, window.location.origin).hostname
    return host === 'localhost' || host === '127.0.0.1' || host === '[::1]'
  } catch {
    return false
  }
}

/**
 * Modos de autenticación:
 * - API simulada → sesión simulada (`mock`).
 * - VITE_AUTH_MODE=local-google → login real con Google vía proxy local,
 *   sin Cognito ni AWS (solo para la demo local).
 * - VITE_AUTH_MODE=local, o API en localhost sin Cognito configurado →
 *   sesión local (`local`) que envía `x-local-sub` y `x-local-groups` a SAM Local.
 * - En otro caso → Cognito Hosted UI + Google (requiere VITE_COGNITO_*).
 */
function createDefaultAuth(): AuthService | null {
  if (isUsingMockApi) return createMockAuth('mock')
  if (import.meta.env.VITE_AUTH_MODE === 'local-google') return createLocalGoogleAuth()
  const config = readCognitoConfig()
  const wantsLocal = import.meta.env.VITE_AUTH_MODE === 'local' || (!config && apiIsLocal())
  if (wantsLocal) {
    setExtraHeadersProvider(() => ({ 'x-local-sub': localSub(), 'x-local-groups': mockGetGroups().join(',') }))
    return createMockAuth('local')
  }
  return config ? createCognitoAuth(config) : null
}

export const defaultAuth: AuthService | null = createDefaultAuth()
