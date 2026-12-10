import { it, expect } from 'vitest'
import { definirAviso, consumirAviso } from './aviso.js'

it('o aviso é lido uma única vez', () => {
  expect(consumirAviso()).toBeNull()
  definirAviso('oi')
  expect(consumirAviso()).toBe('oi')
  expect(consumirAviso()).toBeNull()
})
