// O gesto que abriu uma etapa não aciona a outra: por um instante o botão de confirmar fica desligado à vista, e
// depois todo clique vale.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { instalarDom } from '../teste/dom-painel.js'
import { criarGesto, ESPERA } from './gesto.js'

describe('criarGesto', () => {
  let dialogo, form, confirmar, g
  const agora = () => performance.now()
  const desligado = (b = confirmar) => b.getAttribute('aria-disabled') === 'true'
  // Um clique inteiro, como o navegador o conta: aperta, solta e clica, e o clique sobe até o formulário.
  const clicar = (detail = 1, segurou = 0) => {
    form.disparar('pointerdown', { timeStamp: agora() })
    vi.advanceTimersByTime(segurou)
    const valeu = g.vale({ detail, timeStamp: agora() })
    form.disparar('click')
    return valeu
  }
  beforeEach(() => {
    vi.useFakeTimers()
    instalarDom()
    dialogo = document.createElement('dialog'); form = document.createElement('form'); confirmar = document.createElement('button')
    confirmar.className = 'primary'
    form.append(confirmar); dialogo.append(form); document.body.append(dialogo)
    g = criarGesto(form)
  })
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

  it('o botão mostra que está desligado durante a espera, sem perder o foco, e religa sozinho', () => {
    vi.advanceTimersByTime(ESPERA); expect(desligado()).toBe(false)
    confirmar.focus(); g.nova()
    expect([desligado(), confirmar.disabled, document.activeElement]).toEqual([true, false, confirmar])
    vi.advanceTimersByTime(ESPERA - 1); expect([desligado(), clicar()]).toEqual([true, false])
    vi.advanceTimersByTime(1); expect([desligado(), clicar()]).toEqual([false, true])
  })
  it('clique duplo: o segundo não vale', () => {
    g.nova(); vi.advanceTimersByTime(120)
    expect(clicar(2)).toBe(false)
  })
  it.each([[400, 2], [450, 2], [850, 1]])('cliques seguidos a cada %i ms: vale do primeiro depois da espera em diante', (cada, primeiro) => {
    g.nova()
    const valeram = [1, 2, 3, 4, 5, 6].map((n) => { vi.advanceTimersByTime(cada); return clicar(n + 1) })
    expect(valeram).toEqual([1, 2, 3, 4, 5, 6].map((n) => n >= primeiro))
  })
  it('conta quando o gesto começou: apertado durante a espera e solto depois não vale; o seguinte vale', () => {
    g.nova(); vi.advanceTimersByTime(600)
    expect(clicar(1, 500)).toBe(false)
    expect(clicar(1, 500)).toBe(true)
  })
  it('vale a hora do clique, e não a de quando a página o tratou', () => {
    g.nova()
    const clique = agora() + 100
    vi.advanceTimersByTime(5000)
    expect(g.vale({ detail: 1, timeStamp: clique })).toBe(false)
  })
  it.each([
    ['pointercancel', 'o toque virou rolagem'],
    ['contextmenu', 'clique direito ou toque longo'],
  ])('%s: %s durante a espera não deixa a hora velha para o clique seguinte sem ponteiro', (fim) => {
    g.nova(); vi.advanceTimersByTime(300)
    form.disparar('pointerdown', { timeStamp: agora() })
    form.disparar(fim)
    expect(g.vale({ detail: 0, timeStamp: agora() })).toBe(false) // ainda na espera: não afrouxa
    vi.advanceTimersByTime(ESPERA)
    expect(g.vale({ detail: 0, timeStamp: agora() })).toBe(true)
  })
  it.each(['pointercancel', 'contextmenu'])('%s não afrouxa o clique duplo: o que vem na espera continua recusado', (fim) => {
    g.nova(); vi.advanceTimersByTime(100)
    form.disparar('pointerdown', { timeStamp: agora() }); form.disparar(fim)
    vi.advanceTimersByTime(100)
    expect([clicar(1), clicar(2), desligado()]).toEqual([false, false, true])
    vi.advanceTimersByTime(300)
    expect(clicar(1, 500)).toBe(false) // apertado na espera, solto depois
  })
  it('clique sem ponteiro nem tecla, como o do leitor de tela: vale depois da espera', () => {
    expect(g.vale({ detail: 0, timeStamp: agora() })).toBe(false)
    vi.advanceTimersByTime(ESPERA)
    expect(g.vale({ detail: 0, timeStamp: agora() })).toBe(true)
  })
  it('tecla: a mantida apertada não aciona nada; uma nova, depois da espera, vale', () => {
    const tecla = (tag, extra = {}) => { const preventDefault = vi.fn(); form.disparar('keydown', { key: 'Enter', repeat: true, timeStamp: agora(), target: { tagName: tag }, preventDefault, ...extra }); return preventDefault.mock.calls.length }
    vi.advanceTimersByTime(5000)
    expect([tecla('BUTTON'), tecla('INPUT'), tecla('TEXTAREA'), tecla('BUTTON', { repeat: false })]).toEqual([1, 1, 0, 0])
    expect(g.vale({ detail: 0, timeStamp: agora() })).toBe(true)
    form.disparar('click'); g.nova(); vi.advanceTimersByTime(600)
    tecla('BUTTON', { key: ' ', repeat: false }); vi.advanceTimersByTime(300) // espaço: o clique só vem ao soltar
    expect(g.vale({ detail: 0, timeStamp: agora() })).toBe(false)
  })
  it('escrever é outro gesto: religa na hora', () => {
    form.disparar('input')
    expect([desligado(), clicar(), vi.getTimerCount()]).toEqual([false, true, 0])
  })
  it('outro botão também pode esperar, à vista', () => {
    const voltar = document.createElement('button')
    g.nova([voltar]); expect([desligado(), desligado(voltar)]).toEqual([true, true])
    vi.advanceTimersByTime(ESPERA); expect([desligado(), desligado(voltar)]).toEqual([false, false])
  })
  it('um temporizador por vez, e nenhum depois que o diálogo fecha', async () => {
    g.nova(); g.nova(); await Promise.resolve()
    expect(vi.getTimerCount()).toBe(1)
    dialogo.disparar('close')
    expect(vi.getTimerCount()).toBe(0)
  })
})
