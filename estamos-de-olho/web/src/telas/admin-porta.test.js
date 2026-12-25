// #/admin leva ao painel novo só quando nenhum service worker antigo pode atender admin.html no lugar dele. Se não dá
// para garantir, abre a tela anterior. #/admin?antigo abre sempre a anterior, com as métricas das perguntas (lote 09).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { assentar, instalarDom } from '../teste/dom-painel.js'
import { criarPortaDoPainel, LIMITE } from './admin-porta.js'

let el, antiga, local
const montar = (sw) => criarPortaDoPainel(antiga, { local, sw })(el, { p: 1 })
const operario = (state) => {
  const ouvintes = new Set()
  return {
    state, addEventListener: (_t, f) => ouvintes.add(f), removeEventListener: (_t, f) => ouvintes.delete(f),
    virar(s) { this.state = s; for (const f of [...ouvintes]) f() },
  }
}
const registro = (r) => ({ getRegistration: async () => ({ installing: null, waiting: null, active: operario('activated'), update: async () => {}, ...r }) })
const onde = () => [local.replace.mock.calls.length, antiga.mock.calls.length]
beforeEach(() => { instalarDom(); el = document.createElement('div'); antiga = vi.fn(() => vi.fn()); local = { hash: '#/admin', replace: vi.fn() } })
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('#/admin', () => {
  it('há um service worker novo: espera ele assumir, e não só começar a instalar', async () => {
    const novo = operario('installing')
    montar(registro({ installing: novo }))
    await assentar()
    expect([...onde(), el.textContent]).toEqual([0, 0, 'Abrindo a administração…'])
    novo.virar('installed'); novo.virar('activating'); await assentar()
    expect(onde()).toEqual([0, 0])
    novo.virar('activated'); await assentar()
    expect(local.replace.mock.calls).toEqual([['admin.html#geral']])
    expect(antiga).not.toHaveBeenCalled()
  })
  it('o novo já está esperando ou assumindo: espera do mesmo jeito', async () => {
    const [a, b] = [operario('installed'), operario('activating')]
    montar(registro({ waiting: a })); montar(registro({ active: b }))
    await assentar(); expect(onde()).toEqual([0, 0])
    a.virar('activated'); b.virar('activated'); await assentar()
    expect(onde()).toEqual([2, 0])
  })
  it('sem service worker, sem registro, na primeira instalação ou já em dia: vai direto', async () => {
    for (const sw of [undefined, { getRegistration: async () => undefined }, registro({ active: null, installing: operario('installing') }), registro({})]) montar(sw)
    await assentar()
    expect(onde()).toEqual([4, 0])
  })
  it('a atualização falha ou o novo não instala: abre a tela anterior, sem passar pelo service worker antigo', async () => {
    const novo = operario('installing')
    montar(registro({ update: async () => { throw new Error('rede') } })); montar(registro({ installing: novo }))
    await assentar(); novo.virar('redundant'); await assentar()
    expect(onde()).toEqual([0, 2])
    expect(antiga).toHaveBeenCalledWith(el, { p: 1 })
  })
  it('passou do limite: abre a tela anterior, e o que chega depois não tira a pessoa dela', async () => {
    vi.useFakeTimers()
    const novo = operario('installing')
    const sair = montar(registro({ installing: novo })); montar({ getRegistration: () => new Promise(() => {}) })
    await vi.advanceTimersByTimeAsync(LIMITE)
    expect(onde()).toEqual([0, 2])
    novo.virar('activated'); await vi.advanceTimersByTimeAsync(10)
    expect(onde()).toEqual([0, 2])
    sair()
    expect(antiga.mock.results[0].value).toHaveBeenCalledTimes(1)
  })
  it('saiu antes: não é levado, nem abre a tela anterior', async () => {
    vi.useFakeTimers()
    montar(registro({ installing: operario('installing') }))()
    await vi.advanceTimersByTimeAsync(LIMITE * 2)
    expect(onde()).toEqual([0, 0])
  })
  it('?antigo abre a tela anterior', async () => {
    local.hash = '#/admin?antigo'
    montar(undefined); await assentar()
    expect(onde()).toEqual([0, 1])
  })
})
