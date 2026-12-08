import { useRef } from 'react'
import { CharacterPicker } from '../../components/common/CharacterPicker'
import { AudioRecorder } from '../recorder/AudioRecorder'
import { REGIONES } from './regions'
import type { RecordingResult } from '../recorder/recorderMachine'
import { newUuid, type CardDraft } from '../../services/idempotency'

type Variant = CardDraft['variantes'][number]

interface VariantsSectionProps {
  open: boolean
  onToggle: (open: boolean) => void
  variantes: Variant[]
  onChange: (variantes: Variant[]) => void
  /** Grabaciones recuperadas al abrir la tarjeta (IndexedDB), por id de variante. */
  initialRecordings: Record<string, RecordingResult | null>
  onRecordingChange: (id: string, recording: RecordingResult | null) => void
  onRemove: (id: string) => void
  disabled?: boolean
}

function VariantItem({
  index,
  variant,
  onChange,
  onRemove,
  initialRecording,
  onRecordingChange,
  disabled,
}: {
  index: number
  variant: Variant
  onChange: (v: Variant) => void
  onRemove: () => void
  initialRecording: RecordingResult | null
  onRecordingChange: (r: RecordingResult | null) => void
  disabled?: boolean
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const id = `variante-${variant.id}`
  return (
    <div className="aru-variant">
      <div className="aru-variant__head">
        <label className="aru-label" htmlFor={`${id}-texto`}>
          Otra forma de decirlo {index > 0 ? index + 1 : ''}
        </label>
        <button type="button" className="aru-link aru-variant__remove" onClick={onRemove} disabled={disabled}>
          Quitar
        </button>
      </div>
      <input
        ref={inputRef}
        id={`${id}-texto`}
        className="aru-input"
        value={variant.texto}
        onChange={(e) => onChange({ ...variant, texto: e.target.value })}
        placeholder="Escribe la variante en aymara"
        autoComplete="off"
        autoCapitalize="sentences"
        spellCheck={false}
        disabled={disabled}
      />
      <CharacterPicker targetRef={inputRef} onInsert={(texto) => onChange({ ...variant, texto })} disabled={disabled} hint="" />
      <div className="aru-variant__row">
        <div className="aru-variant__region">
          <label className="aru-label" htmlFor={`${id}-region`}>
            Región de la variante
          </label>
          <select
            id={`${id}-region`}
            className="aru-input"
            value={variant.region}
            onChange={(e) => onChange({ ...variant, region: e.target.value })}
            disabled={disabled}
          >
            <option value="">Sin especificar</option>
            {REGIONES.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </div>
      </div>
      <AudioRecorder
        label="Grabar variante"
        compact
        initialRecording={initialRecording}
        onRecordingReady={(r) => onRecordingChange(r)}
        onReset={() => onRecordingChange(null)}
        disabled={disabled}
      />
    </div>
  )
}

export function VariantsSection({
  open,
  onToggle,
  variantes,
  onChange,
  initialRecordings,
  onRecordingChange,
  onRemove,
  disabled,
}: VariantsSectionProps) {
  const toggle = () => {
    const next = !open
    if (next && variantes.length === 0) onChange([{ id: newUuid(), texto: '', region: '' }])
    onToggle(next)
  }

  return (
    <section className="aru-variants" aria-labelledby="variantes-titulo">
      <button type="button" className="aru-variants__toggle" onClick={toggle} aria-expanded={open} aria-controls="variantes-panel">
        <span>
          <span id="variantes-titulo" className="aru-variants__title">
            {open ? 'Otra traducción o variante' : '+ Agregar otra traducción o variante'}
          </span>
          <span className="aru-variants__subtitle">Comparte otra forma de decirlo, si la conoces.</span>
        </span>
        <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" className={open ? 'is-open' : ''}>
          <path d="M6 15l6-6 6 6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
      </button>

      {open && (
        <div id="variantes-panel" className="aru-variants__panel">
          <p className="aru-variants__help">
            El aymara puede escribirse o pronunciarse de distintas formas según la región. Si conoces otra, agrégala.
          </p>
          {variantes.map((v, i) => (
            <VariantItem
              key={v.id}
              index={i}
              variant={v}
              onChange={(nv) => onChange(variantes.map((old) => (old.id === v.id ? nv : old)))}
              onRemove={() => onRemove(v.id)}
              initialRecording={initialRecordings[v.id] ?? null}
              onRecordingChange={(r) => onRecordingChange(v.id, r)}
              disabled={disabled}
            />
          ))}
          <button
            type="button"
            className="aru-link"
            onClick={() => onChange([...variantes, { id: newUuid(), texto: '', region: '' }])}
            disabled={disabled}
          >
            + Agregar otra variante
          </button>
        </div>
      )}
    </section>
  )
}
