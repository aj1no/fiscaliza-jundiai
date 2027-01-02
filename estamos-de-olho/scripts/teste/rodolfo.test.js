import { describe, expect, it } from 'vitest'
import { horasAtrasDoMaisNovo, montarHistorico, semanaLocal } from './rodolfo.mjs'

const HORA = 3600000
const DIA = 24 * HORA

// Exemplos de conta/perfil.js (o par é total e semanas distintas) por categoria publicada.
const POR_CATEGORIA = {
  buraco: [23, 6], mato_alto: [8, 4], iluminacao: [2, 1], lixo_entulho: [30, 8], calcada: [1, 1],
  vazamento_esgoto: [3, 2], outros: [1, 1],
}

// Um instante por dia da semana, de madrugada e perto da meia-noite (São Paulo), e uma virada de ano.
const INSTANTES = []
for (let d = 0; d < 7; d++) {
  INSTANTES.push(Date.parse('2026-12-14T01:00:00-03:00') + d * DIA)
  INSTANTES.push(Date.parse('2026-12-14T23:30:00-03:00') + d * DIA)
}
INSTANTES.push(Date.parse('2027-01-02T10:00:00-03:00'))

const semanas = (lista) => new Set(lista.map((t) => semanaLocal(t))).size

describe('semanaLocal', () => {
  it('segunda 00:00 em São Paulo abre a semana; domingo 23:59 fica na anterior', () => {
    const segunda = Date.parse('2026-12-14T00:00:00-03:00')
    expect(semanaLocal(segunda)).toBe(segunda)
    expect(semanaLocal(segunda - 60000)).toBe(segunda - 7 * DIA)
    expect(semanaLocal(Date.parse('2027-01-03T12:00:00-03:00'))).toBe(Date.parse('2026-12-28T00:00:00-03:00'))
  })
})

describe('horasAtrasDoMaisNovo', () => {
  const datas = (criado) => montarHistorico(criado).filter((i) => i.rodolfoEm != null).sort((a, b) => b.rodolfoEm - a.rodolfoEm)
    .slice(0, 4).map((i) => new Date(i.rodolfoEm).toISOString())
  it('dá os mesmos intervalos com a base feita agora ou há dias', () => {
    for (const idade of [0, 1, 5.5, 24 * 30]) {
      expect(horasAtrasDoMaisNovo(datas(Date.now() - idade * HORA))).toEqual([0, 22, 70, 118])
    }
  })
  it('um relato fora do lugar aparece', () => {
    const d = datas(Date.now())
    d[2] = new Date(Date.parse(d[2]) - 3 * HORA).toISOString()
    expect(horasAtrasDoMaisNovo(d)).toEqual([0, 22, 73, 118])
  })
})

describe.each(INSTANTES.map((t) => [new Date(t).toISOString(), t]))('montarHistorico em %s', (_, agora) => {
  const itens = montarHistorico(agora)
  const meus = itens.filter((i) => i.rodolfoEm != null).sort((a, b) => b.rodolfoEm - a.rodolfoEm)
  const publicados = meus.filter((i) => i.status !== 'pendente')

  it('71 relatos, 45 resolvidos e os 3 pendentes da referência', () => {
    expect(meus).toHaveLength(71)
    expect(meus.filter((i) => i.status === 'resolvido')).toHaveLength(45)
    expect(meus.filter((i) => i.status === 'pendente').map((i) => [i.categoria, (agora - i.rodolfoEm) / DIA]))
      .toEqual([['iluminacao', 1], ['arvore', 6], ['sinalizacao', 9]])
  })

  it('os 4 primeiros: buraco aberto há 2 h, iluminação pendente ontem, mato resolvido há 3 dias, lixo há 5', () => {
    expect(meus.slice(0, 4).map((i) => [i.categoria, i.status, (agora - i.rodolfoEm) / HORA]))
      .toEqual([['buraco', 'aberto', 2], ['iluminacao', 'pendente', 24], ['mato_alto', 'resolvido', 72],
        ['lixo_entulho', 'resolvido', 120]])
  })

  it('totais e semanas distintas de cada categoria batem com os exemplos', () => {
    const obtido = {}
    for (const c of Object.keys(POR_CATEGORIA)) {
      const ts = publicados.filter((i) => i.categoria === c).map((i) => i.rodolfoEm)
      obtido[c] = [ts.length, semanas(ts)]
    }
    expect(obtido).toEqual(POR_CATEGORIA)
    expect(publicados.filter((i) => ['arvore', 'sinalizacao'].includes(i.categoria))).toHaveLength(0)
  })

  it('fiscal: 21 relatos e 4 categorias no bairro 0; os outros bairros ficam abaixo de 21', () => {
    const doBairro = (b) => publicados.filter((i) => i.bairro === b)
    expect(doBairro(0)).toHaveLength(21)
    expect(new Set(doBairro(0).map((i) => i.categoria)).size).toBe(4)
    for (const b of [1, 2, 3]) expect(doBairro(b).length).toBeLessThan(21)
  })

  it('confirmador 10 em 3 semanas e pioneiro 6 em 3 semanas', () => {
    const conf = itens.filter((i) => i.confirmacaoEm != null)
    expect(conf).toHaveLength(10)
    expect(conf.every((i) => i.rodolfoEm == null && i.status === 'resolvido')).toBe(true)
    expect(semanas(conf.map((i) => i.resolvidoEm))).toBe(3)
    const pion = publicados.filter((i) => i.pioneiro === 'rodolfo')
    expect(pion).toHaveLength(6)
    expect(semanas(pion.map((i) => i.rodolfoEm))).toBe(3)
    expect(pion.every((i) => i.vizinhoEm > i.rodolfoEm)).toBe(true)
    expect(publicados.filter((i) => i.pioneiro === 'vizinho').every((i) => i.vizinhoEm < i.rodolfoEm)).toBe(true)
  })

  it('tudo no passado, em ordem: criado, publicado, resolvido', () => {
    for (const i of itens) {
      const datas = [i.criadoEm, i.publicadoEm, i.resolvidoEm].filter((t) => t != null)
      expect(datas).toEqual([...datas].sort((a, b) => a - b))
      expect(Math.max(...datas, i.rodolfoEm ?? 0, i.vizinhoEm ?? 0, i.confirmacaoEm ?? 0)).toBeLessThan(agora)
    }
  })
})
