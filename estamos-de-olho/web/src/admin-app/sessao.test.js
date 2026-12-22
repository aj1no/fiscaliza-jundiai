import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  iniciarSessao, desmontarTudo, configurarDesmontagem, registrarUrl, registrarCache, sinalGlobal, estadoDe,
} from './sessao.js'

// Cliente falso do supabase-js: sessão, eventos de auth e RPCs com respostas em fila.
function clienteFalso({ usuario = { id: 'u1' }, respostas = {} } = {}) {
  let ouvinte = null
  const filas = Object.fromEntries(Object.entries(respostas).map(([k, v]) => [k, [...v]]))
  const c = {
    usuario,
    chamadas: [],
    auth: {
      getSession: vi.fn(async () => ({ data: { session: c.usuario ? { user: c.usuario } : null } })),
      onAuthStateChange: vi.fn((cb) => { ouvinte = cb; return { data: { subscription: { unsubscribe: vi.fn() } } } }),
    },
    rpc: vi.fn(async (nome) => {
      c.chamadas.push(nome)
      const fila = filas[nome] ?? []
      const r = fila.length > 1 ? fila.shift() : fila[0]
      return r instanceof Error ? { data: null, error: { message: r.message } } : { data: r ?? null, error: null }
    }),
    emitir: (evento, sessao) => ouvinte(evento, sessao),
  }
  return c
}

const PRONTO = { precisa_mfa: false, membro: { id: 'm1', nome: 'Ana', email: 'a@x.br', proprietario: true, perfil: 'gestao' }, permissoes: { geral: { r: true, w: false, x: true } }, versao_equipe: 3, agora: '2026-12-22T18:30:00Z' }
const esperar = () => new Promise((r) => setTimeout(r, 0))

let limpeza
beforeEach(() => {
  limpeza = { esvaziar: vi.fn(), fecharDialogos: vi.fn(), revogar: vi.fn() }
  configurarDesmontagem(limpeza)
  // Nada do painel vai para o armazenamento do navegador.
  const proibido = () => { throw new Error('o painel não usa armazenamento do navegador') }
  globalThis.localStorage = { getItem: proibido, setItem: proibido, removeItem: proibido }
  globalThis.sessionStorage = { getItem: proibido, setItem: proibido, removeItem: proibido }
})
afterEach(() => { delete globalThis.localStorage; delete globalThis.sessionStorage })

describe('estadoDe(admin_sessao)', () => {
  it('null = cidadão, precisa_mfa = segunda etapa, completo = pronto', () => {
    expect(estadoDe(null)).toBe('cidadao')
    expect(estadoDe({ precisa_mfa: true })).toBe('segunda_etapa')
    expect(estadoDe(PRONTO)).toBe('pronto')
    expect(estadoDe({ precisa_mfa: false })).toBe('cidadao')
  })
})

describe('iniciarSessao', () => {
  it('sem sessão: visitante, sem chamar RPC', async () => {
    const c = clienteFalso({ usuario: null })
    const estados = []
    await iniciarSessao({ cliente: c, aoMudar: (e) => estados.push(e.tipo) })
    expect(estados).toEqual(['carregando', 'visitante'])
    expect(c.rpc).not.toHaveBeenCalled()
  })

  it('membro pronto: entrega membro, permissões e can', async () => {
    const c = clienteFalso({ respostas: { admin_sessao: [PRONTO] } })
    let ultimo
    await iniciarSessao({ cliente: c, aoMudar: (e) => { ultimo = e } })
    expect(ultimo.tipo).toBe('pronto')
    expect(ultimo.sessao.membro.nome).toBe('Ana')
    expect(ultimo.can('geral', 'x')).toBe(true)
    expect(ultimo.can('administradores')).toBe(true)
  })

  it('aal1: segunda etapa', async () => {
    const c = clienteFalso({ respostas: { admin_sessao: [{ precisa_mfa: true }] } })
    let ultimo
    await iniciarSessao({ cliente: c, aoMudar: (e) => { ultimo = e } })
    expect(ultimo.tipo).toBe('segunda_etapa')
  })

  it('não membro: tenta o vínculo uma vez só; sem convite fica cidadão', async () => {
    const c = clienteFalso({ respostas: { admin_sessao: [null], admin_equipe_vincular: [{ vinculado: false }] } })
    const estados = []
    const s = await iniciarSessao({ cliente: c, aoMudar: (e) => estados.push(e.tipo) })
    expect(estados.at(-1)).toBe('cidadao')
    expect(estados).toContain('vincular')
    await s.recarregar()
    expect(c.chamadas.filter((n) => n === 'admin_equipe_vincular')).toHaveLength(1)
  })

  it('convite pendente: o vínculo liga e a sessão abre', async () => {
    const c = clienteFalso({ respostas: { admin_sessao: [null, PRONTO], admin_equipe_vincular: [{ vinculado: true }] } })
    let ultimo
    await iniciarSessao({ cliente: c, aoMudar: (e) => { ultimo = e } })
    expect(ultimo.tipo).toBe('pronto')
    expect(c.chamadas).toEqual(['admin_sessao', 'admin_equipe_vincular', 'admin_sessao'])
  })

  it('erro de rede na sessão: estado de erro (não confunde com cidadão)', async () => {
    const c = clienteFalso({ respostas: { admin_sessao: [new Error('Failed to fetch')] } })
    let ultimo
    await iniciarSessao({ cliente: c, aoMudar: (e) => { ultimo = e } })
    expect(ultimo.tipo).toBe('erro')
  })
})

describe('desmontarTudo', () => {
  it('esvazia o main, fecha os diálogos, aborta o sinal, revoga as URLs blob: e limpa os caches', () => {
    const sinal = sinalGlobal()
    const u1 = registrarUrl('blob:http://x/1')
    registrarUrl('blob:http://x/2')
    const cache = registrarCache(new Map([['a', 1]]))
    desmontarTudo()
    expect(limpeza.esvaziar).toHaveBeenCalledTimes(1)
    expect(limpeza.fecharDialogos).toHaveBeenCalledTimes(1)
    expect(sinal.aborted).toBe(true)
    expect(sinalGlobal().aborted).toBe(false)
    expect(limpeza.revogar.mock.calls.map((c) => c[0])).toEqual([u1, 'blob:http://x/2'])
    expect(cache.size).toBe(0)
    // Uma segunda desmontagem não revoga de novo.
    desmontarTudo()
    expect(limpeza.revogar).toHaveBeenCalledTimes(2)
  })

  it('SIGNED_OUT desmonta e volta a visitante', async () => {
    const c = clienteFalso({ respostas: { admin_sessao: [PRONTO] } })
    let ultimo
    await iniciarSessao({ cliente: c, aoMudar: (e) => { ultimo = e } })
    const sinal = sinalGlobal()
    c.usuario = null
    c.emitir('SIGNED_OUT', null)
    await esperar(); await esperar()
    expect(limpeza.esvaziar).toHaveBeenCalled()
    expect(sinal.aborted).toBe(true)
    expect(ultimo.tipo).toBe('visitante')
  })

  it('troca de usuário e USER_UPDATED desmontam; o mesmo usuário entrando de novo não', async () => {
    const c = clienteFalso({ respostas: { admin_sessao: [PRONTO] } })
    await iniciarSessao({ cliente: c, aoMudar: () => {} })
    c.emitir('SIGNED_IN', { user: { id: 'u1' } })
    c.emitir('TOKEN_REFRESHED', { user: { id: 'u1' } })
    await esperar()
    expect(limpeza.esvaziar).not.toHaveBeenCalled()
    c.usuario = { id: 'u2' }
    c.emitir('SIGNED_IN', { user: { id: 'u2' } })
    await esperar()
    expect(limpeza.esvaziar).toHaveBeenCalledTimes(1)
    c.emitir('USER_UPDATED', { user: { id: 'u2' } })
    await esperar()
    expect(limpeza.esvaziar).toHaveBeenCalledTimes(2)
  })

  it('perdeuAcesso (sem_permissao, membro_inativo) desmonta e relê a sessão', async () => {
    const c = clienteFalso({ respostas: { admin_sessao: [PRONTO, null], admin_equipe_vincular: [{ vinculado: false }] } })
    let ultimo
    const s = await iniciarSessao({ cliente: c, aoMudar: (e) => { ultimo = e } })
    await s.perdeuAcesso('membro_inativo')
    expect(limpeza.esvaziar).toHaveBeenCalledTimes(1)
    expect(ultimo.tipo).toBe('cidadao')
  })
})
