import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { CharacterPicker } from '../../components/common/CharacterPicker'
import { AppShell } from '../../components/layout/AppShell'
import { ApiError } from '../../services/api'
import { useApi } from '../../services/apiContext'
import {
  clearCard,
  emptyDraft,
  getIdempotencyKey,
  getRespuestaId,
  loadDraft,
  newUuid,
  saveDraft,
  type CardDraft,
} from '../../services/idempotency'
import { S3UploadError } from '../../services/s3'
import type { Card, CurrentBatch, ResponsePayload, VariantPayload } from '../../services/types'
import { toNFC } from '../../utils/aymara'
import { addToSummary, cacheBatch, finishSummary, loadCachedBatch, type BatchSummary } from '../batch/batchStorage'
import { AudioRecorder } from '../recorder/AudioRecorder'
import { deleteRecording, loadRecording, pendingAudioKey, saveRecording } from '../recorder/audioStore'
import type { RecordingResult } from '../recorder/recorderMachine'
import { VariantsSection } from './VariantsSection'
import './CardPage.css'

type LoadState =
  | { status: 'loading' }
  | { status: 'ready'; batch: CurrentBatch; offline: boolean }
  | { status: 'error'; message: string }

const variantAudioKey = (loteId: string, indice: number, variantId: string) =>
  `${pendingAudioKey(loteId, indice)}_var_${variantId}`

function describeError(error: unknown): string {
  if (error instanceof S3UploadError) return error.message
  if (error instanceof ApiError) {
    if (error.code === 'network') {
      return 'No pudimos guardar porque no hay conexión con el servidor. Tu traducción y tu audio siguen aquí: pulsa «Reintentar».'
    }
    if (error.status === 409) return 'Esta tarjeta ya no coincide con tu lote. Recarga la página para continuar.'
    if (error.status === 403) return 'Tu cuenta no puede enviar aportes en este momento. Escribe al equipo del proyecto.'
    return `El servidor no aceptó la tarjeta (${error.code}). Tu trabajo sigue aquí: pulsa «Reintentar».`
  }
  return 'Ocurrió un error inesperado. Tu trabajo sigue aquí: pulsa «Reintentar».'
}

export function CardPage() {
  const api = useApi()
  const navigate = useNavigate()
  const [load, setLoad] = useState<LoadState>({ status: 'loading' })
  const [toast, setToast] = useState<string | null>(null)

  const fetchBatch = useCallback(async () => {
    try {
      const current = await api.getCurrentBatch()
      if (!current || !current.tarjeta_actual) {
        cacheBatch(null)
        navigate('/batch', { replace: true })
        return
      }
      cacheBatch(current)
      setLoad({ status: 'ready', batch: current, offline: false })
    } catch (e) {
      const cached = loadCachedBatch()
      if (e instanceof ApiError && e.code === 'network' && cached?.tarjeta_actual) {
        setLoad({ status: 'ready', batch: cached, offline: true })
      } else {
        setLoad({ status: 'error', message: describeError(e) })
      }
    }
  }, [api, navigate])

  useEffect(() => {
    // Carga de datos asíncrona: el estado se actualiza después del await.
    // oxlint-disable-next-line react/set-state-in-effect
    void fetchBatch()
  }, [fetchBatch])

  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(null), 3500)
    return () => clearTimeout(t)
  }, [toast])

  if (load.status === 'loading') {
    return (
      <AppShell>
        <p className="aru-card-page__status" role="status">
          Cargando tu tarjeta…
        </p>
      </AppShell>
    )
  }

  if (load.status === 'error' || !load.batch.tarjeta_actual) {
    return (
      <AppShell>
        <div className="aru-alert aru-alert--error" role="alert">
          <p>{load.status === 'error' ? load.message : 'No encontramos tu lote.'}</p>
          <button
            type="button"
            className="aru-btn aru-btn--secondary"
            onClick={() => {
              setLoad({ status: 'loading' })
              void fetchBatch()
            }}
          >
            Reintentar
          </button>
        </div>
      </AppShell>
    )
  }

  const { batch } = load
  return (
    <AppShell tagline="Juntos hacemos Aru">
      <CardEditor
        key={`${batch.lote_id}:${batch.indice_actual}`}
        batch={batch}
        card={batch.tarjeta_actual!}
        offline={load.offline}
        onSaved={async (message, finished) => {
          if (finished) {
            navigate('/batch/end', { state: finished })
            return
          }
          setToast(message)
          window.scrollTo({ top: 0, behavior: 'smooth' })
          await fetchBatch()
        }}
      />
      {toast && (
        <div className="aru-toast" role="status">
          {toast}
        </div>
      )}
    </AppShell>
  )
}

interface CardEditorProps {
  batch: CurrentBatch
  card: Card
  offline: boolean
  /** Se llama tras un guardado correcto. `finished` trae el resumen si el lote terminó. */
  onSaved: (message: string, finished: BatchSummary | null) => Promise<void>
}

function CardEditor({ batch, card, offline, onSaved }: CardEditorProps) {
  const api = useApi()
  const [draft, setDraft] = useState<CardDraft>(() => {
    const base = loadDraft(batch.lote_id, batch.indice_actual) ?? emptyDraft()
    // El frame 04 muestra la sección de variantes abierta con un campo.
    if (base.variantesAbiertas && base.variantes.length === 0) {
      return { ...base, variantes: [{ id: newUuid(), texto: '', region: '' }] }
    }
    return base
  })
  const [recording, setRecording] = useState<RecordingResult | null>(null)
  const [restoredRecording, setRestoredRecording] = useState<RecordingResult | null>(null)
  const [variantRecordings, setVariantRecordings] = useState<Record<string, RecordingResult | null>>({})
  const [restoredVariantRecordings, setRestoredVariantRecordings] = useState<Record<string, RecordingResult | null>>({})
  const [saving, setSaving] = useState<null | 'save' | 'skip'>(null)
  const [error, setError] = useState<string | null>(null)
  const [confirmSkip, setConfirmSkip] = useState(false)
  const translationRef = useRef<HTMLTextAreaElement>(null)
  const errorRef = useRef<HTMLDivElement>(null)

  // Recuperar audios guardados en IndexedDB (tras recargar o cerrar el navegador).
  const [initialVariants] = useState(() => draft.variantes)
  const { lote_id: loteId, indice_actual: indice } = batch
  useEffect(() => {
    let cancelled = false
    void (async () => {
      const main = await loadRecording(pendingAudioKey(loteId, indice))
      const variants: Record<string, RecordingResult | null> = {}
      for (const v of initialVariants) {
        variants[v.id] = await loadRecording(variantAudioKey(loteId, indice, v.id))
      }
      if (cancelled) return
      if (main) {
        setRestoredRecording(main)
        setRecording((current) => current ?? main)
      }
      setRestoredVariantRecordings(variants)
      setVariantRecordings((current) => ({ ...variants, ...current }))
    })()
    return () => {
      cancelled = true
    }
    // Se ejecuta al abrir la tarjeta: el componente se monta de nuevo en cada una.
  }, [loteId, indice, initialVariants])

  // Llevar el aviso de error a la vista (en móvil el botón fijo puede taparlo).
  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'center' })
  }, [error])

  /** Actualiza el borrador a partir del valor más reciente y lo guarda en el navegador. */
  const updateDraft = (change: Partial<CardDraft>) => {
    setDraft((prev) => {
      const next = { ...prev, ...change }
      saveDraft(batch.lote_id, batch.indice_actual, next)
      return next
    })
  }

  const { lote_id, indice_actual, total } = batch
  const numero = indice_actual + 1
  const porcentaje = Math.round((indice_actual / total) * 100)
  const traduccion = draft.traduccion.trim()
  const canSave = traduccion.length > 0 && recording !== null && saving === null
  const hasDraftContent = draft.traduccion.length > 0 || draft.comentario.length > 0 || draft.variantes.some((v) => v.texto)

  const advance = async (delta: { traducidas?: number; audios?: number; variantes?: number; saltadas?: number }) => {
    clearCard(lote_id, indice_actual)
    void deleteRecording(pendingAudioKey(lote_id, indice_actual))
    for (const v of draft.variantes) void deleteRecording(variantAudioKey(lote_id, indice_actual, v.id))
    const summary = addToSummary(lote_id, total, delta)
    if (indice_actual + 1 >= total) {
      finishSummary(summary)
      cacheBatch(null)
      await onSaved('', summary)
      return
    }
    await onSaved(delta.saltadas ? `Frase ${numero} saltada` : `✓ Frase ${numero} guardada`, null)
  }

  const handleSave = async () => {
    if (!canSave || !recording) return
    setSaving('save')
    setError(null)
    try {
      const respuestaId = getRespuestaId(lote_id, indice_actual)
      const idempotencyKey = getIdempotencyKey(lote_id, indice_actual)

      const post = await api.getUploadUrl({
        respuesta_id: respuestaId,
        lote_id,
        palabra_id: card.palabra_id,
        content_type: recording.contentType,
        variante_index: null,
      })
      const { audio_key } = await api.uploadAudio(post, recording.blob)

      const variantes: VariantPayload[] = []
      for (const v of draft.variantes) {
        const texto = toNFC(v.texto.trim())
        if (!texto) continue
        const payload: VariantPayload = { texto }
        if (v.region) payload.region = v.region
        const varRec = variantRecordings[v.id]
        if (varRec) {
          const varPost = await api.getUploadUrl({
            respuesta_id: respuestaId,
            lote_id,
            palabra_id: card.palabra_id,
            content_type: varRec.contentType,
            variante_index: variantes.length,
          })
          payload.audio_key = (await api.uploadAudio(varPost, varRec.blob)).audio_key
          payload.duracion_audio_seg = varRec.durationSeg
        }
        variantes.push(payload)
      }

      const comentario = toNFC(draft.comentario.trim())
      const body: ResponsePayload = {
        respuesta_id: respuestaId,
        palabra_id: card.palabra_id,
        lote_id,
        saltada: false,
        traduccion_aymara: toNFC(traduccion),
        audio_key,
        duracion_audio_seg: recording.durationSeg,
        ...(variantes.length > 0 ? { variantes } : {}),
        ...(comentario ? { comentario } : {}),
      }
      await api.postResponse(body, idempotencyKey)
      setSaving(null)
      await advance({ traducidas: 1, audios: 1, variantes: variantes.length })
    } catch (e) {
      setSaving(null)
      setError(describeError(e))
    }
  }

  const handleSkip = async () => {
    setSaving('skip')
    setError(null)
    try {
      await api.postResponse(
        {
          respuesta_id: getRespuestaId(lote_id, indice_actual),
          palabra_id: card.palabra_id,
          lote_id,
          saltada: true,
        },
        getIdempotencyKey(lote_id, indice_actual),
      )
      setSaving(null)
      setConfirmSkip(false)
      await advance({ saltadas: 1 })
    } catch (e) {
      setSaving(null)
      setError(describeError(e))
    }
  }

  const onMainRecording = (r: RecordingResult | null) => {
    setRecording(r)
    const key = pendingAudioKey(lote_id, indice_actual)
    if (r) void saveRecording(key, r)
    else void deleteRecording(key)
  }

  const onVariantRecording = (id: string, r: RecordingResult | null) => {
    setVariantRecordings((prev) => ({ ...prev, [id]: r }))
    const key = variantAudioKey(lote_id, indice_actual, id)
    if (r) void saveRecording(key, r)
    else void deleteRecording(key)
  }

  const removeVariant = (id: string) => {
    setDraft((prev) => {
      const next = { ...prev, variantes: prev.variantes.filter((v) => v.id !== id) }
      saveDraft(lote_id, indice_actual, next)
      return next
    })
    onVariantRecording(id, null)
  }

  const busy = saving !== null
  let missing = ''
  if (!traduccion && !recording) missing = 'Escribe la traducción y graba tu voz para continuar.'
  else if (!traduccion) missing = 'Falta escribir la traducción.'
  else if (!recording) missing = 'Falta grabar tu pronunciación.'

  return (
    <div className="aru-card-page">
        <div className="aru-card-page__progress">
          <p className="aru-eyebrow aru-card-page__eyebrow">Tu lote de hoy</p>
          <div className="aru-card-page__progress-row">
            <h1 className="aru-card-page__counter">
              {card.tipo === 'palabra' ? 'Palabra' : 'Frase'} {numero} de {total}
            </h1>
            <span className="aru-card-page__percent">{porcentaje} % completado</span>
          </div>
          <div
            className="aru-progress"
            role="progressbar"
            aria-label="Avance del lote"
            aria-valuemin={0}
            aria-valuemax={total}
            aria-valuenow={indice_actual}
          >
            <span style={{ width: `${Math.max(2, porcentaje)}%` }} />
          </div>
        </div>

        {offline && (
          <div className="aru-alert aru-alert--warning" role="status">
            <p>Estás sin conexión. Puedes seguir escribiendo y grabando: guardaremos cuando vuelva la señal.</p>
          </div>
        )}

        <div className="aru-card-stack">
          <article className="aru-card aru-card--franja aru-translation-card">
            <div className="aru-translation-card__grid">
              <div className="aru-translation-card__main">
                <div className="aru-translation-card__meta">
                  <span className="aru-chip">{card.categoria}</span>
                  {hasDraftContent && (
                    <span className="aru-translation-card__saved" role="status">
                      ✓ Guardado
                    </span>
                  )}
                </div>

                <p className="aru-label aru-translation-card__es-label">Español</p>
                <p className="aru-translation-card__es" lang="es">
                  {card.texto_es}
                </p>

                <label className="aru-label" htmlFor="traduccion">
                  Traducción en aymara
                </label>
                <textarea
                  id="traduccion"
                  ref={translationRef}
                  className="aru-input aru-translation-card__input"
                  rows={2}
                  lang="ay"
                  value={draft.traduccion}
                  onChange={(e) => updateDraft({ traduccion: e.target.value })}
                  placeholder="Escribe aquí la traducción"
                  autoComplete="off"
                  autoCapitalize="sentences"
                  spellCheck={false}
                  disabled={busy}
                />
                <CharacterPicker
                  targetRef={translationRef}
                  onInsert={(value) => updateDraft({ traduccion: value })}
                  disabled={busy}
                />

                <div className="aru-translation-card__recorder">
                  <AudioRecorder
                    initialRecording={restoredRecording}
                    onRecordingReady={(r) => onMainRecording(r)}
                    onReset={() => onMainRecording(null)}
                    disabled={busy}
                  />
                </div>
              </div>

              <div className="aru-translation-card__side">
                <VariantsSection
                  open={draft.variantesAbiertas}
                  onToggle={(open) => updateDraft({ variantesAbiertas: open })}
                  variantes={draft.variantes}
                  onChange={(variantes) => updateDraft({ variantes })}
                  initialRecordings={restoredVariantRecordings}
                  onRecordingChange={onVariantRecording}
                  onRemove={removeVariant}
                  disabled={busy}
                />

                <div className="aru-translation-card__comment">
                  <label className="aru-translation-card__comment-label" htmlFor="comentario">
                    Comentario o sugerencia <span>(opcional)</span>
                  </label>
                  <textarea
                    id="comentario"
                    className="aru-input"
                    rows={3}
                    value={draft.comentario}
                    onChange={(e) => updateDraft({ comentario: e.target.value })}
                    placeholder="Ej.: en mi comunidad se dice de otra forma, o esta frase suena rara en aymara…"
                    disabled={busy}
                  />
                </div>
              </div>
            </div>
          </article>
        </div>

        {error && (
          <div ref={errorRef} className="aru-alert aru-alert--error aru-card-page__error" role="alert">
            <p>{error}</p>
          </div>
        )}

        <div className="aru-card-page__footer">
          <div className="aru-card-page__skip">
            {confirmSkip ? (
              <div className="aru-card-page__skip-confirm" role="group" aria-label="Confirmar salto">
                <span>Esta frase no contará como aporte.</span>
                <button type="button" className="aru-link" onClick={() => void handleSkip()} disabled={busy}>
                  {saving === 'skip' ? 'Saltando…' : 'Sí, saltar'}
                </button>
                <button type="button" className="aru-link" onClick={() => setConfirmSkip(false)} disabled={busy}>
                  Cancelar
                </button>
              </div>
            ) : (
              <button type="button" className="aru-link" onClick={() => setConfirmSkip(true)} disabled={busy}>
                No conozco esta frase / Saltar
              </button>
            )}
          </div>
          <div className="aru-card-page__save">
            <button
              type="button"
              className="aru-btn aru-btn--primary aru-card-page__save-btn"
              onClick={() => void handleSave()}
              disabled={!canSave}
              aria-describedby="guardar-ayuda"
            >
              {saving === 'save' ? 'Guardando…' : error ? 'Reintentar' : 'Guardar y siguiente'}
              {saving !== 'save' && <span aria-hidden="true">→</span>}
            </button>
            <p id="guardar-ayuda" className="aru-card-page__hint">
              {missing || 'Tu aporte se guarda de forma segura.'}
            </p>
          </div>
        </div>

    </div>
  )
}
