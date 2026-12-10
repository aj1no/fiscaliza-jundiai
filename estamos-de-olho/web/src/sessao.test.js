import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('./supabase.js', () => ({
  supabase: { auth: { getSession: async () => ({ data: { session: null } }) } },
}))
vi.mock('./api.js', () => ({ meuPerfil: async () => null }))

const { aoMudarSessao, guardaDeRota, emRecuperacaoDeSenha, encerrarRecuperacao } = await import('./sessao.js')

function clienteFalso() {
  const c = { cbs: [], unsub: vi.fn() }
  c.auth = {
    onAuthStateChange: (cb) => { c.cbs.push(cb); return { data: { subscription: { unsubscribe: c.unsub } } } },
  }
  c.emitir = (ev) => c.cbs.forEach((cb) => cb(ev))
  return c
}

describe('recuperacao de senha', () => {
  beforeEach(() => encerrarRecuperacao())

  it('PASSWORD_RECOVERY liga o modo e manda para #/entrar', () => {
    const cliente = clienteFalso()
    const irPara = vi.fn()
    aoMudarSessao(() => {}, { cliente, irPara })
    cliente.emitir('PASSWORD_RECOVERY')
    expect(emRecuperacaoDeSenha()).toBe(true)
    expect(irPara).toHaveBeenCalledWith('#/entrar')
  })

  it('outros eventos nao ligam o modo', () => {
    const cliente = clienteFalso()
    const irPara = vi.fn()
    aoMudarSessao(() => {}, { cliente, irPara })
    cliente.emitir('SIGNED_IN')
    expect(emRecuperacaoDeSenha()).toBe(false)
    expect(irPara).not.toHaveBeenCalled()
  })

  it('em recuperacao, #/entrar e permitido e sair dela encerra o modo', () => {
    const cliente = clienteFalso()
    aoMudarSessao(() => {}, { cliente })
    cliente.emitir('PASSWORD_RECOVERY')
    expect(guardaDeRota('#/entrar')).toBe('#/entrar')
    expect(emRecuperacaoDeSenha()).toBe(true)
    guardaDeRota('#/mapa')
    expect(emRecuperacaoDeSenha()).toBe(false)
    // sem o modo, a regra normal volta a valer (anonimo + rota protegida)
    expect(guardaDeRota('#/relatar')).toBe('#/entrar')
  })

  it('cancelar (encerrarRecuperacao) desliga o modo', () => {
    const cliente = clienteFalso()
    aoMudarSessao(() => {}, { cliente })
    cliente.emitir('PASSWORD_RECOVERY')
    encerrarRecuperacao()
    expect(emRecuperacaoDeSenha()).toBe(false)
  })
})
