import { beforeAll, describe, expect, it, jest } from '@jest/globals';
import { fakeClient } from '../../__tests__/fakes';
import type {
  LexicoItem,
  RespuestaItem,
  RevisionItem,
  UsuarioItem,
} from '../../../lib/types';
import {
  crearRevision,
  listarRevisiones,
  obtenerSiguienteMuestra,
  reservarMuestra,
} from '../service';
import { createReviewsHandler } from '../handler';

beforeAll(() => {
  process.env.TABLE_RESPUESTAS = 'Respuestas';
  process.env.TABLE_REVISIONES = 'Revisiones';
  process.env.TABLE_LEXICO = 'Lexico';
  process.env.TABLE_USUARIOS = 'Usuarios';
});

const REVISOR_1 = 'reviewer-1';
const REVISOR_2 = 'reviewer-2';
const AHORA = new Date('2026-12-01T10:00:00.000Z');
const FUTURO = '2026-12-01T10:10:00.000Z';

function condicional(): Error {
  return Object.assign(new Error('condición'), {
    name: 'ConditionalCheckFailedException',
  });
}

function respuesta(id: string, overrides: Partial<RespuestaItem> = {}): RespuestaItem {
  return {
    respuesta_id: id,
    palabra_id: `palabra-${id}`,
    speaker_uuid: 'speaker-1',
    lote_id: 'lote-1',
    texto_es: 'agua',
    traduccion_aymara: 'uma',
    audio_key: `audios/speaker-1/${id}.webm`,
    duracion_audio_seg: 3,
    variantes: [],
    saltada: false,
    estado_revision: 'pendiente',
    categoria: 'naturaleza',
    tipo: 'palabra',
    orden_colaborador: 21,
    ciclo_verificacion: 1,
    timestamp: '2026-12-01T09:00:00.000Z',
    ...overrides,
  };
}

function usuario(overrides: Partial<UsuarioItem> = {}): UsuarioItem {
  return {
    user_id: 'speaker-1',
    cognito_sub: 'cognito-speaker-1',
    grupo: 'Collaborators',
    estado_verificacion: 'nuevo',
    estado_cuenta: 'activo',
    active_batch_id: null,
    primeras_revisiones_completadas: 0,
    primeras_aprobadas: 0,
    orden_verificacion_ciclo: 1,
    total_aportes: 20,
    total_aprobados: 0,
    muestreo_contador: 0,
    ...overrides,
  };
}

function lexico(palabraId: string, overrides: Partial<LexicoItem> = {}): LexicoItem {
  return {
    palabra_id: palabraId,
    texto_es: 'agua',
    tipo: 'palabra',
    categoria: 'naturaleza',
    estado: 'pendiente',
    aprobadas_texto: 0,
    aprobadas_audio: 0,
    reservas_activas: 0,
    creado_en: '2026-12-01T09:00:00.000Z',
    ...overrides,
  };
}

interface Mundo {
  respuestas: Map<string, RespuestaItem>;
  usuarios: Map<string, UsuarioItem>;
  lexico: Map<string, LexicoItem>;
  revisiones: RevisionItem[];
}

function crearMundo(respuestas: RespuestaItem[] = [], user = usuario()): Mundo {
  const mundo: Mundo = {
    respuestas: new Map(respuestas.map((r) => [r.respuesta_id, { ...r }])),
    usuarios: new Map([[user.user_id, { ...user }]]),
    lexico: new Map(),
    revisiones: [],
  };
  for (const r of respuestas) {
    if (!mundo.lexico.has(r.palabra_id)) mundo.lexico.set(r.palabra_id, lexico(r.palabra_id));
  }
  return mundo;
}

function aplicarUpdate(mundo: Mundo, input: any): Record<string, unknown> {
  const tabla = input.TableName as string;
  const values = (input.ExpressionAttributeValues ?? {}) as Record<string, any>;
  const key = input.Key as Record<string, string>;

  if (tabla === 'Respuestas') {
    const item = mundo.respuestas.get(key.respuesta_id);
    if (!item) throw new Error('Respuesta inexistente');
    const expr = String(input.UpdateExpression);

    if (expr.includes('en_revision_hasta = :hasta')) {
      const condition = String(input.ConditionExpression ?? '');
      const soloPendiente = condition.includes('estado_revision = :pendiente');
      if (soloPendiente && item.estado_revision !== 'pendiente') throw condicional();
      if (
        item.en_revision_hasta &&
        new Date(item.en_revision_hasta).getTime() >= new Date(values[':ahora']).getTime() &&
        item.en_revision_por !== values[':revisor']
      ) {
        throw condicional();
      }
      item.en_revision_hasta = values[':hasta'];
      item.en_revision_por = values[':revisor'];
      return {};
    }

    if (expr.includes('estado_revision = :estado')) {
      item.estado_revision = values[':estado'];
      delete item.en_revision_hasta;
      delete item.en_revision_por;
      return {};
    }

    if (expr.includes('contada_en_verificacion')) {
      if (item.contada_en_verificacion === true) throw condicional();
      item.contada_en_verificacion = true;
      return {};
    }

    throw new Error(`Update de Respuestas no soportado: ${expr}`);
  }

  if (tabla === 'Lexico') {
    const item = mundo.lexico.get(key.palabra_id);
    if (!item) throw new Error('Lexico inexistente');
    const decrementar = String(input.UpdateExpression).includes('- :uno');
    if (
      decrementar &&
      (item.aprobadas_texto < 1 || item.aprobadas_audio < 1)
    ) {
      throw condicional();
    }
    const delta = decrementar ? -1 : 1;
    item.aprobadas_texto += delta;
    item.aprobadas_audio += delta;
    return {};
  }

  if (tabla === 'Usuarios') {
    const item = mundo.usuarios.get(key.user_id);
    if (!item) throw new Error('Usuario inexistente');
    const expr = String(input.UpdateExpression);

    if (expr.includes('total_aprobados')) {
      if (expr.includes('total_aprobados - :uno')) {
        if (item.total_aprobados < 1) throw condicional();
        item.total_aprobados -= 1;
      } else {
        item.total_aprobados += 1;
      }
    }

    if (expr.includes('primeras_revisiones_completadas')) {
      item.primeras_revisiones_completadas += 1;
      if (expr.includes('primeras_aprobadas')) item.primeras_aprobadas += 1;
    }

    if (expr.includes('estado_verificacion = :estado')) {
      item.estado_verificacion = values[':estado'];
    }

    return {};
  }

  throw new Error(`Tabla de update no soportada: ${tabla}`);
}

function aplicarFiltrosRevisiones(items: RevisionItem[], input: any): RevisionItem[] {
  const expr = String(input.FilterExpression ?? '');
  const values = (input.ExpressionAttributeValues ?? {}) as Record<string, any>;
  let resultado = [...items];
  if (expr.includes('contains(#texto_es')) {
    resultado = resultado.filter((r) => (r.texto_es ?? '').includes(values[':frase']));
  }
  if (expr.includes('#decision = :decision')) {
    resultado = resultado.filter((r) => r.decision === values[':decision']);
  }
  if (expr.includes('#categoria = :categoria')) {
    resultado = resultado.filter((r) => r.categoria === values[':categoria']);
  }
  if (expr.includes('#motivo = :motivo')) {
    resultado = resultado.filter((r) => r.motivo === values[':motivo']);
  }
  if (expr.includes('#speaker_uuid = :speaker_uuid')) {
    resultado = resultado.filter((r) => r.speaker_uuid === values[':speaker_uuid']);
  }
  return resultado;
}

function cliente(mundo: Mundo) {
  return fakeClient({
    get: (input: any) => {
      if (input.TableName === 'Respuestas') {
        const item = mundo.respuestas.get(input.Key.respuesta_id);
        return item ? { Item: item } : {};
      }
      if (input.TableName === 'Usuarios') {
        const item = mundo.usuarios.get(input.Key.user_id);
        return item ? { Item: item } : {};
      }
      if (input.TableName === 'Lexico') {
        const item = mundo.lexico.get(input.Key.palabra_id);
        return item ? { Item: item } : {};
      }
      return {};
    },
    put: (input: any) => {
      if (input.TableName === 'Revisiones') {
        mundo.revisiones.push(input.Item as RevisionItem);
      }
      return {};
    },
    query: (input: any) => {
      if (input.TableName === 'Respuestas') {
        const estado = input.ExpressionAttributeValues?.[':estado'];
        const items = [...mundo.respuestas.values()].filter((r) => r.estado_revision === estado);
        return { Items: items.slice(0, input.Limit ?? 25) };
      }
      if (input.TableName === 'Revisiones') {
        let items = [...mundo.revisiones];
        if (input.IndexName === 'revisor_id-fecha-index') {
          items = items.filter((r) => r.revisor_id === input.ExpressionAttributeValues?.[':key']);
        }
        if (input.IndexName === 'respuesta_id-fecha-index') {
          items = items.filter((r) => r.respuesta_id === input.ExpressionAttributeValues?.[':key']);
        }
        return { Items: aplicarFiltrosRevisiones(items, input) };
      }
      return { Items: [] };
    },
    scan: (input: any) => ({
      Items: aplicarFiltrosRevisiones(mundo.revisiones, input),
    }),
    update: (input: any) => aplicarUpdate(mundo, input),
  });
}

function deps(mundo: Mundo) {
  const fake = cliente(mundo);
  return {
    fake,
    deps: {
      client: fake.client,
      now: () => AHORA,
      presignAudio: async () => 'https://s3.example/audio',
    },
  };
}

function reservada(id: string, overrides: Partial<RespuestaItem> = {}): RespuestaItem {
  return respuesta(id, {
    en_revision_por: REVISOR_1,
    en_revision_hasta: FUTURO,
    ...overrides,
  });
}

describe('T4.1 GET /review/next', () => {
  it('dos revisores en paralelo reciben muestras diferentes', async () => {
    const mundo = crearMundo([respuesta('r-1'), respuesta('r-2')]);
    const fake = cliente(mundo);
    const deps = {
      client: fake.client,
      now: () => AHORA,
      presignAudio: async () => 'https://s3.example/audio',
    };

    const [uno, dos] = await Promise.all([
      obtenerSiguienteMuestra(REVISOR_1, deps),
      obtenerSiguienteMuestra(REVISOR_2, deps),
    ]);

    expect(uno?.respuesta_id).toBeTruthy();
    expect(dos?.respuesta_id).toBeTruthy();
    expect(uno?.respuesta_id).not.toBe(dos?.respuesta_id);
    expect(uno?.audio_url).toBe('https://s3.example/audio');
    expect(dos?.audio_url).toBe('https://s3.example/audio');
  });

  it('devuelve null si no hay muestras pendientes', async () => {
    const mundo = crearMundo([]);
    const { deps: d } = deps(mundo);
    await expect(obtenerSiguienteMuestra(REVISOR_1, d)).resolves.toBeNull();
  });
});

describe('T4.1 POST /reviews', () => {
  it('rechaza sin motivo ni comentario con 400 y no guarda la revisión', async () => {
    const mundo = crearMundo([reservada('r-1')]);
    const { fake, deps: d } = deps(mundo);

    await expect(
      crearRevision(REVISOR_1, { respuesta_id: 'r-1', decision: 'rechazada' }, d),
    ).rejects.toMatchObject({ statusCode: 400, code: 'validacion' });
    expect(mundo.revisiones).toHaveLength(0);
    expect(fake.send).toHaveBeenCalled();
  });

  it('pendiente → aprobada incrementa contadores y desnormaliza texto_es', async () => {
    const mundo = crearMundo([reservada('r-1')]);
    const { deps: d } = deps(mundo);

    const { revision_id } = await crearRevision(
      REVISOR_1,
      { respuesta_id: 'r-1', decision: 'aprobada' },
      d,
    );

    expect(revision_id).toBeTruthy();
    expect(mundo.revisiones[0]).toMatchObject({
      respuesta_id: 'r-1',
      revisor_id: REVISOR_1,
      decision: 'aprobada',
      estado_anterior: 'pendiente',
      texto_es: 'agua',
      categoria: 'naturaleza',
      speaker_uuid: 'speaker-1',
    });
    expect(mundo.lexico.get('palabra-r-1')?.aprobadas_texto).toBe(1);
    expect(mundo.lexico.get('palabra-r-1')?.aprobadas_audio).toBe(1);
    expect(mundo.usuarios.get('speaker-1')?.total_aprobados).toBe(1);
  });

  it('aprobada → rechazada decrementa los contadores', async () => {
    const mundo = crearMundo([
      reservada('r-1', { estado_revision: 'aprobada' }),
    ]);
    mundo.lexico.get('palabra-r-1')!.aprobadas_texto = 1;
    mundo.lexico.get('palabra-r-1')!.aprobadas_audio = 1;
    mundo.usuarios.get('speaker-1')!.total_aprobados = 1;
    const { deps: d } = deps(mundo);

    await crearRevision(
      REVISOR_1,
      {
        respuesta_id: 'r-1',
        decision: 'rechazada',
        motivo: 'error en el texto',
        comentario: 'Falta el sufijo.',
      },
      d,
    );

    expect(mundo.lexico.get('palabra-r-1')?.aprobadas_texto).toBe(0);
    expect(mundo.lexico.get('palabra-r-1')?.aprobadas_audio).toBe(0);
    expect(mundo.usuarios.get('speaker-1')?.total_aprobados).toBe(0);
  });

  it('rechazada → aprobada incrementa los contadores', async () => {
    const mundo = crearMundo([
      reservada('r-1', { estado_revision: 'rechazada' }),
    ]);
    const { deps: d } = deps(mundo);

    await crearRevision(REVISOR_1, { respuesta_id: 'r-1', decision: 'aprobada' }, d);

    expect(mundo.lexico.get('palabra-r-1')?.aprobadas_texto).toBe(1);
    expect(mundo.lexico.get('palabra-r-1')?.aprobadas_audio).toBe(1);
    expect(mundo.usuarios.get('speaker-1')?.total_aprobados).toBe(1);
  });

  it('aprobada → aprobada no vuelve a incrementar los contadores', async () => {
    const mundo = crearMundo([
      reservada('r-1', { estado_revision: 'aprobada' }),
    ]);
    mundo.lexico.get('palabra-r-1')!.aprobadas_texto = 1;
    mundo.lexico.get('palabra-r-1')!.aprobadas_audio = 1;
    mundo.usuarios.get('speaker-1')!.total_aprobados = 1;
    const { deps: d } = deps(mundo);

    await crearRevision(REVISOR_1, { respuesta_id: 'r-1', decision: 'aprobada' }, d);

    expect(mundo.lexico.get('palabra-r-1')?.aprobadas_texto).toBe(1);
    expect(mundo.usuarios.get('speaker-1')?.total_aprobados).toBe(1);
  });

  it('solo el revisor con reserva válida puede decidir', async () => {
    const mundo = crearMundo([reservada('r-1', { en_revision_por: REVISOR_2 })]);
    const { deps: d } = deps(mundo);

    await expect(
      crearRevision(REVISOR_1, { respuesta_id: 'r-1', decision: 'aprobada' }, d),
    ).rejects.toMatchObject({ statusCode: 409, code: 'reserva_invalida' });
  });

  it('el mismo revisor puede renovar su reserva activa', async () => {
    const mundo = crearMundo([reservada('r-1')]);
    const { deps: d } = deps(mundo);

    const muestra = await reservarMuestra('r-1', REVISOR_1, d);

    expect(muestra.respuesta_id).toBe('r-1');
    expect(mundo.respuestas.get('r-1')?.en_revision_por).toBe(REVISOR_1);
  });

  it('re-revisión de una muestra aprobada funciona vía reserve', async () => {
    const mundo = crearMundo([
      respuesta('r-1', { estado_revision: 'aprobada', en_revision_por: undefined, en_revision_hasta: undefined }),
    ]);
    mundo.lexico.get('palabra-r-1')!.aprobadas_texto = 1;
    mundo.lexico.get('palabra-r-1')!.aprobadas_audio = 1;
    mundo.usuarios.get('speaker-1')!.total_aprobados = 1;
    const { deps: d } = deps(mundo);

    const muestra = await reservarMuestra('r-1', REVISOR_1, d);
    expect(muestra.respuesta_id).toBe('r-1');

    await crearRevision(
      REVISOR_1,
      {
        respuesta_id: 'r-1',
        decision: 'rechazada',
        motivo: 'no corresponde a la frase',
        comentario: 'La traducción no coincide.',
      },
      d,
    );

    expect(mundo.respuestas.get('r-1')?.estado_revision).toBe('rechazada');
    expect(mundo.lexico.get('palabra-r-1')?.aprobadas_texto).toBe(0);
  });
});

describe('T4.1 verificación inicial', () => {
  it('no cuenta dos veces la misma muestra en la verificación', async () => {
    const mundo = crearMundo([
      reservada('r-1', { orden_colaborador: 1, ciclo_verificacion: 1 }),
    ]);
    const { deps: d } = deps(mundo);

    await crearRevision(REVISOR_1, { respuesta_id: 'r-1', decision: 'aprobada' }, d);
    expect(mundo.usuarios.get('speaker-1')).toMatchObject({
      primeras_revisiones_completadas: 1,
      primeras_aprobadas: 1,
    });
    expect(mundo.respuestas.get('r-1')?.contada_en_verificacion).toBe(true);

    await reservarMuestra('r-1', REVISOR_1, d);
    await crearRevision(REVISOR_1, { respuesta_id: 'r-1', decision: 'aprobada' }, d);

    expect(mundo.usuarios.get('speaker-1')).toMatchObject({
      primeras_revisiones_completadas: 1,
      primeras_aprobadas: 1,
    });
  });

  it('tras 20 revisiones del ciclo con 18 aprobadas pasa a verificado', async () => {
    const respuestas = Array.from({ length: 20 }, (_, i) =>
      reservada(`r-${i + 1}`, {
        orden_colaborador: i + 1,
        ciclo_verificacion: 1,
        palabra_id: `palabra-${i + 1}`,
      }),
    );
    const mundo = crearMundo(respuestas);
    const { deps: d } = deps(mundo);

    for (let i = 0; i < 20; i++) {
      const aprobada = i < 18;
      await crearRevision(
        REVISOR_1,
        {
          respuesta_id: `r-${i + 1}`,
          decision: aprobada ? 'aprobada' : 'rechazada',
          ...(aprobada
            ? {}
            : { motivo: 'error en el texto' as const, comentario: 'Corrección pendiente.' }),
        },
        d,
      );
    }

    expect(mundo.usuarios.get('speaker-1')).toMatchObject({
      primeras_revisiones_completadas: 20,
      primeras_aprobadas: 18,
      estado_verificacion: 'verificado',
    });
    expect(mundo.revisiones).toHaveLength(20);
  });

  it('no cuenta respuestas de un ciclo anterior', async () => {
    const mundo = crearMundo([
      reservada('r-1', {
        orden_colaborador: 1,
        ciclo_verificacion: 0,
      }),
    ]);
    const { deps: d } = deps(mundo);

    await crearRevision(REVISOR_1, { respuesta_id: 'r-1', decision: 'aprobada' }, d);

    expect(mundo.usuarios.get('speaker-1')?.primeras_revisiones_completadas).toBe(0);
    expect(mundo.respuestas.get('r-1')?.contada_en_verificacion).toBeUndefined();
  });
});

describe('T4.1 handler HTTP', () => {
  function evento(method: string, path: string, body?: unknown): unknown {
    return {
      requestContext: {
        http: { method, path },
        authorizer: {
          jwt: {
            claims: { sub: REVISOR_1, 'cognito:groups': '[Reviewers]' },
          },
        },
      },
      rawPath: path,
      headers: {},
      body: body === undefined ? undefined : JSON.stringify(body),
    };
  }

  it('GET /review/next responde 204 sin muestras', async () => {
    const mundo = crearMundo([]);
    const { deps: d } = deps(mundo);
    const handler = createReviewsHandler(d);

    const respuesta = await handler(evento('GET', '/review/next'));

    expect(respuesta.statusCode).toBe(204);
    expect(respuesta.body).toBe('');
  });

  it('GET /reviews/{id}/sample devuelve la muestra con audio sin reservarla', async () => {
    const mundo = crearMundo([
      respuesta('r-1', {
        estado_revision: 'aprobada',
        en_revision_por: REVISOR_2,
        en_revision_hasta: FUTURO,
        variantes: [{ texto: 'variante', region: 'La Paz', audio_key: 'audios/v.webm' }],
      }),
    ]);
    const antes = { ...mundo.respuestas.get('r-1') };
    const { fake, deps: d } = deps(mundo);
    const handler = createReviewsHandler(d);

    const res = await handler(evento('GET', '/reviews/r-1/sample'));

    expect(res.statusCode).toBe(200);
    const cuerpo = JSON.parse(res.body);
    expect(cuerpo).toMatchObject({
      respuesta_id: 'r-1',
      estado_revision: 'aprobada',
      audio_url: 'https://s3.example/audio',
    });
    expect(cuerpo.variantes[0].audio_url).toBe('https://s3.example/audio');
    expect(cuerpo).not.toHaveProperty('en_revision_por');
    expect(cuerpo).not.toHaveProperty('en_revision_hasta');
    // Solo lectura: ni reserva ni escrituras.
    expect(mundo.respuestas.get('r-1')).toEqual(antes);
    const escrituras = (fake.send.mock.calls as unknown[][])
      .map(([cmd]) => cmd?.constructor?.name)
      .filter((n) => n !== 'GetCommand');
    expect(escrituras).toEqual([]);
  });

  it('GET /reviews/{id}/sample responde 404 si no existe', async () => {
    const { deps: d } = deps(crearMundo([]));
    const res = await createReviewsHandler(d)(evento('GET', '/reviews/no-existe/sample'));
    expect(res.statusCode).toBe(404);
  });

  it('GET /reviews/{id}/sample exige Reviewers o Admins', async () => {
    const { deps: d } = deps(crearMundo([respuesta('r-1')]));
    const ev = evento('GET', '/reviews/r-1/sample') as {
      requestContext: { authorizer: { jwt: { claims: Record<string, string> } } };
    };
    ev.requestContext.authorizer.jwt.claims['cognito:groups'] = '[Collaborators]';
    const res = await createReviewsHandler(d)(ev);
    expect(res.statusCode).toBe(403);
  });

  it('POST /reviews rechazado sin motivo/comment responde 400', async () => {
    const mundo = crearMundo([reservada('r-1')]);
    const { deps: d } = deps(mundo);
    const handler = createReviewsHandler(d);

    const respuesta = await handler(
      evento('POST', '/reviews', { respuesta_id: 'r-1', decision: 'rechazada' }),
    );

    expect(respuesta.statusCode).toBe(400);
    expect(JSON.parse(respuesta.body)).toMatchObject({ code: 'validacion' });
  });
});

describe('T4.1 GET /reviews', () => {
  it('busca por texto_es desnormalizado y avisa mediante FilterExpression', async () => {
    const mundo = crearMundo();
    mundo.revisiones.push(
      {
        revision_id: 'rev-1',
        respuesta_id: 'r-1',
        revisor_id: REVISOR_1,
        decision: 'aprobada',
        tipo_revision: 'manual',
        fecha: '2026-12-01T10:00:00.000Z',
        texto_es: '¿Dónde está el agua?',
      },
      {
        revision_id: 'rev-2',
        respuesta_id: 'r-2',
        revisor_id: REVISOR_1,
        decision: 'rechazada',
        tipo_revision: 'manual',
        motivo: 'error en el texto',
        fecha: '2026-12-01T11:00:00.000Z',
        texto_es: 'El fuego está encendido.',
      },
    );
    const { fake, deps: d } = deps(mundo);

    const resultado = await listarRevisiones({ busqueda_frase: 'agua' }, d);

    expect(resultado.items.map((r) => r.revision_id)).toEqual(['rev-1']);
    const scan = (fake.send.mock.calls as unknown[][])
      .map(([cmd]) => cmd)
      .find((cmd) => cmd?.constructor?.name === 'ScanCommand') as { input?: { FilterExpression?: string } };
    expect(scan?.input?.FilterExpression).toContain('contains(#texto_es, :frase)');
  });

  it('filtra por revisor usando el GSI revisor_id-fecha-index', async () => {
    const mundo = crearMundo();
    mundo.revisiones.push(
      {
        revision_id: 'rev-1',
        respuesta_id: 'r-1',
        revisor_id: REVISOR_1,
        decision: 'aprobada',
        tipo_revision: 'manual',
        fecha: '2026-12-01T10:00:00.000Z',
        texto_es: 'agua',
      },
      {
        revision_id: 'rev-2',
        respuesta_id: 'r-2',
        revisor_id: REVISOR_2,
        decision: 'aprobada',
        tipo_revision: 'manual',
        fecha: '2026-12-01T11:00:00.000Z',
        texto_es: 'fuego',
      },
    );
    const { fake, deps: d } = deps(mundo);

    const resultado = await listarRevisiones({ revisor_id: REVISOR_1 }, d);

    expect(resultado.items.map((r) => r.revision_id)).toEqual(['rev-1']);
    const query = (fake.send.mock.calls as unknown[][])
      .map(([cmd]) => cmd)
      .find((cmd) => cmd?.constructor?.name === 'QueryCommand') as {
      input?: { IndexName?: string };
    };
    expect(query?.input?.IndexName).toBe('revisor_id-fecha-index');
  });

  it('filtra por colaborador con speaker_uuid desnormalizado', async () => {
    const mundo = crearMundo();
    const revision = (id: string, speaker: string) => ({
      revision_id: id,
      respuesta_id: `resp-${id}`,
      revisor_id: REVISOR_1,
      decision: 'aprobada' as const,
      tipo_revision: 'manual' as const,
      fecha: '2026-12-01T10:00:00.000Z',
      texto_es: 'agua',
      speaker_uuid: speaker,
    });
    mundo.revisiones.push(revision('rev-1', 'speaker-a'), revision('rev-2', 'speaker-b'));
    const { fake, deps: d } = deps(mundo);

    const resultado = await listarRevisiones({ colaborador_id: 'speaker-a' }, d);

    expect(resultado.items.map((r) => r.revision_id)).toEqual(['rev-1']);
    const scan = (fake.send.mock.calls as unknown[][])
      .map(([cmd]) => cmd)
      .find((cmd) => cmd?.constructor?.name === 'ScanCommand') as {
      input?: { FilterExpression?: string; ExpressionAttributeValues?: Record<string, unknown> };
    };
    expect(scan?.input?.FilterExpression).toContain('#speaker_uuid = :speaker_uuid');
    expect(scan?.input?.ExpressionAttributeValues?.[':speaker_uuid']).toBe('speaker-a');
  });

  it('combina el filtro de colaborador con el de revisor usando el GSI', async () => {
    const mundo = crearMundo();
    mundo.revisiones.push(
      {
        revision_id: 'rev-1',
        respuesta_id: 'resp-1',
        revisor_id: REVISOR_1,
        decision: 'aprobada',
        tipo_revision: 'manual',
        fecha: '2026-12-01T10:00:00.000Z',
        texto_es: 'agua',
        speaker_uuid: 'speaker-a',
      },
      {
        revision_id: 'rev-2',
        respuesta_id: 'resp-2',
        revisor_id: REVISOR_1,
        decision: 'aprobada',
        tipo_revision: 'manual',
        fecha: '2026-12-01T11:00:00.000Z',
        texto_es: 'fuego',
        speaker_uuid: 'speaker-b',
      },
    );
    const { fake, deps: d } = deps(mundo);

    const resultado = await listarRevisiones(
      { revisor_id: REVISOR_1, colaborador_id: 'speaker-b' },
      d,
    );

    expect(resultado.items.map((r) => r.revision_id)).toEqual(['rev-2']);
    const query = (fake.send.mock.calls as unknown[][])
      .map(([cmd]) => cmd)
      .find((cmd) => cmd?.constructor?.name === 'QueryCommand') as {
      input?: { IndexName?: string; FilterExpression?: string };
    };
    expect(query?.input?.IndexName).toBe('revisor_id-fecha-index');
    expect(query?.input?.FilterExpression).toContain('#speaker_uuid = :speaker_uuid');
  });
});
