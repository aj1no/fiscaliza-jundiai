import { describe, it, expect } from 'vitest'
import { textoPergunta, TEXTO_OBRIGADO, deveSortearDeNovo, podeTentarDeNovo } from './pergunta.js'

describe('pergunta', () => {
  it('textoPergunta', () => {
    expect(textoPergunta({ tipo: 'publicar', categoria: 'buraco' })).toBe('Você vê um buraco aqui?')
    expect(textoPergunta({ tipo: 'continua', categoria: 'buraco' })).toBe('Ainda tem um buraco aqui?')
  })
  it('TEXTO_OBRIGADO', () => {
    expect(TEXTO_OBRIGADO).toBe('Obrigado! Sua resposta ajuda a manter o mapa certo.')
  })
  it('deveSortearDeNovo', () => {
    const a = { lat: -23.1857, lng: -46.8978 }
    expect(deveSortearDeNovo(null, a, 0, null)).toBe(true)
    const b = { lat: -23.1857 + 150 / 111320, lng: -46.8978 }
    expect(deveSortearDeNovo(a, b, 61000, 0)).toBe(true)
    expect(deveSortearDeNovo(a, b, 30000, 0)).toBe(false)
    const c = { lat: -23.1857 + 50 / 111320, lng: -46.8978 }
    expect(deveSortearDeNovo(a, c, 61000, 0)).toBe(false)
  })
  it('podeTentarDeNovo: só erros de posição e de rede deixam responder de novo', () => {
    for (const c of ['fora_do_raio', 'sem_gps', 'gps_negado', 'desconhecido', undefined, 'qualquer_outro']) {
      expect(podeTentarDeNovo(c)).toBe(true)
    }
    for (const c of ['pergunta_expirada', 'ja_respondida', 'status_invalido', 'nao_encontrado']) {
      expect(podeTentarDeNovo(c)).toBe(false)
    }
  })
})
