import { Navigate } from 'react-router-dom'
import { firstAdminPath } from '../../components/admin/nav'
import { useAuth } from '../../hooks/useAuth'

/** `/admin`: lleva a la primera sección permitida (Admins → dashboard, Reviewers → auditoría). */
export function AdminHome() {
  const { state } = useAuth()
  return <Navigate to={state.status === 'signedIn' ? firstAdminPath(state.groups) : '/'} replace />
}
