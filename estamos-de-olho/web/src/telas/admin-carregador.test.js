import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { criarCarregadorAdmin, FALHA_AO_CARREGAR_ADMIN } from './admin-carregador.js'

// DOM mínimo: só o que o aviso usa.
const elemento = (tag = 'div') => ({
  tag, className: '', textContent: '', filhos: [], ouvintes: {}, atributos: {},
  append(...f) { this.filhos.push(...f) },
  replaceChildren(...f) { this.filhos = f },
  setAttribute(k, v) { this.atributos[k] = v },
  addEventListener(t, fn) { this.ouvintes[t] = fn },
})
const esperar = () => new Promise((r) => setTimeout(r, 0))
const textos = (e) => [e.textContent, ...e.filhos.flatMap(textos)].join(' ')
const achar = (e, tag) => (e.tag === tag ? e : e.filhos.map((f) => achar(f, tag)).find(Boolean))

let erro
beforeEach(() => {
  globalThis.document = { createElement: elemento }
  erro = vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => { delete globalThis.document; erro.mockRestore() })

describe('carregador do #/admin antigo', () => {
  it('monta quando o pedaço chega e devolve a desmontagem', async () => {
    const desmontarTela = vi.fn()
    const montar = vi.fn(() => desmontarTela)
    const el = elemento()
    const sair = criarCarregadorAdmin(async () => ({ montar }))(el, { a: 1 })
    await esperar()
    expect(montar).toHaveBeenCalledWith(el, { a: 1 })
    sair()
    expect(desmontarTela).toHaveBeenCalledTimes(1)
  })

  it('o pedaço não chega: aviso com alerta e botão, nunca a tela em branco', async () => {
    const el = elemento()
    const recarregar = vi.fn()
    criarCarregadorAdmin(async () => { throw new Error('offline') }, { recarregar })(el, {})
    await esperar()
    expect(textos(el)).toContain(FALHA_AO_CARREGAR_ADMIN)
    expect(el.filhos[0].atributos.role).toBe('alert')
    // O navegador guarda a falha do import: tentar de novo recarrega a página.
    achar(el, 'button').ouvintes.click()
    expect(recarregar).toHaveBeenCalledTimes(1)
  })

  it('erro ao montar também mostra o aviso', async () => {
    const el = elemento()
    criarCarregadorAdmin(async () => ({ montar: () => { throw new Error('x') } }))(el, {})
    await esperar()
    expect(textos(el)).toContain(FALHA_AO_CARREGAR_ADMIN)
  })

  it('falha depois de sair da tela não mexe na tela nova', async () => {
    const el = elemento()
    const sair = criarCarregadorAdmin(async () => { throw new Error('offline') })(el, {})
    sair()
    await esperar()
    expect(el.filhos).toEqual([])
  })
})
