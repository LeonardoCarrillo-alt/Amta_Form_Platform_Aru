import { beforeEach, describe, expect, it, vi } from 'vitest'

const signInWithRedirect = vi.fn().mockResolvedValue(undefined)
const configure = vi.fn()

vi.mock('aws-amplify', () => ({ Amplify: { configure } }))
vi.mock('aws-amplify/auth', () => ({
  signInWithRedirect,
  fetchAuthSession: vi.fn().mockResolvedValue({}),
  signOut: vi.fn(),
}))
vi.mock('aws-amplify/auth/enable-oauth-listener', () => ({}))
vi.mock('aws-amplify/utils', () => ({ Hub: { listen: vi.fn(() => () => undefined) } }))

const config = {
  userPoolId: 'us-east-1_abc',
  userPoolClientId: 'client',
  domain: 'https://aru-dev-123.auth.us-east-1.amazoncognito.com/',
  redirectUrl: 'https://aru.pages.dev',
}

describe('cognitoAuth.signIn', () => {
  beforeEach(() => {
    signInWithRedirect.mockClear()
    configure.mockClear()
    vi.unstubAllEnvs()
  })

  it('sin proveedor abre el Hosted UI (correo y contraseña)', async () => {
    const { createCognitoAuth } = await import('./cognitoAuth')
    await createCognitoAuth(config).signIn()
    expect(signInWithRedirect).toHaveBeenCalledWith(undefined)
  })

  it('con Google va directo al proveedor', async () => {
    const { createCognitoAuth } = await import('./cognitoAuth')
    await createCognitoAuth(config).signIn(undefined, { provider: 'Google' })
    expect(signInWithRedirect).toHaveBeenCalledWith({ provider: 'Google' })
  })

  it('solo declara Google en Amplify si VITE_COGNITO_GOOGLE=true', async () => {
    const { createCognitoAuth, googleSignInEnabled } = await import('./cognitoAuth')
    createCognitoAuth(config)
    expect(googleSignInEnabled()).toBe(false)
    expect(configure.mock.calls[0][0].Auth.Cognito.loginWith.oauth.providers).toEqual([])
    expect(configure.mock.calls[0][0].Auth.Cognito.loginWith.oauth.domain).toBe(
      'aru-dev-123.auth.us-east-1.amazoncognito.com',
    )

    vi.stubEnv('VITE_COGNITO_GOOGLE', 'true')
    createCognitoAuth(config)
    expect(googleSignInEnabled()).toBe(true)
    expect(configure.mock.calls[1][0].Auth.Cognito.loginWith.oauth.providers).toEqual(['Google'])
  })
})
