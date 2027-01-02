import { describe, expect, it } from 'vitest'
import { linhaDoTempo } from './ficha-linha.js'

describe('linha do tempo da ficha', () => {
  it('sinal sem rótulo de causa usa o nome do tipo, nunca "null."', () => {
    const f = { linha_do_tempo: { eventos: [], decisoes: [] }, relatos: [], moderacao: { itens: [{ tipo: 'fraude', causa_rotulo: null, data_fila: '2026-12-21T15:00:00Z' }] } }
    const item = linhaDoTempo(f).find((i) => i.titulo === 'Sinalizado para revisão')
    expect(item.texto).not.toContain('null')
    expect(item.texto).toMatch(/^\S.*\.$/)
  })
})
