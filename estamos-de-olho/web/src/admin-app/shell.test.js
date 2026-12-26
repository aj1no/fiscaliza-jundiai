import { afterEach, describe, expect, it, vi } from 'vitest'
import { criarDocumentoFalso } from '../teste/dom-falso.js'
import { contagemNoItem, escolherOpcao } from './shell.js'

afterEach(() => vi.unstubAllGlobals())

describe('filtro com um valor que veio do endereço', () => {
  const montar = () => {
    vi.stubGlobal('document', criarDocumentoFalso())
    const s = document.createElement('select')
    Object.defineProperty(s, 'options', { get: () => s.children })
    for (const v of ['', 'aberto']) s.append(Object.assign(document.createElement('option'), { value: v }))
    return s
  }
  const valores = (s) => s.options.map((o) => o.value)
  it('a opção existe só enquanto está escolhida: "recusado" não fica para a Visão geral', () => {
    const s = montar()
    escolherOpcao(s, 'recusado', 'Recusado')
    expect([valores(s), s.value, s.options[2].textContent]).toEqual([['', 'aberto', 'recusado'], 'recusado', 'Recusado'])
    escolherOpcao(s, 'recusado', 'Recusado')
    expect(valores(s)).toEqual(['', 'aberto', 'recusado'])
    escolherOpcao(s, null)
    expect([valores(s), s.value]).toEqual([['', 'aberto'], ''])
  })
  it('opção do catálogo nunca é tirada', () => {
    const s = montar()
    escolherOpcao(s, 'aberto', 'x')
    escolherOpcao(s, null)
    expect(valores(s)).toEqual(['', 'aberto'])
  })
})

describe('contagem no menu', () => {
  it('entra só na Moderação, também no nome lido, e some com zero ou sem número', () => {
    vi.stubGlobal('document', criarDocumentoFalso())
    const a = document.createElement('a')
    contagemNoItem(a, 'Moderação', 1500)
    expect([a.querySelector('em').textContent, a.getAttribute('aria-label')]).toEqual(['1.500', 'Moderação, 1.500 pendências'])
    contagemNoItem(a, 'Moderação', 1)
    expect(a.getAttribute('aria-label')).toBe('Moderação, 1 pendência')
    for (const n of [0, null]) {
      contagemNoItem(a, 'Moderação', n)
      expect([a.querySelector('em'), a.getAttribute('aria-label')]).toEqual([null, 'Moderação'])
    }
  })
})
