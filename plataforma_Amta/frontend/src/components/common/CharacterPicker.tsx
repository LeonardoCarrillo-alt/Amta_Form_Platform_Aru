import type { RefObject } from 'react'
import { AYMARA_CHARS, insertAtCursor } from '../../utils/aymara'
import './CharacterPicker.css'

interface CharacterPickerProps {
  /** Campo donde se inserta el carácter. */
  targetRef: RefObject<HTMLInputElement | HTMLTextAreaElement | null>
  /** Recibe el nuevo valor completo del campo (para actualizar el estado de React). */
  onInsert: (value: string) => void
  disabled?: boolean
  hint?: string
}

const LABELS: Record<string, string> = {
  ä: 'Insertar a con diéresis',
  ï: 'Insertar i con diéresis',
  ü: 'Insertar u con diéresis',
  "'": 'Insertar apóstrofo (consonante glotalizada)',
}

export function CharacterPicker({ targetRef, onInsert, disabled, hint = 'Usa estos caracteres si los necesitas.' }: CharacterPickerProps) {
  return (
    <div className="aru-chars">
      <div className="aru-chars__buttons" role="group" aria-label="Caracteres especiales del aymara">
        {AYMARA_CHARS.map((char) => (
          <button
            key={char}
            type="button"
            className="aru-chars__btn"
            disabled={disabled}
            aria-label={LABELS[char]}
            title={LABELS[char]}
            // Evita que el campo pierda el foco y la posición del cursor al tocar el botón.
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              const field = targetRef.current
              if (field) onInsert(insertAtCursor(field, char))
            }}
          >
            {char}
          </button>
        ))}
      </div>
      <span className="aru-chars__hint">{hint}</span>
    </div>
  )
}
