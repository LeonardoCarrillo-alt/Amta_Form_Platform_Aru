/**
 * Máquina de estados del grabador (design.md §6.3):
 *
 *   idle → recording → stopped ⇄ playing
 *                         └── reset → idle
 *
 * `requesting` cubre la espera del permiso del micrófono y `error` los fallos
 * (permiso denegado, sin micrófono, navegador no compatible). Es un reducer
 * puro para poder probar todas las transiciones sin un navegador real.
 */

import type { AudioContentType } from './codec'

export const WARNING_SECONDS = 25
export const MAX_SECONDS = 30

export interface RecordingResult {
  blob: Blob
  durationSeg: number
  contentType: AudioContentType
}

export type RecorderErrorCode =
  | 'unsupported'
  | 'permission_denied'
  | 'no_microphone'
  | 'empty_recording'
  | 'unknown'

export type RecorderState =
  | { status: 'idle' }
  | { status: 'requesting' }
  | { status: 'recording'; elapsedMs: number }
  | { status: 'stopped'; recording: RecordingResult }
  | { status: 'playing'; recording: RecordingResult }
  | { status: 'error'; code: RecorderErrorCode }

export type RecorderEvent =
  | { type: 'REQUEST' }
  | { type: 'STARTED' }
  | { type: 'TICK'; elapsedMs: number }
  | { type: 'STOPPED'; recording: RecordingResult }
  | { type: 'PLAY' }
  | { type: 'PLAYBACK_ENDED' }
  | { type: 'RESET' }
  | { type: 'RESTORE'; recording: RecordingResult }
  | { type: 'FAIL'; code: RecorderErrorCode }

export const initialRecorderState: RecorderState = { status: 'idle' }

export function recorderReducer(state: RecorderState, event: RecorderEvent): RecorderState {
  switch (event.type) {
    case 'REQUEST':
      return state.status === 'idle' || state.status === 'error' ? { status: 'requesting' } : state
    case 'STARTED':
      return state.status === 'requesting' ? { status: 'recording', elapsedMs: 0 } : state
    case 'TICK':
      return state.status === 'recording' ? { status: 'recording', elapsedMs: event.elapsedMs } : state
    case 'STOPPED':
      return state.status === 'recording' ? { status: 'stopped', recording: event.recording } : state
    case 'PLAY':
      return state.status === 'stopped' ? { status: 'playing', recording: state.recording } : state
    case 'PLAYBACK_ENDED':
      return state.status === 'playing' ? { status: 'stopped', recording: state.recording } : state
    case 'RESET':
      return state.status === 'recording' || state.status === 'requesting' ? state : initialRecorderState
    case 'RESTORE':
      return state.status === 'idle' ? { status: 'stopped', recording: event.recording } : state
    case 'FAIL':
      return { status: 'error', code: event.code }
    default:
      return state
  }
}

/** Segundos transcurridos (enteros) mientras se graba. */
export function elapsedSeconds(state: RecorderState): number {
  return state.status === 'recording' ? Math.floor(state.elapsedMs / 1000) : 0
}

/** Verdadero cuando quedan 5 s o menos para el corte automático. */
export function isNearLimit(state: RecorderState, warningSeconds = WARNING_SECONDS): boolean {
  return state.status === 'recording' && state.elapsedMs >= warningSeconds * 1000
}

export const RECORDER_ERROR_MESSAGES: Record<RecorderErrorCode, string> = {
  unsupported:
    'Tu navegador no permite grabar audio. Usa Chrome o Safari actualizados y entra por https.',
  permission_denied:
    'No tenemos permiso para usar el micrófono. Actívalo en la configuración del navegador e inténtalo de nuevo.',
  no_microphone: 'No encontramos un micrófono en este dispositivo.',
  empty_recording: 'La grabación quedó vacía. Inténtalo de nuevo.',
  unknown: 'No pudimos grabar. Inténtalo de nuevo.',
}
