/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_BASE_URL?: string
  readonly VITE_COGNITO_USER_POOL_ID?: string
  readonly VITE_COGNITO_USER_POOL_CLIENT_ID?: string
  readonly VITE_COGNITO_HOSTED_UI_DOMAIN?: string
  readonly VITE_COGNITO_REDIRECT_URL?: string
  /** "true" muestra «Continuar con Google» (requiere el proveedor Google en Cognito). */
  readonly VITE_COGNITO_GOOGLE?: string
  readonly VITE_USE_MOCK_API?: string
  readonly VITE_AUTH_MODE?: 'local' | 'local-google' | 'cognito'
}
