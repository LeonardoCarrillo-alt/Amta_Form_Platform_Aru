/**
 * Autenticación simulada para desarrollo y demostraciones sin Cognito.
 * Imita el primer login real: la sesión empieza SIN grupo y el grupo
 * `Collaborators` aparece recién después de GET /me (ver mockApi.getMe),
 * por eso el AuthProvider debe renovar la sesión igual que con Cognito.
 */
import { ALL_GROUPS, parseGroups, signedOutSession, type AuthService, type AuthSession, type Group } from './types'

const SESSION_KEY = 'aru-mock:sesion'
const LOCAL_SUB_KEY = 'aru-local:sub'

interface StoredSession {
  signedIn: boolean
  groups: Group[]
}

function read(): StoredSession {
  try {
    const raw = localStorage.getItem(SESSION_KEY)
    if (!raw) return { signedIn: false, groups: [] }
    const parsed = JSON.parse(raw) as StoredSession
    return { signedIn: Boolean(parsed.signedIn), groups: parseGroups(parsed.groups) }
  } catch {
    return { signedIn: false, groups: [] }
  }
}

function write(session: StoredSession): void {
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify(session))
  } catch {
    // ignorar
  }
}

/** Lo usa la API simulada al ejecutar GET /me (equivale a AdminAddUserToGroup). */
export function mockAddGroup(group: Group): void {
  const s = read()
  if (s.signedIn && !s.groups.includes(group)) write({ ...s, groups: [...s.groups, group] })
}

/** Panel de demostración: cambiar los grupos de la sesión simulada. */
export function mockSetGroups(groups: Group[]): void {
  const s = read()
  write({ ...s, groups: groups.filter((g) => ALL_GROUPS.includes(g)) })
}

export function mockGetGroups(): Group[] {
  return read().groups
}

/** Identificador estable del usuario local (equivale al `sub` de Cognito). */
export function localSub(): string {
  try {
    let sub = localStorage.getItem(LOCAL_SUB_KEY)
    if (!sub) {
      sub = `local-${Math.random().toString(36).slice(2, 10)}`
      localStorage.setItem(LOCAL_SUB_KEY, sub)
    }
    return sub
  } catch {
    return 'local-user'
  }
}

/**
 * - `mock`: sesión simulada para la API simulada. Empieza sin grupo, como un
 *   primer login real; GET /me simulado agrega Collaborators.
 * - `local`: sesión simulada para el backend en SAM Local (scripts/local).
 *   El backend lee los claims de las cabeceras `x-local-sub` y
 *   `x-local-groups`, así que la sesión empieza con Collaborators.
 */
export function createMockAuth(kind: 'mock' | 'local' = 'mock'): AuthService {
  return {
    kind,
    async getSession(): Promise<AuthSession> {
      const s = read()
      if (!s.signedIn) return signedOutSession
      return { signedIn: true, idToken: kind === 'local' ? null : 'mock-id-token', groups: s.groups }
    },
    async signIn(asGroups?: Group[]) {
      const groups = asGroups ?? (kind === 'local' ? ['Collaborators'] : [])
      write({ signedIn: true, groups: groups.filter((g) => ALL_GROUPS.includes(g)) })
      window.location.assign('/')
    },
    async signOut() {
      write({ signedIn: false, groups: [] })
      window.location.assign('/login')
    },
  }
}
