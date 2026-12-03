import { describe, expect, it } from 'vitest'
import { insertAtCursor, toNFC } from './aymara'

describe('insertAtCursor', () => {
  it('inserta en la posición del cursor y deja el cursor después', () => {
    const input = document.createElement('input')
    document.body.appendChild(input)
    input.value = 'urukipan'
    input.setSelectionRange(7, 7)
    expect(insertAtCursor(input, 'ä')).toBe('urukipaän')
    expect(input.selectionStart).toBe(8)
    input.remove()
  })

  it('reemplaza el texto seleccionado', () => {
    const area = document.createElement('textarea')
    document.body.appendChild(area)
    area.value = 'kawki'
    area.setSelectionRange(4, 5)
    expect(insertAtCursor(area, "'")).toBe("kawk'")
    area.remove()
  })

  it('normaliza a NFC (ä como un solo carácter)', () => {
    const descompuesta = 'ä'
    expect(toNFC(descompuesta)).toBe('ä')
    expect(toNFC(descompuesta).length).toBe(1)
  })
})
