import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AuthContext, type AuthContextValue } from '../auth/authContext'
import { ApiContext } from '../../services/apiContext'
import type { ReviewSample, UserRow } from '../../services/admin/types'
import type { AruApi } from '../../services/types'
import { AuditPage } from './audit/AuditPage'
import { ExportPage } from './export/ExportPage'
import { HistoryPage } from './history/HistoryPage'
import { LexiconPage } from './lexicon/LexiconPage'
import { UsersPage } from './users/UsersPage'

const auth: AuthContextValue = {
  state: {
    status: 'signedIn',
    groups: ['Admins', 'Reviewers'],
    me: { user_id: 'u', grupo: 'Admins', variante_dialectal: null, consentimiento_aceptado: true, estado_cuenta: 'activo', lote_activo: null },
  },
  signIn: vi.fn(),
  signOut: vi.fn(),
  acceptConsent: vi.fn(),
  reload: vi.fn(),
}

function renderWith(ui: React.ReactNode, api: Partial<AruApi>, path = '/') {
  return render(
    <ApiContext.Provider value={api as AruApi}>
      <AuthContext.Provider value={auth}>
        <MemoryRouter initialEntries={[path]}>{ui}</MemoryRouter>
      </AuthContext.Provider>
    </ApiContext.Provider>,
  )
}

const sample: ReviewSample = {
  respuesta_id: '11111111-1111-4111-8111-111111111111',
  palabra_id: 'p1',
  speaker_uuid: 'b7e1c2d4-5f60-4a1b-9c3d-7f3a2e1b0c9d',
  lote_id: 'l1',
  texto_es: '¿Dónde está tu casa?',
  traduccion_aymara: 'Kawkinsa utamaxa?',
  audio_url: 'blob:audio',
  duracion_audio_seg: 4,
  comentario: 'Con mayores se dice distinto.',
  variantes: [{ texto: 'Kawkinkis utamaxa?', region: 'La Paz' }],
  tipo: 'frase',
  categoria: 'Hogar',
  orden_colaborador: 3,
  timestamp: '2026-12-07T10:00:00Z',
}

beforeEach(() => {
  sessionStorage.clear()
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined)
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined)
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('T4.2 Auditoría', () => {
  it('Rechazar está deshabilitado hasta tener motivo y comentario; muestra Speaker_UUID', async () => {
    const postReview = vi.fn().mockResolvedValue({ revision_id: 'r1' })
    const getNextReview = vi.fn().mockResolvedValueOnce(sample).mockResolvedValue(null)
    renderWith(<AuditPage />, { getNextReview, postReview })

    await screen.findByText('¿Dónde está tu casa?')
    expect(screen.getByText(sample.speaker_uuid)).toBeTruthy()
    expect(screen.getByText('Speaker_0c9d')).toBeTruthy()
    expect(screen.getByText('En muestreo inicial · 3/20')).toBeTruthy()

    const reject = screen.getByRole('button', { name: '✕ Rechazar' })
    expect(reject).toHaveProperty('disabled', true)
    fireEvent.click(screen.getByLabelText('Error en el texto'))
    expect(reject).toHaveProperty('disabled', true)
    fireEvent.change(screen.getByLabelText(/Comentario del revisor/), { target: { value: 'Falta el sufijo -xa.' } })
    expect(reject).toHaveProperty('disabled', false)

    await act(async () => fireEvent.click(reject))
    expect(postReview).toHaveBeenCalledWith({
      respuesta_id: sample.respuesta_id,
      decision: 'rechazada',
      motivo: 'error en el texto',
      comentario: 'Falta el sufijo -xa.',
    })
    expect(await screen.findByText('Sin muestras pendientes')).toBeTruthy()
  })

  it('204 → «Sin muestras pendientes»', async () => {
    renderWith(<AuditPage />, { getNextReview: vi.fn().mockResolvedValue(null) })
    expect(await screen.findByText('Sin muestras pendientes')).toBeTruthy()
  })

  it('atajos: A aprueba (comentario opcional) y Espacio reproduce el audio', async () => {
    const postReview = vi.fn().mockResolvedValue({ revision_id: 'r1' })
    renderWith(<AuditPage />, { getNextReview: vi.fn().mockResolvedValueOnce(sample).mockResolvedValue(null), postReview })
    await screen.findByText('¿Dónde está tu casa?')

    fireEvent.keyDown(window, { key: ' ', code: 'Space' })
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalled()

    await act(async () => fireEvent.keyDown(window, { key: 'a' }))
    expect(postReview).toHaveBeenCalledWith({ respuesta_id: sample.respuesta_id, decision: 'aprobada' })
  })

  it('re-revisión: con ?respuesta= reserva esa muestra', async () => {
    const reserveReview = vi.fn().mockResolvedValue({ ...sample, estado_revision: 'aprobada' })
    renderWith(<AuditPage />, { reserveReview }, `/admin/audit?respuesta=${sample.respuesta_id}`)
    await screen.findByText('¿Dónde está tu casa?')
    expect(reserveReview).toHaveBeenCalledWith(sample.respuesta_id)
    expect(screen.getByText('Re-revisión')).toBeTruthy()
  })
})

describe('T6.3 Exportación', () => {
  it('consulta cada 5 s y pide una URL nueva en cada descarga', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true })
    const getExport = vi
      .fn()
      .mockResolvedValueOnce({ estado: 'procesando', progreso: 0.4 })
      .mockResolvedValueOnce({ estado: 'completado', total_registros: 12, download_url: 'blob:1' })
      .mockResolvedValueOnce({ estado: 'completado', total_registros: 12, download_url: 'blob:2' })
      .mockResolvedValueOnce({ estado: 'completado', total_registros: 12, download_url: 'blob:3' })
    const api = {
      getMetrics: vi.fn().mockRejectedValue(new Error('x')),
      createExport: vi.fn().mockResolvedValue({ job_id: 'job-1', estado: 'pendiente' }),
      getExport,
    }
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
    renderWith(<ExportPage />, api)

    fireEvent.click(screen.getByLabelText('Solo aprobadas'))
    fireEvent.click(screen.getByLabelText('Solo aprobadas'))
    await act(async () => fireEvent.click(screen.getByRole('button', { name: /Generar y exportar/ })))
    expect(api.createExport).toHaveBeenCalledWith({ formato: 'csv', solo_aprobadas: true })
    await waitFor(() => expect(screen.getByText('Generando el archivo…')).toBeTruthy())

    expect(getExport).toHaveBeenCalledTimes(1)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000)
    })
    await waitFor(() => expect(screen.getByText(/Exportación lista/)).toBeTruthy())

    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Descargar' })))
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Descargar' })))
    expect(getExport).toHaveBeenCalledTimes(4) // 2 de polling + 1 por cada descarga
    expect(click).toHaveBeenCalledTimes(2)
    vi.useRealTimers()
  })

  it('un error transitorio no corta la consulta: si SQS reintenta y termina, muestra la descarga', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], shouldAdvanceTime: true })
    sessionStorage.setItem('aru:export-job', 'job-x')
    const getExport = vi
      .fn()
      .mockResolvedValueOnce({ estado: 'error', mensaje: 'S3 caído' })
      .mockResolvedValueOnce({ estado: 'procesando' })
      .mockResolvedValue({ estado: 'completado', total_registros: 3, download_url: 'blob:1' })
    renderWith(<ExportPage />, { getMetrics: vi.fn().mockRejectedValue(new Error('x')), getExport })

    expect(await screen.findByText(/lo reintentará automáticamente/)).toBeTruthy()
    expect(screen.queryByText(/La exportación falló/)).toBeNull()

    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000)
    })
    await waitFor(() => expect(screen.getByText('Generando el archivo…')).toBeTruthy())
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000)
    })
    await waitFor(() => expect(screen.getByText(/Exportación lista/)).toBeTruthy())
  })

  it('pasado el margen de reintentos, el error es definitivo', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], shouldAdvanceTime: true })
    sessionStorage.setItem('aru:export-job', 'job-x')
    const getExport = vi.fn().mockResolvedValue({ estado: 'error', mensaje: 'Sin permisos de S3' })
    renderWith(<ExportPage />, { getMetrics: vi.fn().mockRejectedValue(new Error('x')), getExport })

    expect(await screen.findByText(/lo reintentará automáticamente/)).toBeTruthy()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(96 * 60 * 1000)
    })
    await waitFor(() => expect(screen.getByText(/La exportación falló: Sin permisos de S3/)).toBeTruthy())
    const llamadas = getExport.mock.calls.length
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10 * 60 * 1000)
    })
    expect(getExport.mock.calls.length).toBe(llamadas) // deja de consultar
  })
})

describe('T5.2 Colaboradores', () => {
  const user: UserRow = {
    user_id: 'b7e1c2d4-5f60-4a1b-9c3d-7f3a2e1b0c9d',
    grupo: 'Collaborators',
    variante_dialectal: 'La Paz',
    estado_verificacion: 'verificado',
    estado_cuenta: 'activo',
    total_aportes: 10,
    total_aprobados: 9,
  }

  it('sin datos personales y con acciones separadas; suspender no toca la verificación', async () => {
    const updateUser = vi.fn().mockResolvedValue({ user_id: user.user_id, estado_verificacion: 'verificado', estado_cuenta: 'suspendido' })
    const { container } = renderWith(<UsersPage />, {
      listUsers: vi.fn().mockResolvedValue({ items: [{ ...user, email: 'x@y.com', nombre: 'Ana' } as UserRow], next_token: null }),
      updateUser,
    })
    await screen.findByText('Speaker_0c9d')
    expect(container.textContent).not.toMatch(/@|Ana/)
    expect(screen.getByRole('button', { name: 'Reiniciar verificación' })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Suspender cuenta' }))
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Confirmar' })))
    expect(updateUser).toHaveBeenCalledWith(user.user_id, { estado_cuenta: 'suspendido' })
    expect(screen.getByText('Suspendida', { selector: 'span' })).toBeTruthy()
    expect(screen.getByText('Verificado', { selector: 'span' })).toBeTruthy()
  })
})

describe('T5.1 Banco de frases', () => {
  it('el resumen de importación muestra el motivo por fila y la tabla diferencia estados', async () => {
    const listLexicon = vi.fn().mockResolvedValue({
      items: [
        { palabra_id: 'a', texto_es: 'agua', tipo: 'palabra', categoria: 'Naturaleza', estado: 'completada', aprobadas_texto: 3, aprobadas_audio: 3, reservas_activas: 0, creado_en: '' },
        { palabra_id: 'b', texto_es: 'casa', tipo: 'palabra', categoria: 'Hogar', estado: 'asignada', aprobadas_texto: 1, aprobadas_audio: 1, reservas_activas: 1, creado_en: '' },
      ],
      next_token: 'tok-2',
    })
    const importLexicon = vi.fn().mockResolvedValue({ importadas: 5, rechazadas: 1, errores: [{ fila: 4, campo: 'tipo', motivo: 'Tipo inválido.' }] })
    renderWith(<LexiconPage />, { listLexicon, importLexicon })
    await screen.findByText('agua')
    expect(screen.getByText('Completada', { selector: 'span' }).className).toMatch(/completada/)
    expect(screen.getByText('Asignada', { selector: 'span' }).className).toMatch(/asignada/)

    const file = new File(['texto_es,tipo,categoria'], 'banco.csv', { type: 'text/csv' })
    await act(async () => fireEvent.change(screen.getByLabelText('Seleccionar archivo'), { target: { files: [file] } }))
    expect(importLexicon).toHaveBeenCalledWith(file)
    expect(await screen.findByText('Tipo inválido.')).toBeTruthy()

    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Cargar más' })))
    expect(listLexicon).toHaveBeenLastCalledWith(expect.objectContaining({ next_token: 'tok-2' }))
  })
})

describe('T4.3 Historial', () => {
  it('filtra por decisión, avisa del rendimiento y muestra la línea de tiempo en orden', async () => {
    const rev = (id: string, decision: 'aprobada' | 'rechazada', fecha: string) => ({
      revision_id: id,
      respuesta_id: 'resp-1',
      revisor_id: `rev-${id}`,
      decision,
      tipo_revision: 'manual' as const,
      fecha,
      texto_es: '¿Dónde está tu casa?',
    })
    const listReviews = vi.fn().mockImplementation(async (q: { respuesta_id?: string }) =>
      q.respuesta_id
        ? { items: [rev('2', 'aprobada', '2026-11-14T10:00:00Z'), rev('1', 'rechazada', '2026-11-12T10:00:00Z')], next_token: null }
        : { items: [rev('2', 'aprobada', '2026-11-14T10:00:00Z')], next_token: null },
    )
    const getReviewSample = vi.fn().mockResolvedValue({
      ...sample,
      respuesta_id: 'resp-1',
      estado_revision: 'aprobada',
      variantes: [{ texto: 'Kawkinkis utamaxa?', region: 'La Paz', audio_url: 'blob:var' }],
    })
    const reserveReview = vi.fn()
    renderWith(<HistoryPage />, { listReviews, getReviewSample, reserveReview })
    await screen.findAllByText('¿Dónde está tu casa?')
    expect(screen.getByText(/puede ser lenta/)).toBeTruthy()

    fireEvent.change(screen.getByLabelText('Decisión'), { target: { value: 'rechazada' } })
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Filtrar' })))
    expect(listReviews).toHaveBeenLastCalledWith(expect.objectContaining({ decision: 'rechazada' }))

    await act(async () => fireEvent.click(screen.getAllByRole('button', { name: /ver detalle/ })[0]))
    // Muestra completa en solo lectura: traducción, variantes, comentario y audio, sin reservar.
    expect(await screen.findByText('Kawkinsa utamaxa?')).toBeTruthy()
    expect(getReviewSample).toHaveBeenCalledWith('resp-1')
    expect(reserveReview).not.toHaveBeenCalled()
    expect(screen.getByText('Con mayores se dice distinto.')).toBeTruthy()
    expect(screen.getByRole('button', { name: /audio de la traducción/i })).toBeTruthy()
    expect(screen.getByRole('button', { name: /audio de la variante 1/i })).toBeTruthy()

    await waitFor(() => expect(document.querySelectorAll('.aru-timeline li').length).toBe(2))
    const items = Array.from(document.querySelectorAll('.aru-timeline li'))
    const textos = items.map((li) => li.textContent ?? '')
    expect(textos[0]).toMatch(/rechazó/)
    expect(textos[1]).toMatch(/aprobó/)
  })

  it('filtra por revisor y decisión de forma combinada', async () => {
    const rev = (id: string, revisor: string, decision: 'aprobada' | 'rechazada') => ({
      revision_id: id,
      respuesta_id: `resp-${id}`,
      revisor_id: revisor,
      decision,
      tipo_revision: 'manual' as const,
      fecha: '2026-11-14T10:00:00Z',
      texto_es: '¿Dónde está tu casa?',
    })
    const listReviews = vi.fn().mockResolvedValue({
      items: [rev('1', 'rev-lucia', 'aprobada'), rev('2', 'rev-fernando', 'rechazada')],
      next_token: null,
    })
    renderWith(<HistoryPage />, { listReviews })
    await screen.findAllByText('¿Dónde está tu casa?')

    fireEvent.change(screen.getByLabelText('Revisor'), { target: { value: 'rev-fernando' } })
    fireEvent.change(screen.getByLabelText('Decisión'), { target: { value: 'rechazada' } })
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Filtrar' })))

    expect(listReviews).toHaveBeenLastCalledWith(
      expect.objectContaining({ revisor_id: 'rev-fernando', decision: 'rechazada' }),
    )
  })

  it('filtra por colaborador y resume sus decisiones', async () => {
    const rev = (id: string, speaker: string, decision: 'aprobada' | 'rechazada') => ({
      revision_id: id,
      respuesta_id: `resp-${id}`,
      revisor_id: 'rev-lucia',
      decision,
      tipo_revision: 'manual' as const,
      fecha: '2026-11-14T10:00:00Z',
      texto_es: '¿Dónde está tu casa?',
      speaker_uuid: speaker,
    })
    const listReviews = vi.fn().mockImplementation(async (q: { colaborador_id?: string }) =>
      q.colaborador_id
        ? {
            items: [rev('1', 'spk-a', 'aprobada'), rev('2', 'spk-a', 'rechazada')],
            next_token: null,
          }
        : { items: [rev('3', 'spk-b', 'aprobada')], next_token: null },
    )
    renderWith(<HistoryPage />, { listReviews })
    await screen.findAllByText('¿Dónde está tu casa?')

    fireEvent.change(screen.getByLabelText('Colaborador'), { target: { value: 'spk-a' } })
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Filtrar' })))

    expect(listReviews).toHaveBeenLastCalledWith(expect.objectContaining({ colaborador_id: 'spk-a' }))
    expect(await screen.findByRole('region', { name: /Resumen por colaborador/ })).toBeTruthy()
    expect(screen.getByText('2 muestras revisadas')).toBeTruthy()
  })
})
