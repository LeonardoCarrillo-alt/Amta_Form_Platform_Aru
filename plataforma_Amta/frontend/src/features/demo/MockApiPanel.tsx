import { useState } from 'react'
import { isMockApiDown, resetMockApi, setMockApiDown } from '../../services/mockApi'
import './MockApiPanel.css'

/**
 * Panel flotante que solo aparece con la API simulada. Sirve para la
 * demostración de la Entrega 1: "interrumpir la API al enviar la tercera
 * tarjeta y comprobar que se conserva el texto".
 */
export function MockApiPanel() {
  const [open, setOpen] = useState(false)
  const [down, setDown] = useState(isMockApiDown())

  return (
    <div className={`aru-demo${open ? ' is-open' : ''}${down ? ' is-down' : ''}`}>
      <button type="button" className="aru-demo__pill" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span className="aru-demo__dot" aria-hidden="true" />
        {down ? 'API caída' : 'API simulada'}
      </button>
      {open && (
        <div className="aru-demo__panel">
          <p className="aru-demo__title">Modo demostración</p>
          <p className="aru-demo__text">No hay backend conectado: los datos se guardan en este navegador.</p>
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
              window.location.assign('/batch')
            }}
          >
            Reiniciar datos de prueba
          </button>
        </div>
      )}
    </div>
  )
}
