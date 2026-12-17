import { describe, it, expect, vi } from 'vitest'
import { criarCarregador } from './mapa-carregador.js'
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
})
