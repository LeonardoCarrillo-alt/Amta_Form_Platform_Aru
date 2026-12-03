import { describe, expect, it } from 'vitest'
import {
  initialRecorderState,
  isNearLimit,
  recorderReducer,
  type RecorderEvent,
  type RecorderState,
  type RecordingResult,
} from './recorderMachine'

const recording: RecordingResult = {
  blob: new Blob(['x'], { type: 'audio/webm' }),
  durationSeg: 4.2,
  contentType: 'audio/webm',
}

const run = (events: RecorderEvent[], from: RecorderState = initialRecorderState) =>
  events.reduce(recorderReducer, from)

describe('recorderReducer', () => {
  it('recorre idle → recording → stopped → playing → stopped', () => {
    let s = run([{ type: 'REQUEST' }])
    expect(s.status).toBe('requesting')
    s = recorderReducer(s, { type: 'STARTED' })
    expect(s).toEqual({ status: 'recording', elapsedMs: 0 })
    s = recorderReducer(s, { type: 'TICK', elapsedMs: 1200 })
    expect(s).toEqual({ status: 'recording', elapsedMs: 1200 })
    s = recorderReducer(s, { type: 'STOPPED', recording })
    expect(s).toEqual({ status: 'stopped', recording })
    s = recorderReducer(s, { type: 'PLAY' })
    expect(s).toEqual({ status: 'playing', recording })
    s = recorderReducer(s, { type: 'PLAYBACK_ENDED' })
    expect(s).toEqual({ status: 'stopped', recording })
  })

  it('"Volver a grabar" (RESET) descarta la grabación y vuelve a idle', () => {
    const s = run([{ type: 'RESET' }], { status: 'stopped', recording })
    expect(s).toEqual({ status: 'idle' })
  })

  it('no permite RESET ni PLAY mientras graba', () => {
    const recordingState: RecorderState = { status: 'recording', elapsedMs: 500 }
    expect(recorderReducer(recordingState, { type: 'RESET' })).toBe(recordingState)
    expect(recorderReducer(recordingState, { type: 'PLAY' })).toBe(recordingState)
  })

  it('ignora STOPPED si no estaba grabando', () => {
    expect(run([{ type: 'STOPPED', recording }])).toEqual({ status: 'idle' })
  })

  it('pasa a error y permite reintentar desde ahí', () => {
    let s = run([{ type: 'REQUEST' }, { type: 'FAIL', code: 'permission_denied' }])
    expect(s).toEqual({ status: 'error', code: 'permission_denied' })
    s = recorderReducer(s, { type: 'REQUEST' })
    expect(s.status).toBe('requesting')
  })

  it('RESTORE muestra una grabación conservada solo desde idle', () => {
    expect(run([{ type: 'RESTORE', recording }])).toEqual({ status: 'stopped', recording })
    const recordingState: RecorderState = { status: 'recording', elapsedMs: 0 }
    expect(recorderReducer(recordingState, { type: 'RESTORE', recording })).toBe(recordingState)
  })

  it('marca la alerta desde los 25 s', () => {
    expect(isNearLimit({ status: 'recording', elapsedMs: 24_900 })).toBe(false)
    expect(isNearLimit({ status: 'recording', elapsedMs: 25_000 })).toBe(true)
    expect(isNearLimit({ status: 'stopped', recording })).toBe(false)
  })
})
