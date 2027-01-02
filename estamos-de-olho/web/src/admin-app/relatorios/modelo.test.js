// O que o relatório diz: a configuração do editor, o pedido ao servidor e os textos de cada bloco, com a resposta dele.
import { describe, expect, it } from 'vitest'
import { MODELOS, SECOES, configInicial, filtrosDe, mapaDoModelo, modoDoMapa, montarModelo, periodoDe, secoesDoPedido, usarModelo } from './modelo.js'
import { medidas, respostaDe, respostaSo } from '../../teste/massa-relatorio.js'

const HOJE = '2026-12-22'
const cfg = (m = {}) => ({ ...configInicial({}, HOJE), ...m })
const TODAS = SECOES.map(([k]) => k)

describe('a configuração', () => {
  it('abre no Panorama dos últimos 30 dias, ou com o período e os filtros que a pessoa já usava', () => {
    expect(cfg()).toMatchObject({ modelo: 0, titulo: 'Panorama de Jundiaí', nota: '', secoes: ['overview', 'map', 'trend', 'categories', 'districts', 'compare'], mapa: 'districts', bairros: [], categorias: [], situacao: null, dias: 30 })
    expect(configInicial({ de: '2026-12-01', ate: '2026-12-10', bairro: 7, categoria: 'buraco', situacao: 'aberto' }, HOJE)).toMatchObject({ dias: 0, de: '2026-12-01', ate: '2026-12-10', bairros: [7], categorias: ['buraco'], situacao: 'aberto' })
    // só a lista de ocorrências tem recusadas e expiradas
    expect(configInicial({ de: '2026-12-16', ate: HOJE, situacao: 'recusado' }, HOJE)).toMatchObject({ dias: 7, situacao: null })
  })
  it('os quatro modelos do kit trocam título, seções e mapa, e mantêm período e filtros', () => {
    expect(MODELOS.map((m) => [m.nome, m.mapa, m.secoes.length])).toEqual([['Panorama geral', 'districts', 6], ['Fiscalização por bairro', 'points', 4], ['Acompanhamento de consertos', 'resolution', 5], ['Participação da comunidade', 'heat', 4]])
    const c = cfg({ bairros: [3], dias: 90, nota: 'x' })
    usarModelo(c, 2)
    expect(c).toMatchObject({ modelo: 2, titulo: 'Acompanhamento de consertos', mapa: 'resolution', bairros: [3], dias: 90, nota: 'x' })
    c.secoes.push('hours')
    expect(MODELOS[2].secoes).toHaveLength(5)
  })
  it('"Últimos N dias" acompanha o dia de hoje; as datas escolhidas ficam', () => {
    expect(periodoDe(cfg(), HOJE)).toEqual({ de: '2026-11-23', ate: HOJE })
    expect(periodoDe(cfg(), '2026-12-23')).toEqual({ de: '2026-11-24', ate: '2026-12-23' })
    expect(periodoDe(cfg({ dias: 0, de: '2026-12-01', ate: '2026-12-02' }), HOJE)).toEqual({ de: '2026-12-01', ate: '2026-12-02' })
  })
  it('o pedido leva as listas, nunca bairro ou categoria no singular', () => {
    expect(filtrosDe(cfg({ bairros: [3, 9] }), HOJE)).toEqual({ de: '2026-11-23', ate: HOJE, bairros: [3, 9], categorias: [], situacao: null })
  })
  it('com situação escolhida, o mapa de resolução vira o de volume, e a escolha volta com ela', () => {
    const c = cfg({ mapa: 'resolution' })
    expect(modoDoMapa(c)).toBe('resolution')
    c.situacao = 'aberto'
    expect(modoDoMapa(c)).toBe('districts')
    c.mapa = 'heat'
    expect(modoDoMapa(c)).toBe('heat')
  })
  it('com o mapa, os bairros vão sempre no pedido: se o acesso cair no meio, a tabela do lugar dele tem linhas', () => {
    expect(secoesDoPedido(cfg({ secoes: ['overview', 'map'] }), true)).toEqual(['overview', 'map', 'districts'])
    expect(secoesDoPedido(cfg({ secoes: ['map', 'districts'] }), true)).toEqual(['map', 'districts'])
    expect(secoesDoPedido(cfg({ secoes: ['overview', 'trend'] }), true)).toEqual(['overview', 'trend'])
  })
  it('quem não tem o Mapa pede a tabela de bairros no lugar dele', () => {
    expect(secoesDoPedido(cfg({ secoes: ['overview', 'map'] }), false)).toEqual(['overview', 'districts'])
    expect(secoesDoPedido(cfg({ secoes: ['map', 'districts'] }), false)).toEqual(['districts'])
  })
})

const nomes = new Map([[1, 'Centro'], [2, 'Eloy']])
const montar = (c = {}, r = {}, o = {}) => montarModelo({ cfg: cfg({ secoes: TODAS, ...c }), resposta: respostaDe({ secoes: TODAS, ...r }), nomes, podeMapa: true, ...o })

describe('montarModelo', () => {
  it('período, filtros por extenso, geração e total vêm da resposta', () => {
    const m = montar({ bairros: [1, 2], categorias: ['buraco'] }, { filtros: { de: '2026-11-23', ate: HOJE, bairros: [1, 2], categorias: ['buraco'], situacao: 'aberto' } })
    expect(m).toMatchObject({ titulo: 'Panorama de Jundiaí', periodo: '23/11/2026 a 22/12/2026', escopo: ['Centro, Eloy', 'Buraco na via', 'Em aberto'], geradoEm: '22/12/2026 às 15:30', total: 30 })
    expect(montar().escopo).toEqual(['Todos os bairros', 'Todas as categorias', 'Todas as situações'])
    expect(montar({}, { filtros: { de: HOJE, ate: HOJE } }).periodo).toBe('22/12/2026')
  })
  it('sem título, vale o do modelo', () => expect(montar({ titulo: '   ', modelo: 1 }).titulo).toBe('Fiscalização por bairro'))
  it('sem expiradas, as seis medidas do kit e nenhuma nota a mais', () => {
    const m = montar()
    expect(m.medidas.map(([, r]) => r)).toEqual(['Recebidas', 'Resolvidas', 'Taxa de resolução', 'Tempo médio', 'Em aberto', 'Em validação'])
    expect([m.notaDosIndicadores, m.notaDaComparacao]).toEqual(['', ''])
  })
  it('com expiradas, a coluna delas entra e o texto diz quantas são', () => {
    const m = montar({}, { atual: medidas(30, { expirados: 4, abertos: 11 }), anterior: medidas(20, { expirados: 1 }) })
    expect(m.medidas.at(-1)).toEqual(['expirados', 'Expiradas'])
    expect(m.notaDosIndicadores).toBe('Recebidas inclui 4 expiradas sem confirmação.')
    expect(m.notaDaComparacao).toBe('Recebidas inclui 4 expiradas sem confirmação. No período anterior, 1.')
  })
  it('com expiradas só no período anterior, a comparação diz só dele', () => {
    const m = montar({}, { anterior: medidas(20, { expirados: 1 }) })
    expect([m.notaDasExpiradas, m.notaDosIndicadores, m.notaDaComparacao]).toEqual(['', '', 'No período anterior, recebidas inclui 1 expirada sem confirmação.'])
  })
  it('com filtro de situação, diz por que não há taxa', () => {
    const m = montar({ situacao: 'aberto' }, { filtros: { de: '2026-11-23', ate: HOJE, situacao: 'aberto' }, atual: medidas(30, { taxa: null }) })
    expect(m.notaDosIndicadores).toBe('A taxa inclui todas as situações.')
  })
  it('"Sem bairro" é linha da tabela, e a soma fecha', () => {
    const m = montar()
    expect(m.bairros.map((b) => b.nome)).toEqual(['Centro', 'Eloy', 'Sem bairro'])
    expect(m.bairros.reduce((n, b) => n + b.atual.recebidos, 0)).toBe(m.total)
  })
  it('comparação: as datas do anterior; sem anterior válido ou com ele vazio, "Sem comparação" e o motivo', () => {
    expect(montar().comparacao).toEqual({ vale: true, periodo: '24/10/2026 a 22/11/2026', texto: '' })
    const ref = { modo: 'auto', valida: false, de: null, ate: null, motivo: 'antes_do_inicio' }
    expect(montar({}, { anterior: null, comparavel: false, motivo_sem_comparacao: 'antes_do_inicio', referencia: ref, inicio_dados: '2026-11-01' }).comparacao)
      .toEqual({ vale: false, periodo: null, texto: 'Sem comparação. O período anterior começa antes do primeiro registro (01/11/2026).' })
    expect(montar({}, { anterior: medidas(0), comparavel: false, motivo_sem_comparacao: 'base_zero' }).comparacao)
      .toEqual({ vale: false, periodo: '24/10/2026 a 22/11/2026', texto: 'Sem comparação. Nenhuma ocorrência no período anterior.' })
  })
  it('horários: a linha 0 é segunda e a coluna 0 é de 0h a 3h', () => {
    const horarios = Array.from({ length: 56 }, (_, i) => ({ dia: Math.floor(i / 8), faixa: i % 8, atual: i })).reverse()
    const { horarios: h } = montar({}, { horarios })
    expect([h[0].dia, h[6].dia, h[0].valores[7], h[6].valores[0]]).toEqual(['Seg', 'Dom', 7, 48])
  })
  it('tendência: o intervalo incompleto do começo é dito', () => {
    expect(montar().notaDaTendencia).toBe('')
    const t = { de: '2026-11-23', ate: '2026-11-24', parcial: true, atual: medidas(30) }
    expect(montar({}, { passo: 7, tendencia: [t] }).notaDaTendencia).toBe('O primeiro intervalo tem 2 de 7 dias.')
  })
  it('os blocos seguem as seções; sem o Mapa, a tabela fica no lugar dele uma vez só', () => {
    expect(montar().blocos).toEqual(['map', 'trend', 'categories', 'districts', 'compare', 'hours'])
    expect(montar({}, {}, { podeMapa: false }).blocos).toEqual(['districts', 'trend', 'categories', 'compare', 'hours'])
  })
  it('a conta que perdeu o Mapa no meio também fica com a tabela, com as linhas; com o Mapa, a seção não escolhida não aparece', () => {
    const c = cfg()
    usarModelo(c, 2) // mapa, sem a seção de bairros
    const ler = (com_pontos) => montarModelo({ cfg: c, nomes, podeMapa: true, resposta: respostaSo(secoesDoPedido(c, true), com_pontos ? {} : { mapa: { com_pontos: false, pontos: null, bairros: [] } }) })
    const sem = ler(false)
    expect([sem.blocos, sem.semMapa, sem.bairros.map((b) => b.nome)]).toEqual([['districts', 'trend', 'categories', 'compare'], true, ['Centro', 'Eloy', 'Sem bairro']])
    const com = ler(true)
    expect([com.blocos, com.semMapa]).toEqual([['map', 'trend', 'categories', 'compare'], false])
  })
})

describe('mapaDoModelo', () => {
  const quadrado = (x) => ({ type: 'Polygon', coordinates: [[[x, 0], [x + 1, 0], [x + 1, 1], [x, 0]]] })
  const contornos = { fontes: ['osm'], features: [1, 2, 3].map((i) => ({ geometry: quadrado(i), properties: { bairro_id: i } })) }
  const mapa = { com_pontos: true, pontos: [[-46.9, -23.2]], bairros: [{ bairro_id: null, nome: null, recebidos: 500, taxa: 10 }, { bairro_id: 1, nome: 'Centro', recebidos: 20, taxa: 100 }, { bairro_id: 2, nome: 'Eloy', recebidos: 4, taxa: 0 }] }
  it('"Sem bairro" não entra na escala, e o texto diz quantas ficaram fora', () => {
    const m = mapaDoModelo({ modo: 'districts', mapa, contornos })
    expect([m.maior, m.areas.map((a) => a.cor), m.fora]).toEqual([20, ['#025546', '#78dfa2'], '500 ocorrências sem bairro ficaram fora do mapa.'])
    expect(m.credito).toBe('Bairros: © OpenStreetMap (ODbL)')
  })
  it('bairro sem contorno também fica fora e é dito', () => {
    const r = { ...mapa, bairros: [...mapa.bairros.slice(1), { bairro_id: 9, nome: 'Longe', recebidos: 1, taxa: 0 }] }
    expect(mapaDoModelo({ modo: 'districts', mapa: r, contornos }).fora).toBe('1 ocorrência de bairro sem contorno ficou fora do mapa.')
    const dois = { ...mapa, bairros: [...mapa.bairros, { bairro_id: 9, nome: 'Longe', recebidos: 2, taxa: 0 }] }
    expect(mapaDoModelo({ modo: 'districts', mapa: dois, contornos }).fora).toBe('502 ocorrências sem bairro ou de bairro sem contorno ficaram fora do mapa.')
  })
  it('resolução: a cor é pela taxa de 0 a 100', () => {
    expect(mapaDoModelo({ modo: 'resolution', mapa, contornos }).areas.map((a) => a.cor)).toEqual(['#025546', '#c1f7d4'])
  })
  it('pontos e calor mostram todas: nada fica fora e não há contorno a creditar', () => {
    expect(mapaDoModelo({ modo: 'heat', mapa, contornos })).toMatchObject({ areas: [], fora: '', credito: '', pontos: [[-46.9, -23.2]] })
  })
})
