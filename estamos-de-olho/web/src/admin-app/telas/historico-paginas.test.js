// Histórico de atividades: Anterior e Próxima com cliques rápidos, antes de a página chegar.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { assentar, instalarDom } from '../../teste/dom-painel.js'

vi.mock('../icones.js', () => ({ icone: () => document.createElement('svg') }))
vi.mock('../shell.js', () => ({ modelo: (id) => {
  const f = document.createElement('div')
  if (id !== 'tpl-historico') return f
  for (const [tag, nome] of [['select', 'au-person'], ['select', 'au-kind'], ['select', 'au-period'], ['input', 'au-query'], ['input', 'au-start'], ['input', 'au-end'], ['div', 'au-dates'], ['span', 'au-count'], ['div', 'au-events']]) {
    const e = document.createElement(tag); e.id = nome; e.value = ''; e.options = []; f.append(e)
  }
  for (const c of ['au-nav', 'au-detail']) { const e = document.createElement('div'); e.className = c; f.append(e) }
  return f
} }))
const { montarHistorico } = await import('./historico.js')

let pedidas, raiz, tela
beforeEach(() => { pedidas = []; instalarDom() })
afterEach(() => { tela?.dispose?.(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

it('cliques rápidos nas setas nunca saem de 1 a última', async () => {
  raiz = document.createElement('div')
  const cabecalho = document.createElement('div')
  document.body.append(raiz, cabecalho)
  tela = montarHistorico({
    raiz, cabecalho, cliente: {}, can: () => true, avisar() {}, sessao: { agora: '2026-12-22T15:00:00Z' }, rota: { params: {} },
    dados: { rpc: async (nome, a) => { if (nome !== 'admin_auditoria_listar') return { membros: [] }; pedidas.push(a.p_pagina); return { itens: [], total: 12 } } },
  })
  await assentar()
  const clicar = async (id) => {
    const target = raiz.querySelector('button#' + id)
    target.closest = () => target
    for (let i = 0; i < 3; i++) raiz.disparar('click', { target })
    await assentar()
  }
  await clicar('au-next')
  await clicar('au-prev')
  expect(pedidas).toEqual([1, 2, 2, 2, 1, 1, 1])
})
