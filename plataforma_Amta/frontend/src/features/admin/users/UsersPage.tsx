import { useCallback, useEffect, useState } from 'react'
import { AdminShell } from '../../../components/admin/AdminShell'
import { ErrorAlert, LoadMore, StatusChip } from '../../../components/admin/common'
import { adminErrorMessage, formatNumber, shortId } from '../../../components/admin/format'
import { useApi } from '../../../services/apiContext'
import type { EstadoCuenta, EstadoVerificacion, UserChange, UserRow } from '../../../services/admin/types'

/** Acción pendiente de confirmar en una fila. */
interface PendingAction {
  userId: string
  change: UserChange
  text: string
}

export function UsersPage() {
  const api = useApi()
  const [items, setItems] = useState<UserRow[]>([])
  const [nextToken, setNextToken] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [fVerif, setFVerif] = useState<EstadoVerificacion | ''>('')
  const [fCuenta, setFCuenta] = useState<EstadoCuenta | ''>('')
  const [pending, setPending] = useState<PendingAction | null>(null)
  const [saving, setSaving] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)

  const load = useCallback(
    async (append: string | null = null) => {
      setLoading(true)
      setError(null)
      try {
        const page = await api.listUsers({
          ...(fVerif ? { estado_verificacion: fVerif } : {}),
          ...(fCuenta ? { estado_cuenta: fCuenta } : {}),
          limit: 25,
          ...(append ? { next_token: append } : {}),
        })
        setItems((prev) => (append ? [...prev, ...page.items] : page.items))
        setNextToken(page.next_token)
      } catch (e) {
        setError(adminErrorMessage(e, 'No pudimos cargar los colaboradores.'))
      } finally {
        setLoading(false)
      }
    },
    [api, fVerif, fCuenta],
  )

  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect
    void load()
  }, [load])

  const confirm = async () => {
    if (!pending) return
    setSaving(true)
    setMsg(null)
    try {
      const res = await api.updateUser(pending.userId, pending.change)
      setItems((prev) =>
        prev.map((u) =>
          u.user_id === res.user_id ? { ...u, estado_verificacion: res.estado_verificacion, estado_cuenta: res.estado_cuenta } : u,
        ),
      )
      setMsg(`${shortId(res.user_id)}: cambio guardado.`)
      setPending(null)
    } catch (e) {
      setError(adminErrorMessage(e, 'No pudimos guardar el cambio.'))
    } finally {
      setSaving(false)
    }
  }

  const verificados = items.filter((u) => u.estado_verificacion === 'verificado').length
  const variantes = new Set(items.map((u) => u.variante_dialectal).filter(Boolean)).size
  const suspendidos = items.filter((u) => u.estado_cuenta === 'suspendido').length

  return (
    <AdminShell title="Colaboradores" subtitle="Una comunidad diversa, con aportes anónimos y verificados.">
      <div className="aru-kpis aru-kpis--3 aru-users__kpis">
        <div className="aru-kpi">
          <p className="aru-kpi__value">{formatNumber(items.length)}</p>
          <p className="aru-kpi__label">colaboradores cargados</p>
        </div>
        <div className="aru-kpi">
          <p className="aru-kpi__value">{variantes}</p>
          <p className="aru-kpi__label">variantes dialectales</p>
        </div>
        <div className="aru-kpi">
          <p className="aru-kpi__value aru-text-ok">{verificados}</p>
          <p className="aru-kpi__label">verificados{suspendidos ? ` · ${suspendidos} suspendidos` : ''}</p>
        </div>
      </div>

      <section className="aru-panel aru-filters" aria-label="Filtros de colaboradores">
        <div className="aru-field">
          <label className="aru-label" htmlFor="u-verif">
            Verificación
          </label>
          <select id="u-verif" className="aru-input" value={fVerif} onChange={(e) => setFVerif(e.target.value as EstadoVerificacion | '')}>
            <option value="">Todas</option>
            <option value="nuevo">En revisión inicial</option>
            <option value="verificado">Verificado</option>
          </select>
        </div>
        <div className="aru-field">
          <label className="aru-label" htmlFor="u-cuenta">
            Cuenta
          </label>
          <select id="u-cuenta" className="aru-input" value={fCuenta} onChange={(e) => setFCuenta(e.target.value as EstadoCuenta | '')}>
            <option value="">Todas</option>
            <option value="activo">Activa</option>
            <option value="suspendido">Suspendida</option>
          </select>
        </div>
        <p className="aru-muted aru-users__note">Identidad siempre anónima: no se muestran nombres ni correos.</p>
      </section>

      {error && <ErrorAlert message={error} onRetry={() => void load()} />}
      {msg && (
        <p className="aru-text-ok aru-form-msg" role="status">
          {msg}
        </p>
      )}

      {pending && (
        <div className="aru-alert aru-alert--warning" role="alertdialog" aria-labelledby="confirmar-texto">
          <p id="confirmar-texto">{pending.text}</p>
          <div className="aru-admin__actions">
            <button type="button" className="aru-btn aru-btn--primary" onClick={() => void confirm()} disabled={saving}>
              {saving ? 'Guardando…' : 'Confirmar'}
            </button>
            <button type="button" className="aru-btn aru-btn--secondary" onClick={() => setPending(null)} disabled={saving}>
              Cancelar
            </button>
          </div>
        </div>
      )}

      <section className="aru-panel" aria-labelledby="directorio">
        <h2 className="aru-panel__title" id="directorio">
          Directorio de colaboradores
        </h2>
        <div className="aru-table-wrap">
          <table className="aru-table">
            <caption className="visually-hidden">Colaboradores con identificador anónimo</caption>
            <thead>
              <tr>
                <th scope="col">UUID anónimo</th>
                <th scope="col">Variante</th>
                <th scope="col">Aportes</th>
                <th scope="col">Aprobados</th>
                <th scope="col">Calidad</th>
                <th scope="col">Verificación</th>
                <th scope="col">Cuenta</th>
                <th scope="col">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {items.map((u) => {
                const calidad = u.total_aportes ? Math.round((u.total_aprobados / u.total_aportes) * 100) : null
                const verificado = u.estado_verificacion === 'verificado'
                const suspendido = u.estado_cuenta === 'suspendido'
                const id = shortId(u.user_id)
                return (
                  <tr key={u.user_id}>
                    <td>
                      <strong>{id}</strong>
                      <span className="aru-id aru-muted aru-users__uuid">{u.user_id}</span>
                    </td>
                    <td>{u.variante_dialectal ?? '—'}</td>
                    <td className="aru-table__num">{formatNumber(u.total_aportes)}</td>
                    <td className="aru-table__num">{formatNumber(u.total_aprobados)}</td>
                    <td className="aru-table__num">{calidad === null ? '—' : `${calidad} %`}</td>
                    <td>
                      <StatusChip value={u.estado_verificacion} label={verificado ? 'Verificado' : 'En revisión inicial'} />
                    </td>
                    <td>
                      <StatusChip value={u.estado_cuenta} label={suspendido ? 'Suspendida' : 'Activa'} />
                    </td>
                    <td>
                      <div className="aru-users__actions">
                        <button
                          type="button"
                          className="aru-link"
                          onClick={() =>
                            setPending({
                              userId: u.user_id,
                              change: { estado_verificacion: verificado ? 'nuevo' : 'verificado' },
                              text: verificado
                                ? `¿Reiniciar la verificación de ${id}? Volverá al muestreo inicial (primeras 20 muestras revisadas).`
                                : `¿Marcar a ${id} como verificado? Solo se revisará una de cada diez de sus muestras.`,
                            })
                          }
                        >
                          {verificado ? 'Reiniciar verificación' : 'Marcar verificado'}
                        </button>
                        <button
                          type="button"
                          className="aru-link aru-users__danger"
                          onClick={() =>
                            setPending({
                              userId: u.user_id,
                              change: { estado_cuenta: suspendido ? 'activo' : 'suspendido' },
                              text: suspendido
                                ? `¿Reactivar la cuenta de ${id}? Conserva su estado de verificación.`
                                : `¿Suspender la cuenta de ${id}? No podrá crear lotes ni guardar respuestas. Su verificación no cambia.`,
                            })
                          }
                        >
                          {suspendido ? 'Reactivar cuenta' : 'Suspender cuenta'}
                        </button>
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        {!loading && items.length === 0 && !error && <p className="aru-empty">No hay colaboradores con estos filtros.</p>}
        <LoadMore shown={items.length} hasMore={Boolean(nextToken)} loading={loading} onMore={() => void load(nextToken)} label="colaboradores" />
      </section>

      <div className="aru-alert aru-alert--info">
        <p>
          <strong>Calidad con acompañamiento.</strong> En revisión inicial se auditan las primeras 20 muestras; con 18 o más
          aprobadas, el colaborador pasa a verificado y solo se revisa una de cada diez.
        </p>
      </div>
    </AdminShell>
  )
}
