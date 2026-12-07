import { describe, expect, it } from 'vitest'
import { parseGroups } from './types'

describe('parseGroups', () => {
  it('acepta arreglo o texto y descarta grupos desconocidos', () => {
    expect(parseGroups(['Collaborators', 'Otro'])).toEqual(['Collaborators'])
    expect(parseGroups('[Admins, Reviewers]')).toEqual(['Admins', 'Reviewers'])
    expect(parseGroups(undefined)).toEqual([])
  })
})
