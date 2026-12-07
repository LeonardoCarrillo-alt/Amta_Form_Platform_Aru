import { AppShell } from '../../components/layout/AppShell'

/** Las pantallas 07–12 llegan en las fases 4–6 (T4.2, T4.3, T5.1, T5.2, T6.3, T6.4). */
export function AdminPlaceholder() {
  return (
    <AppShell tagline="Panel del equipo">
      <div className="aru-page-status">
        <p className="aru-eyebrow">Panel de administración</p>
        <h1>En construcción</h1>
        <p>Auditoría, historial, banco de frases, colaboradores, exportación y dashboard llegan en las próximas entregas.</p>
      </div>
    </AppShell>
  )
}
