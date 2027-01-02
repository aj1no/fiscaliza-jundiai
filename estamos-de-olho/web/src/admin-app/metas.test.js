// O rascunho das regras e das metas: a mesma validação do servidor (app.config_faixas e app.conferir_metas), com as mensagens do kit.
import { describe, expect, it } from 'vitest'
import { ORDEM, SELOS } from '../selos.js'
import { FAIXAS, METAS } from '../teste/massa-config.js'
import { METAS_PADRAO, ORDEM_DO_PAINEL, PADROES, chaveDaMeta, comUnidade, diferencas, errosDoRascunho, nomeDaChave, padroes, pedidoDe, planificar, rebasear } from './metas.js'

const base = planificar(PADROES, METAS)
const com = (m) => ({ ...base, ...m })
const erros = (m) => errosDoRascunho(com(m), FAIXAS)
const luz = (i, j) => chaveDaMeta('luz_na_rua', i, j)
const fiscal = (i, j) => chaveDaMeta('fiscal_do_bairro', i, j)

describe('o rascunho', () => {
  it('tem as 13 regras e as 37 metas', () => { expect(Object.keys(base)).toHaveLength(13 + 2 * 37) })
  it('a ordem dos emblemas é a do kit, com os 13 do app', () => { expect([...ORDEM_DO_PAINEL].sort()).toEqual([...ORDEM].sort()) })
  it('os padrões cobrem todas as chaves', () => {
    expect(padroes()).toEqual(base)
    expect(Object.keys(METAS_PADRAO).sort()).toEqual([...ORDEM].sort())
  })
  it('uma chave do servidor fora das 13 não entra', () => { expect(planificar({ ...PADROES, relatos_para_publicar: 3 }, METAS)).toEqual(base) })
})

describe('regras', () => {
  it('os padrões não têm erro', () => { expect(erros({})).toEqual({}) })
  it('a faixa é a do servidor, inclusive nas pontas', () => {
    expect(erros({ raio_presenca_m: 1 })).toEqual({})
    expect(erros({ raio_presenca_m: 500 })).toEqual({})
    for (const v of [0, 501, 1.5, null, NaN]) expect(erros({ raio_presenca_m: v })).toEqual({ raio_presenca_m: 'Use um inteiro de 1 a 500.' })
    expect(erros({ confirmacoes_para_resolver: 1 })).toEqual({ confirmacoes_para_resolver: 'Use um inteiro de 2 a 50.' })
    expect(erros({ sorteio_validade_min: 1441 })).toEqual({ sorteio_validade_min: 'Use um inteiro de 1 a 1.440.' })
  })
  it('o teto não fica abaixo da chance; igual vale', () => {
    expect(erros({ sorteio_chance_max_pct: 49 })).toEqual({ sorteio_chance_max_pct: 'O teto deve ser igual ou superior à chance inicial.' })
    expect(erros({ sorteio_chance_max_pct: 50 })).toEqual({})
    expect(Object.keys(erros({ sorteio_chance_pct: 76 }))).toEqual(['sorteio_chance_max_pct'])
  })
})

describe('metas', () => {
  const Q = 'A quantidade deve ser positiva e crescer a cada nível.'
  const V = 'A variedade não pode diminuir nem superar a quantidade.'
  it('a quantidade é inteira, positiva e cresce', () => {
    expect(erros({ [luz(0, 0)]: 0 })).toEqual({ [luz(0, 0)]: Q })
    expect(erros({ [luz(1, 0)]: 3 })).toEqual({ [luz(1, 0)]: Q })
    expect(erros({ [luz(1, 0)]: 4 })).toEqual({})
    expect(erros({ [luz(2, 0)]: 2147483648 })).toEqual({ [luz(2, 0)]: Q })
    expect(erros({ [luz(2, 0)]: null })).toEqual({ [luz(2, 0)]: Q, [luz(2, 1)]: V })
  })
  it('a variedade vai de 0 à quantidade e não diminui', () => {
    expect(erros({ [luz(0, 1)]: 3 })).toEqual({})
    expect(erros({ [luz(0, 1)]: 4 })).toEqual({ [luz(0, 1)]: V, [luz(1, 1)]: V })
    expect(erros({ [luz(0, 1)]: -1 })).toEqual({ [luz(0, 1)]: V })
    expect(erros({ [luz(2, 1)]: 3 })).toEqual({})
    expect(erros({ [luz(2, 1)]: 2 })).toEqual({ [luz(2, 1)]: V })
  })
  it('no Fiscal do bairro, até as 9 categorias', () => {
    expect(erros({ [fiscal(2, 1)]: 9 })).toEqual({})
    expect(erros({ [fiscal(2, 1)]: 10 })).toEqual({ [fiscal(2, 1)]: 'A variedade não pode diminuir nem superar a quantidade ou as 9 categorias.' })
  })
})

describe('o que muda', () => {
  it('diferenças na ordem da tela', () => { expect(diferencas(base, com({ [luz(0, 0)]: 4, raio_presenca_m: 180 }))).toEqual(['raio_presenca_m', luz(0, 0)]) })
  it('o pedido leva só o que mudou; o emblema, com os três níveis', () => {
    expect(pedidoDe(base, com({ raio_presenca_m: 180 }))).toEqual({ p_valores: { raio_presenca_m: 180 }, p_metas: null })
    expect(pedidoDe(base, com({ [luz(0, 0)]: 4 }))).toEqual({ p_valores: null, p_metas: [{ codigo: 'luz_na_rua', niveis: [{ q: 4, v: 0 }, { q: 10, v: 3 }, { q: 30, v: 8 }] }] })
  })
  it('depois de outra pessoa salvar, fica o que eu mudei sobre os valores novos', () => {
    const novo = com({ raio_presenca_m: 200, idade_max_s: 40 })
    expect(rebasear(base, com({ raio_presenca_m: 180, [luz(0, 0)]: 4 }), novo)).toEqual({ ...novo, raio_presenca_m: 180, [luz(0, 0)]: 4 })
  })
  it('nomes do kit', () => {
    expect([nomeDaChave('raio_presenca_m', FAIXAS), nomeDaChave(luz(0, 0), FAIXAS), nomeDaChave(luz(1, 1), FAIXAS), nomeDaChave(fiscal(2, 1), FAIXAS)])
      .toEqual(['Raio de presença', `${SELOS.luz_na_rua.nome} · N1 · quantidade`, 'Luz na rua · N2 · semanas', 'Fiscal do bairro · N3 · categorias'])
  })
  it('a unidade concorda com o número', () => {
    expect([[1, 'votos'], [2, 'votos'], [1, 'dias'], [1, 'vezes'], [1, 'm'], [0, 'votos'], [null, 'dias']].map(([n, u]) => comUnidade(n, u))).toEqual(['voto', 'votos', 'dia', 'vez', 'm', 'votos', 'dias'])
  })
})
