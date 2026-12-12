/**
 * Rutas de administración simuladas (misma forma que las Lambdas de T2.4,
 * T2.5, T4.1, T6.1 y T6.2). Mezcla datos de ejemplo de otros colaboradores con
 * las respuestas que el usuario haya guardado en la tarjeta (API simulada),
 * así se puede demostrar el ciclo completo: traducir → auditar → exportar.
 */
import { ApiError } from '../api'
import { loadRecording } from '../../features/recorder/audioStore'
import type { Card, ResponsePayload } from '../types'
import type {
  AdminApi,
  Decision,
  EstadoLexico,
  EstadoRevision,
  ExportFormat,
  ImportError,
  LexiconItem,
  Metrics,
  Page,
  Revision,
  ReviewSample,
  TipoLexico,
  UserRow,
} from './types'

const ADMIN_KEY = 'aru-mock:admin'
const META = 100_000
const RESERVA_MS = 10 * 60 * 1000

export const MOCK_AUDIO_PREFIX = 'mock-s3:'

/** Respuesta de un colaborador en la simulación. */
export interface MockResponseRecord {
  respuesta_id: string
  speaker_uuid: string
  payload: ResponsePayload
  timestamp: string
}

export interface MockAdminDeps {
  delayMs: number
  simulateNetwork: (delayMs: number) => Promise<void>
  bank: Card[]
  /** Respuestas guardadas desde la tarjeta (usuario actual). */
  collaboratorResponses: () => MockResponseRecord[]
  /** Ids del lote activo (para marcar elementos como «asignada»). */
  activeBatchIds: () => string[]
  newId: () => string
  /** Identificador del revisor de la sesión simulada. */
  reviewerId: () => string
}

interface AdminState {
  extraLexicon: LexiconItem[]
  lexiconEstado: Record<string, EstadoLexico>
  revisiones: Revision[]
  estados: Record<string, { estado: EstadoRevision; en_revision_hasta?: string; en_revision_por?: string }>
  usuarios: Record<string, Partial<UserRow>>
  exports: Record<string, { formato: ExportFormat; solo_aprobadas: boolean; creado: number }>
}

const emptyState = (): AdminState => ({
  extraLexicon: [],
  lexiconEstado: {},
  revisiones: [],
  estados: {},
  usuarios: {},
  exports: {},
})

function read(): AdminState {
  try {
    const raw = localStorage.getItem(ADMIN_KEY)
    return raw ? { ...emptyState(), ...(JSON.parse(raw) as AdminState) } : emptyState()
  } catch {
    return emptyState()
  }
}

function write(state: AdminState): void {
  try {
    localStorage.setItem(ADMIN_KEY, JSON.stringify(state))
  } catch {
    // ignorar
  }
}

export function resetMockAdmin(): void {
  try {
    localStorage.removeItem(ADMIN_KEY)
  } catch {
    // ignorar
  }
}

// --- Datos de ejemplo ----------------------------------------------------------

const SPEAKERS = [
  { user_id: 'b7e1c2d4-5f60-4a1b-9c3d-7f3a2e1b0c9d', variante: 'La Paz' },
  { user_id: 'c3d9e8f1-2a4b-4c6d-8e0f-1a2b3c4d5e6f', variante: 'Oruro' },
  { user_id: 'd4e5f6a7-b8c9-4d0e-9f1a-2b3c4d5e6f70', variante: 'Potosí' },
]

const REVISORES = ['rev-lucia-0001', 'rev-fernando-0002']

const SEED: { palabra: number; speaker: number; aymara: string; comentario?: string; variante?: string; horas: number }[] = [
  { palabra: 0, speaker: 0, aymara: 'Aski urukïpan.', horas: 30 },
  { palabra: 1, speaker: 0, aymara: 'Kamisaki?', comentario: 'Se usa entre personas de confianza.', horas: 29 },
  { palabra: 4, speaker: 1, aymara: 'uta', horas: 28 },
  { palabra: 5, speaker: 1, aymara: 'Kawkinsa utamaxa?', variante: 'Kawkinkis utamaxa?', comentario: 'Con personas mayores se dice la segunda forma.', horas: 26 },
  { palabra: 10, speaker: 2, aymara: 'uma', horas: 20 },
  { palabra: 11, speaker: 2, aymara: 'Inti alwat jalsu.', horas: 12 },
  { palabra: 13, speaker: 0, aymara: 'qullu', horas: 6 },
  { palabra: 2, speaker: 1, aymara: 'Yuspajarpan yanapt’atamata.', horas: 3 },
  { palabra: 15, speaker: 2, aymara: 'Jupha manq’aña muntwa.', horas: 2 },
  { palabra: 17, speaker: 0, aymara: 'ch’uñu', horas: 1 },
]

/** Decisiones ya tomadas sobre las primeras muestras de ejemplo (historial). */
const SEED_REVIEWS: { idx: number; revisor: number; decision: Decision; motivo?: Revision['motivo']; comentario?: string; horas: number }[] = [
  { idx: 0, revisor: 0, decision: 'aprobada', comentario: 'Pronunciación clara.', horas: 25 },
  { idx: 1, revisor: 1, decision: 'aprobada', horas: 24 },
  { idx: 2, revisor: 0, decision: 'rechazada', motivo: 'audio inaudible o con ruido', comentario: 'Hay mucho ruido de fondo.', horas: 23 },
  { idx: 2, revisor: 1, decision: 'aprobada', comentario: 'Aprobada tras volver a escuchar con audífonos.', horas: 22 },
  { idx: 3, revisor: 1, decision: 'aprobada', comentario: 'Buen ejemplo de variante.', horas: 20 },
  { idx: 4, revisor: 0, decision: 'rechazada', motivo: 'error en el texto', comentario: 'Falta el sufijo -xa.', horas: 10 },
]

const hoursAgo = (h: number) => new Date(Date.now() - h * 3600_000).toISOString()

function seedResponses(bank: Card[]): MockResponseRecord[] {
  return SEED.map((s, i) => {
    const card = bank[s.palabra % bank.length]
    const speaker = SPEAKERS[s.speaker]
    const respuesta_id = `00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`
    return {
      respuesta_id,
      speaker_uuid: speaker.user_id,
      timestamp: hoursAgo(s.horas),
      payload: {
        respuesta_id,
        palabra_id: card.palabra_id,
        lote_id: `lote-ejemplo-${s.speaker}`,
        saltada: false,
        traduccion_aymara: s.aymara,
        audio_key: `audios/${speaker.user_id}/${respuesta_id}.webm`,
        duracion_audio_seg: 2 + (i % 4),
        ...(s.variante ? { variantes: [{ texto: s.variante, region: speaker.variante }] } : {}),
        ...(s.comentario ? { comentario: s.comentario } : {}),
      },
    }
  })
}

function seedRevisions(responses: MockResponseRecord[]): Revision[] {
  const estados: Record<string, EstadoRevision> = {}
  return SEED_REVIEWS.map((r, i) => {
    const resp = responses[r.idx]
    const card = resp.payload
    const anterior = estados[resp.respuesta_id] ?? 'pendiente'
    estados[resp.respuesta_id] = r.decision
    return {
      revision_id: `seed-rev-${i + 1}`,
      respuesta_id: resp.respuesta_id,
      revisor_id: REVISORES[r.revisor],
      decision: r.decision,
      tipo_revision: 'manual',
      ...(r.motivo ? { motivo: r.motivo } : {}),
      ...(r.comentario ? { comentario: r.comentario } : {}),
      estado_anterior: anterior,
      fecha: hoursAgo(r.horas),
      categoria: undefined,
      texto_es: card.palabra_id,
      speaker_uuid: resp.speaker_uuid,
    }
  })
}

// --- Utilidades ---------------------------------------------------------------

function paginate<T>(items: T[], limit = 25, nextToken?: string): Page<T> {
  const start = nextToken ? Number(nextToken) || 0 : 0
  const end = start + limit
  return { items: items.slice(start, end), next_token: end < items.length ? String(end) : null }
}

function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"'
        i++
      } else if (c === '"') quoted = false
      else field += c
    } else if (c === '"') quoted = true
    else if (c === ',' || c === ';') {
      row.push(field)
      field = ''
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++
      row.push(field)
      rows.push(row)
      row = []
      field = ''
    } else field += c
  }
  if (field || row.length) {
    row.push(field)
    rows.push(row)
  }
  return rows.filter((r) => r.some((v) => v.trim()))
}

const csvCell = (v: unknown) => {
  const s = v === undefined || v === null ? '' : String(v)
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

export function createMockAdminApi(deps: MockAdminDeps): AdminApi {
  const { delayMs, simulateNetwork, bank } = deps
  const net = () => simulateNetwork(delayMs)

  /** Todas las respuestas visibles para el equipo (ejemplo + usuario actual). */
  function allResponses(): MockResponseRecord[] {
    return [...seedResponses(bank), ...deps.collaboratorResponses()].filter((r) => !r.payload.saltada)
  }

  function cardFor(palabraId: string): Card | undefined {
    return bank.find((c) => c.palabra_id === palabraId) ?? read().extraLexicon.find((c) => c.palabra_id === palabraId)
  }

  function revisions(state: AdminState): Revision[] {
    const responses = seedResponses(bank)
    return [...seedRevisions(responses), ...state.revisiones].map((r) => {
      const resp = [...responses, ...deps.collaboratorResponses()].find((x) => x.respuesta_id === r.respuesta_id)
      const card = resp ? cardFor(resp.payload.palabra_id) : undefined
      return { ...r, texto_es: card?.texto_es ?? r.texto_es, categoria: card?.categoria ?? r.categoria }
    })
  }

  function estadoDe(state: AdminState, respuestaId: string): EstadoRevision {
    const manual = state.estados[respuestaId]?.estado
    if (manual) return manual
    const seeded = seedRevisions(seedResponses(bank)).filter((r) => r.respuesta_id === respuestaId).pop()
    return seeded?.decision ?? 'pendiente'
  }

  async function toSample(resp: MockResponseRecord): Promise<ReviewSample> {
    const card = cardFor(resp.payload.palabra_id)
    const speaker = SPEAKERS.find((s) => s.user_id === resp.speaker_uuid)
    const audio = resp.payload.audio_key ? await loadRecording(MOCK_AUDIO_PREFIX + resp.payload.audio_key) : null
    const variantes = await Promise.all(
      (resp.payload.variantes ?? []).map(async (v) => {
        const va = v.audio_key ? await loadRecording(MOCK_AUDIO_PREFIX + v.audio_key) : null
        return { ...v, ...(va ? { audio_url: URL.createObjectURL(va.blob) } : {}) }
      }),
    )
    return {
      respuesta_id: resp.respuesta_id,
      palabra_id: resp.payload.palabra_id,
      speaker_uuid: resp.speaker_uuid,
      lote_id: resp.payload.lote_id,
      texto_es: card?.texto_es ?? '(frase)',
      traduccion_aymara: resp.payload.traduccion_aymara,
      audio_key: resp.payload.audio_key,
      ...(audio ? { audio_url: URL.createObjectURL(audio.blob) } : {}),
      duracion_audio_seg: resp.payload.duracion_audio_seg,
      variantes,
      comentario: resp.payload.comentario,
      estado_revision: estadoDe(read(), resp.respuesta_id),
      variante_dialectal: speaker?.variante,
      tipo: card?.tipo,
      categoria: card?.categoria,
      timestamp: resp.timestamp,
    }
  }

  function lexiconItems(state: AdminState): LexiconItem[] {
    const responses = allResponses()
    const active = new Set(deps.activeBatchIds())
    const base: LexiconItem[] = bank.map((c, i) => {
      const aprobadas = responses.filter(
        (r) => r.payload.palabra_id === c.palabra_id && estadoDe(state, r.respuesta_id) === 'aprobada',
      ).length
      let estado: EstadoLexico = aprobadas >= 3 ? 'completada' : active.has(c.palabra_id) ? 'asignada' : 'pendiente'
      if (state.lexiconEstado[c.palabra_id]) estado = state.lexiconEstado[c.palabra_id]
      return {
        ...c,
        estado,
        aprobadas_texto: aprobadas,
        aprobadas_audio: aprobadas,
        reservas_activas: active.has(c.palabra_id) ? 1 : 0,
        creado_en: hoursAgo(200 - i),
      }
    })
    const extra = state.extraLexicon.map((c) => ({ ...c, estado: state.lexiconEstado[c.palabra_id] ?? c.estado }))
    return [...extra, ...base]
  }

  function usersList(state: AdminState): UserRow[] {
    const responses = allResponses()
    const ids = [...new Set([...SPEAKERS.map((s) => s.user_id), ...responses.map((r) => r.speaker_uuid)])]
    return ids.map((id) => {
      const mine = responses.filter((r) => r.speaker_uuid === id)
      const base: UserRow = {
        user_id: id,
        grupo: 'Collaborators',
        variante_dialectal: SPEAKERS.find((s) => s.user_id === id)?.variante ?? null,
        estado_verificacion: id === SPEAKERS[0].user_id ? 'verificado' : 'nuevo',
        estado_cuenta: 'activo',
        total_aportes: mine.length,
        total_aprobados: mine.filter((r) => estadoDe(state, r.respuesta_id) === 'aprobada').length,
      }
      return { ...base, ...state.usuarios[id] }
    })
  }

  return {
    // --- Léxico ---------------------------------------------------------------
    async listLexicon(query) {
      await net()
      let items = lexiconItems(read())
      if (query.estado) items = items.filter((i) => i.estado === query.estado)
      if (query.tipo) items = items.filter((i) => i.tipo === query.tipo)
      if (query.categoria) items = items.filter((i) => i.categoria.toLowerCase() === query.categoria!.toLowerCase())
      return paginate(items, query.limit ?? 25, query.next_token)
    },

    async createLexicon(input) {
      await net()
      if (!input.texto_es.trim() || !input.categoria.trim()) throw new ApiError(400, 'validacion', 'Faltan datos.')
      const state = read()
      const palabra_id = deps.newId()
      state.extraLexicon.unshift({
        palabra_id,
        texto_es: input.texto_es.trim(),
        tipo: input.tipo,
        categoria: input.categoria.trim(),
        estado: 'pendiente',
        aprobadas_texto: 0,
        aprobadas_audio: 0,
        reservas_activas: 0,
        creado_en: new Date().toISOString(),
      })
      write(state)
      return { palabra_id }
    },

    async importLexicon(file) {
      await net()
      if (!/\.csv$/i.test(file.name)) {
        return {
          importadas: 0,
          rechazadas: 1,
          errores: [{ fila: 1, campo: 'file', motivo: 'En la simulación solo se aceptan archivos CSV (el backend real acepta CSV y Excel).' }],
        }
      }
      const rows = parseCsv(await file.text())
      const header = (rows.shift() ?? []).map((h) => h.trim().toLowerCase())
      const col = (name: string) => header.indexOf(name)
      const errores: ImportError[] = []
      if (col('texto_es') < 0 || col('tipo') < 0 || col('categoria') < 0) {
        return { importadas: 0, rechazadas: rows.length, errores: [{ fila: 1, campo: 'encabezado', motivo: 'Faltan las columnas texto_es, tipo o categoria.' }] }
      }
      const state = read()
      let importadas = 0
      rows.forEach((r, i) => {
        const fila = i + 2
        const texto_es = (r[col('texto_es')] ?? '').trim()
        const tipo = (r[col('tipo')] ?? '').trim().toLowerCase()
        const categoria = (r[col('categoria')] ?? '').trim()
        if (!texto_es) return errores.push({ fila, campo: 'texto_es', motivo: 'El texto en español está vacío.' })
        if (tipo !== 'palabra' && tipo !== 'frase') return errores.push({ fila, campo: 'tipo', motivo: `Tipo «${tipo}» inválido: usa palabra o frase.` })
        if (!categoria) return errores.push({ fila, campo: 'categoria', motivo: 'Falta la categoría.' })
        state.extraLexicon.unshift({
          palabra_id: deps.newId(),
          texto_es,
          tipo: tipo as TipoLexico,
          categoria,
          estado: 'pendiente',
          aprobadas_texto: 0,
          aprobadas_audio: 0,
          reservas_activas: 0,
          creado_en: new Date().toISOString(),
        })
        importadas++
      })
      write(state)
      return { importadas, rechazadas: errores.length, errores }
    },

    async setLexiconState(palabraId, estado) {
      await net()
      const state = read()
      state.lexiconEstado[palabraId] = estado
      write(state)
      return { palabra_id: palabraId, estado }
    },

    // --- Revisiones -----------------------------------------------------------
    async getNextReview() {
      await net()
      const state = read()
      const now = Date.now()
      const me = deps.reviewerId()
      const candidates = allResponses()
        .filter((r) => r.payload.audio_key && estadoDe(state, r.respuesta_id) === 'pendiente')
        .filter((r) => {
          const e = state.estados[r.respuesta_id]
          return !e?.en_revision_hasta || Date.parse(e.en_revision_hasta) < now || e.en_revision_por === me
        })
        .sort((a, b) => a.timestamp.localeCompare(b.timestamp))
      const next = candidates[0]
      if (!next) return null
      state.estados[next.respuesta_id] = {
        estado: 'pendiente',
        en_revision_hasta: new Date(now + RESERVA_MS).toISOString(),
        en_revision_por: me,
      }
      write(state)
      return toSample(next)
    },

    async getReviewSample(respuestaId) {
      await net()
      const resp = allResponses().find((r) => r.respuesta_id === respuestaId)
      if (!resp) throw new ApiError(404, 'respuesta_no_encontrada')
      return { ...(await toSample(resp)), estado_revision: estadoDe(read(), respuestaId) }
    },

    async reserveReview(respuestaId) {
      await net()
      const resp = allResponses().find((r) => r.respuesta_id === respuestaId)
      if (!resp) throw new ApiError(404, 'respuesta_no_encontrada')
      const state = read()
      const e = state.estados[respuestaId]
      const me = deps.reviewerId()
      if (e?.en_revision_hasta && Date.parse(e.en_revision_hasta) > Date.now() && e.en_revision_por !== me) {
        throw new ApiError(409, 'en_revision', 'Otro revisor está revisando esta muestra.')
      }
      state.estados[respuestaId] = {
        estado: estadoDe(state, respuestaId),
        en_revision_hasta: new Date(Date.now() + RESERVA_MS).toISOString(),
        en_revision_por: me,
      }
      write(state)
      return toSample(resp)
    },

    async postReview(input) {
      await net()
      if (input.decision === 'rechazada' && (!input.motivo || !input.comentario?.trim())) {
        throw new ApiError(400, 'validacion', 'El rechazo requiere motivo y comentario.')
      }
      const state = read()
      const me = deps.reviewerId()
      const e = state.estados[input.respuesta_id]
      if (!e || e.en_revision_por !== me || !e.en_revision_hasta || Date.parse(e.en_revision_hasta) < Date.now()) {
        throw new ApiError(409, 'reserva_invalida', 'La reserva de esta muestra venció.')
      }
      const revision: Revision = {
        revision_id: deps.newId(),
        respuesta_id: input.respuesta_id,
        revisor_id: me,
        decision: input.decision,
        tipo_revision: 'manual',
        ...(input.motivo ? { motivo: input.motivo } : {}),
        ...(input.comentario?.trim() ? { comentario: input.comentario.trim() } : {}),
        estado_anterior: estadoDe(state, input.respuesta_id),
        fecha: new Date().toISOString(),
      }
      state.revisiones.push(revision)
      state.estados[input.respuesta_id] = { estado: input.decision }
      write(state)
      return { revision_id: revision.revision_id }
    },

    async listReviews(query) {
      await net()
      let items = revisions(read()).sort((a, b) => b.fecha.localeCompare(a.fecha))
      if (query.respuesta_id) items = items.filter((r) => r.respuesta_id === query.respuesta_id)
      if (query.revisor_id) items = items.filter((r) => r.revisor_id === query.revisor_id)
      if (query.colaborador_id) items = items.filter((r) => r.speaker_uuid === query.colaborador_id)
      if (query.decision) items = items.filter((r) => r.decision === query.decision)
      if (query.motivo) items = items.filter((r) => r.motivo === query.motivo)
      if (query.categoria) items = items.filter((r) => r.categoria?.toLowerCase() === query.categoria!.toLowerCase())
      if (query.fecha_desde) items = items.filter((r) => r.fecha >= query.fecha_desde!)
      if (query.fecha_hasta) items = items.filter((r) => r.fecha <= query.fecha_hasta!)
      if (query.busqueda_frase) {
        const q = query.busqueda_frase.toLowerCase()
        items = items.filter((r) => r.texto_es?.toLowerCase().includes(q))
      }
      return paginate(items, query.limit ?? 25, query.next_token)
    },

    // --- Colaboradores ----------------------------------------------------------
    async listUsers(query) {
      await net()
      let items = usersList(read())
      if (query.estado_verificacion) items = items.filter((u) => u.estado_verificacion === query.estado_verificacion)
      if (query.estado_cuenta) items = items.filter((u) => u.estado_cuenta === query.estado_cuenta)
      return paginate(items, query.limit ?? 25, query.next_token)
    },

    async updateUser(userId, change) {
      await net()
      const state = read()
      const user = usersList(state).find((u) => u.user_id === userId)
      if (!user) throw new ApiError(404, 'usuario_no_encontrado')
      state.usuarios[userId] = { ...state.usuarios[userId], ...change }
      write(state)
      const updated = { ...user, ...change }
      return { user_id: userId, estado_verificacion: updated.estado_verificacion, estado_cuenta: updated.estado_cuenta }
    },

    // --- Métricas ----------------------------------------------------------------
    async getMetrics(): Promise<Metrics> {
      await net()
      const state = read()
      const responses = allResponses()
      const porVariante: Record<string, number> = {}
      const porCategoria: Record<string, number> = {}
      const porTipo: Record<string, number> = {}
      let aprobadas = 0
      let pendientes = 0
      let duracion = 0
      const activos = new Set<string>()
      const hace24h = Date.now() - 24 * 3600_000
      for (const r of responses) {
        const estado = estadoDe(state, r.respuesta_id)
        if (Date.parse(r.timestamp) >= hace24h) activos.add(r.speaker_uuid)
        if (estado === 'pendiente') pendientes++
        if (estado !== 'aprobada') continue
        aprobadas++
        duracion += r.payload.duracion_audio_seg ?? 0
        const card = cardFor(r.payload.palabra_id)
        const variante = SPEAKERS.find((s) => s.user_id === r.speaker_uuid)?.variante ?? 'Sin especificar'
        porVariante[variante] = (porVariante[variante] ?? 0) + 1
        if (card) {
          porCategoria[card.categoria] = (porCategoria[card.categoria] ?? 0) + 1
          porTipo[card.tipo] = (porTipo[card.tipo] ?? 0) + 1
        }
      }
      return {
        total_muestras_meta: META,
        aprobadas,
        pendientes_revision: pendientes,
        colaboradores_activos_hoy: activos.size,
        duracion_total_audio_seg: Math.round(duracion),
        por_variante: porVariante,
        por_categoria: porCategoria,
        por_tipo: porTipo,
      }
    },

    // --- Exportación -------------------------------------------------------------
    async createExport(input) {
      await net()
      const state = read()
      const job_id = deps.newId()
      state.exports[job_id] = { formato: input.formato, solo_aprobadas: input.solo_aprobadas, creado: Date.now() }
      write(state)
      return { job_id, estado: 'pendiente' }
    },

    async getExport(jobId) {
      await net()
      const state = read()
      const job = state.exports[jobId]
      if (!job) throw new ApiError(404, 'job_no_encontrado')
      const elapsed = Date.now() - job.creado
      if (elapsed < 1500) return { estado: 'pendiente' }
      if (elapsed < 6000) return { estado: 'procesando', progreso: Math.min(0.95, (elapsed - 1500) / 4500) }

      const rows = allResponses()
        .map((r) => ({ r, estado: estadoDe(state, r.respuesta_id) }))
        .filter(({ estado }) => !job.solo_aprobadas || estado === 'aprobada')
        .map(({ r, estado }) => ({
          respuesta_id: r.respuesta_id,
          palabra_id: r.payload.palabra_id,
          texto_es: cardFor(r.payload.palabra_id)?.texto_es ?? '',
          traduccion_aymara: r.payload.traduccion_aymara ?? '',
          audio_key: r.payload.audio_key ?? '',
          duracion_audio_seg: r.payload.duracion_audio_seg ?? '',
          variantes: JSON.stringify(r.payload.variantes ?? []),
          speaker_uuid: r.speaker_uuid,
          estado_revision: estado,
          timestamp: r.timestamp,
        }))
      const content =
        job.formato === 'jsonl'
          ? rows.map((row) => JSON.stringify(row)).join('\n')
          : [Object.keys(rows[0] ?? { respuesta_id: '' }).join(','), ...rows.map((row) => Object.values(row).map(csvCell).join(','))].join('\n')
      const blob = new Blob([content], { type: job.formato === 'jsonl' ? 'application/x-ndjson' : 'text/csv' })
      return {
        estado: 'completado',
        // Igual que el backend: una URL nueva en cada consulta.
        download_url: URL.createObjectURL(blob),
        s3_key: `exports/${jobId}.${job.formato}`,
        total_registros: rows.length,
      }
    },
  }
}
