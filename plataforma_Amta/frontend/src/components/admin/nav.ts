import type { ReactNode } from 'react'
import { createElement } from 'react'
import type { Group } from '../../services/auth'

interface NavItem {
  to: string
  label: string
  groups: Group[]
  icon: ReactNode
}

export const icon = (d: string): ReactNode =>
  createElement(
    'svg',
    { width: 20, height: 20, viewBox: '0 0 24 24', 'aria-hidden': true },
    createElement('path', { d, fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' }),
  )

export const ADMIN_NAV: NavItem[] = [
  { to: '/admin/dashboard', label: 'Dashboard', groups: ['Admins'], icon: icon('M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z') },
  { to: '/admin/audit', label: 'Auditoría', groups: ['Reviewers', 'Admins'], icon: icon('M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6zM9 12l2 2 4-4') },
  { to: '/admin/history', label: 'Historial', groups: ['Reviewers', 'Admins'], icon: icon('M12 7v5l3 2M3.5 12a8.5 8.5 0 1 0 2.5-6M3 4v4h4') },
  { to: '/admin/lexicon', label: 'Banco de frases', groups: ['Admins'], icon: icon('M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3zM5 17a3 3 0 0 1 3-3h11') },
  { to: '/admin/users', label: 'Colaboradores', groups: ['Admins'], icon: icon('M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21a7 7 0 0 1 14 0M16 3.5a4 4 0 0 1 0 7.5M22 21a7 7 0 0 0-4-6.3') },
  { to: '/admin/export', label: 'Exportar dataset', groups: ['Admins'], icon: icon('M12 3v12M7 10l5 5 5-5M4 19h16') },
]

/** Primera sección disponible para los grupos del usuario. */
export function firstAdminPath(groups: Group[]): string {
  return ADMIN_NAV.find((item) => item.groups.some((g) => groups.includes(g)))?.to ?? '/'
}

