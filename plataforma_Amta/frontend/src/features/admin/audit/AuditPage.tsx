import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { AdminShell } from '../../../components/admin/AdminShell'
import { ErrorAlert, StatusChip } from '../../../components/admin/common'
import { adminErrorMessage, formatDateTime, shortId } from '../../../components/admin/format'
import { AudioPlayer, type AudioPlayerHandle } from '../../../components/common/AudioPlayer'
import { ApiError } from '../../../services/api'
import { useApi } from '../../../services/apiContext'
import { MOTIVOS_RECHAZO, type Decision, type MotivoRechazo, type ReviewSample } from '../../../services/admin/types'
import './AuditPage.css'

type LoadState =
  | { status: 'loading' }
  | { status: 'empty' }
  | { status: 'error'; message: string }
  | { status: 'ready'; sample: ReviewSample }

/** Muestreo inicial: las primeras 20 respuestas de cada colaborador (F10). */
const MUESTREO = 20

function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null
  if (!el) return false
  const tag = el.tagName
  return tag === 'TEXTAREA' || tag === 'SELECT' || (tag === 'INPUT' && (el as HTMLInputElement).type !== 'radio') || el.isContentEditable
}

export function AuditPage() {
  const api = useApi()
  const [params, setParams] = useSearchParams()
  const reRevisionId = params.get('respuesta')
  const [load, setLoad] = useState<LoadState>({ status: 'loading' })
  const [motivo, setMotivo] = useState<MotivoRechazo | ''>('')
  const [comentario, setComentario] = useState('')
  const [sending, setSending] = useState<Decision | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(0)
  const [flash, setFlash] = useState<string | null>(null)
  const player = useRef<AudioPlayerHandle>(null)
  const comentarioRef = useRef<HTMLTextAreaElement>(null)
  const motivoGroup = useRef<HTMLFieldSetElement>(null)

  const fetchSample = useCallback(async () => {
    setLoad({ status: 'loading' })
    setMotivo('')
    setComentario('')
    setError(null)
    try {
      const sample = reRevisionId ? await api.reserveReview(reRevisionId) : await api.getNextReview()
      setLoad(sample ? { status: 'ready', sample } : { status: 'empty' })
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        setLoad({ status: 'error', message: 'Otro revisor está revisando esta muestra en este momento. Inténtalo en unos minutos.' })
      } else {
        setLoad({ status: 'error', message: adminErrorMessage(e, 'No pudimos cargar la siguiente muestra.') })
      }
    }
  }, [api, reRevisionId])

  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect
    void fetchSample()
  }, [fetchSample])

  useEffect(() => {
    if (!flash) return
    const t = setTimeout(() => setFlash(null), 3000)
    return () => clearTimeout(t)
  }, [flash])

  const sample = load.status === 'ready' ? load.sample : null
  const canReject = Boolean(motivo) && comentario.trim().length > 0

  const decide = useCallback(
    async (decision: Decision) => {
      if (!sample || sending) return
      if (decision === 'rechazada' && !canReject) {
        setError('Para rechazar, elige un motivo y escribe un comentario.')
        if (!motivo) motivoGroup.current?.querySelector('input')?.focus()
        else comentarioRef.current?.focus()
        return
      }
      setSending(decision)
      setError(null)
      try {
        await api.postReview({
          respuesta_id: sample.respuesta_id,
          decision,
          ...(decision === 'rechazada' && motivo ? { motivo } : {}),
          ...(comentario.trim() ? { comentario: comentario.trim() } : {}),
        })
        setDone((n) => n + 1)
        setFlash(decision === 'aprobada' ? '✓ Muestra aprobada' : 'Muestra rechazada')
        if (reRevisionId) {
          setParams({}, { replace: true })
        } else {
          await fetchSample()
        }
      } catch (e) {
        if (e instanceof ApiError && e.status === 409) {
          setError('La reserva de esta muestra venció (10 minutos). Cargamos otra.')
          await fetchSample()
        } else {
          setError(adminErrorMessage(e, 'No pudimos guardar la decisión. Inténtalo de nuevo.'))
        }
      } finally {
        setSending(null)
      }
    },
    [api, canReject, comentario, fetchSample, motivo, reRevisionId, sample, sending, setParams],
  )

  // Atajos: A aprobar · R rechazar · Espacio reproducir.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!sample || e.altKey || e.ctrlKey || e.metaKey || isTyping(e.target)) return
      const key = e.key.toLowerCase()
      if (key === ' ' || e.code === 'Space') {
        e.preventDefault()
        player.current?.toggle()
      } else if (key === 'a') {
        e.preventDefault()
        void decide('aprobada')
      } else if (key === 'r') {
        e.preventDefault()
        void decide('rechazada')
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [decide, sample])

  const enMuestreo = sample?.orden_colaborador !== undefined && sample.orden_colaborador <= MUESTREO

  return (
    <AdminShell
      title="Auditoría rápida y muestreo"
      subtitle="Revisa una muestra a la vez: escucha, compara y decide."
      actions={done > 0 ? <span className="aru-status aru-status--aprobada">{done} revisadas en esta sesión</span> : undefined}
    >
      {flash && (
        <div className="aru-toast" role="status">
          {flash}
        </div>
      )}

      {load.status === 'loading' && (
        <p className="aru-empty" role="status">
          Buscando la siguiente muestra…
        </p>
      )}

      {load.status === 'error' && <ErrorAlert message={load.message} onRetry={() => void fetchSample()} />}

      {load.status === 'empty' && (
        <section className="aru-panel aru-audit__empty" role="status">
          <h2>Sin muestras pendientes</h2>
          <p className="aru-muted">No hay muestras esperando revisión en este momento. ¡Buen trabajo!</p>
          <button type="button" className="aru-btn aru-btn--secondary" onClick={() => void fetchSample()}>
            Buscar de nuevo
          </button>
        </section>
      )}

      {sample && (
        <div className="aru-audit">
          <article className="aru-card aru-card--franja aru-audit__sample" aria-labelledby="muestra-es">
            <div className="aru-audit__sample-body">
              <div className="aru-audit__meta">
                {sample.tipo && <span className="aru-chip">{sample.tipo === 'frase' ? 'Frase' : 'Palabra'}</span>}
                {sample.categoria && <span className="aru-chip">Categoría: {sample.categoria}</span>}
                {reRevisionId && <span className="aru-chip aru-chip--neutral">Re-revisión</span>}
                {sample.estado_revision && sample.estado_revision !== 'pendiente' && (
                  <StatusChip value={sample.estado_revision} label={`Antes: ${sample.estado_revision}`} />
                )}
                <span className="aru-muted aru-audit__fecha">{formatDateTime(sample.timestamp)}</span>
              </div>

              <p className="aru-label">Español</p>
              <p className="aru-audit__es" id="muestra-es" lang="es">
                {sample.texto_es}
              </p>

              <p className="aru-label">Traducción en aymara del colaborador</p>
              <p className="aru-audit__ay" lang="ay">
                {sample.traduccion_aymara || '—'}
              </p>

              {sample.variantes && sample.variantes.length > 0 && (
                <>
                  <p className="aru-label">Variante{sample.variantes.length > 1 ? 's' : ''} adicional{sample.variantes.length > 1 ? 'es' : ''}</p>
                  <ul className="aru-audit__variants">
                    {sample.variantes.map((v, i) => (
                      <li key={i}>
                        <div className="aru-audit__variant-row">
                          <span lang="ay">{v.texto}</span>
                          {v.region && <span className="aru-chip">{v.region}</span>}
                        </div>
                        {v.audio_url && (
                          <AudioPlayer compact src={v.audio_url} label={`audio de la variante ${i + 1}`} durationHint={v.duracion_audio_seg} />
                        )}
                      </li>
                    ))}
                  </ul>
                </>
              )}

              {sample.comentario && (
                <>
                  <p className="aru-label">Comentario del colaborador</p>
                  <p className="aru-audit__comment">{sample.comentario}</p>
                </>
              )}

              <AudioPlayer ref={player} src={sample.audio_url} label="audio de la traducción" durationHint={sample.duracion_audio_seg} />
              <p className="aru-muted aru-audit__space">Pulsa Espacio para reproducir</p>
            </div>
          </article>

          <aside className="aru-audit__side">
            <section className="aru-panel" aria-labelledby="colaborador">
              <p className="aru-label" id="colaborador">
                Colaborador anónimo
              </p>
              <p className="aru-audit__speaker">
                <span className="aru-admin__avatar aru-audit__speaker-avatar" aria-hidden="true">
                  S
                </span>
                <span>
                  <strong>{shortId(sample.speaker_uuid)}</strong>
                  <span className="aru-id aru-audit__uuid" title="Speaker_UUID">
                    {sample.speaker_uuid}
                  </span>
                </span>
              </p>
              <div className="aru-audit__tags">
                {sample.variante_dialectal && <span className="aru-chip">{sample.variante_dialectal}</span>}
                {sample.orden_colaborador !== undefined && (
                  <span className={`aru-status ${enMuestreo ? 'aru-status--nuevo' : 'aru-status--verificado'}`}>
                    {enMuestreo ? `En muestreo inicial · ${sample.orden_colaborador}/${MUESTREO}` : `Aporte n.º ${sample.orden_colaborador}`}
                  </span>
                )}
              </div>
            </section>

            <section className="aru-panel aru-audit__decision" aria-label="Decisión">
              <button
                type="button"
                className="aru-btn aru-btn--block aru-audit__approve"
                onClick={() => void decide('aprobada')}
                disabled={sending !== null}
                aria-keyshortcuts="A"
              >
                {sending === 'aprobada' ? 'Guardando…' : '✓ Aprobar'}
              </button>

              <fieldset className="aru-audit__motivos" ref={motivoGroup}>
                <legend className="aru-label">Motivo del rechazo</legend>
                {MOTIVOS_RECHAZO.map((m) => (
                  <label key={m.value} className={`aru-audit__motivo${motivo === m.value ? ' is-selected' : ''}`}>
                    <input type="radio" name="motivo" value={m.value} checked={motivo === m.value} onChange={() => setMotivo(m.value)} />
                    {m.label}
                  </label>
                ))}
              </fieldset>

              <label className="aru-label" htmlFor="comentario-revisor">
                Comentario del revisor <span className="aru-audit__hint">(obligatorio al rechazar, opcional al aprobar)</span>
              </label>
              <textarea
                id="comentario-revisor"
                ref={comentarioRef}
                className="aru-input"
                rows={3}
                value={comentario}
                onChange={(e) => setComentario(e.target.value)}
                placeholder="Ej.: falta el sufijo -xa, o pronunciación clara"
              />

              {error && (
                <p className="aru-text-bad aru-form-msg" role="alert">
                  {error}
                </p>
              )}

              <button
                type="button"
                className="aru-btn aru-btn--block aru-audit__reject"
                onClick={() => void decide('rechazada')}
                disabled={!canReject || sending !== null}
                aria-keyshortcuts="R"
                aria-describedby="rechazo-requisito"
              >
                {sending === 'rechazada' ? 'Guardando…' : '✕ Rechazar'}
              </button>
              <p id="rechazo-requisito" className="aru-muted">
                {canReject ? 'Listo para rechazar.' : 'Para rechazar, elige un motivo y escribe un comentario.'}
              </p>
            </section>

            <section className="aru-panel aru-audit__keys" aria-label="Atajos de teclado">
              <p className="aru-label">Atajos de teclado</p>
              <p>
                <kbd>A</kbd> Aprobar · <kbd>R</kbd> Rechazar · <kbd>Espacio</kbd> Reproducir
              </p>
              <Link to="/admin/history" className="aru-link">
                Ver historial de revisiones →
              </Link>
            </section>
          </aside>
        </div>
      )}
    </AdminShell>
  )
}
