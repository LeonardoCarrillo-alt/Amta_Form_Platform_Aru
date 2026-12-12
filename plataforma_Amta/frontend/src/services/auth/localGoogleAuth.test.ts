import { afterEach, describe, expect, it, vi } from 'vitest'
import { createLocalGoogleAuth } from './localGoogleAuth'

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('createLocalGoogleAuth (demo local con Google)', () => {
  it('lee la sesión del proxy y normaliza los grupos', async () => {
    vi.stubEnv('VITE_API_BASE_URL', 'http://127.0.0.1:8080/api')
    const fetchMock = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            signedIn: true,
            user: { sub: 'google-sub', email: 'demo@example.com', name: 'Demo' },
            groups: ['Collaborators', 'Reviewers'],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
    )
    vi.stubGlobal('fetch', fetchMock)

    const session = await createLocalGoogleAuth().getSession()

    expect(session).toEqual({
      signedIn: true,
      idToken: null,
      groups: ['Collaborators', 'Reviewers'],
    })
    expect(fetchMock).toHaveBeenCalledWith(
      'http://127.0.0.1:8080/auth/session',
      expect.objectContaining({ credentials: 'include' }),
    )
  })

  it('devuelve sesión cerrada cuando el proxy no tiene sesión', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ signedIn: false }), { status: 200 })),
    )

    expect(await createLocalGoogleAuth().getSession()).toEqual({
      signedIn: false,
      idToken: null,
      groups: [],
    })
  })

  it('devuelve sesión cerrada si falla la red', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('offline')
      }),
    )

    expect(await createLocalGoogleAuth().getSession()).toEqual({
      signedIn: false,
      idToken: null,
      groups: [],
    })
  })
})
