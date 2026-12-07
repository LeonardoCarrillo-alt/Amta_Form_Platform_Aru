import { Navigate, Route, Routes } from 'react-router-dom'
import { ProtectedRoute } from '../components/layout/ProtectedRoute'
import { AdminPlaceholder } from '../features/auth/AdminPlaceholder'
import { ConsentPage } from '../features/auth/ConsentPage'
import { HomeRedirect } from '../features/auth/HomeRedirect'
import { LoginPage } from '../features/auth/LoginPage'
import { PrivacyPage } from '../features/auth/PrivacyPage'
import { BatchEndPage } from '../features/batch/BatchEndPage'
import { BatchSelectPage } from '../features/batch/BatchSelectPage'
import { CardPage } from '../features/card/CardPage'

/** Rutas y grupos de design.md §6.2. */
export function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<HomeRedirect />} />
      <Route path="/login" element={<LoginPage />} />
      <Route
        path="/consent"
        element={
          <ProtectedRoute groups={['Collaborators']}>
            <ConsentPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/privacy"
        element={
          <ProtectedRoute>
            <PrivacyPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/batch"
        element={
          <ProtectedRoute groups={['Collaborators']} requireConsent>
            <BatchSelectPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/batch/card"
        element={
          <ProtectedRoute groups={['Collaborators']} requireConsent>
            <CardPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/batch/end"
        element={
          <ProtectedRoute groups={['Collaborators']} requireConsent>
            <BatchEndPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/admin/*"
        element={
          <ProtectedRoute groups={['Admins', 'Reviewers']}>
            <AdminPlaceholder />
          </ProtectedRoute>
        }
      />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}
