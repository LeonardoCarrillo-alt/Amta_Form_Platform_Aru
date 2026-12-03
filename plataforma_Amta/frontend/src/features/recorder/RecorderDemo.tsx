/**
 * Página de prueba SOLO para desarrollo (no entra en el build de producción).
 * Abrir con `npm run dev -- --host` y entrar a /recorder-demo.html desde el
 * celular para probar la grabación en Android e iOS (DoD de T3.6).
 *
 * La subida a S3 se simula porque la ruta POST /audio-upload-url (T2.3) aún
 * no está desplegada: se puede elegir que la subida funcione o que falle para
 * comprobar que la grabación se conserva y se puede reintentar.
 */
import { useState } from 'react'
import { S3UploadError, uploadAudio, type PresignedPost } from '../../services/s3'
import { AudioRecorder } from './AudioRecorder'
import { deleteRecording, pendingAudioKey, saveRecording } from './audioStore'
import type { RecordingResult } from './recorderMachine'

type UploadMode = 'ok' | 'network' | 'too_large'

const fakePost: PresignedPost = {
  url: 'https://aru-audio-demo.s3.amazonaws.com/',
  fields: { key: 'audios/demo/demo.webm', 'Content-Type': 'audio/webm' },
  audio_key: 'audios/demo/demo.webm',
}

function fakeFetch(mode: UploadMode): typeof fetch {
  return async () => {
    await new Promise((r) => setTimeout(r, 700))
    if (mode === 'network') throw new TypeError('Failed to fetch')
    if (mode === 'too_large') return new Response('<Error><Code>EntityTooLarge</Code></Error>', { status: 400 })
    return new Response(null, { status: 204 })
  }
}

export function RecorderDemo() {
  const [recording, setRecording] = useState<RecordingResult | null>(null)
  const [mode, setMode] = useState<UploadMode>('ok')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const storeKey = pendingAudioKey('demo', 1)

  const save = async () => {
    if (!recording) return
    setBusy(true)
    setMessage('Subiendo…')
    const persisted = await saveRecording(storeKey, recording)
    try {
      const { audio_key } = await uploadAudio(
        { ...fakePost, fields: { ...fakePost.fields, 'Content-Type': recording.contentType } },
        recording.blob,
        { fetchImpl: fakeFetch(mode) },
      )
      await deleteRecording(storeKey)
      setMessage(`✓ Subida simulada correcta: ${audio_key}`)
    } catch (error) {
      const text = error instanceof S3UploadError ? error.message : 'Error inesperado'
      setMessage(`${text} (respaldo en IndexedDB: ${persisted ? 'sí' : 'no disponible'})`)
    } finally {
      setBusy(false)
    }
  }

  return (
    <main style={{ maxWidth: 560, margin: '0 auto', padding: 20, fontFamily: 'var(--aru-fuente)' }}>
      <p style={{ fontSize: 12, letterSpacing: '0.08em', color: '#6b5f55', margin: 0 }}>DEMO T3.6 · ESPAÑOL</p>
      <h1 style={{ fontSize: 34, margin: '4px 0 20px', color: '#2b2118' }}>Buenos días.</h1>

      <AudioRecorder
        onRecordingReady={(r) => {
          setRecording(r)
          setMessage('')
        }}
        onReset={() => {
          setRecording(null)
          setMessage('')
        }}
        disabled={busy}
      />

      <fieldset style={{ marginTop: 24, border: '1px solid #e6dccd', borderRadius: 12, padding: 12 }}>
        <legend style={{ fontSize: 13 }}>Simular la subida a S3</legend>
        {(['ok', 'network', 'too_large'] as const).map((m) => (
          <label key={m} style={{ display: 'block', fontSize: 14, padding: '6px 0' }}>
            <input type="radio" name="mode" checked={mode === m} onChange={() => setMode(m)} />{' '}
            {m === 'ok' ? 'Subida correcta' : m === 'network' ? 'Sin conexión' : 'S3 responde 400 (> 10 MB)'}
          </label>
        ))}
      </fieldset>

      <button
        type="button"
        onClick={save}
        disabled={!recording || busy}
        style={{
          marginTop: 16,
          width: '100%',
          minHeight: 48,
          border: 0,
          borderRadius: 12,
          background: recording && !busy ? '#9e1b32' : '#c9b9b0',
          color: '#fff',
          fontSize: 16,
          fontWeight: 600,
        }}
      >
        {message && !message.startsWith('✓') && recording ? 'Reintentar' : 'Guardar y siguiente →'}
      </button>

      {recording && (
        <p style={{ fontSize: 13, color: '#6b5f55' }}>
          Formato: <strong>{recording.contentType}</strong> · Duración: <strong>{recording.durationSeg} s</strong> ·
          Tamaño: <strong>{(recording.blob.size / 1024).toFixed(1)} KB</strong>
        </p>
      )}
      {message && (
        <p role="status" style={{ fontSize: 14 }}>
          {message}
        </p>
      )}
    </main>
  )
}
