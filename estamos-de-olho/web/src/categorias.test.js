import { describe, it, expect } from 'vitest'
import { CATEGORIAS, categoria } from './categorias.js'

describe('categorias', () => {
  it('9 ids do enum', () => {
    expect(CATEGORIAS.map((c) => c.id)).toEqual(['buraco', 'mato_alto', 'iluminacao', 'lixo_entulho', 'calcada',
      'sinalizacao', 'arvore', 'vazamento_esgoto', 'outros'])
  })
  it('cores distintas e rótulos', () => {
    expect(new Set(CATEGORIAS.map((c) => c.cor)).size).toBe(9)
    for (const c of CATEGORIAS) { expect(c.rotulo).toBeTruthy(); expect(c.icone).toBeTruthy() }
  })
  it('categoria(id)', () => {
    expect(categoria('buraco').rotulo).toBe('Buraco na via')
    expect(categoria('nada')).toBeUndefined()
  })
})
