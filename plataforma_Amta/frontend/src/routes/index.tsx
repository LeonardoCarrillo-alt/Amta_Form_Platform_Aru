import { Navigate, Route, Routes } from 'react-router-dom'
import { ProtectedRoute } from '../components/layout/ProtectedRoute'
import { AdminHome } from '../features/admin/AdminHome'
import { AuditPage } from '../features/admin/audit/AuditPage'
import { DashboardPage } from '../features/admin/dashboard/DashboardPage'
import { ExportPage } from '../features/admin/export/ExportPage'
import { HistoryPage } from '../features/admin/history/HistoryPage'
import { LexiconPage } from '../features/admin/lexicon/LexiconPage'
import { UsersPage } from '../features/admin/users/UsersPage'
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
        path="/admin"
        element={
          <ProtectedRoute groups={['Admins', 'Reviewers']}>
            <AdminHome />
          </ProtectedRoute>
        }
      />
      <Route
        path="/admin/audit"
        element={
          <ProtectedRoute groups={['Reviewers', 'Admins']}>
            <AuditPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/admin/history"
        element={
          <ProtectedRoute groups={['Reviewers', 'Admins']}>
            <HistoryPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/admin/dashboard"
        element={
          <ProtectedRoute groups={['Admins']}>
            <DashboardPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/admin/lexicon"
        element={
          <ProtectedRoute groups={['Admins']}>
            <LexiconPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/admin/users"
        element={
          <ProtectedRoute groups={['Admins']}>
            <UsersPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/admin/export"
        element={
          <ProtectedRoute groups={['Admins']}>
            <ExportPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/admin/*"
        element={
          <ProtectedRoute groups={['Admins', 'Reviewers']}>
            <AdminHome />
          </ProtectedRoute>
        }
      />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}
