// A conta do simulador, nos limites exatos de cada regra: o último valor de um lado e o primeiro do outro. Os do servidor são
// app.exigir_precisao, ST_DWithin, app.chance_sorteio, sortear_pergunta, app.avaliar_pendente e app.avaliar_aberto; a idade é
// conferida no aparelho (presenca.js).
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { conferirLeitura } from '../presenca.js'
import { PADROES } from './metas.js'
import { agrupa, chances, consertado, decisaoDaPendencia, motivosDaRecusa, nivelDe, perguntaVenceu, podeReceber, publicadoVaiParaAnalise } from './simulador.js'

const r = PADROES

describe('presença', () => {
  const boa = { distancia: 10, precisao: 5, idade: 1 }
  it('vale até o limite, inclusive, nas três', () => {
    expect(motivosDaRecusa({ distancia: 150, precisao: 100, idade: 30 }, r)).toEqual([])
    expect(motivosDaRecusa({ ...boa, distancia: 151 }, r)).toEqual(['fora do raio'])
    expect(motivosDaRecusa({ ...boa, precisao: 101 }, r)).toEqual(['GPS impreciso'])
    expect(motivosDaRecusa({ ...boa, idade: 31 }, r)).toEqual(['leitura vencida'])
  })
  it('margem zero é leitura sem margem: recusada', () => { expect(motivosDaRecusa({ ...boa, precisao: 0 }, r)).toEqual(['GPS impreciso']) })
  it('diz todos os motivos, na ordem da tela', () => { expect(motivosDaRecusa({ distancia: 999, precisao: 999, idade: 999 }, r)).toEqual(['fora do raio', 'GPS impreciso', 'leitura vencida']) })
  it('a idade e a margem dão o mesmo que o aparelho', () => {
    for (const [precisao, idade] of [[100, 30], [101, 30], [100, 31], [0, 0], [1, 0]]) {
      const noAparelho = conferirLeitura({ precisao, instante: 1e6 - idade * 1000 }, { precisaoMaxM: 100, idadeMaxMs: 30000 }, 1e6) === ''
      expect(motivosDaRecusa({ distancia: 0, precisao, idade }, r).length === 0, `${precisao} m, ${idade} s`).toBe(noAparelho)
    }
  })
})

describe('agrupamento', () => {
  it('agrupa até o limite, inclusive', () => { expect([agrupa(40, r), agrupa(41, r)]).toEqual([true, false]) })
})

describe('chance de sorteio', () => {
  it('pendência nova: a inicial, e o dobro para a conta antiga com relato creditado', () => { expect(chances(6, { ...r, sorteio_chance_pct: 30 })).toEqual({ inicial: 30, ampliada: 60 }) })
  it('o dobro para no teto', () => { expect(chances(0, r)).toEqual({ inicial: 50, ampliada: 75 }) })
  it('no dia do limite a pendência tem 100%, sem o teto', () => {
    expect(chances(6, r)).toEqual({ inicial: 50, ampliada: 75 })
    expect(chances(7, r)).toEqual({ inicial: 100, ampliada: 100 })
  })
  it('chance zero continua zero; o dobro nunca passa de 100', () => {
    expect(chances(0, { ...r, sorteio_chance_pct: 0 })).toEqual({ inicial: 0, ampliada: 0 })
    expect(chances(0, { ...r, sorteio_chance_pct: 80, sorteio_chance_max_pct: 100 })).toEqual({ inicial: 80, ampliada: 100 })
  })
})

describe('perguntas', () => {
  it('o limite por pessoa para ao ser atingido', () => { expect([podeReceber(4, r), podeReceber(5, r)]).toEqual([true, false]) })
  it('a pergunta vence no minuto do prazo', () => { expect([perguntaVenceu(9, r), perguntaVenceu(10, r)]).toEqual([false, true]) })
})

describe('pendência', () => {
  const d = (sim, nao, x = {}) => decisaoDaPendencia({ sim, nao }, { ...r, ...x })
  it('publica com os votos do limite, e só com mais sim do que não', () => {
    expect([d(1, 0), d(2, 0), d(2, 1), d(3, 2)]).toEqual(['pendente', 'publicar', 'publicar', 'publicar'])
    expect(d(1, 1, { confirmacoes_sorteadas_publicar: 1 })).toBe('pendente')
  })
  it('dois de cada lado, sem publicar, vão para análise', () => {
    expect([d(2, 2), d(2, 3)]).toEqual(['analise', 'analise'])
    expect(d(3, 2, { confirmacoes_sorteadas_publicar: 5 })).toBe('analise')
  })
  it('descarta com os votos do limite e nenhum sim', () => { expect([d(0, 1), d(0, 2), d(1, 5)]).toEqual(['pendente', 'descartar', 'pendente']) })
})

describe('caso publicado', () => {
  it('vai para análise com as negativas seguidas do limite', () => { expect([publicadoVaiParaAnalise(2, r), publicadoVaiParaAnalise(3, r)]).toEqual([false, true]) })
  it('é consertado com as confirmações do limite', () => { expect([consertado(2, r), consertado(3, r)]).toEqual([false, true]) })
})

describe('nível do emblema', () => {
  const niveis = [[3, 0], [10, 3], [30, 8]]
  it('os dois critérios valem juntos, inclusive no limite', () => {
    expect([[2, 2], [3, 0], [10, 2], [10, 3], [30, 7], [30, 8]].map(([q, v]) => nivelDe(q, v, niveis))).toEqual([0, 1, 1, 2, 2, 3])
  })
})

it('o simulador não fala com o servidor', () => {
  const codigo = readFileSync(new URL('./simulador.js', import.meta.url), 'utf8')
  expect(codigo).not.toMatch(/\brpc\b|supabase|fetch|^import/m)
})
