/**
 * Autenticación real con Cognito Hosted UI + Google usando `aws-amplify` v6
 * (módulo `aws-amplify/auth`, API v6: signInWithRedirect / fetchAuthSession).
 *
 * El callback de OAuth vuelve a la raíz del sitio (CallbackURLs = FrontendOrigin
 * en template.yaml). Amplify intercambia el `code` de forma asíncrona, así que
 * `getSession` espera a que termine antes de responder.
 */
import { Amplify } from 'aws-amplify'
import { fetchAuthSession, signInWithRedirect, signOut } from 'aws-amplify/auth'
import 'aws-amplify/auth/enable-oauth-listener'
import { Hub } from 'aws-amplify/utils'
import { parseGroups, signedOutSession, type AuthService, type AuthSession } from './types'

export interface CognitoConfig {
  userPoolId: string
  userPoolClientId: string
  /** Dominio del Hosted UI, con o sin https:// (output CognitoHostedUIDomain). */
  domain: string
  /** URL de retorno; debe coincidir EXACTAMENTE con CallbackURLs de Cognito. */
  redirectUrl: string
}

export function readCognitoConfig(env: ImportMetaEnv = import.meta.env): CognitoConfig | null {
  const userPoolId = env.VITE_COGNITO_USER_POOL_ID?.trim()
  const userPoolClientId = env.VITE_COGNITO_USER_POOL_CLIENT_ID?.trim()
  const domain = env.VITE_COGNITO_HOSTED_UI_DOMAIN?.trim()
  if (!userPoolId || !userPoolClientId || !domain) return null
  const redirectUrl = env.VITE_COGNITO_REDIRECT_URL?.trim() || window.location.origin
  return { userPoolId, userPoolClientId, domain, redirectUrl }
}

const OAUTH_TIMEOUT_MS = 20_000

/** Espera a que Amplify termine el intercambio del `code` (si la URL trae uno). */
function waitForOAuthCallback(): Promise<void> {
  const params = new URLSearchParams(window.location.search)
  if (!params.has('code') && !params.has('error')) return Promise.resolve()

  return new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(timer)
      stop()
      // Quitar ?code=&state= de la barra de direcciones.
      window.history.replaceState(window.history.state, '', window.location.pathname)
      resolve()
    }
    const timer = setTimeout(done, OAUTH_TIMEOUT_MS)
    const stop = Hub.listen('auth', ({ payload }) => {
      if (
        payload.event === 'signInWithRedirect' ||
        payload.event === 'signInWithRedirect_failure' ||
        payload.event === 'customOAuthState'
      ) {
        done()
      }
    })
  })
}

/** Google se muestra solo si el despliegue lo habilitó (VITE_COGNITO_GOOGLE=true). */
export function googleSignInEnabled(): boolean {
  return import.meta.env.VITE_COGNITO_GOOGLE === 'true'
}

export function createCognitoAuth(config: CognitoConfig): AuthService {
  const domain = config.domain.replace(/^https?:\/\//, '').replace(/\/$/, '')
  Amplify.configure({
    Auth: {
      Cognito: {
        userPoolId: config.userPoolId,
        userPoolClientId: config.userPoolClientId,
        loginWith: {
          oauth: {
            domain,
            scopes: ['openid', 'email', 'profile'],
            redirectSignIn: [config.redirectUrl],
            redirectSignOut: [config.redirectUrl],
            responseType: 'code',
            providers: googleSignInEnabled() ? ['Google'] : [],
          },
        },
      },
    },
  })

  const callbackDone = waitForOAuthCallback()

  return {
    kind: 'cognito',
    async getSession(options = {}): Promise<AuthSession> {
      await callbackDone
      try {
        const session = await fetchAuthSession({ forceRefresh: options.forceRefresh ?? false })
        const idToken = session.tokens?.idToken
        if (!idToken) return signedOutSession
        return {
          signedIn: true,
          idToken: idToken.toString(),
          groups: parseGroups(idToken.payload['cognito:groups']),
        }
      } catch {
        return signedOutSession
      }
    },
    async signIn(_asGroups, options = {}) {
      try {
        // Sin proveedor: Hosted UI de Cognito (registro/ingreso con correo y,
        // si está habilitado, el botón de Google). Con Google: directo.
        await signInWithRedirect(options.provider ? { provider: options.provider } : undefined)
      } catch (error) {
        // Ya había una sesión activa: basta con volver al inicio.
        if ((error as { name?: string }).name === 'UserAlreadyAuthenticatedException') {
          window.location.assign('/')
          return
        }
        throw error
      }
    },
    async signOut() {
      await signOut()
    },
  }
}
