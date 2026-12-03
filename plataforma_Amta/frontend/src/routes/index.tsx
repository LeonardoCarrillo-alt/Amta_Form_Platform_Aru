import { Navigate, Route, Routes } from 'react-router-dom'
import { BatchEndPage } from '../features/batch/BatchEndPage'
import { BatchSelectPage } from '../features/batch/BatchSelectPage'
import { CardPage } from '../features/card/CardPage'

/**
 * Rutas del colaborador (design.md §6.2). Login (/login), consentimiento
 * (/consent), privacidad (/privacy) y ProtectedRoute llegan con T3.4.
 */
export function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<Navigate to="/batch" replace />} />
      <Route path="/batch" element={<BatchSelectPage />} />
      <Route path="/batch/card" element={<CardPage />} />
      <Route path="/batch/end" element={<BatchEndPage />} />
      <Route path="*" element={<Navigate to="/batch" replace />} />
    </Routes>
  )
}
