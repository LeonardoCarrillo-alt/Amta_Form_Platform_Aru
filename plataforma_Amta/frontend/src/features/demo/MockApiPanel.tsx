import { useState } from 'react'
import { ALL_GROUPS, type Group } from '../../services/auth'
import { mockGetGroups, mockSetGroups } from '../../services/auth/mockAuth'
import { isMockApiDown, resetMockApi, setMockApiDown } from '../../services/mockApi'

const GROUP_LABELS: Record<Group, string> = {
  Collaborators: 'Colaborador',
  Reviewers: 'Revisor',
  Admins: 'Administrador',
}
import './MockApiPanel.css'

/**
 * Panel flotante que solo aparece con la API simulada. Sirve para la
 * demostración de la Entrega 1: "interrumpir la API al enviar la tercera
 * tarjeta y comprobar que se conserva el texto".
 */
export function MockApiPanel({ mode = 'mock' }: { mode?: 'mock' | 'local' }) {
  const [open, setOpen] = useState(false)
  const [down, setDown] = useState(isMockApiDown())
  const [groups, setGroups] = useState<Group[]>(mockGetGroups())

  const toggleGroup = (group: Group, on: boolean) => {
    const next = on ? [...groups, group] : groups.filter((g) => g !== group)
    setGroups(next)
    mockSetGroups(next)
  }

  return (
    <div className={`aru-demo${open ? ' is-open' : ''}${down ? ' is-down' : ''}`}>
      <button type="button" className="aru-demo__pill" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span className="aru-demo__dot" aria-hidden="true" />
        {mode === 'local' ? 'Sesión local' : down ? 'API caída' : 'API simulada'}
      </button>
      {open && (
        <div className="aru-demo__panel">
          <p className="aru-demo__title">{mode === 'local' ? 'Entorno local (SAM Local)' : 'Modo demostración'}</p>
          <p className="aru-demo__text">
            {mode === 'local'
              ? 'Sin Cognito: los grupos elegidos aquí se envían al backend en la cabecera x-local-groups.'
              : 'No hay backend conectado: los datos se guardan en este navegador.'}
          </p>
          {mode === 'mock' && (
          <label className="aru-demo__toggle">
            <input
              type="checkbox"
              checked={down}
              onChange={(e) => {
                setMockApiDown(e.target.checked)
                setDown(e.target.checked)
              }}
            />
            Simular API caída (sin conexión)
          </label>
          )}
          <fieldset className="aru-demo__roles">
            <legend>Grupos de la sesión simulada</legend>
            {ALL_GROUPS.map((g) => (
              <label key={g} className="aru-demo__toggle">
                <input type="checkbox" checked={groups.includes(g)} onChange={(e) => toggleGroup(g, e.target.checked)} />
                {GROUP_LABELS[g]}
              </label>
            ))}
            <button type="button" className="aru-demo__reset" onClick={() => window.location.reload()}>
              Aplicar (recargar)
            </button>
          </fieldset>
          {mode === 'mock' && (
          <button
            type="button"
            className="aru-demo__reset"
            onClick={() => {
              resetMockApi()
              try {
                Object.keys(localStorage)
                  .filter((k) => /^(idempotency|respuesta_id|draft|aru):/.test(k))
                  .forEach((k) => localStorage.removeItem(k))
              } catch {
                // ignorar
              }
              window.location.assign('/')
            }}
          >
            Reiniciar datos de prueba
          </button>
          )}
        </div>
      )}
    </div>
  )
}
