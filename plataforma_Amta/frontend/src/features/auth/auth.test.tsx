import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ProtectedRoute } from '../../components/layout/ProtectedRoute'
import { ApiContext } from '../../services/apiContext'
import type { AuthService, Group } from '../../services/auth'
import type { AruApi, Me } from '../../services/types'
import { AuthProvider } from './AuthProvider'
import { ConsentPage } from './ConsentPage'
import { HomeRedirect } from './HomeRedirect'

const baseMe: Me = {
  user_id: 'u1',
  grupo: 'Collaborators',
  variante_dialectal: null,
  consentimiento_aceptado: true,
  estado_cuenta: 'activo',
  lote_activo: null,
}

function fakeAuth(groupsSequence: Group[][], signedIn = true) {
  let call = 0
  const getSession = vi.fn(async (options?: { forceRefresh?: boolean }) => {
    if (!signedIn) return { signedIn: false, idToken: null, groups: [] }
    const groups = options?.forceRefresh ? groupsSequence[groupsSequence.length - 1] : groupsSequence[Math.min(call++, 0)]
    return { signedIn: true, idToken: 'token', groups }
  })
  const auth: AuthService = { kind: 'mock', getSession, signIn: vi.fn(), signOut: vi.fn() }
  return { auth, getSession }
}

function fakeApi(me: Partial<Me> = {}) {
  const api = {
    getMe: vi.fn(async () => ({ ...baseMe, ...me })),
    postConsent: vi.fn(async () => ({ fecha: '2026-12-07T00:00:00Z' })),
  } as unknown as AruApi
  return api
}

function renderAt(path: string, api: AruApi, auth: AuthService) {
  return render(
    <ApiContext.Provider value={api}>
      <MemoryRouter initialEntries={[path]}>
        <AuthProvider auth={auth}>
          <Routes>
            <Route path="/" element={<HomeRedirect />} />
            <Route path="/login" element={<p>Pantalla de login</p>} />
            <Route
              path="/consent"
              element={
                <ProtectedRoute groups={['Collaborators']}>
                  <ConsentPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/batch"
              element={
                <ProtectedRoute groups={['Collaborators']} requireConsent>
                  <p>Elegir lote</p>
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin/*"
              element={
                <ProtectedRoute groups={['Admins', 'Reviewers']}>
                  <p>Panel admin</p>
                </ProtectedRoute>
              }
            />
          </Routes>
        </AuthProvider>
      </MemoryRouter>
    </ApiContext.Provider>,
  )
}

beforeEach(() => sessionStorage.clear())
afterEach(cleanup)

describe('ProtectedRoute', () => {
  it('un Collaborator en /admin/* ve 403 en pantalla', async () => {
    const { auth } = fakeAuth([['Collaborators']])
    renderAt('/admin/audit', fakeApi(), auth)
    expect(await screen.findByText('403')).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'No tienes permiso para ver esta página' })).toBeTruthy()
    expect(screen.queryByText('Panel admin')).toBeNull()
  })

  it('un Admin sí entra a /admin/*', async () => {
    const { auth } = fakeAuth([['Admins', 'Collaborators']])
    renderAt('/admin/audit', fakeApi(), auth)
    expect(await screen.findByText('Panel admin')).toBeTruthy()
  })

  it('sin sesión redirige a /login', async () => {
    const { auth } = fakeAuth([[]], false)
    renderAt('/batch', fakeApi(), auth)
    expect(await screen.findByText('Pantalla de login')).toBeTruthy()
  })

  it('sin consentimiento, /batch redirige a /consent', async () => {
    const { auth } = fakeAuth([['Collaborators']])
    renderAt('/batch', fakeApi({ consentimiento_aceptado: false }), auth)
    expect(await screen.findByRole('heading', { name: 'Construyamos con confianza' })).toBeTruthy()
  })
})

describe('Flujo de primer login', () => {
  it('tras GET /me renueva el token (forceRefresh) para obtener el grupo asignado', async () => {
    const { auth, getSession } = fakeAuth([[], ['Collaborators']])
    const api = fakeApi({ consentimiento_aceptado: false })
    renderAt('/', api, auth)
    expect(await screen.findByRole('heading', { name: 'Construyamos con confianza' })).toBeTruthy()
    expect(api.getMe).toHaveBeenCalledOnce()
    expect(getSession).toHaveBeenCalledWith({ forceRefresh: true })
  })

  it('login → consentimiento → selección de lote', async () => {
    const { auth } = fakeAuth([[], ['Collaborators']])
    const api = fakeApi({ consentimiento_aceptado: false })
    renderAt('/', api, auth)
    await screen.findByRole('heading', { name: 'Construyamos con confianza' })

    const accept = screen.getByRole('button', { name: 'Aceptar y continuar' })
    expect(accept).toHaveProperty('disabled', true)
    fireEvent.click(screen.getByRole('checkbox'))
    await act(async () => fireEvent.click(accept))

    expect(api.postConsent).toHaveBeenCalledWith('1.0')
    expect(await screen.findByText('Elegir lote')).toBeTruthy()
  })

  it('un usuario que ya aceptó va directo a /batch', async () => {
    const { auth } = fakeAuth([['Collaborators']])
    renderAt('/', fakeApi(), auth)
    expect(await screen.findByText('Elegir lote')).toBeTruthy()
  })

  it('cuenta suspendida: no entra a /batch', async () => {
    const { auth } = fakeAuth([['Collaborators']])
    renderAt('/batch', fakeApi({ estado_cuenta: 'suspendido' }), auth)
    expect((await screen.findByRole('alert')).textContent).toMatch(/suspendida/)
    expect(screen.queryByText('Elegir lote')).toBeNull()
  })
})
