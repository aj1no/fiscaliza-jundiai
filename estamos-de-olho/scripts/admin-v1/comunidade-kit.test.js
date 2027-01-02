// As contas do servidor no formato do kit: o que a referência dos pares 16 a 19 desenha.
import { expect, it } from 'vitest'
import { comunidadeParaOKit } from './comunidade-kit.mjs'

const ID = 'ca86f71b-0000-0000-0000-000000000000'
const conta = (extra = {}) => ({
  conta_id: ID, apelido: 'ana', criado_em: '2026-12-01T02:30:00Z', situacao: 'regular', emblemas: 1, penalidades: 0,
  livro: [{ codigo: 'pioneiro', nivel: 2, total: 12, variedade: 3 }, { codigo: 'confirmador', nivel: 0, total: 1, variedade: 1 }],
  atividades: [{ protocolo: 43785, tipo: 'apoio', criado_em: '2026-12-22T18:27:00Z' }, { protocolo: 43000, tipo: 'confirmacao', criado_em: '2026-12-21T02:30:00Z' }], ...extra,
})
const banco = (extra = {}) => ({ agora: '2026-12-22T18:30:00Z', total: 1864, resumo: { contas: 1864 }, contas: [conta()], perfil: { moderacao: { alertas: [], item_fila: null }, penalidades: { total: 0 } }, autores: { 'JO-43785': '97a8e1e4-0000-0000-0000-000000000000' }, ...extra })

it('número, avatar e datas no dia de Jundiaí; tipos e emblemas como o kit os lê', () => {
  const r = comunidadeParaOKit(banco())
  expect([r.total, r.autores]).toEqual([1864, { 'JO-43785': '97a8e1e4' }])
  expect(r.contas[0]).toMatchObject({ user: 'ca86f71b', cor: 0xca86f71b % 5, iniciais: 'A', name: 'ana', state: 'Regular', since: 22, penalties: 0 })
  expect(r.contas[0].events).toEqual([{ id: 'JO-43785', type: 1, i: 0, m: 927 }, { id: 'JO-43000', type: 2, i: 2, m: 1410 }])
  expect(r.contas[0].badges[0]).toEqual({ codigo: 'pioneiro', nivel: 2, count: 12, diversity: 3 })
})
it('o que o kit não sabe mostrar, ou não bate, é erro, e não outro desenho', () => {
  expect(() => comunidadeParaOKit(banco({ agora: '2026-12-22T18:31:00Z' }))).toThrow('fora da hora')
  expect(() => comunidadeParaOKit(banco({ contas: [conta({ apelido: null })] }))).toThrow('não tem como mostrar')
  expect(() => comunidadeParaOKit(banco({ contas: [conta({ emblemas: 2 })] }))).toThrow('não batem')
  expect(() => comunidadeParaOKit(banco({ perfil: { moderacao: { alertas: [{}] }, penalidades: { total: 0 } } }))).toThrow('tem moderação')
})
