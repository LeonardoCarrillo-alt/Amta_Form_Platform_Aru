import { createContext, useContext } from 'react'
import { httpApi } from './api'
import { createMockApi } from './mockApi'
import type { AruApi } from './types'

/**
 * Se usa la API simulada si no hay VITE_API_BASE_URL o si
 * VITE_USE_MOCK_API=true. Con el backend desplegado basta con definir
 * VITE_API_BASE_URL en .env.local (T1.8 / load-env.sh).
 */
export const isUsingMockApi: boolean =
  import.meta.env.VITE_USE_MOCK_API === 'true' || !import.meta.env.VITE_API_BASE_URL

export const defaultApi: AruApi = isUsingMockApi ? createMockApi() : httpApi

export const ApiContext = createContext<AruApi>(defaultApi)

export function useApi(): AruApi {
  return useContext(ApiContext)
}
