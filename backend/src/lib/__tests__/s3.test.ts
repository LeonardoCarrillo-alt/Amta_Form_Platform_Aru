import { describe, expect, it } from '@jest/globals';
import {
  AUDIO_MAX_BYTES,
  DEFAULT_AUDIO_TTL_SECONDS,
  audioExtension,
  audioPresignedTtlSeconds,
  buildAudioKey,
  isAudioContentType,
  isAudioKeyOwnedBy,
} from '../s3';

const SPEAKER = 'speaker-uuid';
const RESP_ID = '3f1b2c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d';

describe('isAudioContentType', () => {
  it('acepta webm y mp4', () => {
    expect(isAudioContentType('audio/webm')).toBe(true);
    expect(isAudioContentType('audio/mp4')).toBe(true);
  });

  it('rechaza otros tipos', () => {
    expect(isAudioContentType('audio/mpeg')).toBe(false);
    expect(isAudioContentType('video/mp4')).toBe(false);
    expect(isAudioContentType(undefined)).toBe(false);
  });
});

describe('audioExtension', () => {
  it('mapea cada content-type a su extensión', () => {
    expect(audioExtension('audio/webm')).toBe('webm');
    expect(audioExtension('audio/mp4')).toBe('mp4');
  });
});

describe('buildAudioKey', () => {
  it('construye la clave principal con el Speaker_UUID y respuesta_id', () => {
    expect(buildAudioKey({ speakerUuid: SPEAKER, respuestaId: RESP_ID, contentType: 'audio/webm' })).toBe(
      `audios/${SPEAKER}/${RESP_ID}.webm`,
    );
  });

  it('construye la clave de una variante con sufijo _v{n}', () => {
    expect(
      buildAudioKey({
        speakerUuid: SPEAKER,
        respuestaId: RESP_ID,
        contentType: 'audio/mp4',
        varianteIndex: 2,
      }),
    ).toBe(`audios/${SPEAKER}/${RESP_ID}_v2.mp4`);
  });
});

describe('isAudioKeyOwnedBy', () => {
  it('acepta claves del propio hablante', () => {
    expect(isAudioKeyOwnedBy(`audios/${SPEAKER}/${RESP_ID}.webm`, SPEAKER)).toBe(true);
  });

  it('rechaza claves de otro prefijo', () => {
    expect(isAudioKeyOwnedBy(`audios/otro/${RESP_ID}.webm`, SPEAKER)).toBe(false);
    expect(isAudioKeyOwnedBy(`${SPEAKER}/${RESP_ID}.webm`, SPEAKER)).toBe(false);
  });
});

describe('audioPresignedTtlSeconds', () => {
  it('usa el valor del entorno si es válido', () => {
    expect(audioPresignedTtlSeconds({ AUDIO_PRESIGNED_TTL_SECONDS: '600' })).toBe(600);
  });

  it('cae al default de 15 min si falta o es inválido', () => {
    expect(audioPresignedTtlSeconds({})).toBe(DEFAULT_AUDIO_TTL_SECONDS);
    expect(audioPresignedTtlSeconds({ AUDIO_PRESIGNED_TTL_SECONDS: 'abc' })).toBe(
      DEFAULT_AUDIO_TTL_SECONDS,
    );
    expect(audioPresignedTtlSeconds({ AUDIO_PRESIGNED_TTL_SECONDS: '-5' })).toBe(
      DEFAULT_AUDIO_TTL_SECONDS,
    );
  });
});

describe('límite de tamaño', () => {
  it('el máximo es 10 MB', () => {
    expect(AUDIO_MAX_BYTES).toBe(10 * 1024 * 1024);
  });
});
