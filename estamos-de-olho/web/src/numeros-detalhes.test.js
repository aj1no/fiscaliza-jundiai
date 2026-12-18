import { describe, it, expect } from 'vitest'
import {
  escalaTipos, escalaConsertos, escalaBairros, textoResolvidos,
  textoBarraTipo, textoBarraConserto, textoBarraBairro,
} from './numeros-detalhes.js'

describe('escalaTipos', () => {
  it('só publicados > 0, em ordem decrescente, relativo ao maior', () => {
    const r = escalaTipos([
      { categoria: 'arvore', publicados: 3 },
      { categoria: 'buraco', publicados: 12 },
      { categoria: 'outros', publicados: 0 },
    ])
    expect(r.map((x) => x.categoria)).toEqual(['buraco', 'arvore'])
    expect(r.map((x) => x.pct)).toEqual([100, 25])
  })
  it('um único tipo com 0 dá lista vazia; entrada ausente também', () => {
    expect(escalaTipos([{ categoria: 'outros', publicados: 0 }])).toEqual([])
    expect(escalaTipos(undefined)).toEqual([])
  })
})

describe('escalaConsertos', () => {
  it('sem publicados não dá NaN', () => {
    const r = escalaConsertos([{ categoria: 'buraco', publicados: 0, publicados_resolvidos: 0 }])
    expect(r).toHaveLength(1)
    expect(r[0].pct).toBe(0)
    expect(Number.isNaN(r[0].pct)).toBe(false)
  })
  it('pct = resolvidos / publicados', () => {
    const r = escalaConsertos([{ categoria: 'buraco', publicados: 24, publicados_resolvidos: 8 }])
    expect(r[0].resolvidos).toBe(8)
    expect(r[0].publicados).toBe(24)
    expect(r[0].pct).toBeCloseTo(100 / 3)
  })
  it('pct 0 quando o servidor não manda resolvidos', () => {
    const r = escalaConsertos([{ categoria: 'buraco', publicados: 4 }])
    expect(r[0].pct).toBe(0)
    expect(Number.isNaN(r[0].pct)).toBe(false)
  })
})

describe('escalaBairros', () => {
  it('no máximo 5, relativo ao maior', () => {
    const b = [10, 8, 6, 4, 2, 1, 1].map((abertos, i) => ({ bairro: 'B' + i, abertos }))
    const r = escalaBairros(b)
    expect(r).toHaveLength(5)
    expect(r[0].pct).toBe(100)
    expect(r[1].pct).toBe(80)
  })
  it('todos com 0 dão pct 0', () => {
    expect(escalaBairros([{ bairro: 'A', abertos: 0 }, { bairro: 'B', abertos: 0 }]).map((x) => x.pct)).toEqual([0, 0])
  })
})

describe('textos', () => {
  it('textoResolvidos', () => {
    expect(textoResolvidos(8, 24)).toEqual(['8 de 24', ' problemas publicados no período já foram resolvidos.'])
    expect(textoResolvidos(1, 1)).toEqual(['1 de 1', ' problema publicado no período já foi resolvido.'])
    expect(textoResolvidos(0, 0)).toBeNull()
    expect(textoResolvidos(null, 5)).toBeNull()
  })
  it('textos só para leitor de tela', () => {
    expect(textoBarraTipo(1)).toBe('1 problema publicado')
    expect(textoBarraTipo(1234)).toBe('1.234 problemas publicados')
    expect(textoBarraBairro(1)).toBe('1 problema aberto')
    expect(textoBarraBairro(3)).toBe('3 problemas abertos')
    expect(textoBarraConserto(8, 24)).toBe('8 de 24 resolvidos')
  })
})
