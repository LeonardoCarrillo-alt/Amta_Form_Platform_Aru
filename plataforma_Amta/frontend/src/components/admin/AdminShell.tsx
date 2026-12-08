import { useState, type ReactNode } from 'react'
import { NavLink } from 'react-router-dom'
import { useAuth } from '../../hooks/useAuth'
import { Chakana } from '../layout/AppShell'
import '../../styles/ui.css'
import './admin.css'
import { ADMIN_NAV, icon } from './nav'

interface AdminShellProps {
  title: string
  subtitle?: string
  actions?: ReactNode
  children: ReactNode
}

export function AdminShell({ title, subtitle, actions, children }: AdminShellProps) {
  const { state, signOut } = useAuth()
  const [open, setOpen] = useState(false)
  const groups = state.status === 'signedIn' ? state.groups : []
  const role = groups.includes('Admins') ? 'Administrador' : groups.includes('Reviewers') ? 'Revisor' : 'Colaborador'
  const items = ADMIN_NAV.filter((item) => item.groups.some((g) => groups.includes(g)))
  const initials = role === 'Administrador' ? 'AD' : 'RV'

  return (
    <div className="aru-admin">
      <aside className={`aru-admin__sidebar${open ? ' is-open' : ''}`} aria-label="Menú de administración">
        <div className="aru-admin__brand">
          <span className="aru-admin__logo">
            <Chakana size={30} />
          </span>
          <span>
            <strong>Aru</strong>
            <small>Plataforma Amta · Admin</small>
          </span>
        </div>
        <nav className="aru-admin__nav">
          {items.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) => `aru-admin__link${isActive ? ' is-active' : ''}`}
              onClick={() => setOpen(false)}
            >
              {item.icon}
              {item.label}
            </NavLink>
          ))}
          {groups.includes('Collaborators') && (
            <NavLink to="/batch" className="aru-admin__link aru-admin__link--secondary" onClick={() => setOpen(false)}>
              {icon('M5 12h14M13 6l6 6-6 6')}
              Vista de colaborador
            </NavLink>
          )}
        </nav>
        <div className="aru-admin__user">
          <span className="aru-admin__avatar" aria-hidden="true">
            {initials}
          </span>
          <span className="aru-admin__user-text">
            <strong>{role}</strong>
            <button type="button" onClick={() => void signOut()}>
              Cerrar sesión
            </button>
          </span>
        </div>
      </aside>
      {open && <button type="button" className="aru-admin__scrim" aria-label="Cerrar menú" onClick={() => setOpen(false)} />}

      <div className="aru-admin__body">
        <div className="aru-franja" aria-hidden="true" />
        <header className="aru-admin__topbar">
          <button
            type="button"
            className="aru-admin__menu"
            aria-label="Abrir menú"
            aria-expanded={open}
            onClick={() => setOpen(true)}
          >
            {icon('M4 6h16M4 12h16M4 18h16')}
          </button>
          <span className="aru-admin__topbar-brand">
            <Chakana size={24} />
            Aru
          </span>
          <span className="aru-admin__avatar aru-admin__avatar--small" aria-hidden="true">
            {initials}
          </span>
        </header>
        <main className="aru-admin__main">
          <div className="aru-admin__head">
            <div>
              <h1 className="aru-admin__title">{title}</h1>
              {subtitle && <p className="aru-admin__subtitle">{subtitle}</p>}
            </div>
            {actions && <div className="aru-admin__actions">{actions}</div>}
          </div>
          {children}
        </main>
      </div>
    </div>
  )
}
