// O botão Sair e o fim da exclusão da conta, com a tela Eu e o supabase-js de verdade: o que importa é o que fica guardado no aparelho
// quando o servidor falha.
import { readFileSync } from 'node:fs'
import { createClient } from '@supabase/supabase-js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { assentar, instalarDom } from '../teste/dom-painel.js'
import { ErroApp } from '../erros.js'
import { ORDEM } from '../selos.js'

const s = vi.hoisted(() => ({ cliente: null, excluir: null }))
vi.mock('../supabase.js', () => ({ get supabase() { return s.cliente } }))
vi.mock('../api.js', () => ({
  meuPerfil: async () => ({ apelido: 'ana' }), meusRelatos: async () => [], adminResumo: async () => null, definirApelido: async () => {},
  meusEmblemas: async () => ORDEM.map((codigo) => ({ codigo, nivel: 0, total: 0, variedade: 0, proxima: null, metas: [] })), excluirMinhaConta: () => s.excluir(),
}))
const { montar } = await import('./eu.js')

const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8')
const modelo = html.slice(html.indexOf('<template id="conta-eu">'), html.indexOf('</template>', html.indexOf('<template id="conta-eu">')))
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
const sessaoDe = (id, segundos = 3600) => {
  const expires_at = Math.floor(Date.now() / 1000) + segundos
  return { access_token: `${b64({ alg: 'HS256' })}.${b64({ sub: id, exp: expires_at })}.x`, refresh_token: 'r-' + id, token_type: 'bearer', expires_in: segundos, expires_at, user: { id } }
}
const semRede = async () => { throw new TypeError('Failed to fetch') }
const comErro = async () => new Response('{}', { status: 500 })
const nunca = () => new Promise(() => {})

let guardado, rede, eventos, desmontar, doc
const guardar = (sessao) => guardado.set('s', JSON.stringify(sessao))
const dono = () => (guardado.has('s') ? JSON.parse(guardado.get('s')).user.id : null)
const el = (id) => doc.body.querySelector('#' + id)

async function abrir() {
  eventos = []
  s.cliente = createClient('http://127.0.0.1:1', 'anon', {
    auth: { storage: { getItem: (k) => guardado.get(k) ?? null, setItem: (k, v) => { guardado.set(k, v) }, removeItem: (k) => { guardado.delete(k) } }, storageKey: 's', autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: (url) => rede(new URL(url).pathname) },
  })
  s.cliente.auth.onAuthStateChange((e) => { eventos.push(e) })
  const raiz = doc.createElement('div')
  doc.body.append(raiz)
  desmontar = montar(raiz)
  await vi.waitFor(() => { if (!el('sair')) throw new Error('a página Eu não abriu') })
}
const saiu = () => vi.waitFor(() => expect([location.hash, dono(), eventos.at(-1)]).toEqual(['#/mapa', null, 'SIGNED_OUT']), { timeout: 4500 })
const excluir = () => { el('confirmaExcluir').value = 'ana'; el('formExcluir').disparar('submit', { preventDefault() {} }) }

beforeEach(() => {
  doc = instalarDom()
  const tela = doc.createElement('main')
  const conta = { content: { firstElementChild: { cloneNode: () => {
    const raiz = doc.createElement('div')
    for (const [, tag, id] of modelo.matchAll(/<([a-z0-9]+)\b[^>]*?\sid="([^"]+)"/g)) {
      if (id === 'conta-eu') continue
      const e = doc.createElement(tag)
      e.id = id
      raiz.append(e)
    }
    return raiz
  } } } }
  doc.getElementById = (id) => (id === 'conta-eu' ? conta : id === 'tela' ? tela : null)
  vi.stubGlobal('location', { hash: '#/eu', href: 'http://127.0.0.1/#/eu' })
  vi.stubGlobal('history', { state: null, replaceState() {} })
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }))
  guardado = new Map()
  rede = async () => new Response(null, { status: 204 })
  s.excluir = async () => {}
  guardar(sessaoDe('a'))
})
afterEach(() => { desmontar?.(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('Sair', () => {
  it.each([['o servidor aceita', async () => new Response(null, { status: 204 })], ['sem rede', semRede], ['resposta de erro', comErro], ['servidor mudo', nunca]])('%s: nada fica guardado, e o app vai para o mapa', async (_n, resposta) => {
    await abrir()
    rede = resposta
    el('sair').click()
    await saiu()
  })
  it.each([['sem rede', semRede], ['resposta de erro', comErro], ['servidor mudo', nunca]])('token vencido e %s: nada fica guardado', async (_n, resposta) => {
    await abrir()
    guardar(sessaoDe('a', -10))
    rede = resposta
    el('sair').click()
    await saiu()
  })
  it('outra pessoa entrou nesta máquina antes do toque: a sessão dela fica', async () => {
    await abrir()
    guardar(sessaoDe('b'))
    el('sair').click()
    await vi.waitFor(() => expect(location.hash).toBe('#/mapa'))
    expect(dono()).toBe('b')
  })
})

describe('excluir a conta', () => {
  it.each([['o servidor aceita a saída', async () => new Response(null, { status: 204 })], ['sem rede na saída', semRede], ['erro na saída', comErro]])('%s: a conta foi excluída, e nada fica guardado', async (_n, resposta) => {
    await abrir()
    rede = resposta
    const erro = el('erroExcluir')
    excluir()
    await saiu()
    expect(erro.textContent).toBe('')
  })
  it('falha antes de excluir: mostra o erro, mantém a sessão e deixa tentar de novo', async () => {
    await abrir()
    s.excluir = async () => { throw new ErroApp('desconhecido') }
    excluir()
    await assentar()
    expect(el('erroExcluir').textContent).not.toBe('')
    expect([location.hash, dono(), el('excluirSim').disabled]).toEqual(['#/eu', 'a', false])
  })
  it('outra pessoa entra enquanto a conta é excluída: a sessão dela fica', async () => {
    await abrir()
    s.excluir = async () => { guardar(sessaoDe('b')) }
    excluir()
    await vi.waitFor(() => expect(location.hash).toBe('#/mapa'))
    expect(dono()).toBe('b')
  })
})
