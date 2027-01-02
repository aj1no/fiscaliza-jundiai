import { describe, expect, it } from 'vitest'
import { ordenarEquipe } from './administradores.js'
import { readFileSync } from 'node:fs'
import { FASES, mudancasDe, rotuloDaAtividade, TIPOS } from './historico.js'
import { ICONES } from '../icones.js'

describe('ordem da equipe', () => {
  it('como no kit: o dono e depois a ordem de cadastro, não a alfabética do servidor', () => {
    const m = (nome, criadoEm, proprietario = false) => ({ nome, criadoEm, proprietario })
    const doServidor = [m('Dono', '2026-12-03T10:00:00+00:00', true), m('Bruno', '2026-12-02T10:00:00.5+00:00'), m('Camila', '2026-12-01T10:00:00+00:00'), m('Luísa', '2026-12-02T10:00:00.7+00:00')]
    expect(ordenarEquipe(doServidor).map((x) => x.nome)).toEqual(['Dono', 'Camila', 'Bruno', 'Luísa'])
  })
})

describe('fase da atividade', () => {
  it('as etiquetas usam só valores que o banco grava', () => {
    const sql = readFileSync(new URL('../../../../supabase/migrations/20261222000100_admin_modelo.sql', import.meta.url), 'utf8')
    const doBanco = [.../check \(fase in \(([^)]*)\)\)/.exec(sql)[1].matchAll(/'(\w+)'/g)].map((m) => m[1])
    expect(doBanco).toContain('solicitada')
    expect(Object.keys(FASES).filter((f) => !doBanco.includes(f))).toEqual([])
    expect(FASES.solicitada).toBe('Solicitada')
  })
})

describe('mudanças do histórico', () => {
  it('a situação do problema sai com os rótulos do app, não com o código do banco', () => {
    expect(mudancasDe({ status: 'pendente' }, { status: 'aberto' })).toEqual([['Situação', 'Em validação', 'Em aberto']])
    // a devolução aos moradores (0560)
    expect(mudancasDe({ situacao: 'validacao' }, { situacao: 'aberto', ocorrencias_mudaram: 2, pessoas: 3, pontos: 1035 })).toEqual([
      ['Situação', 'Em validação', 'Em aberto'], ['Ocorrências que mudaram de situação', '—', '2'], ['Pessoas que receberam pontos', '—', '3'], ['Pontos recebidos', '—', '1.035']])
  })
})

describe('tipos do histórico', () => {
  it('todo ícone existe no painel, e o fim de uma suspensão no prazo tem rótulo', () => {
    expect(Object.values(TIPOS).map(([, , ic]) => ic).filter((ic) => !ICONES.includes(ic))).toEqual([])
    expect(rotuloDaAtividade({ acao: 'expiracao' })).toBe('Suspensão encerrada')
  })
})
