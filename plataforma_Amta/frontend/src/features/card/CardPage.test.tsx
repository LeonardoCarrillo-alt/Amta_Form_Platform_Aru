import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiContext } from '../../services/apiContext'
import { createMockApi, getMockResponses, resetMockApi, setMockApiDown } from '../../services/mockApi'
import type { RecordingResult } from '../recorder/recorderMachine'
import { CardPage } from './CardPage'

// Grabador falso: un botón que "graba" al instante.
vi.mock('../recorder/AudioRecorder', () => ({
  AudioRecorder: ({ label, onRecordingReady }: { label?: string; onRecordingReady: (r: RecordingResult) => void }) => (
    <button
      type="button"
      onClick={() => onRecordingReady({ blob: new Blob(['a']), durationSeg: 2, contentType: 'audio/webm' })}
    >
      {`Grabar (${label ?? 'principal'})`}
    </button>
  ),
}))

const api = createMockApi({ delayMs: 0 })

function renderCard() {
  return render(
    <ApiContext.Provider value={api}>
      <MemoryRouter initialEntries={['/batch/card']}>
        <Routes>
          <Route path="/batch/card" element={<CardPage />} />
          <Route path="/batch/end" element={<p>Fin del lote</p>} />
          <Route path="/batch" element={<p>Elegir lote</p>} />
        </Routes>
      </MemoryRouter>
    </ApiContext.Provider>,
  )
}

const saveButton = () => screen.getByRole('button', { name: /Guardar y siguiente|Reintentar/ })

beforeEach(async () => {
  localStorage.clear()
  resetMockApi()
  await api.createBatch(10)
})
afterEach(cleanup)

describe('<CardPage />', () => {
  it('no deja guardar sin traducción y sin audio', async () => {
    renderCard()
    await screen.findByText('Buenos días.')
    expect(saveButton()).toHaveProperty('disabled', true)
    fireEvent.change(screen.getByLabelText('Traducción en aymara'), { target: { value: 'Aski urukipana' } })
    expect(saveButton()).toHaveProperty('disabled', true)
    expect(screen.getByText('Falta grabar tu pronunciación.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Grabar (principal)' }))
    expect(saveButton()).toHaveProperty('disabled', false)
  })

  it('guarda con variante y comentario, y avanza a la siguiente tarjeta', async () => {
    renderCard()
    await screen.findByText('Buenos días.')
    fireEvent.change(screen.getByLabelText('Traducción en aymara'), { target: { value: 'Aski urukipana' } })
    fireEvent.click(screen.getByRole('button', { name: 'Grabar (principal)' }))
    fireEvent.click(screen.getByRole('button', { name: /Agregar otra traducción o variante/ }))
    fireEvent.change(screen.getByPlaceholderText('Escribe la variante en aymara'), { target: { value: 'Aski uru' } })
    fireEvent.change(screen.getByLabelText('Región de la variante'), { target: { value: 'Oruro' } })
    fireEvent.change(screen.getByLabelText(/Comentario o sugerencia/), { target: { value: 'Se usa en la mañana' } })
    await act(async () => fireEvent.click(saveButton()))

    await screen.findByText('¿Cómo estás?')
    const [saved] = getMockResponses()
    expect(saved).toMatchObject({
      traduccion_aymara: 'Aski urukipana',
      saltada: false,
      variantes: [{ texto: 'Aski uru', region: 'Oruro' }],
      comentario: 'Se usa en la mañana',
      duracion_audio_seg: 2,
    })
    expect(saved.audio_key).toMatch(/^audios\//)
  })

  it('si la API cae, conserva el texto y permite reintentar sin duplicar', async () => {
    renderCard()
    await screen.findByText('Buenos días.')
    fireEvent.change(screen.getByLabelText('Traducción en aymara'), { target: { value: 'Aski urukipana' } })
    fireEvent.click(screen.getByRole('button', { name: 'Grabar (principal)' }))

    setMockApiDown(true)
    await act(async () => fireEvent.click(saveButton()))
    expect((await screen.findByRole('alert')).textContent).toMatch(/no hay conexión/)
    expect((screen.getByLabelText('Traducción en aymara') as HTMLTextAreaElement).value).toBe('Aski urukipana')
    expect(saveButton().textContent).toMatch(/Reintentar/)

    setMockApiDown(false)
    await act(async () => fireEvent.click(saveButton()))
    await screen.findByText('¿Cómo estás?')
    expect(getMockResponses()).toHaveLength(1)
  })

  it('al volver a entrar muestra la misma tarjeta con el borrador', async () => {
    const first = renderCard()
    await screen.findByText('Buenos días.')
    fireEvent.change(screen.getByLabelText('Traducción en aymara'), { target: { value: 'borrador sin enviar' } })
    first.unmount() // "cerrar el navegador"

    renderCard()
    await screen.findByText('Buenos días.')
    expect((screen.getByLabelText('Traducción en aymara') as HTMLTextAreaElement).value).toBe('borrador sin enviar')
  })

  it('saltar registra el salto y al terminar va a la pantalla de fin', async () => {
    renderCard()
    for (let i = 0; i < 10; i++) {
      await waitFor(() => expect(screen.getByRole('button', { name: 'No conozco esta frase / Saltar' })).toBeTruthy())
      fireEvent.click(screen.getByRole('button', { name: 'No conozco esta frase / Saltar' }))
      await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Sí, saltar' })))
    }
    await screen.findByText('Fin del lote')
    expect(getMockResponses().every((r) => r.saltada)).toBe(true)
  })
})
