// As regras da comparação de períodos: as mesmas de app.referencia_valida e app.estatisticas_comparar (migração 0700).
import { describe, expect, it } from 'vitest'
import { INDICADORES, conferirPeriodos, frasePeriodos, indicador, motivoDaReferencia, motivoDaVariacao, ordenarGrupos, paraReferencia, textoDaVariacao, textoDoValor } from './comparacao.js'

const HOJE = '2026-12-22'
const conferir = (x) => conferirPeriodos({ de: '2026-11-23', ate: HOJE, modo: 'auto', refDe: '', hoje: HOJE, inicioDados: '2025-12-23', ...x })

describe('o pedido de referência que vai ao servidor', () => {
  it('automática, desligada e manual, que anda junto com o período', () => {
    expect(paraReferencia(null, '2026-11-23')).toEqual({ modo: 'auto' })
    expect(paraReferencia(0, '2026-11-23')).toEqual({ modo: 'nenhum' })
    expect(paraReferencia(61, '2026-11-23')).toEqual({ modo: 'manual', de: '2026-09-23' })
  })
})

describe('conferir os dois períodos antes de aplicar', () => {
  it('automática: o período anterior de mesma duração', () => {
    expect(conferir({})).toMatchObject({ pronto: true, dias: 30, refDe: '2026-10-24', refAte: '2026-11-22', desloca: null, texto: 'Dois períodos de 30 dias, alinhados pelo primeiro dia.' })
  })
  it('automática antes do primeiro registro: aplica, e diz que fica sem comparação', () => {
    const r = conferir({ de: '2026-06-01', inicioDados: '2026-03-10' })
    expect(r).toMatchObject({ pronto: true, refDe: '', refAte: '', desloca: null })
    expect(r.texto).toBe('O período anterior começa antes do primeiro registro (10/03/2026). A análise fica sem comparação.')
  })
  it('a automática não tem o limite de 365 dias, como no servidor', () => {
    expect(conferir({ de: '2026-06-01', inicioDados: '2025-01-01' })).toMatchObject({ pronto: true, refDe: '2025-11-08' })
  })
  it('sem saber o primeiro registro, não inventa: o servidor decide', () => {
    expect(conferir({ inicioDados: undefined })).toMatchObject({ pronto: true, refDe: '2026-10-24' })
    expect(conferir({ inicioDados: null }).texto).toContain('Ainda não há registros.')
  })
  it('desligada', () => {
    expect(conferir({ modo: 'off' })).toMatchObject({ pronto: true, desloca: 0, refDe: '', texto: '30 dias de análise.' })
    expect(conferir({ modo: 'off', de: HOJE }).texto).toBe('1 dia de análise.')
  })
  it.each([
    ['sobreposta por um dia', '2026-10-25', false],
    ['encostada', '2026-10-24', true],
    ['no primeiro dia da janela de 365', '2025-12-23', true],
    ['um dia antes da janela', '2025-12-22', false],
    ['em branco', '', false],
  ])('manual %s', (_, refDe, pronto) => {
    const r = conferir({ modo: 'manual', refDe, inicioDados: '2025-01-01' })
    expect(r.pronto).toBe(pronto)
    if (!pronto) expect(r.texto).toBe('A referência precisa terminar antes do período principal e caber nos 365 dias disponíveis. Reduza o período ou selecione “Sem comparação”.')
  })
  it('manual: a mesma duração, e o recuo em dias', () => {
    expect(conferir({ modo: 'manual', refDe: '2026-09-23' })).toMatchObject({ desloca: 61, refDe: '2026-09-23', refAte: '2026-10-22' })
  })
  it('manual antes do primeiro registro: não aplica, e diz a data', () => {
    const r = conferir({ modo: 'manual', refDe: '2026-02-01', inicioDados: '2026-03-10' })
    expect([r.pronto, r.texto]).toEqual([false, 'A referência começa antes do primeiro registro (10/03/2026). Escolha outra data ou selecione “Sem comparação”.'])
  })
  it.each([['', HOJE], ['2026-12-23', HOJE], ['2026-12-20', '2026-12-19'], ['2025-12-22', HOJE], ['2026-12-01', '2026-12-23']])('período principal %s a %s não vale', (de, ate) => {
    expect(conferir({ de, ate })).toMatchObject({ pronto: false, texto: 'Confira as datas do período principal.' })
  })
})

describe('valores e variações', () => {
  it('os indicadores na ordem do kit, e as expiradas, que ele não tem', () => {
    expect(INDICADORES.map((i) => i.nome)).toEqual(['Ocorrências recebidas', 'Taxa de resolução', 'Tempo mediano', 'Participantes', 'Tempo médio', 'Em aberto', 'Em validação', 'Resolvidos', 'Expiradas'])
  })
  it('unidade de cada um; sem valor é travessão, nunca zero', () => {
    expect([['recebidos', 1205], ['taxa', 50.2], ['mediana_dias', 1], ['media_dias', 6.3], ['taxa', null], ['recebidos', 0]].map(([k, v]) => textoDoValor(k, v))).toEqual(['1.205', '50,2%', '1 dia', '6,3 dias', '—', '0'])
  })
  it('% nas contagens, p.p. na taxa, d nos tempos', () => {
    expect([['recebidos', 30.9], ['taxa', -11.2], ['mediana_dias', -1], ['participantes', 0]].map(([k, v]) => textoDaVariacao(k, v))).toEqual(['+30,9%', '-11,2 p.p.', '-1 d', '0%'])
  })
  it('sem variação é "Sem comparação", nunca 0%', () => {
    for (const v of [null, undefined]) expect(textoDaVariacao('recebidos', v)).toBe('Sem comparação')
  })
  it('o motivo de cada variação que falta', () => {
    const r = { referencia: { valida: true }, filtros: { situacao: null }, inicio_dados: '2026-03-10' }
    expect(motivoDaVariacao('recebidos', { recebidos: 'base_zero' }, r)).toBe('Este indicador é zero na referência.')
    expect(motivoDaVariacao('taxa', { taxa: 'sem_valor' }, r)).toBe('Este indicador não tem valor em pelo menos um dos períodos.')
    expect(motivoDaVariacao('taxa', { taxa: 'sem_valor' }, { ...r, filtros: { situacao: 'aberto' } })).toBe('A taxa inclui todas as situações.')
    expect(motivoDaVariacao('recebidos', {}, { ...r, referencia: { valida: false, modo: 'auto', motivo: 'antes_do_inicio' } })).toBe('O período anterior começa antes do primeiro registro (10/03/2026).')
  })
  it('por que a referência não vale: um texto para cada motivo do servidor', () => {
    const t = (motivo, modo = 'manual', inicio = '2026-03-10') => motivoDaReferencia({ modo, valida: false, motivo }, inicio)
    expect(t('desligada', 'nenhum')).toBe('Comparação desativada.')
    expect(t('antes_do_inicio')).toBe('A referência começa antes do primeiro registro (10/03/2026).')
    expect(t('antes_do_inicio', 'auto', null)).toBe('Ainda não há registros.')
    expect(t('fora_dos_365_dias')).toBe('Referência indisponível no histórico de 365 dias.')
    expect(t('sobreposta')).toBe('A referência precisa terminar antes do período principal.')
    expect(t('duracao_diferente')).toBe('A referência precisa ter a mesma duração do período principal.')
    expect(motivoDaReferencia({ valida: true }, null)).toBe('')
  })
  it('datas dos dois períodos', () => {
    expect(frasePeriodos('2026-11-23', HOJE)).toBe('23/11/2026 – 22/12/2026')
    expect(frasePeriodos(HOJE, HOJE)).toBe('22/12/2026')
  })
  it('ordena pelo indicador: sem valor no fim, empate pelo total e depois pela ordem do servidor', () => {
    const g = (n, taxa, recebidos) => ({ n, atual: { taxa, recebidos } })
    const l = [g('a', null, 9), g('b', 0, 1), g('c', 50, 2), g('d', 50, 4), g('e', 50, 4)]
    expect(ordenarGrupos(l, 'taxa').map((x) => x.n)).toEqual(['d', 'e', 'c', 'b', 'a'])
    expect(l[0].n).toBe('a')
    expect(indicador('taxa').titulo).toBe('Taxa de resolução')
  })
})
