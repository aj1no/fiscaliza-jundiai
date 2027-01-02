// Cartão da pergunta (telas/pergunta.js) num DOM mínimo de mentira (o ambiente dos testes é node):
// o que importa aqui é quando aoResponder roda, para os pinos do mapa atualizarem.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const api = vi.hoisted(() => ({
  responderPergunta: vi.fn(),
  dispensarPergunta: vi.fn(() => Promise.resolve()),
  marcarPerguntaExibida: vi.fn(() => Promise.resolve()),
}))
vi.mock('../api.js', () => api)
vi.mock('../geo.js', () => ({ obterPosicao: () => Promise.resolve({ lat: -23.18, lng: -46.88 }) }))

function elemento(tag) {
  const e = {
    tag,
    filhos: [],
    atributos: {},
    hidden: false,
    disabled: false,
    textContent: '',
    className: '',
    append(...n) { this.filhos.push(...n) },
    replaceChildren(...n) { this.filhos = n },
    setAttribute(k, v) { this.atributos[k] = v },
    removeAttribute(k) { delete this.atributos[k] },
    focus() { globalThis.document.activeElement = this },
    contains(o) { return o === this || this.filhos.some((f) => f?.contains?.(o)) },
    isConnected: true,
  }
  return e
}
vi.mock('../dom.js', () => ({
  no: (tag, classe, texto) => {
    const e = elemento(tag)
    if (classe) e.className = classe
    if (texto !== undefined) e.textContent = texto
    return e
  },
}))
vi.mock('../v5/lugares.js', () => ({ icon: () => elemento('svg') }))
vi.mock('../v5/pinos.js', () => ({ simboloDaCategoria: () => elemento('svg') }))

const { abrirPergunta } = await import('./pergunta.js')

const PERGUNTA = { id: 'q1', tipo: 'publicar', categoria: 'buraco', expira_em: '2099-01-01T00:00:00Z' }
const esperar = () => new Promise((r) => setTimeout(r, 0))
const botaoSim = (caixa) => caixa.filhos.find((f) => f.className === 'actions').filhos[0]

describe('abrirPergunta: aoResponder', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    vi.stubGlobal('document', {
      activeElement: null,
      body: {},
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      querySelector: () => null,
    })
    api.responderPergunta.mockReset()
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })
  const tick = async () => { await vi.advanceTimersByTimeAsync(0) }

  it('roda uma vez quando a pausa do "Obrigado" termina', async () => {
    api.responderPergunta.mockResolvedValue(null)
    const aoResponder = vi.fn()
    const caixa = elemento('div')
    abrirPergunta(caixa, PERGUNTA, { aoResponder })
    botaoSim(caixa).onclick()
    await tick()
    expect(aoResponder).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(3000)
    expect(aoResponder).toHaveBeenCalledTimes(1)
    expect(caixa.hidden).toBe(true)
  })

  it('roda quando a pausa é cortada por fora (guardar a pergunta)', async () => {
    api.responderPergunta.mockResolvedValue(null)
    const aoResponder = vi.fn()
    const caixa = elemento('div')
    const a = abrirPergunta(caixa, PERGUNTA, { aoResponder })
    botaoSim(caixa).onclick()
    await tick()
    a.fechar()
    expect(aoResponder).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(5000)
    expect(aoResponder).toHaveBeenCalledTimes(1)
  })

  it('roda quando a resposta em voo chega depois de a pergunta ser fechada por fora', async () => {
    let gravar
    api.responderPergunta.mockReturnValue(new Promise((r) => { gravar = r }))
    const aoResponder = vi.fn()
    const caixa = elemento('div')
    const a = abrirPergunta(caixa, PERGUNTA, { aoResponder })
    botaoSim(caixa).onclick()
    await tick()
    expect(a.encerrada()).toBe(true) // em voo: não é guardada para depois
    a.fechar()
    expect(aoResponder).not.toHaveBeenCalled()
    gravar(null)
    await tick()
    expect(aoResponder).toHaveBeenCalledTimes(1)
  })

  it('não roda quando a resposta em voo falha depois de fechar, nem quando só fecha', async () => {
    api.responderPergunta.mockRejectedValue(new Error('rede'))
    const aoResponder = vi.fn()
    const caixa = elemento('div')
    const a = abrirPergunta(caixa, PERGUNTA, { aoResponder })
    botaoSim(caixa).onclick()
    a.fechar()
    await tick()
    expect(aoResponder).not.toHaveBeenCalled()
    const b = abrirPergunta(elemento('div'), PERGUNTA, { aoResponder })
    b.fechar()
    expect(aoResponder).not.toHaveBeenCalled()
  })
})
