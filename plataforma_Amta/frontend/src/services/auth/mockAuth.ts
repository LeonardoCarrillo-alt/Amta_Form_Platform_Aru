/**
 * Autenticación simulada para desarrollo y demostraciones sin Cognito.
 * Imita el primer login real: la sesión empieza SIN grupo y el grupo
 * `Collaborators` aparece recién después de GET /me (ver mockApi.getMe),
 * por eso el AuthProvider debe renovar la sesión igual que con Cognito.
 */
import { ALL_GROUPS, parseGroups, signedOutSession, type AuthService, type AuthSession, type Group } from './types'

const SESSION_KEY = 'aru-mock:sesion'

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

export function createMockAuth(): AuthService {
  return {
    kind: 'mock',
    async getSession(): Promise<AuthSession> {
      const s = read()
      if (!s.signedIn) return signedOutSession
      return { signedIn: true, idToken: 'mock-id-token', groups: s.groups }
    },
    async signIn() {
      // Igual que Cognito: al volver del login el usuario aún no tiene grupo.
      write({ signedIn: true, groups: [] })
      window.location.assign('/')
    },
    async signOut() {
      write({ signedIn: false, groups: [] })
      window.location.assign('/login')
    },
  }
}
