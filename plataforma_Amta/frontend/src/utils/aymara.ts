/**
 * Utilidades de escritura en aymara (F3.2, NF7).
 * Caracteres especiales: vocales largas con diéresis y el apóstrofo de las
 * consonantes glotalizadas (k', t', p', ch', q').
 */

export const AYMARA_CHARS = ['ä', 'ï', 'ü', "'"] as const

/** Normaliza a Unicode NFC para que "ä" se guarde siempre como un solo carácter. */
export function toNFC(text: string): string {
  return text.normalize('NFC')
}

/**
 * Inserta `char` en la posición del cursor (reemplazando la selección) y deja
 * el cursor después. Usa `setRangeText`; si no existe, `execCommand`; y como
 * último recurso agrega al final. Devuelve el nuevo valor del campo.
 */
export function insertAtCursor(field: HTMLInputElement | HTMLTextAreaElement, char: string): string {
  field.focus()
  const start = field.selectionStart ?? field.value.length
  const end = field.selectionEnd ?? field.value.length

  if (typeof field.setRangeText === 'function') {
    field.setRangeText(char, start, end, 'end')
  } else if (!(typeof document.execCommand === 'function' && document.execCommand('insertText', false, char))) {
    field.value = field.value.slice(0, start) + char + field.value.slice(end)
    const pos = start + char.length
    field.setSelectionRange(pos, pos)
  }
  return toNFC(field.value)
}
