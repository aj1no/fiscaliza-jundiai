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

import { proximaTentativa, LADO_MAX, LADO_REDUZIDO } from './imagem.js'

describe('proximaTentativa', () => {
  it('sequência e fim', () => {
    expect(LADO_REDUZIDO).toBe(960)
    expect(proximaTentativa(0, 0)).toEqual({ lado: LADO_MAX, qualidade: 0.75 })
    expect(proximaTentativa(3e6, 1)).toEqual({ lado: LADO_MAX, qualidade: 0.6 })
    expect(proximaTentativa(3e6, 2)).toEqual({ lado: 960, qualidade: 0.6 })
    expect(proximaTentativa(3e6, 3)).toBeNull()
    expect(proximaTentativa(1000, 1)).toBeNull()
  })
})
