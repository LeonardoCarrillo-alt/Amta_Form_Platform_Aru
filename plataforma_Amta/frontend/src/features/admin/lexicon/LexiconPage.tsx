import { useCallback, useEffect, useRef, useState, type DragEvent } from 'react'
import { AdminShell } from '../../../components/admin/AdminShell'
import { ErrorAlert, LoadMore, StatusChip } from '../../../components/admin/common'
import { adminErrorMessage, formatNumber } from '../../../components/admin/format'
import { useApi } from '../../../services/apiContext'
import {
  ESTADOS_LEXICO,
  type EstadoLexico,
  type ImportResult,
  type LexiconItem,
  type TipoLexico,
} from '../../../services/admin/types'

const ESTADO_LABEL: Record<EstadoLexico, string> = {
  pendiente: 'Pendiente',
  asignada: 'Asignada',
  completada: 'Completada',
  rechazada: 'Rechazada',
}

const CATEGORIAS = ['Saludos', 'Hogar', 'Familia', 'Naturaleza', 'Comida', 'Vida cotidiana', 'Verbos']

const PLANTILLA = 'texto_es,tipo,categoria\nBuenos días.,frase,Saludos\nagua,palabra,Naturaleza\n'

export function LexiconPage() {
  const api = useApi()
  const [items, setItems] = useState<LexiconItem[]>([])
  const [nextToken, setNextToken] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [filtroEstado, setFiltroEstado] = useState<EstadoLexico | ''>('')
  const [filtroTipo, setFiltroTipo] = useState<TipoLexico | ''>('')

  const [texto, setTexto] = useState('')
  const [tipo, setTipo] = useState<TipoLexico>('frase')
  const [categoria, setCategoria] = useState('')
  const [adding, setAdding] = useState(false)
  const [addMsg, setAddMsg] = useState<{ ok: boolean; text: string } | null>(null)

  const [importing, setImporting] = useState(false)
  const [importResult, setImportResult] = useState<ImportResult | null>(null)
  const [importError, setImportError] = useState<string | null>(null)
  const [dragging, setDragging] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  const load = useCallback(
    async (append: string | null = null) => {
      setLoading(true)
      setError(null)
      try {
        const page = await api.listLexicon({
          ...(filtroEstado ? { estado: filtroEstado } : {}),
          ...(filtroTipo ? { tipo: filtroTipo } : {}),
          limit: 25,
          ...(append ? { next_token: append } : {}),
        })
        setItems((prev) => (append ? [...prev, ...page.items] : page.items))
        setNextToken(page.next_token)
      } catch (e) {
        setError(adminErrorMessage(e, 'No pudimos cargar el banco de frases.'))
      } finally {
        setLoading(false)
      }
    },
    [api, filtroEstado, filtroTipo],
  )

  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect
    void load()
  }, [load])

  const add = async () => {
    setAdding(true)
    setAddMsg(null)
    try {
      await api.createLexicon({ texto_es: texto.trim(), tipo, categoria: categoria.trim() })
      setAddMsg({ ok: true, text: `«${texto.trim()}» agregada al banco.` })
      setTexto('')
      void load()
    } catch (e) {
      setAddMsg({ ok: false, text: adminErrorMessage(e, 'No pudimos agregar la frase.') })
    } finally {
      setAdding(false)
    }
  }

  const importFile = async (file: File | undefined) => {
    if (!file) return
    setImporting(true)
    setImportResult(null)
    setImportError(null)
    try {
      setImportResult(await api.importLexicon(file))
      void load()
    } catch (e) {
      setImportError(adminErrorMessage(e, 'No pudimos importar el archivo.'))
    } finally {
      setImporting(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  const onDrop = (e: DragEvent) => {
    e.preventDefault()
    setDragging(false)
    void importFile(e.dataTransfer.files[0])
  }

  const toggleEstado = async (item: LexiconItem) => {
    const nuevo = item.estado === 'rechazada' ? 'pendiente' : 'rechazada'
    try {
      const res = await api.setLexiconState(item.palabra_id, nuevo)
      setItems((prev) => prev.map((i) => (i.palabra_id === item.palabra_id ? { ...i, estado: res.estado } : i)))
    } catch (e) {
      setError(adminErrorMessage(e, 'No pudimos cambiar el estado.'))
    }
  }

  const plantillaUrl = `data:text/csv;charset=utf-8,${encodeURIComponent(PLANTILLA)}`

  return (
    <AdminShell title="Banco de frases" subtitle="Carga y organiza el español que dará voz al aymara.">
      <section
        className={`aru-dropzone${dragging ? ' is-dragging' : ''}`}
        onDragOver={(e) => {
          e.preventDefault()
          setDragging(true)
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        aria-labelledby="importar-titulo"
      >
        <div>
          <h2 id="importar-titulo">Sube tu CSV o Excel (.xlsx)</h2>
          <p className="aru-muted">Arrastra el archivo aquí o selecciónalo. Columnas: texto_es, tipo (palabra o frase) y categoria.</p>
        </div>
        <div className="aru-dropzone__actions">
          <input
            ref={fileRef}
            type="file"
            accept=".csv,.xlsx,text/csv"
            className="visually-hidden"
            id="archivo-lexico"
            onChange={(e) => void importFile(e.target.files?.[0])}
          />
          <label htmlFor="archivo-lexico" className="aru-btn aru-btn--secondary" aria-disabled={importing}>
            {importing ? 'Importando…' : 'Seleccionar archivo'}
          </label>
          <a className="aru-link aru-link--granate" href={plantillaUrl} download="plantilla-banco-de-frases.csv">
            Descargar plantilla
          </a>
        </div>
      </section>

      {importError && <ErrorAlert message={importError} />}
      {importResult && (
        <section className="aru-panel" aria-live="polite" aria-labelledby="resumen-importacion">
          <h2 className="aru-panel__title" id="resumen-importacion">
            Resumen de la importación
          </h2>
          <p>
            <strong className="aru-text-ok">{formatNumber(importResult.importadas)} importadas</strong> ·{' '}
            <strong className={importResult.rechazadas ? 'aru-text-bad' : ''}>{formatNumber(importResult.rechazadas)} rechazadas</strong>
          </p>
          {importResult.errores.length > 0 && (
            <div className="aru-table-wrap">
              <table className="aru-table">
                <caption className="visually-hidden">Filas rechazadas y su motivo</caption>
                <thead>
                  <tr>
                    <th scope="col">Fila</th>
                    <th scope="col">Campo</th>
                    <th scope="col">Motivo</th>
                  </tr>
                </thead>
                <tbody>
                  {importResult.errores.map((e, i) => (
                    <tr key={`${e.fila}-${i}`}>
                      <td className="aru-table__num">{e.fila}</td>
                      <td>{e.campo ?? '—'}</td>
                      <td>{e.motivo}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      <section className="aru-panel" aria-labelledby="agregar-titulo">
        <p className="aru-label" id="agregar-titulo">
          Agregar frase rápida
        </p>
        <form
          className="aru-form-row"
          onSubmit={(e) => {
            e.preventDefault()
            void add()
          }}
        >
          <div className="aru-field">
            <label className="aru-label" htmlFor="nuevo-texto">
              Texto en español
            </label>
            <input id="nuevo-texto" className="aru-input" value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Escribe una palabra o frase" />
          </div>
          <div className="aru-field">
            <label className="aru-label" htmlFor="nuevo-tipo">
              Tipo
            </label>
            <select id="nuevo-tipo" className="aru-input" value={tipo} onChange={(e) => setTipo(e.target.value as TipoLexico)}>
              <option value="frase">Frase</option>
              <option value="palabra">Palabra</option>
            </select>
          </div>
          <div className="aru-field">
            <label className="aru-label" htmlFor="nueva-categoria">
              Categoría
            </label>
            <input
              id="nueva-categoria"
              className="aru-input"
              list="categorias"
              value={categoria}
              onChange={(e) => setCategoria(e.target.value)}
              placeholder="Seleccionar o escribir"
            />
            <datalist id="categorias">
              {CATEGORIAS.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </div>
          <button type="submit" className="aru-btn aru-btn--primary" disabled={adding || !texto.trim() || !categoria.trim()}>
            {adding ? 'Agregando…' : 'Agregar'}
          </button>
        </form>
        {addMsg && (
          <p className={`aru-form-msg ${addMsg.ok ? 'aru-text-ok' : 'aru-text-bad'}`} role="status">
            {addMsg.text}
          </p>
        )}
      </section>

      <section className="aru-panel" aria-labelledby="catalogo-titulo">
        <div className="aru-panel__row">
          <h2 className="aru-panel__title" id="catalogo-titulo">
            Catálogo de frases
          </h2>
          <div className="aru-filters">
            <div className="aru-field">
              <label className="aru-label" htmlFor="filtro-estado">
                Estado
              </label>
              <select id="filtro-estado" className="aru-input" value={filtroEstado} onChange={(e) => setFiltroEstado(e.target.value as EstadoLexico | '')}>
                <option value="">Todos</option>
                {ESTADOS_LEXICO.map((e) => (
                  <option key={e} value={e}>
                    {ESTADO_LABEL[e]}
                  </option>
                ))}
              </select>
            </div>
            <div className="aru-field">
              <label className="aru-label" htmlFor="filtro-tipo">
                Tipo
              </label>
              <select id="filtro-tipo" className="aru-input" value={filtroTipo} onChange={(e) => setFiltroTipo(e.target.value as TipoLexico | '')}>
                <option value="">Todos</option>
                <option value="frase">Frase</option>
                <option value="palabra">Palabra</option>
              </select>
            </div>
          </div>
        </div>

        {error && <ErrorAlert message={error} onRetry={() => void load()} />}

        <div className="aru-table-wrap">
          <table className="aru-table">
            <caption className="visually-hidden">Catálogo del banco de frases</caption>
            <thead>
              <tr>
                <th scope="col">Frase en español</th>
                <th scope="col">Tipo</th>
                <th scope="col">Categoría</th>
                <th scope="col">Estado</th>
                <th scope="col">Traducciones de texto</th>
                <th scope="col">Audios</th>
                <th scope="col">Reservas</th>
                <th scope="col">
                  <span className="visually-hidden">Acciones</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.palabra_id}>
                  <td>{item.texto_es}</td>
                  <td>{item.tipo === 'frase' ? 'Frase' : 'Palabra'}</td>
                  <td>{item.categoria}</td>
                  <td>
                    <StatusChip value={item.estado} label={ESTADO_LABEL[item.estado]} />
                  </td>
                  <td className="aru-table__num">{item.aprobadas_texto}</td>
                  <td className="aru-table__num">{item.aprobadas_audio}</td>
                  <td className="aru-table__num">{item.reservas_activas}</td>
                  <td>
                    {(item.estado === 'pendiente' || item.estado === 'rechazada') && (
                      <button type="button" className="aru-link" onClick={() => void toggleEstado(item)}>
                        {item.estado === 'rechazada' ? 'Reactivar' : 'Excluir'}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!loading && items.length === 0 && !error && <p className="aru-empty">No hay frases con estos filtros.</p>}
        <LoadMore shown={items.length} hasMore={Boolean(nextToken)} loading={loading} onMore={() => void load(nextToken)} label="frases" />
      </section>
    </AdminShell>
  )
}
