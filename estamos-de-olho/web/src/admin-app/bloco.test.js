// Filtros trocados depressa: a resposta antiga nunca escreve por cima da nova.
import { describe, expect, it, vi } from 'vitest'
import { criarBloco, criarConsulta } from './bloco.js'
import { ErroPainel } from './erros.js'

const adiada = () => { const d = {}; d.p = new Promise((ok, no) => { d.ok = ok; d.no = no }); return d }
const alvo = () => ({ setAttribute: vi.fn(), removeAttribute: vi.fn() })
const montar = (extra = {}) => {
  const controle = new AbortController()
  const pedidos = []
  const sinais = []
  const o = { controle, pedidos, sinais, alvo: alvo(), pintar: vi.fn(), aoFalhar: vi.fn() }
  o.bloco = criarBloco({
    alvos: [o.alvo], sinal: controle.signal, pintar: o.pintar, aoFalhar: o.aoFalhar,
    pedir: (sinal) => { const d = adiada(); pedidos.push(d); sinais.push(sinal); return d.p }, ...extra,
  })
  return o
}

describe('criarBloco', () => {
  it('a primeira resposta chega depois da segunda: só a segunda é pintada, e o pedido velho é abortado', async () => {
    const o = montar()
    const a = o.bloco.carregar()
    const b = o.bloco.carregar()
    expect(o.sinais.map((s) => s.aborted)).toEqual([true, false])
    o.pedidos[1].ok('novo')
    await b
    o.pedidos[0].ok('velho')
    await a
    expect(o.pintar.mock.calls).toEqual([['novo']])
  })
  it('o velho chega primeiro: não pinta, e a caixa segue marcada como carregando', async () => {
    const o = montar()
    const a = o.bloco.carregar()
    const b = o.bloco.carregar()
    o.pedidos[0].ok('velho')
    await a
    expect(o.pintar).not.toHaveBeenCalled()
    expect(o.alvo.removeAttribute).not.toHaveBeenCalled()
    o.pedidos[1].ok('novo')
    await b
    expect(o.pintar.mock.calls).toEqual([['novo']])
    expect(o.alvo.removeAttribute).toHaveBeenCalledWith('aria-busy')
  })
  it('o erro do pedido velho não apaga o resultado novo', async () => {
    const o = montar()
    const a = o.bloco.carregar()
    const b = o.bloco.carregar()
    o.pedidos[1].ok('novo')
    await b
    o.pedidos[0].no(new ErroPainel('rede'))
    await a
    expect(o.aoFalhar).not.toHaveBeenCalled()
  })
  it('tela desmontada (troca de conta, perda de acesso): nada é pintado, nem dado nem erro', async () => {
    const o = montar()
    const a = o.bloco.carregar()
    o.controle.abort()
    o.pedidos[0].ok('da conta anterior')
    await a
    const p = montar()
    const c = p.bloco.carregar()
    p.controle.abort()
    p.pedidos[0].no(new ErroPainel('sem_permissao'))
    await c
    for (const x of [o, p]) { expect(x.pintar).not.toHaveBeenCalled(); expect(x.aoFalhar).not.toHaveBeenCalled() }
  })
  it('erro do pedido atual: avisa e oferece a nova tentativa', async () => {
    const o = montar()
    const a = o.bloco.carregar()
    o.pedidos[0].no(new ErroPainel('rede'))
    await a
    expect(o.aoFalhar).toHaveBeenCalledWith(expect.objectContaining({ codigo: 'rede' }), o.bloco.carregar)
  })
})

describe('criarConsulta', () => {
  it('cancelar() aborta sem começar outra', async () => {
    const c = criarConsulta(new AbortController().signal)
    const d = adiada()
    const p = c((s) => d.p.then(() => s.aborted))
    c.cancelar()
    d.ok()
    expect(await p).toEqual({ velha: true })
  })
})
