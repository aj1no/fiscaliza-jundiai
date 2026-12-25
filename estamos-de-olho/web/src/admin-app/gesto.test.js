// Um gesto só (clique duplo, toque duplo, Enter segurado) não atravessa duas etapas.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { instalarDom } from '../teste/dom-painel.js'
import { criarGesto } from './gesto.js'

describe('criarGesto', () => {
  let form, agora, g
  beforeEach(() => { instalarDom(); form = document.createElement('form'); agora = 1000; g = criarGesto(form, () => agora) })
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })
  it('logo depois da etapa não vale; passado o intervalo, vale', () => {
    expect(g.vale({ detail: 1, timeStamp: 1200 })).toBe(false)
    expect(g.vale({ detail: 1, timeStamp: 1800 })).toBe(true)
    agora = 5000; g.nova()
    expect(g.vale({ detail: 0, timeStamp: 5300 })).toBe(false)
  })
  it('o segundo clique de um clique duplo nunca vale, por mais lento que seja', () => {
    expect(g.vale({ detail: 2, timeStamp: 9000 })).toBe(false)
  })
  it('vale a hora do clique, e não a de quando a página o tratou', () => {
    agora = 9000
    expect(g.vale({ detail: 1, timeStamp: 1100 })).toBe(false)
  })
  it('escrever é outro gesto: libera na hora', () => {
    form.disparar('input')
    expect(g.vale({ detail: 1, timeStamp: 1010 })).toBe(true)
  })
  it('Enter segurado não aciona botão nem envia; no motivo, quebra linha', () => {
    const tecla = (tag, extra = {}) => { const preventDefault = vi.fn(); form.disparar('keydown', { key: 'Enter', repeat: true, target: { tagName: tag }, preventDefault, ...extra }); return preventDefault.mock.calls.length }
    expect([tecla('BUTTON'), tecla('INPUT'), tecla('TEXTAREA'), tecla('BUTTON', { repeat: false })]).toEqual([1, 1, 0, 0])
  })
})
