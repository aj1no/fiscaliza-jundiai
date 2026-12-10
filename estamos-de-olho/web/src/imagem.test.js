import { describe, it, expect } from 'vitest'
import { dimensoesAlvo } from './imagem.js'

describe('dimensoesAlvo', () => {
  it('reduz mantendo a proporção', () => {
    expect(dimensoesAlvo(4000, 3000)).toEqual({ largura: 1280, altura: 960 })
    expect(dimensoesAlvo(1000, 3000)).toEqual({ largura: 427, altura: 1280 })
  })
  it('nunca aumenta', () => {
    expect(dimensoesAlvo(800, 600)).toEqual({ largura: 800, altura: 600 })
    expect(dimensoesAlvo(1280, 1280)).toEqual({ largura: 1280, altura: 1280 })
  })
  it('respeita ladoMax informado', () => {
    expect(dimensoesAlvo(400, 200, 100)).toEqual({ largura: 100, altura: 50 })
  })
})
