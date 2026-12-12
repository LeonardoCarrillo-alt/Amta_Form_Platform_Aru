import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { AdminShell } from '../../../components/admin/AdminShell'
import { ErrorAlert, LoadMore, StatusChip } from '../../../components/admin/common'
import { adminErrorMessage, formatDateTime, shortId } from '../../../components/admin/format'
import { AudioPlayer } from '../../../components/common/AudioPlayer'
import { useApi } from '../../../services/apiContext'
import { MOTIVOS_RECHAZO, type Decision, type MotivoRechazo, type Revision, type ReviewSample, type ReviewsQuery } from '../../../services/admin/types'
import './HistoryPage.css'

const motivoLabel = (m?: MotivoRechazo) => MOTIVOS_RECHAZO.find((x) => x.value === m)?.label ?? '—'
const revisorLabel = (id: string) => (id === 'SYSTEM' ? 'Sistema' : shortId(id, 'Revisor'))
const colaboradorLabel = (id: string) => shortId(id, 'Colaborador')

interface Filters {
  busqueda: string
  revisor: string
  colaborador: string
  decision: Decision | ''
  motivo: MotivoRechazo | ''
  categoria: string
  desde: string
  hasta: string
}

const emptyFilters: Filters = {
  busqueda: '',
  revisor: '',
  colaborador: '',
  decision: '',
  motivo: '',
  categoria: '',
  desde: '',
  hasta: '',
}

function toQuery(f: Filters): ReviewsQuery {
  return {
    ...(f.busqueda.trim() ? { busqueda_frase: f.busqueda.trim() } : {}),
    ...(f.revisor ? { revisor_id: f.revisor } : {}),
    ...(f.colaborador.trim() ? { colaborador_id: f.colaborador.trim() } : {}),
    ...(f.decision ? { decision: f.decision } : {}),
    ...(f.motivo ? { motivo: f.motivo } : {}),
    ...(f.categoria.trim() ? { categoria: f.categoria.trim() } : {}),
    ...(f.desde ? { fecha_desde: new Date(`${f.desde}T00:00:00`).toISOString() } : {}),
    ...(f.hasta ? { fecha_hasta: new Date(`${f.hasta}T23:59:59`).toISOString() } : {}),
  }
}

const csvCell = (v: unknown) => {
  const s = v === undefined || v === null ? '' : String(v)
  return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

export function HistoryPage() {
  const api = useApi()
  const [draft, setDraft] = useState<Filters>(emptyFilters)
  const [filters, setFilters] = useState<Filters>(emptyFilters)
  const [items, setItems] = useState<Revision[]>([])
  const [nextToken, setNextToken] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [selected, setSelected] = useState<Revision | null>(null)
  const [timeline, setTimeline] = useState<Revision[] | null>(null)
  const [sample, setSample] = useState<ReviewSample | null>(null)
  const [sampleError, setSampleError] = useState(false)
  const detailId = useRef<string | null>(null)
  const detailRef = useRef<HTMLElement | null>(null)

  // En móvil el detalle queda debajo de la tabla: lo traemos a la vista al abrirlo.
  useEffect(() => {
    if (!selected || !detailRef.current) return
    if (typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 960px)').matches) {
      detailRef.current.scrollIntoView?.({ behavior: 'smooth', block: 'start' })
    }
  }, [selected])
  const [knownRevisores, setKnownRevisores] = useState<string[]>([])
  const [knownColaboradores, setKnownColaboradores] = useState<string[]>([])
  const [exporting, setExporting] = useState(false)

  const load = useCallback(
    async (append: string | null = null) => {
      setLoading(true)
      setError(null)
      try {
        const page = await api.listReviews({ ...toQuery(filters), limit: 25, ...(append ? { next_token: append } : {}) })
        setItems((prev) => (append ? [...prev, ...page.items] : page.items))
        setNextToken(page.next_token)
        setKnownRevisores((prev) => [...new Set([...prev, ...page.items.map((r) => r.revisor_id)])])
        setKnownColaboradores((prev) => [
          ...new Set([...prev, ...page.items.flatMap((r) => (r.speaker_uuid ? [r.speaker_uuid] : []))]),
        ])
      } catch (e) {
        setError(adminErrorMessage(e, 'No pudimos cargar el historial.'))
      } finally {
        setLoading(false)
      }
    },
    [api, filters],
  )

  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect
    void load()
  }, [load])

  const openDetail = async (rev: Revision) => {
    const id = rev.respuesta_id
    detailId.current = id
    setSelected(rev)
    setTimeline(null)
    setSample(null)
    setSampleError(false)
    // Muestra completa (solo lectura, con audio) y línea de tiempo en paralelo.
    void api
      .getReviewSample(id)
      .then((s) => {
        if (detailId.current === id) setSample(s)
      })
      .catch(() => {
        if (detailId.current === id) setSampleError(true)
      })
    try {
      const page = await api.listReviews({ respuesta_id: id, limit: 100 })
      if (detailId.current === id) setTimeline([...page.items].sort((a, b) => a.fecha.localeCompare(b.fecha)))
    } catch {
      if (detailId.current === id) setTimeline([rev])
    }
  }

  const closeDetail = () => {
    detailId.current = null
    setSelected(null)
    setSample(null)
  }

  const resumen = useMemo(() => {
    const map = new Map<string, { aprobadas: number; rechazadas: number }>()
    for (const r of items) {
      const entry = map.get(r.revisor_id) ?? { aprobadas: 0, rechazadas: 0 }
      if (r.decision === 'aprobada') entry.aprobadas++
      else entry.rechazadas++
      map.set(r.revisor_id, entry)
    }
    return [...map.entries()].sort((a, b) => b[1].aprobadas + b[1].rechazadas - (a[1].aprobadas + a[1].rechazadas))
  }, [items])

  const resumenColaboradores = useMemo(() => {
    const map = new Map<string, { aprobadas: number; rechazadas: number }>()
    for (const r of items) {
      if (!r.speaker_uuid) continue
      const entry = map.get(r.speaker_uuid) ?? { aprobadas: 0, rechazadas: 0 }
      if (r.decision === 'aprobada') entry.aprobadas++
      else entry.rechazadas++
      map.set(r.speaker_uuid, entry)
    }
    return [...map.entries()].sort((a, b) => b[1].aprobadas + b[1].rechazadas - (a[1].aprobadas + a[1].rechazadas))
  }, [items])

  const exportCsv = async () => {
    if (items.length === 0 || exporting) return
    setExporting(true)
    setError(null)
    try {
      // El CSV debe respetar los filtros de la pantalla, no solo la página cargada.
      let todas = [...items]
      let token = nextToken
      while (token) {
        const page = await api.listReviews({
          ...toQuery(filters),
          limit: 100,
          next_token: token,
        })
        todas = [...todas, ...page.items]
        token = page.next_token
      }

      const header = ['revision_id', 'respuesta_id', 'revisor', 'colaborador', 'decision', 'motivo', 'comentario', 'estado_anterior', 'categoria', 'texto_es', 'fecha']
      const rows = todas.map((r) =>
        [r.revision_id, r.respuesta_id, revisorLabel(r.revisor_id), r.speaker_uuid ?? '', r.decision, r.motivo ?? '', r.comentario ?? '', r.estado_anterior ?? '', r.categoria ?? '', r.texto_es ?? '', r.fecha]
          .map(csvCell)
          .join(','),
      )
      const blob = new Blob([[header.join(','), ...rows].join('\n')], { type: 'text/csv;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `historial-revisiones-${new Date().toISOString().slice(0, 10)}.csv`
      document.body.appendChild(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (e) {
      setError(adminErrorMessage(e, 'No pudimos exportar el historial.'))
    } finally {
      setExporting(false)
    }
  }

  const set = <K extends keyof Filters>(key: K, value: Filters[K]) => setDraft((d) => ({ ...d, [key]: value }))

  return (
    <AdminShell
      title="Historial de revisiones"
      subtitle="Consulta quién revisó cada muestra, su decisión y sus comentarios."
      actions={
        <button type="button" className="aru-btn aru-btn--primary" onClick={() => void exportCsv()} disabled={items.length === 0 || exporting}>
          {exporting ? 'Exportando…' : 'Exportar CSV'}
        </button>
      }
    >
      <form
        className="aru-panel aru-filters aru-history__filters"
        onSubmit={(e) => {
          e.preventDefault()
          setSelected(null)
          setFilters(draft)
        }}
        aria-label="Filtros del historial"
      >
        <div className="aru-field aru-field--grow">
          <label className="aru-label" htmlFor="h-busqueda">
            Buscar frase
          </label>
          <input
            id="h-busqueda"
            className="aru-input"
            type="search"
            value={draft.busqueda}
            onChange={(e) => set('busqueda', e.target.value)}
            placeholder="Texto en español"
            aria-describedby="h-busqueda-aviso"
          />
          <p id="h-busqueda-aviso" className="aru-history__warning">
            ⚠ La búsqueda por frase puede ser lenta con muchas revisiones (filtra después de consultar).
          </p>
        </div>
        <div className="aru-field">
          <label className="aru-label" htmlFor="h-revisor">
            Revisor
          </label>
          <select id="h-revisor" className="aru-input" value={draft.revisor} onChange={(e) => set('revisor', e.target.value)}>
            <option value="">Todos</option>
            {knownRevisores.map((id) => (
              <option key={id} value={id}>
                {revisorLabel(id)}
              </option>
            ))}
          </select>
        </div>
        <div className="aru-field">
          <label className="aru-label" htmlFor="h-colaborador">
            Colaborador
          </label>
          <input
            id="h-colaborador"
            className="aru-input"
            value={draft.colaborador}
            onChange={(e) => set('colaborador', e.target.value)}
            placeholder="UUID anónimo"
            list="h-colaborador-opciones"
            aria-describedby="h-colaborador-aviso"
          />
          <datalist id="h-colaborador-opciones">
            {knownColaboradores.map((id) => (
              <option key={id} value={id}>
                {colaboradorLabel(id)}
              </option>
            ))}
          </datalist>
          <p id="h-colaborador-aviso" className="aru-muted aru-history__warning">
            Pega el UUID anónimo o haz clic en la columna «Colaborador».
          </p>
        </div>
        <div className="aru-field">
          <label className="aru-label" htmlFor="h-decision">
            Decisión
          </label>
          <select id="h-decision" className="aru-input" value={draft.decision} onChange={(e) => set('decision', e.target.value as Decision | '')}>
            <option value="">Todas</option>
            <option value="aprobada">Aprobada</option>
            <option value="rechazada">Rechazada</option>
          </select>
        </div>
        <div className="aru-field">
          <label className="aru-label" htmlFor="h-motivo">
            Motivo
          </label>
          <select id="h-motivo" className="aru-input" value={draft.motivo} onChange={(e) => set('motivo', e.target.value as MotivoRechazo | '')}>
            <option value="">Todos</option>
            {MOTIVOS_RECHAZO.map((m) => (
              <option key={m.value} value={m.value}>
                {m.label}
              </option>
            ))}
          </select>
        </div>
        <div className="aru-field">
          <label className="aru-label" htmlFor="h-categoria">
            Categoría
          </label>
          <input id="h-categoria" className="aru-input" value={draft.categoria} onChange={(e) => set('categoria', e.target.value)} />
        </div>
        <div className="aru-field">
          <label className="aru-label" htmlFor="h-desde">
            Desde
          </label>
          <input id="h-desde" type="date" className="aru-input" value={draft.desde} onChange={(e) => set('desde', e.target.value)} />
        </div>
        <div className="aru-field">
          <label className="aru-label" htmlFor="h-hasta">
            Hasta
          </label>
          <input id="h-hasta" type="date" className="aru-input" value={draft.hasta} onChange={(e) => set('hasta', e.target.value)} />
        </div>
        <div className="aru-history__filter-actions">
          <button type="submit" className="aru-btn aru-btn--primary">
            Filtrar
          </button>
          <button
            type="button"
            className="aru-btn aru-btn--secondary"
            onClick={() => {
              setDraft(emptyFilters)
              setFilters(emptyFilters)
              setSelected(null)
            }}
          >
            Limpiar
          </button>
        </div>
      </form>

      {resumen.length > 0 && (
        <section className="aru-history__summary" aria-label="Resumen por revisor (resultados cargados)">
          {resumen.map(([id, r]) => {
            const total = r.aprobadas + r.rechazadas
            const pct = total ? Math.round((r.aprobadas / total) * 100) : 0
            return (
              <div key={id} className="aru-panel aru-history__reviewer">
                <p className="aru-history__reviewer-name">
                  <span className="aru-admin__avatar aru-admin__avatar--small" aria-hidden="true">
                    {id === 'SYSTEM' ? 'SI' : 'RV'}
                  </span>
                  <span>
                    <strong>{revisorLabel(id)}</strong>
                    <span className="aru-table__sub">{pct} % aprobación</span>
                  </span>
                </p>
                <div className="aru-bar__track" aria-hidden="true">
                  <span className="aru-bar__fill aru-bar__fill--verde" style={{ width: `${pct}%` }} />
                </div>
                <p className="aru-history__counts">
                  <span className="aru-text-ok">{r.aprobadas} aprobadas</span>
                  <span className="aru-text-bad">{r.rechazadas} rechazadas</span>
                </p>
              </div>
            )
          })}
        </section>
      )}

      {resumenColaboradores.length > 0 && (
        <section className="aru-history__summary" aria-label="Resumen por colaborador (resultados cargados)">
          {resumenColaboradores.map(([id, r]) => {
            const total = r.aprobadas + r.rechazadas
            const pct = total ? Math.round((r.aprobadas / total) * 100) : 0
            return (
              <div key={id} className="aru-panel aru-history__reviewer">
                <p className="aru-history__reviewer-name">
                  <span className="aru-admin__avatar aru-admin__avatar--small" aria-hidden="true">
                    CO
                  </span>
                  <span>
                    <strong>{colaboradorLabel(id)}</strong>
                    <span className="aru-table__sub">{total} muestras revisadas</span>
                  </span>
                </p>
                <div className="aru-bar__track" aria-hidden="true">
                  <span className="aru-bar__fill aru-bar__fill--verde" style={{ width: `${pct}%` }} />
                </div>
                <p className="aru-history__counts">
                  <span className="aru-text-ok">{r.aprobadas} aprobadas</span>
                  <span className="aru-text-bad">{r.rechazadas} rechazadas</span>
                </p>
              </div>
            )
          })}
        </section>
      )}

      <div className={`aru-history${selected ? ' has-detail' : ''}`}>
        <section className="aru-panel" aria-labelledby="registro">
          <div className="aru-panel__row">
            <h2 className="aru-panel__title" id="registro">
              Registro de decisiones
            </h2>
          </div>
          {error && <ErrorAlert message={error} onRetry={() => void load()} />}
          <div className="aru-table-wrap">
            <table className="aru-table">
              <caption className="visually-hidden">Decisiones de revisión; selecciona una fila para ver el detalle</caption>
              <thead>
                <tr>
                  <th scope="col">Revisor</th>
                  <th scope="col">Colaborador</th>
                  <th scope="col">Decisión</th>
                  <th scope="col">Muestra</th>
                  <th scope="col">Motivo</th>
                  <th scope="col">Comentario del revisor</th>
                  <th scope="col">Fecha</th>
                </tr>
              </thead>
              <tbody>
                {items.map((r) => (
                  <tr key={r.revision_id} className={selected?.revision_id === r.revision_id ? 'is-selected' : ''}>
                    <td>
                      <button type="button" className="aru-history__row-btn" onClick={() => void openDetail(r)}>
                        {revisorLabel(r.revisor_id)}
                        <span className="visually-hidden">: ver detalle de la muestra</span>
                      </button>
                    </td>
                    <td>
                      {r.speaker_uuid ? (
                        <button
                          type="button"
                          className="aru-link"
                          onClick={() => {
                            setDraft((d) => ({ ...d, colaborador: r.speaker_uuid ?? '' }))
                            setFilters((f) => ({ ...f, colaborador: r.speaker_uuid ?? '' }))
                            setSelected(null)
                          }}
                          title="Ver todas las decisiones de este colaborador"
                        >
                          {colaboradorLabel(r.speaker_uuid)}
                        </button>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td>
                      <StatusChip value={r.decision} label={r.decision === 'aprobada' ? 'Aprobado' : 'Rechazado'} />
                    </td>
                    <td>
                      {r.texto_es ?? '—'}
                      {r.categoria && <span className="aru-table__sub">{r.categoria}</span>}
                    </td>
                    <td>{motivoLabel(r.motivo)}</td>
                    <td>{r.comentario ?? '—'}</td>
                    <td className="aru-history__date">{formatDateTime(r.fecha)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!loading && items.length === 0 && !error && <p className="aru-empty">No hay revisiones con estos filtros.</p>}
          <LoadMore shown={items.length} hasMore={Boolean(nextToken)} loading={loading} onMore={() => void load(nextToken)} label="revisiones" />
        </section>

        {selected && (
          <aside ref={detailRef} className="aru-panel aru-history__detail" aria-labelledby="detalle-titulo">
            <div className="aru-panel__row">
              <p className="aru-label" id="detalle-titulo">
                Detalle de la muestra
              </p>
              <button type="button" className="aru-link" onClick={closeDetail} aria-label="Cerrar detalle">
                ✕
              </button>
            </div>
            <p className="aru-label">Español</p>
            <p className="aru-history__detail-es" lang="es">
              {sample?.texto_es ?? selected.texto_es ?? '—'}
            </p>

            {!sample && !sampleError && <p className="aru-muted">Cargando la muestra…</p>}
            {sampleError && <p className="aru-muted">No pudimos cargar la traducción ni el audio de esta muestra.</p>}
            {sample && (
              <div className="aru-history__sample">
                <div className="aru-history__sample-meta">
                  {sample.estado_revision && (
                    <StatusChip
                      value={sample.estado_revision}
                      label={sample.estado_revision === 'aprobada' ? 'Aprobada' : sample.estado_revision === 'rechazada' ? 'Rechazada' : 'Pendiente'}
                    />
                  )}
                  {sample.tipo && <span className="aru-chip">{sample.tipo === 'frase' ? 'Frase' : 'Palabra'}</span>}
                  {sample.variante_dialectal && <span className="aru-chip">{sample.variante_dialectal}</span>}
                </div>

                <p className="aru-label">Traducción en aymara</p>
                <p className="aru-history__detail-ay" lang="ay">
                  {sample.traduccion_aymara || '—'}
                </p>
                <AudioPlayer src={sample.audio_url} label="audio de la traducción" durationHint={sample.duracion_audio_seg} />

                {sample.variantes && sample.variantes.length > 0 && (
                  <>
                    <p className="aru-label">Variantes</p>
                    <ul className="aru-history__variants">
                      {sample.variantes.map((v, i) => (
                        <li key={i}>
                          <span lang="ay">{v.texto}</span>
                          {v.region && <span className="aru-chip">{v.region}</span>}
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
                    <p className="aru-history__comment">{sample.comentario}</p>
                  </>
                )}

                <p className="aru-muted aru-history__speaker">
                  {shortId(sample.speaker_uuid)} · grabado el {formatDateTime(sample.timestamp)}
                </p>
              </div>
            )}
            <p className="aru-id aru-muted">Respuesta {selected.respuesta_id}</p>
            <h3 className="aru-history__timeline-title">Línea de tiempo</h3>
            {!timeline && <p className="aru-muted">Cargando…</p>}
            {timeline && (
              <ol className="aru-timeline">
                {timeline.map((t) => (
                  <li key={t.revision_id} className={`aru-timeline__item is-${t.decision}`}>
                    <strong>
                      {revisorLabel(t.revisor_id)} {t.decision === 'aprobada' ? 'aprobó' : 'rechazó'} · {formatDateTime(t.fecha)}
                    </strong>
                    {t.motivo && <span>{motivoLabel(t.motivo)}</span>}
                    {t.comentario && <span>«{t.comentario}»</span>}
                  </li>
                ))}
              </ol>
            )}
            <Link className="aru-btn aru-btn--secondary aru-btn--block" to={`/admin/audit?respuesta=${encodeURIComponent(selected.respuesta_id)}`}>
              Cambiar decisión
            </Link>
          </aside>
        )}
      </div>
    </AdminShell>
  )
}
