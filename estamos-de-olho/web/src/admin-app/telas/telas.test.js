import { describe, expect, it } from 'vitest'
import { ordenarEquipe } from './administradores.js'
import { mudancasDe } from './historico.js'

describe('ordem da equipe', () => {
  it('como no kit: o dono e depois a ordem de cadastro, não a alfabética do servidor', () => {
    const m = (nome, criadoEm, proprietario = false) => ({ nome, criadoEm, proprietario })
    const doServidor = [m('Dono', '2026-12-03T10:00:00+00:00', true), m('Bruno', '2026-12-02T10:00:00.5+00:00'), m('Camila', '2026-12-01T10:00:00+00:00'), m('Luísa', '2026-12-02T10:00:00.7+00:00')]
    expect(ordenarEquipe(doServidor).map((x) => x.nome)).toEqual(['Dono', 'Camila', 'Bruno', 'Luísa'])
  })
})

describe('mudanças do histórico', () => {
  it('a situação do problema sai com os rótulos do app, não com o código do banco', () => {
    expect(mudancasDe({ status: 'pendente' }, { status: 'aberto' })).toEqual([['Situação', 'Em validação', 'Em aberto']])
  })
})
