import { afterEach, describe, expect, it, vi } from 'vitest'
import { criarDocumentoFalso } from '../teste/dom-falso.js'
import { escolherOpcao } from './shell.js'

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
