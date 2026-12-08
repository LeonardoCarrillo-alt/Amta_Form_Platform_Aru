/** Identificadores anónimos legibles: «Speaker_7f3a». Nunca nombres ni correos. */
export function shortId(id: string | undefined | null, prefix = 'Speaker'): string {
  if (!id) return '—'
  const clean = id.replace(/[^a-zA-Z0-9]/g, '')
  return `${prefix}_${clean.slice(-4).toLowerCase()}`
}

export function formatDate(iso: string | undefined): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleDateString('es-BO', { day: '2-digit', month: 'short', year: 'numeric' })
}

export function formatDateTime(iso: string | undefined): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleString('es-BO', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
}

export const formatNumber = (n: number) => n.toLocaleString('es-BO')

/** Mensaje legible para errores de la API en el panel. */
export function adminErrorMessage(error: unknown, fallback: string): string {
  const e = error as { status?: number; code?: string; message?: string } | null
  if (e?.code === 'network') return 'No hay conexión con el servidor. Revisa tu conexión e inténtalo de nuevo.'
  if (e?.status === 403) return 'No tienes permiso para esta acción.'
  if (e?.status === 400 && e.message && e.message !== e.code) return e.message
  return fallback
}
