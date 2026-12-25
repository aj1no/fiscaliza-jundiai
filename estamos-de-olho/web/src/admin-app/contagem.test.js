// A contagem da Moderação no menu: só com permissão, só a última resposta, nada de uma conta para outra.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { adiada, assentar } from '../teste/dom-painel.js'
import { criarContagem } from './contagem.js'
import { desmontarTudo } from './sessao.js'

let fila, pintar, dados
const pode = () => true
beforeEach(() => { fila = []; pintar = vi.fn(); dados = { rpc: vi.fn(() => { const p = adiada(); fila.push(p); return p.promessa }) } })

describe('contagem do menu', () => {
  it('sem moderação R não pede nada', async () => {
    criarContagem({ dados, pintar }).carregar((a, l) => a !== 'moderacao' && l === 'r')
    await assentar()
    expect(dados.rpc).not.toHaveBeenCalled()
    expect(pintar).toHaveBeenLastCalledWith(null)
  })
  it('só a última resposta vale', async () => {
    const c = criarContagem({ dados, pintar })
    c.carregar(pode); c.carregar(pode)
    fila[1].ok(5); await assentar(); fila[0].ok(9); await assentar()
    expect(pintar.mock.calls).toEqual([[5]])
  })
  it('falhou: nenhum número, em vez de um que pode estar velho', async () => {
    const c = criarContagem({ dados, pintar })
    c.carregar(pode); fila[0].ok(5); await assentar()
    c.carregar(pode); fila[1].falha(new Error('x')); await assentar()
    expect(pintar).toHaveBeenLastCalledWith(null)
  })
  it('troca de conta: a resposta atrasada não pinta', async () => {
    criarContagem({ dados, pintar }).carregar(pode)
    desmontarTudo(); pintar.mockClear()
    fila[0].ok(9); await assentar()
    expect(pintar).not.toHaveBeenCalled()
  })
})
