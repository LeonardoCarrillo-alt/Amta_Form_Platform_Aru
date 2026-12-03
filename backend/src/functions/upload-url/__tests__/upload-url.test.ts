import { beforeAll, describe, expect, it } from '@jest/globals';
import { solicitarUrlSubida } from '../service';
import { createUploadUrlHandler } from '../handler';
import { fakeClient } from '../../__tests__/fakes';
import { AUDIO_MAX_BYTES } from '../../../lib/s3';
import type { SolicitudUrlInput } from '../service';
import type { LoteItem, UsuarioItem } from '../../../lib/types';

beforeAll(() => {
  process.env.TABLE_LOTES = 'Lotes';
  process.env.TABLE_USUARIOS = 'Usuarios';
  process.env.AUDIO_PRESIGNED_TTL_SECONDS = '900';
});

const RESP_ID = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';
const LOTE_ID = '1f2e3d4c-5b6a-4978-8abc-def012345678';
const PALABRA_ID = '2a3b4c5d-6e7f-4a8b-9c0d-1e2f3a4b5c6d';

function usuarioItem(overrides: Partial<UsuarioItem> = {}): UsuarioItem {
  return {
    user_id: 'u-1',
    cognito_sub: 'sub-1',
    grupo: 'Collaborators',
    consentimiento_version: '1.0',
    estado_verificacion: 'nuevo',
    estado_cuenta: 'activo',
    active_batch_id: LOTE_ID,
    primeras_revisiones_completadas: 0,
    primeras_aprobadas: 0,
    orden_verificacion_ciclo: 1,
    total_aportes: 0,
    total_aprobados: 0,
    muestreo_contador: 0,
    ...overrides,
  };
}

function loteItem(overrides: Partial<LoteItem> = {}): LoteItem {
  return {
    lote_id: LOTE_ID,
    user_id: 'u-1',
    palabra_ids: [PALABRA_ID],
    requested_size: 10,
    palabras_adquiridas: 1,
    indice_actual: 0,
    estado: 'activo',
    ultima_actividad: '2026-12-01T09:00:00.000Z',
    creado_en: '2026-12-01T09:00:00.000Z',
    ...overrides,
  };
}

function cuerpo(overrides: Partial<SolicitudUrlInput> = {}): SolicitudUrlInput {
  return {
    respuesta_id: RESP_ID,
    lote_id: LOTE_ID,
    palabra_id: PALABRA_ID,
    content_type: 'audio/webm',
    variante_index: null,
    ...overrides,
  };
}

function postFake() {
  let capturado: Record<string, unknown> | undefined;
  const createPost = async (args: Record<string, unknown>) => {
    capturado = args;
    return {
      url: 'https://s3.example/upload',
      fields: {
        key: args.key as string,
        'Content-Type': args.contentType as string,
      },
    };
  };
  return {
    createPost: createPost as never,
    get args() {
      return capturado;
    },
  };
}

function getLote(lote: LoteItem) {
  return () => ({ Item: lote });
}

describe('T2.3 solicitarUrlSubida', () => {
  it('genera la clave del speaker autenticado con TTL 900 y límite de 10 MB', async () => {
    const fake = fakeClient({ get: getLote(loteItem()) });
    const post = postFake();

    const resultado = await solicitarUrlSubida(usuarioItem(), cuerpo(), {
      client: fake.client,
      bucket: 'aru-audio-test',
      createPost: post.createPost,
    });

    expect(resultado).toEqual({
      url: 'https://s3.example/upload',
      fields: {
        key: `audios/u-1/${RESP_ID}.webm`,
        'Content-Type': 'audio/webm',
      },
      audio_key: `audios/u-1/${RESP_ID}.webm`,
    });
    expect(post.args).toMatchObject({
      bucket: 'aru-audio-test',
      key: `audios/u-1/${RESP_ID}.webm`,
      contentType: 'audio/webm',
      expiresInSeconds: 900,
      maxBytes: AUDIO_MAX_BYTES,
    });
  });

  it('usa el sufijo _v{n} y la extensión mp4 en una variante', async () => {
    const fake = fakeClient({ get: getLote(loteItem()) });
    const post = postFake();

    const resultado = await solicitarUrlSubida(
      usuarioItem(),
      cuerpo({ content_type: 'audio/mp4', variante_index: 2 }),
      { client: fake.client, bucket: 'aru-audio-test', createPost: post.createPost },
    );

    expect(resultado.audio_key).toBe(`audios/u-1/${RESP_ID}_v2.mp4`);
    expect(post.args).toMatchObject({ key: `audios/u-1/${RESP_ID}_v2.mp4` });
  });

  it('ignora un speaker_uuid enviado en el body', async () => {
    const fake = fakeClient({ get: getLote(loteItem()) });
    const post = postFake();
    const bodyConSpeaker = { ...cuerpo(), speaker_uuid: 'otro-usuario' } as SolicitudUrlInput;

    const resultado = await solicitarUrlSubida(usuarioItem(), bodyConSpeaker, {
      client: fake.client,
      bucket: 'aru-audio-test',
      createPost: post.createPost,
    });

    expect(resultado.audio_key).toBe(`audios/u-1/${RESP_ID}.webm`);
    expect(resultado.audio_key).not.toContain('otro-usuario');
  });

  it('rechaza el lote de otro usuario con 404', async () => {
    const fake = fakeClient({ get: getLote(loteItem({ user_id: 'otro-usuario' })) });

    await expect(
      solicitarUrlSubida(usuarioItem(), cuerpo(), {
        client: fake.client,
        bucket: 'aru-audio-test',
        createPost: postFake().createPost,
      }),
    ).rejects.toMatchObject({ statusCode: 404, code: 'lote_no_encontrado' });
  });

  it('rechaza un lote que no está activo con 409', async () => {
    const fake = fakeClient({ get: getLote(loteItem({ estado: 'vencido' })) });

    await expect(
      solicitarUrlSubida(usuarioItem(), cuerpo(), {
        client: fake.client,
        bucket: 'aru-audio-test',
        createPost: postFake().createPost,
      }),
    ).rejects.toMatchObject({ statusCode: 409, code: 'lote_no_activo' });
  });

  it('rechaza una palabra que no es la tarjeta actual con 409', async () => {
    const fake = fakeClient({ get: getLote(loteItem({ palabra_ids: ['otra-palabra'] })) });

    await expect(
      solicitarUrlSubida(usuarioItem(), cuerpo(), {
        client: fake.client,
        bucket: 'aru-audio-test',
        createPost: postFake().createPost,
      }),
    ).rejects.toMatchObject({ statusCode: 409, code: 'tarjeta_fuera_de_orden' });
  });

  it('rechaza a un colaborador suspendido', async () => {
    const fake = fakeClient({ get: getLote(loteItem()) });

    await expect(
      solicitarUrlSubida(
        usuarioItem({ estado_cuenta: 'suspendido' }),
        cuerpo(),
        { client: fake.client, bucket: 'aru-audio-test', createPost: postFake().createPost },
      ),
    ).rejects.toMatchObject({ statusCode: 403, code: 'cuenta_suspendida' });
  });
});

describe('T2.3 handler', () => {
  function evento(opciones: {
    body?: unknown;
    groups?: string;
    path?: string;
    method?: string;
  }): unknown {
    return {
      requestContext: {
        http: { method: opciones.method ?? 'POST' },
        authorizer: {
          jwt: {
            claims: {
              sub: 'sub-1',
              'cognito:groups': opciones.groups ?? '[Collaborators]',
            },
          },
        },
      },
      rawPath: opciones.path ?? '/audio-upload-url',
      headers: {},
      body: opciones.body === undefined ? undefined : JSON.stringify(opciones.body),
    };
  }

  function deps() {
    const fake = fakeClient({
      query: () => ({ Items: [usuarioItem()] }),
      get: getLote(loteItem()),
    });
    const post = postFake();
    return { fake, post };
  }

  it('responde 200 con { url, fields, audio_key }', async () => {
    const { fake, post } = deps();
    const handler = createUploadUrlHandler({
      client: fake.client,
      bucket: 'aru-audio-test',
      createPost: post.createPost,
    });

    const response = await handler(evento({ body: cuerpo() }));

    expect(response.statusCode).toBe(200);
    expect(JSON.parse(response.body)).toEqual({
      url: 'https://s3.example/upload',
      fields: {
        key: `audios/u-1/${RESP_ID}.webm`,
        'Content-Type': 'audio/webm',
      },
      audio_key: `audios/u-1/${RESP_ID}.webm`,
    });
  });

  it('rechaza un content_type inválido con 400', async () => {
    const { fake, post } = deps();
    const handler = createUploadUrlHandler({
      client: fake.client,
      bucket: 'aru-audio-test',
      createPost: post.createPost,
    });

    const response = await handler(evento({ body: cuerpo({ content_type: 'audio/mpeg' as never }) }));

    expect(response.statusCode).toBe(400);
    expect(JSON.parse(response.body).code).toBe('validacion');
  });

  it('rechaza a un usuario que no es Collaborator', async () => {
    const { fake, post } = deps();
    const handler = createUploadUrlHandler({
      client: fake.client,
      bucket: 'aru-audio-test',
      createPost: post.createPost,
    });

    const response = await handler(evento({ body: cuerpo(), groups: '[Admins]' }));

    expect(response.statusCode).toBe(403);
    expect(JSON.parse(response.body).code).toBe('prohibido');
  });
});
