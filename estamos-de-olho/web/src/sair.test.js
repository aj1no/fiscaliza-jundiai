// Com o supabase-js de verdade: o que importa é o que fica no armazenamento, e isso depende da biblioteca instalada.
import { createClient } from '@supabase/supabase-js'
import { describe, expect, it, vi } from 'vitest'
import { sairDaConta } from './sair.js'

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
const sessaoDe = (id, segundos = 3600) => {
  const expires_at = Math.floor(Date.now() / 1000) + segundos
  return { access_token: `${b64({ alg: 'HS256' })}.${b64({ sub: id, exp: expires_at })}.x`, refresh_token: 'r-' + id, token_type: 'bearer', expires_in: segundos, expires_at, user: { id } }
}
const nunca = () => new Promise(() => {})
function navegador(sessao, { logout = async () => new Response(null, { status: 204 }), token = nunca } = {}) {
  const guardado = new Map([['s', JSON.stringify(sessao)]])
  const armazenamento = { getItem: (k) => guardado.get(k) ?? null, setItem: (k, v) => { guardado.set(k, v) }, removeItem: (k) => { guardado.delete(k) } }
  const pedidos = []
  const fetch = vi.fn((url, o) => {
    const u = new URL(url)
    pedidos.push(u.pathname.split('/').pop() + u.search)
    return u.pathname.endsWith('/logout') ? logout(o) : token(o)
  })
  const cliente = createClient('http://127.0.0.1:1', 'anon', { auth: { storage: armazenamento, storageKey: 's', autoRefreshToken: false, detectSessionInUrl: false }, global: { fetch } })
  const eventos = []
  cliente.auth.onAuthStateChange((e) => { eventos.push(e) })
  return { cliente, armazenamento, guardado, pedidos, eventos, sair: (prazo, conta) => sairDaConta(cliente, { prazo, conta }) }
}

describe('sairDaConta', () => {
  it('pede a saída global e apaga a sessão deste navegador', async () => {
    const n = navegador(sessaoDe('a'))
    await n.sair()
    expect(n.pedidos).toEqual(['logout?scope=global'])
    expect([n.guardado.size, n.eventos.at(-1)]).toEqual([0, 'SIGNED_OUT'])
  })
  it('servidor com erro, sem rede ou mudo: a sessão é apagada do mesmo jeito, sem esperar', async () => {
    for (const logout of [async () => new Response('{}', { status: 500 }), async () => { throw new TypeError('Failed to fetch') }, nunca]) {
      const n = navegador(sessaoDe('a'), { logout })
      await n.sair()
      expect([n.guardado.size, n.eventos.at(-1), (await n.cliente.auth.getSession()).data.session]).toEqual([0, 'SIGNED_OUT', null])
    }
  })
  it('a resposta tardia da saída não mexe na sessão de quem entrou depois', async () => {
    let responder
    const n = navegador(sessaoDe('a'), { logout: () => new Promise((ok) => { responder = ok }) })
    await n.sair()
    n.armazenamento.setItem('s', JSON.stringify(sessaoDe('b')))
    responder(new Response(null, { status: 204 }))
    await new Promise((ok) => setTimeout(ok, 20))
    expect((await n.cliente.auth.getSession()).data.session.user.id).toBe('b')
  })
  it('token vencido e servidor mudo: espera só o prazo, e a renovação que chega depois não traz a sessão de volta', async () => {
    let renovar
    const n = navegador(sessaoDe('a', -10), { token: () => new Promise((ok) => { renovar = ok }) })
    await n.sair(30)
    expect([n.guardado.size, n.eventos.at(-1), n.pedidos.filter((p) => p.startsWith('logout'))]).toEqual([0, 'SIGNED_OUT', []])
    renovar(new Response(JSON.stringify(sessaoDe('a')), { status: 200, headers: { 'content-type': 'application/json' } }))
    await new Promise((ok) => setTimeout(ok, 30))
    expect(n.guardado.size).toBe(0)
  })
  it('token vencido que renova: a saída global sai com o token novo', async () => {
    const n = navegador(sessaoDe('a', -10), { token: async () => new Response(JSON.stringify(sessaoDe('a')), { status: 200, headers: { 'content-type': 'application/json' } }) })
    await n.sair()
    expect([n.pedidos.at(-1), n.guardado.size]).toEqual(['logout?scope=global', 0])
  })
  it('com a conta dita: sai a dela, e a de outra pessoa fica, sem nenhum pedido', async () => {
    const n = navegador(sessaoDe('b'))
    await n.sair(undefined, 'a')
    expect([JSON.parse(n.guardado.get('s')).user.id, n.pedidos]).toEqual(['b', []])
    await n.sair(undefined, 'b')
    expect([n.guardado.size, n.pedidos]).toEqual([0, ['logout?scope=global']])
  })
  it('outra pessoa entra enquanto o token é renovado: a sessão dela fica', async () => {
    const n = navegador(sessaoDe('a', -10))
    const saiu = n.sair(30)
    n.armazenamento.setItem('s', JSON.stringify(sessaoDe('b')))
    await saiu
    expect(JSON.parse(n.guardado.get('s')).user.id).toBe('b')
  })
})
