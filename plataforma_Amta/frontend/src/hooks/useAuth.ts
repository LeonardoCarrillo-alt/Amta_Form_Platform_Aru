import { useContext } from 'react'
import { AuthContext, type AuthContextValue } from '../features/auth/authContext'

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext)
  if (!value) throw new Error('useAuth debe usarse dentro de <AuthProvider>')
  return value
}

/** Igual que useAuth, pero devuelve null fuera del proveedor (p. ej. en la demo del grabador). */
export function useOptionalAuth(): AuthContextValue | null {
  return useContext(AuthContext)
}
