import { describe, it, expect } from 'vitest'
import { DESTINOS, hrefDestino, metricasDaCidade, notaMoradores, PERIODO_CIDADE } from './inicio.js'
import { rotear } from '../router.js'

describe('home da v5: números da cidade', () => {
  it('período de 30 dias', () => {
    expect(PERIODO_CIDADE).toBe('30d')
  })

  it('quatro métricas na ordem da prévia aprovada, com os nomes novos', () => {
    expect(metricasDaCidade({ publicados: 1234, consertos: 7, abertos: 0, tempo_medio_dias: 4.5 })).toEqual([
      ['Problemas publicados', (1234).toLocaleString('pt-BR')],
      ['Consertos confirmados', '7'],
      ['Em aberto agora', '0'],
      ['Tempo médio do relato ao conserto', '4,5 dias'],
    ])
  })

  it('aceita os nomes antigos e mostra travessão sem dado', () => {
    const m = metricasDaCidade({ relatados: 3, consertados: 2, abertos: null, tempo_medio_dias: null })
    expect(m.map(([, v]) => v)).toEqual(['3', '2', '—', '—'])
  })

  it('linha dos moradores só quando alguém ajudou', () => {
    expect(notaMoradores({ moradores: 0 })).toBeNull()
    expect(notaMoradores({})).toBeNull()
    expect(notaMoradores({ moradores: 1 })).toBe('1 morador teve relatos, confirmações ou respostas validados nos últimos 30 dias.')
    expect(notaMoradores({ moradores: 5 })).toBe('5 moradores tiveram relatos, confirmações ou respostas validados nos últimos 30 dias.')
  })
})

describe('destinos de acompanhamento (tela Eu)', () => {
  it('4 destinos', () => {
    expect(DESTINOS).toEqual([
      { rotulo: 'Meus relatos', filtro: 'todos' },
      { rotulo: 'Em validação', filtro: 'pendente' },
      { rotulo: 'Em aberto', filtro: 'aberto' },
      { rotulo: 'Resolvido', filtro: 'resolvido' },
    ])
  })

  it('hrefs com rota válida', () => {
    expect(hrefDestino('pendente')).toBe('#mapa/lista-pendente')
    for (const d of DESTINOS) expect(rotear(hrefDestino(d.filtro))).toEqual({ tela: 'acompanhar', params: { filtro: d.filtro } })
  })
})
