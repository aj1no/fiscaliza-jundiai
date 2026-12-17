import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { criarCarregador, FALHA_AO_CARREGAR, MARCA_RECARGA } from './mapa-carregador.js'
import { registrarTela } from '../v5/casca.js'

function adiado() {
  let resolver, rejeitar
  const promessa = new Promise((r, j) => { resolver = r; rejeitar = j })
  return { promessa, resolver, rejeitar }
}
const esperar = () => new Promise((r) => setTimeout(r, 0))

describe('criarCarregador', () => {
  it('desmontar antes de o módulo chegar cancela a montagem', async () => {
    const d = adiado()
    const modulo = { montar: vi.fn(() => vi.fn()) }
    const el = { replaceChildren: vi.fn() }
    const desmontar = criarCarregador(() => d.promessa)(el, {})
    desmontar()
    d.resolver(modulo)
    await esperar()
    expect(modulo.montar).not.toHaveBeenCalled()
    expect(el.replaceChildren).not.toHaveBeenCalled()
  })

  it('falha do import depois de desmontar não mexe na tela', async () => {
    const d = adiado()
    const el = { replaceChildren: vi.fn() }
    const erro = vi.spyOn(console, 'error').mockImplementation(() => {})
    const desmontar = criarCarregador(() => d.promessa)(el, {})
    desmontar()
    d.rejeitar(new Error('offline'))
    await esperar()
    expect(el.replaceChildren).not.toHaveBeenCalled()
    expect(erro).not.toHaveBeenCalled()
    erro.mockRestore()
  })

  it('monta quando o módulo chega e desmonta a tela montada', async () => {
    const d = adiado()
    const desmontarTela = vi.fn()
    const modulo = { montar: vi.fn(() => desmontarTela) }
    const el = {}
    const desmontar = criarCarregador(() => d.promessa)(el, { a: 1 })
    d.resolver(modulo)
    await esperar()
    expect(modulo.montar).toHaveBeenCalledWith(el, { a: 1 }, { primeiraTela: expect.any(Boolean) })
    desmontar()
    expect(desmontarTela).toHaveBeenCalledTimes(1)
    desmontar()
    expect(desmontarTela).toHaveBeenCalledTimes(1)
  })

  it('mede a primeira tela antes do import, não quando ele chega', async () => {
    const d = adiado()
    const modulo = { montar: vi.fn(() => null) }
    registrarTela('inicio')
    criarCarregador(() => d.promessa)({}, {})
    registrarTela('mapa')
    d.resolver(modulo)
    await esperar()
    expect(modulo.montar.mock.calls[0][2]).toEqual({ primeiraTela: false })
  })

  describe('falha do import (publicação nova com a página antiga aberta)', () => {
    function memoria() {
      const m = new Map()
      return {
        getItem: (k) => (m.has(k) ? m.get(k) : null),
        setItem: (k, v) => m.set(k, String(v)),
        removeItem: (k) => m.delete(k),
        m,
      }
    }
    // Ambiente node: o aviso é criado com document.createElement.
    beforeEach(() => {
      vi.stubGlobal('document', { createElement: () => ({ className: '', textContent: '' }) })
    })
    afterEach(() => vi.unstubAllGlobals())

    it('recarrega a página uma vez e não mostra o aviso', async () => {
      const guardar = memoria()
      const recarregar = vi.fn()
      const el = { replaceChildren: vi.fn() }
      const erro = vi.spyOn(console, 'error').mockImplementation(() => {})
      criarCarregador(() => Promise.reject(new Error('404')), { guardar, recarregar })(el, {})
      await esperar()
      expect(recarregar).toHaveBeenCalledTimes(1)
      expect(guardar.getItem(MARCA_RECARGA)).toBe('1')
      expect(el.replaceChildren).not.toHaveBeenCalled()
      erro.mockRestore()
    })

    it('na segunda falha seguida mostra o aviso e não recarrega de novo', async () => {
      const guardar = memoria()
      guardar.setItem(MARCA_RECARGA, '1')
      const recarregar = vi.fn()
      const el = { replaceChildren: vi.fn() }
      const erro = vi.spyOn(console, 'error').mockImplementation(() => {})
      criarCarregador(() => Promise.reject(new Error('404')), { guardar, recarregar })(el, {})
      await esperar()
      expect(recarregar).not.toHaveBeenCalled()
      expect(el.replaceChildren).toHaveBeenCalledTimes(1)
      expect(el.replaceChildren.mock.calls[0][0].textContent).toBe(FALHA_AO_CARREGAR)
      erro.mockRestore()
    })

    it('um carregamento bem-sucedido apaga a marca, e a próxima falha recarrega de novo', async () => {
      const guardar = memoria()
      guardar.setItem(MARCA_RECARGA, '1')
      const recarregar = vi.fn()
      criarCarregador(() => Promise.resolve({ montar: () => null }), { guardar, recarregar })({}, {})
      await esperar()
      expect(guardar.getItem(MARCA_RECARGA)).toBeNull()
      const erro = vi.spyOn(console, 'error').mockImplementation(() => {})
      criarCarregador(() => Promise.reject(new Error('404')), { guardar, recarregar })({ replaceChildren: vi.fn() }, {})
      await esperar()
      expect(recarregar).toHaveBeenCalledTimes(1)
      erro.mockRestore()
    })

    it('montar que lança (sem WebGL) mostra o aviso, não recarrega e não apaga a marca', async () => {
      for (const marcaAntes of [null, '1']) {
        const guardar = memoria()
        if (marcaAntes) guardar.setItem(MARCA_RECARGA, marcaAntes)
        const recarregar = vi.fn()
        const el = { replaceChildren: vi.fn() }
        const erro = vi.spyOn(console, 'error').mockImplementation(() => {})
        const montar = vi.fn(() => { throw new Error('sem WebGL') })
        criarCarregador(() => Promise.resolve({ montar }), { guardar, recarregar })(el, {})
        await esperar()
        await esperar()
        expect(montar).toHaveBeenCalledTimes(1)
        expect(recarregar).not.toHaveBeenCalled()
        expect(el.replaceChildren).toHaveBeenCalledTimes(1)
        expect(el.replaceChildren.mock.calls[0][0].textContent).toBe(FALHA_AO_CARREGAR)
        expect(guardar.getItem(MARCA_RECARGA)).toBe(marcaAntes)
        erro.mockRestore()
      }
    })

    it('sem sessionStorage (bloqueado) mostra o aviso, sem recarregar', async () => {
      const recarregar = vi.fn()
      const el = { replaceChildren: vi.fn() }
      const erro = vi.spyOn(console, 'error').mockImplementation(() => {})
      criarCarregador(() => Promise.reject(new Error('404')), { guardar: null, recarregar })(el, {})
      await esperar()
      expect(recarregar).not.toHaveBeenCalled()
      expect(el.replaceChildren).toHaveBeenCalledTimes(1)
      erro.mockRestore()
    })
  })
})
