import { isUsingMockApi } from '../apiContext'
import { createCognitoAuth, readCognitoConfig } from './cognitoAuth'
import { createMockAuth } from './mockAuth'
import type { AuthService } from './types'

export * from './types'

/**
 * Con la API simulada se usa la sesión simulada. Con la API real se exige la
 * configuración de Cognito (VITE_COGNITO_*), generada por scripts/load-env.sh.
 */
function createDefaultAuth(): AuthService | null {
  if (isUsingMockApi) return createMockAuth()
  const config = readCognitoConfig()
  return config ? createCognitoAuth(config) : null
}

export const defaultAuth: AuthService | null = createDefaultAuth()
