// O tempo de uma penalidade, sempre pela hora do servidor, e os textos de erro das penalidades.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { escolhaDasPenalidades, noAr, proporcao, restante, verPenalidades } from './penalidade.js'
import { mensagemDe } from './erros.js'
import { desmontarTudo } from './sessao.js'

const MIN = 60000
const H = 60 * MIN
const D = 24 * H
afterEach(() => { desmontarTudo(); vi.unstubAllGlobals() })

describe('tempo restante', () => {
  it('dias e horas, horas e minutos, ou minutos; o minuto começado conta', () => {
    expect([5 * D + 16 * H, 45 * D, 4 * H + 5 * MIN, 59 * MIN + 1, MIN, 1].map(restante)).toEqual(['5 d 16 h', '45 d 0 h', '4 h 5 min', '1 h 0 min', '1 min', '1 min'])
  })
  it('passou da hora: expirada, nunca zero nem negativo', () => {
    expect([0, -5].map(restante)).toEqual(['Expirada', 'Expirada'])
  })
  it('a barra é a parte que falta, entre 0 e 1', () => {
    const p = { inicio: '2026-12-20T12:00:00Z', termina_em: '2026-12-30T12:00:00Z' }
    expect([Date.parse('2026-12-25T12:00:00Z'), Date.parse('2026-12-19T12:00:00Z'), Date.parse('2027-01-19T12:00:00Z')].map((t) => proporcao(p, t))).toEqual([0.5, 1, 0])
  })
  it('a hora do servidor continua andando, mesmo com o relógio do aparelho errado', () => {
    let local = Date.parse('2020-01-01T00:00:00Z')
    const agora = noAr('2026-12-22T18:30:00Z', () => local)
    local += 90000
    expect(new Date(agora()).toISOString()).toBe('2026-12-22T18:31:30.000Z')
  })
})

it('"Ver penalidades da conta" leva à tela já na conta; a troca de conta esquece', () => {
  vi.stubGlobal('location', { hash: '#moderacao' })
  Object.assign(escolhaDasPenalidades, { aba: 'revertidas', ordem: 'vencimento' })
  verPenalidades('abcdef12-0000-0000-0000-000000000000')
  expect([location.hash, escolhaDasPenalidades.busca, escolhaDasPenalidades.aba]).toEqual(['#penalidades', '#abcdef12', 'ativas'])
  desmontarTudo()
  expect([escolhaDasPenalidades.busca, escolhaDasPenalidades.ordem]).toEqual(['', 'recentes'])
})

describe('textos de erro próprios', () => {
  const generico = mensagemDe('codigo_que_nao_existe')
  it('dias, já penalizada e penalidade que mudou', () => {
    expect(mensagemDe('dias_invalidos')).toMatch(/1 a 365/)
    expect(mensagemDe('ja_penalizada')).toMatch(/já .*penalidade/i)
    expect(mensagemDe('penalidade_mudou')).toMatch(/já terminou ou foi alterada/)
    for (const c of ['dias_invalidos', 'ja_penalizada', 'penalidade_mudou']) expect(mensagemDe(c)).not.toBe(generico)
  })
  it('pessoa da equipe: vale para observar, suspender e banir', () => {
    expect(mensagemDe('alvo_da_equipe')).toMatch(/pessoa da equipe/)
    expect(mensagemDe('alvo_da_equipe')).toMatch(/suspensa nem banida/)
    expect(mensagemDe('alvo_da_equipe')).toMatch(/observação/)
  })
})
