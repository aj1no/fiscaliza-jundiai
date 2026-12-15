import { describe, it, expect } from 'vitest'
import { paragrafosComoFunciona } from './como-funciona.js'

describe('paragrafosComoFunciona', () => {
  it('com o sorteio ligado descreve o sorteio', () => {
    const ps = paragrafosComoFunciona({ sorteio: true, publicar: 3, resolver: 3 })
    expect(ps[0]).toMatch(/^Um problema só aparece no mapa depois que pessoas sorteadas confirmam/)
    expect(ps[0]).toContain('Só vira resolvido quando 3 pessoas diferentes')
    expect(ps.some((p) => p.startsWith('Quem confirma é escolhido por sorteio'))).toBe(true)
  })

  it('com o sorteio desligado mantém o texto antigo (N pessoas relatam)', () => {
    const ps = paragrafosComoFunciona({ sorteio: false, publicar: 3, resolver: 4 })
    expect(ps[0]).toMatch(/^Um problema só aparece no mapa quando 3 pessoas diferentes o relatam\./)
    expect(ps[0]).toContain('Só vira resolvido quando 4 pessoas diferentes')
    expect(ps.some((p) => p.includes('sorte'))).toBe(false)
  })

  it('sem os números usa "várias pessoas"; chave desconhecida (null) usa o texto antigo', () => {
    const ps = paragrafosComoFunciona({ sorteio: null, publicar: null, resolver: null })
    expect(ps[0]).toMatch(/^Um problema só aparece no mapa quando várias pessoas diferentes o relatam\./)
  })

  it('sempre explica "Eu também vi" e a contestação', () => {
    for (const sorteio of [true, false]) {
      const ps = paragrafosComoFunciona({ sorteio, publicar: 3, resolver: 3 })
      expect(ps.some((p) => p.startsWith('"Eu também vi"'))).toBe(true)
      expect(ps.some((p) => p.startsWith('Contestação:'))).toBe(true)
    }
  })
})
