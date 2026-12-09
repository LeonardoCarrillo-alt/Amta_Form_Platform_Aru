import { useEffect, useState } from 'react'
import { AdminShell } from '../../../components/admin/AdminShell'
import { ErrorAlert } from '../../../components/admin/common'
import { formatNumber } from '../../../components/admin/format'
import { useApi } from '../../../services/apiContext'
import type { ExportFormat, Metrics } from '../../../services/admin/types'
import { useExportJob } from './useExportJob'

export function ExportPage() {
  const api = useApi()
  const [formato, setFormato] = useState<ExportFormat>('csv')
  const [soloAprobadas, setSoloAprobadas] = useState(true)
  const [metrics, setMetrics] = useState<Metrics | null>(null)
  const [downloading, setDownloading] = useState(false)
  const [downloadError, setDownloadError] = useState<string | null>(null)
  const { status, error, retrying, start, freshDownloadUrl, reset } = useExportJob()

  useEffect(() => {
    api.getMetrics().then(setMetrics).catch(() => setMetrics(null))
  }, [api])

  const running = status?.estado === 'pendiente' || status?.estado === 'procesando'

  const download = async () => {
    setDownloading(true)
    setDownloadError(null)
    try {
      const url = await freshDownloadUrl()
      if (!url) throw new Error('sin_url')
      const a = document.createElement('a')
      a.href = url
      a.download = `aru-dataset.${formato}`
      a.rel = 'noopener'
      document.body.appendChild(a)
      a.click()
      a.remove()
    } catch {
      setDownloadError('No pudimos generar el enlace de descarga. Inténtalo de nuevo.')
    } finally {
      setDownloading(false)
    }
  }

  const horas = metrics ? (metrics.duracion_total_audio_seg / 3600).toLocaleString('es-BO', { maximumFractionDigits: 1 }) : '—'

  return (
    <AdminShell title="Exportar dataset" subtitle="Corpus paralelo 3-way: español, aymara y audio alineado.">
      <section className="aru-panel" aria-labelledby="exp-1">
        <h2 className="aru-panel__title" id="exp-1">
          01 Configura el corpus
        </h2>
        <div className="aru-grid-2">
          <fieldset className="aru-fieldset">
            <legend className="aru-label">Formato</legend>
            {(['csv', 'jsonl'] as const).map((f) => (
              <label key={f} className="aru-check">
                <input type="radio" name="formato" checked={formato === f} onChange={() => setFormato(f)} disabled={running} />
                <span>{f === 'csv' ? 'CSV (una fila por muestra)' : 'JSONL (un objeto JSON por línea)'}</span>
              </label>
            ))}
          </fieldset>
          <fieldset className="aru-fieldset">
            <legend className="aru-label">Estado</legend>
            <label className="aru-check">
              <input type="checkbox" checked={soloAprobadas} onChange={(e) => setSoloAprobadas(e.target.checked)} disabled={running} />
              <span>Solo aprobadas</span>
            </label>
            <p className="aru-muted">
              {soloAprobadas
                ? 'Se excluyen las muestras pendientes y rechazadas.'
                : 'Incluye todas las muestras con su estado de revisión.'}
            </p>
          </fieldset>
        </div>
        <div className="aru-alert aru-alert--info">
          <p>
            <strong>Corpus paralelo 3-way.</strong> Cada registro alinea el texto en español, su traducción al aymara y la
            referencia al audio en S3 (<code>audio_key</code>). No incluye nombres, correos ni identificadores de Cognito.
          </p>
        </div>
      </section>

      <section className="aru-panel" aria-labelledby="exp-2">
        <h2 className="aru-panel__title" id="exp-2">
          02 Revisa tu exportación
        </h2>
        <div className="aru-kpis aru-kpis--3">
          <div className="aru-kpi">
            <p className="aru-kpi__value aru-text-granate">{metrics ? formatNumber(metrics.aprobadas) : '—'}</p>
            <p className="aru-kpi__label">pares español–aymara aprobados</p>
          </div>
          <div className="aru-kpi">
            <p className="aru-kpi__value">{horas} h</p>
            <p className="aru-kpi__label">de audio aprobado</p>
          </div>
          <div className="aru-kpi">
            <p className="aru-kpi__value">{metrics ? formatNumber(metrics.pendientes_revision) : '—'}</p>
            <p className="aru-kpi__label">pendientes de revisión {soloAprobadas ? '(no se exportan)' : '(se incluyen)'}</p>
          </div>
        </div>
      </section>

      <section className="aru-panel" aria-labelledby="exp-3">
        <h2 className="aru-panel__title" id="exp-3">
          03 Listo para compartir
        </h2>
        <p className="aru-muted">Uso abierto con atribución · Licencia Creative Commons CC-BY 4.0.</p>

        {error && <ErrorAlert message={error} />}
        {downloadError && <ErrorAlert message={downloadError} />}

        {!status && (
          <button type="button" className="aru-btn aru-btn--primary aru-btn--block" onClick={() => void start(formato, soloAprobadas)}>
            Generar y exportar dataset (CC-BY 4.0)
          </button>
        )}

        {running && (
          <div className="aru-export-progress" role="status" aria-live="polite">
            <span className="aru-spinner" aria-hidden="true" />
            <div>
              <strong>{status?.estado === 'pendiente' ? 'En cola…' : 'Generando el archivo…'}</strong>
              {typeof status?.progreso === 'number' && (
                <>
                  <div
                    className="aru-progress"
                    role="progressbar"
                    aria-label="Progreso de la exportación"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.round(status.progreso * 100)}
                  >
                    <span style={{ width: `${Math.round(status.progreso * 100)}%` }} />
                  </div>
                  <span className="aru-muted">{Math.round(status.progreso * 100)} %</span>
                </>
              )}
              <p className="aru-muted">Consultamos el estado cada 5 segundos. Puedes quedarte en esta página.</p>
            </div>
          </div>
        )}

        {status?.estado === 'completado' && (
          <div className="aru-export-done" role="status">
            <p>
              <strong className="aru-text-ok">✓ Exportación lista.</strong>{' '}
              {typeof status.total_registros === 'number' && `${formatNumber(status.total_registros)} registros.`}
            </p>
            <div className="aru-admin__actions">
              <button type="button" className="aru-btn aru-btn--primary" onClick={() => void download()} disabled={downloading}>
                {downloading ? 'Preparando…' : 'Descargar'}
              </button>
              <button type="button" className="aru-btn aru-btn--secondary" onClick={reset}>
                Nueva exportación
              </button>
            </div>
            <p className="aru-muted">Cada descarga genera un enlace nuevo (vence en 1 hora).</p>
          </div>
        )}

        {status?.estado === 'error' && retrying && (
          <div className="aru-alert aru-alert--warning" role="status" aria-live="polite">
            <p>
              <strong>Hubo un problema al generar el archivo{status.mensaje ? ` (${status.mensaje})` : ''}.</strong>{' '}
              El sistema lo reintentará automáticamente; puede tardar hasta 30 minutos. Puedes dejar esta página
              abierta: seguimos consultando el estado.
            </p>
            <button type="button" className="aru-btn aru-btn--secondary" onClick={reset}>
              Empezar una nueva exportación
            </button>
          </div>
        )}

        {status?.estado === 'error' && !retrying && (
          <div className="aru-alert aru-alert--error" role="alert">
            <p>La exportación falló{status.mensaje ? `: ${status.mensaje}` : '.'} Puedes intentarlo de nuevo.</p>
            <button type="button" className="aru-btn aru-btn--secondary" onClick={reset}>
              Intentar de nuevo
            </button>
          </div>
        )}
      </section>
    </AdminShell>
  )
}
