import type { ReactNode } from 'react'

export function StatusChip({ value, label }: { value: string; label?: string }) {
  return <span className={`aru-status aru-status--${value}`}>{label ?? value.charAt(0).toUpperCase() + value.slice(1)}</span>
}

export function ErrorAlert({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="aru-alert aru-alert--error" role="alert">
      <p>{message}</p>
      {onRetry && (
        <button type="button" className="aru-btn aru-btn--secondary" onClick={onRetry}>
          Reintentar
        </button>
      )}
    </div>
  )
}

export function LoadMore({
  shown,
  hasMore,
  loading,
  onMore,
  label = 'elementos',
}: {
  shown: number
  hasMore: boolean
  loading: boolean
  onMore: () => void
  label?: string
}): ReactNode {
  return (
    <div className="aru-more">
      <span className="aru-muted">
        Mostrando {shown} {label}
        {hasMore ? ' · hay más' : ''}
      </span>
      {hasMore && (
        <button type="button" className="aru-btn aru-btn--secondary" onClick={onMore} disabled={loading}>
          {loading ? 'Cargando…' : 'Cargar más'}
        </button>
      )}
    </div>
  )
}

