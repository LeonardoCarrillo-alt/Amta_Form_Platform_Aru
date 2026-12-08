import { useCallback, useEffect, useState } from 'react'
import { AdminShell } from '../../../components/admin/AdminShell'
import { ErrorAlert } from '../../../components/admin/common'
import { adminErrorMessage, formatNumber } from '../../../components/admin/format'
import { useApi } from '../../../services/apiContext'
import type { Metrics } from '../../../services/admin/types'

function Breakdown({ title, data, color }: { title: string; data: Record<string, number>; color: 'azul' | 'granate' | 'verde' }) {
  const entries = Object.entries(data).sort((a, b) => b[1] - a[1])
  const max = Math.max(1, ...entries.map(([, v]) => v))
  const total = entries.reduce((sum, [, v]) => sum + v, 0)
  return (
    <section className="aru-panel aru-breakdown" aria-labelledby={`bd-${title}`}>
      <h2 className="aru-panel__title" id={`bd-${title}`}>
        {title}
      </h2>
      {entries.length === 0 ? (
        <p className="aru-empty">Aún no hay muestras aprobadas.</p>
      ) : (
        <ul className="aru-bars" aria-label={title}>
          {entries.map(([label, value]) => (
            <li key={label} className="aru-bar__row">
              <span>{label}</span>
              <span className="aru-bar__track" aria-hidden="true">
                <span
                  className={`aru-bar__fill${color === 'azul' ? '' : ` aru-bar__fill--${color}`}`}
                  style={{ width: `${(value / max) * 100}%` }}
                />
              </span>
              <span className="aru-table__num">
                {formatNumber(value)}
                <span className="visually-hidden"> muestras</span>
                <span className="aru-muted"> · {Math.round((value / total) * 100)} %</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

export function DashboardPage() {
  const api = useApi()
  const [metrics, setMetrics] = useState<Metrics | null>(null)
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      setMetrics(await api.getMetrics())
      setUpdatedAt(new Date())
    } catch (e) {
      setError(adminErrorMessage(e, 'No pudimos cargar las métricas.'))
    } finally {
      setLoading(false)
    }
  }, [api])

  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect
    void load()
  }, [load])

  const pct = metrics ? (metrics.aprobadas / Math.max(1, metrics.total_muestras_meta)) * 100 : 0
  const horas = metrics ? metrics.duracion_total_audio_seg / 3600 : 0
  const totalRevisables = metrics ? metrics.aprobadas + metrics.pendientes_revision : 0

  return (
    <AdminShell
      title="Dashboard de monitoreo"
      subtitle={`Avance de la recolección de datos aymara${updatedAt ? ` · actualizado ${updatedAt.toLocaleTimeString('es-BO', { hour: '2-digit', minute: '2-digit' })}` : ''}`}
      actions={
        <button type="button" className="aru-btn aru-btn--secondary" onClick={() => void load()} disabled={loading}>
          {loading ? 'Actualizando…' : 'Actualizar'}
        </button>
      }
    >
      {error && <ErrorAlert message={error} onRetry={() => void load()} />}

      {metrics && (
        <>
          <section className="aru-card aru-card--franja aru-progress-card" aria-labelledby="progreso-global">
            <div className="aru-progress-card__body">
              <div className="aru-panel__row">
                <p className="aru-label" id="progreso-global">
                  Progreso global del dataset
                </p>
                <span className="aru-status aru-status--rechazada">
                  {pct.toLocaleString('es-BO', { maximumFractionDigits: 1 })} % completado
                </span>
              </div>
              <p className="aru-progress-card__value">
                {formatNumber(metrics.aprobadas)} / {formatNumber(metrics.total_muestras_meta)} muestras
              </p>
              <div
                className="aru-progress"
                role="progressbar"
                aria-labelledby="progreso-global"
                aria-valuemin={0}
                aria-valuemax={metrics.total_muestras_meta}
                aria-valuenow={metrics.aprobadas}
              >
                <span style={{ width: `${Math.min(100, Math.max(pct, 0.5))}%` }} />
              </div>
              <p className="aru-muted">
                Faltan {formatNumber(Math.max(0, metrics.total_muestras_meta - metrics.aprobadas))} muestras aprobadas para la meta.
              </p>
            </div>
          </section>

          <div className="aru-kpis">
            <div className="aru-kpi">
              <p className="aru-kpi__label">Colaboradores activos</p>
              <p className="aru-kpi__value">{formatNumber(metrics.colaboradores_activos_hoy)}</p>
              <p className="aru-kpi__hint">en las últimas 24 h</p>
            </div>
            <div className="aru-kpi">
              <p className="aru-kpi__label">Horas de audio aprobadas</p>
              <p className="aru-kpi__value">{horas.toLocaleString('es-BO', { maximumFractionDigits: 1 })} h</p>
              <p className="aru-kpi__hint">{formatNumber(metrics.duracion_total_audio_seg)} s en total</p>
            </div>
            <div className="aru-kpi">
              <p className="aru-kpi__label">Muestras aprobadas</p>
              <p className="aru-kpi__value">{formatNumber(metrics.aprobadas)}</p>
              <p className="aru-kpi__hint">
                {totalRevisables ? Math.round((metrics.aprobadas / totalRevisables) * 100) : 0} % de las revisables
              </p>
            </div>
            <div className="aru-kpi">
              <p className="aru-kpi__label">Pendientes de revisión</p>
              <p className="aru-kpi__value">{formatNumber(metrics.pendientes_revision)}</p>
              <p className="aru-kpi__hint aru-kpi__hint--warn">Requieren auditoría</p>
            </div>
          </div>

          <div className="aru-grid-3">
            <Breakdown title="Avance por variante dialectal" data={metrics.por_variante} color="granate" />
            <Breakdown title="Avance por categoría" data={metrics.por_categoria} color="verde" />
            <Breakdown title="Avance por tipo" data={metrics.por_tipo} color="azul" />
          </div>
        </>
      )}
      {!metrics && loading && (
        <p className="aru-empty" role="status">
          Cargando métricas…
        </p>
      )}
    </AdminShell>
  )
}
