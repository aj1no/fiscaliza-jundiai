// #/admin leva ao painel novo só quando nenhum service worker antigo pode atender admin.html no lugar dele. Se não dá para
// garantir, a tela diz e deixa tentar de novo: nunca em branco, nunca recarregando sozinha.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { assentar, instalarDom } from '../teste/dom-painel.js'
import { criarPortaDoPainel, FALHA_AO_ABRIR, FALHA_DE_NOVO, LIMITE } from './admin-porta.js'

let el, local
const montar = (sw, onde = el) => criarPortaDoPainel({ local, sw })(onde, {})
const operario = (state) => {
  const ouvintes = new Set()
  return {
    state, addEventListener: (_t, f) => ouvintes.add(f), removeEventListener: (_t, f) => ouvintes.delete(f),
    virar(s) { this.state = s; for (const f of [...ouvintes]) f() },
  }
}
const registro = (r) => ({ getRegistration: async () => ({ installing: null, waiting: null, active: operario('activated'), update: async () => {}, ...r }) })
const idas = () => local.replace.mock.calls.length
const botao = (e = el) => e.querySelector('button')
const ABRINDO = 'Abrindo a administração…'
beforeEach(() => {
  instalarDom(); el = document.createElement('div'); local = { hash: '#/admin', replace: vi.fn(), reload: vi.fn() }
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => { expect(local.reload).not.toHaveBeenCalled(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('#/admin', () => {
  it('há um service worker novo: espera ele assumir, e não só começar a instalar', async () => {
    const novo = operario('installing')
    montar(registro({ installing: novo }))
    await assentar()
    expect([idas(), el.textContent]).toEqual([0, ABRINDO])
    novo.virar('installed'); novo.virar('activating'); await assentar()
    expect(idas()).toBe(0)
    novo.virar('activated'); await assentar()
    expect(local.replace.mock.calls).toEqual([['admin.html#geral']])
  })
  it('o novo já está esperando ou assumindo: espera do mesmo jeito', async () => {
    const [a, b] = [operario('installed'), operario('activating')]
    montar(registro({ waiting: a })); montar(registro({ active: b }))
    await assentar(); expect(idas()).toBe(0)
    a.virar('activated'); b.virar('activated'); await assentar()
    expect(idas()).toBe(2)
  })
  it('sem service worker, sem registro, na primeira instalação ou já em dia: vai direto', async () => {
    for (const sw of [undefined, { getRegistration: async () => undefined }, registro({ active: null, installing: operario('installing') }), registro({})]) montar(sw)
    await assentar()
    expect(idas()).toBe(4)
  })
  it('o navegador recusa a consulta: sem service worker nesta página, vai direto; com um no comando, não arrisca', async () => {
    const getRegistration = async () => { throw new DOMException('recusado', 'SecurityError') }
    montar({ getRegistration, controller: null }); await assentar()
    expect(idas()).toBe(1)
    montar({ getRegistration, controller: operario('activated') }); await assentar()
    expect([idas(), el.textContent.includes(FALHA_AO_ABRIR)]).toEqual([1, true])
  })
  it('o novo nunca instala: depois de tentar de novo, a tela diz por onde abrir, e não recarrega nem insiste', async () => {
    const update = vi.fn(async () => {})
    montar(registro({ installing: operario('redundant'), update })); await assentar()
    expect(el.querySelector('p').textContent).toBe(FALHA_AO_ABRIR)
    botao().click(); await assentar()
    expect([el.querySelector('p').textContent, botao().textContent, update.mock.calls.length, idas()]).toEqual([FALHA_DE_NOVO, 'Tentar de novo', 2, 0])
  })
  it('?antigo, guardado nos favoritos, também leva ao painel novo', async () => {
    local.hash = '#/admin?antigo'
    montar(undefined); await assentar()
    expect(local.replace.mock.calls).toEqual([['admin.html#geral']])
  })
  it('a atualização falha ou o novo não instala: aviso e botão, sem passar pelo service worker antigo', async () => {
    const novo = operario('installing')
    const outro = document.createElement('div')
    montar(registro({ update: async () => { throw new Error('rede') } })); montar(registro({ installing: novo }), outro)
    await assentar(); novo.virar('redundant'); await assentar()
    for (const e of [el, outro]) {
      expect([e.querySelector('p').textContent, e.querySelector('p').getAttribute('role'), botao(e).textContent]).toEqual([FALHA_AO_ABRIR, 'alert', 'Tentar de novo'])
    }
    expect(idas()).toBe(0)
  })
  it('passou do limite: aviso; o que chega depois não tira a pessoa da tela, e "Tentar de novo" leva ao painel', async () => {
    vi.useFakeTimers()
    const novo = operario('installing')
    montar(registro({ installing: novo }))
    await vi.advanceTimersByTimeAsync(LIMITE - 1)
    expect(el.textContent).toBe(ABRINDO)
    await vi.advanceTimersByTimeAsync(1)
    expect(el.textContent).toContain(FALHA_AO_ABRIR)
    novo.virar('activated'); await vi.advanceTimersByTimeAsync(10)
    expect([idas(), el.textContent.includes(FALHA_AO_ABRIR)]).toEqual([0, true])
    botao().click()
    expect(el.textContent).toBe(ABRINDO)
    await vi.advanceTimersByTimeAsync(10)
    expect(idas()).toBe(1)
  })
  it('tentar de novo e falhar: o aviso volta, com o foco no botão, e nada tenta sozinho', async () => {
    vi.useFakeTimers()
    const getRegistration = vi.fn(() => new Promise(() => {}))
    montar({ getRegistration })
    await vi.advanceTimersByTimeAsync(LIMITE)
    botao().click()
    await vi.advanceTimersByTimeAsync(LIMITE)
    expect([el.textContent.includes(FALHA_DE_NOVO), document.activeElement === botao()]).toEqual([true, true])
    await vi.advanceTimersByTimeAsync(LIMITE * 5)
    expect([getRegistration.mock.calls.length, idas()]).toEqual([2, 0])
  })
  it('saiu antes, ou durante a nova tentativa: não é levado, e a tela seguinte não é mexida', async () => {
    vi.useFakeTimers()
    const novo = operario('installing')
    montar(registro({ installing: novo }))()
    const sair = montar({ getRegistration: () => new Promise(() => {}) })
    await vi.advanceTimersByTimeAsync(LIMITE)
    botao().click(); sair(); el.replaceChildren()
    novo.virar('activated')
    await vi.advanceTimersByTimeAsync(LIMITE * 2)
    expect([idas(), el.textContent]).toEqual([0, ''])
  })
})
