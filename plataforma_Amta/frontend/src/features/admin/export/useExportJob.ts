import { useCallback, useEffect, useRef, useState } from 'react'
import { useApi } from '../../../services/apiContext'
import type { ExportFormat, ExportJobStatus } from '../../../services/admin/types'

export const EXPORT_POLL_MS = 5000
const JOB_KEY = 'aru:export-job'

/**
 * Crea una exportación (POST /admin/export) y consulta su estado cada 5 s
 * (GET /admin/export/{job_id}) hasta que termina. El job_id se guarda en la
 * sesión para retomar el seguimiento si se recarga la página.
 */
export function useExportJob({ pollMs = EXPORT_POLL_MS }: { pollMs?: number } = {}) {
  const api = useApi()
  const [jobId, setJobId] = useState<string | null>(() => {
    try {
      return sessionStorage.getItem(JOB_KEY)
    } catch {
      return null
    }
  })
  const [status, setStatus] = useState<ExportJobStatus | null>(null)
  const [error, setError] = useState<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const check = useCallback(
    async function poll(id: string): Promise<void> {
      try {
        const s = await api.getExport(id)
        setStatus(s)
        setError(null)
        if (s.estado === 'pendiente' || s.estado === 'procesando') {
          timer.current = setTimeout(() => void poll(id), pollMs)
        }
      } catch {
        setError('No pudimos consultar el estado de la exportación. Seguimos intentando…')
        timer.current = setTimeout(() => void poll(id), pollMs)
      }
    },
    [api, pollMs],
  )

  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect
    if (jobId) void check(jobId)
    return () => {
      if (timer.current) clearTimeout(timer.current)
    }
  }, [jobId, check])

  const start = useCallback(
    async (formato: ExportFormat, soloAprobadas: boolean) => {
      if (timer.current) clearTimeout(timer.current)
      setStatus({ estado: 'pendiente' })
      setError(null)
      try {
        const res = await api.createExport({ formato, solo_aprobadas: soloAprobadas })
        try {
          sessionStorage.setItem(JOB_KEY, res.job_id)
        } catch {
          // ignorar
        }
        setJobId(res.job_id)
      } catch {
        setStatus(null)
        setError('No pudimos iniciar la exportación. Inténtalo de nuevo.')
      }
    },
    [api],
  )

  /** Pide una URL de descarga NUEVA en cada clic (las URL firmadas vencen en 1 h). */
  const freshDownloadUrl = useCallback(async (): Promise<string | null> => {
    if (!jobId) return null
    const s = await api.getExport(jobId)
    setStatus(s)
    return s.estado === 'completado' ? (s.download_url ?? null) : null
  }, [api, jobId])

  const reset = useCallback(() => {
    if (timer.current) clearTimeout(timer.current)
    try {
      sessionStorage.removeItem(JOB_KEY)
    } catch {
      // ignorar
    }
    setJobId(null)
    setStatus(null)
    setError(null)
  }, [])

  return { jobId, status, error, start, freshDownloadUrl, reset }
}
