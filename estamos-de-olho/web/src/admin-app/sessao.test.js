import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  iniciarSessao, desmontarTudo, configurarDesmontagem, registrarUrl, registrarCache, sinalGlobal, estadoDe,
} from './sessao.js'

// Cliente falso do supabase-js: sessão, eventos de auth e RPCs com respostas em fila.
function clienteFalso({ usuario = { id: 'u1' }, respostas = {} } = {}) {
  let ouvinte = null
  // Como no servidor: quem não tem linha na equipe recebe sem_permissao do portão, nunca uma resposta vazia.
  respostas = { admin_equipe_listar: [new Error('sem_permissao')], ...respostas }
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

// Menu, nome e título do membro anterior somem na hora, sem esperar a releitura de admin_sessao.
describe('troca de conta ou perda de acesso: o shell é esvaziado antes de qualquer resposta', () => {
  const comShell = async (respostas) => {
    const ordem = []
    configurarDesmontagem({ ...limpeza, esvaziarShell: () => ordem.push('shell') })
    const c = clienteFalso({ respostas })
    const s = await iniciarSessao({ cliente: c, aoMudar: (e) => ordem.push(e.tipo) })
    ordem.length = 0
    return { c, s, ordem }
  }
  afterEach(() => configurarDesmontagem({ esvaziarShell: () => {} }))

  it('SIGNED_IN de outra conta: shell esvaziado com admin_sessao ainda pendente', async () => {
    const { c, ordem } = await comShell({ admin_sessao: [PRONTO] })
    c.rpc = vi.fn(() => new Promise(() => {}))
    c.usuario = { id: 'u2' }
    c.emitir('SIGNED_IN', { user: { id: 'u2' } })
    await esperar(); await esperar()
    expect(ordem).toEqual(['shell', 'carregando'])
  })

  it('perdeuAcesso: shell esvaziado antes da releitura', async () => {
    const { s, ordem } = await comShell({ admin_sessao: [PRONTO, null], admin_equipe_vincular: [{ vinculado: true }] })
    const p = s.perdeuAcesso('sem_permissao')
    expect(ordem[0]).toBe('shell')
    await p
    expect(ordem.at(-1)).toBe('cidadao')
  })
})

describe('membro desativado', () => {
  // admin_sessao devolve null para o desativado e para quem não é da equipe; só exigir_proprietario
  // (admin_equipe_listar) responde membro_inativo ou sem_permissao.
  it('membro_inativo na sondagem: estado desativado', async () => {
    const c = clienteFalso({ respostas: { admin_sessao: [null], admin_equipe_vincular: [{ vinculado: true }], admin_equipe_listar: [new Error('membro_inativo')] } })
    let ultimo
    await iniciarSessao({ cliente: c, aoMudar: (e) => { ultimo = e } })
    expect(ultimo.tipo).toBe('desativado')
  })
  it('sem_permissao na sondagem: cidadão', async () => {
    const c = clienteFalso({ respostas: { admin_sessao: [null], admin_equipe_vincular: [{ vinculado: false }], admin_equipe_listar: [new Error('sem_permissao')] } })
    let ultimo
    await iniciarSessao({ cliente: c, aoMudar: (e) => { ultimo = e } })
    expect(ultimo.tipo).toBe('cidadao')
  })
  it('sem rede na sondagem: erro, sem afirmar que a pessoa não é da equipe', async () => {
    const c = clienteFalso({ respostas: { admin_sessao: [null], admin_equipe_vincular: [{ vinculado: false }], admin_equipe_listar: [new Error('Failed to fetch')] } })
    let ultimo
    await iniciarSessao({ cliente: c, aoMudar: (e) => { ultimo = e } })
    expect(ultimo).toMatchObject({ tipo: 'erro', codigo: 'rede' })
  })
  it('falha do servidor na sondagem: erro com nova tentativa, nunca "só para administradores"', async () => {
    for (const mensagem of ['canceling statement due to statement timeout', 'mfa_necessario']) {
      const c = clienteFalso({ respostas: { admin_sessao: [null], admin_equipe_vincular: [{ vinculado: true }], admin_equipe_listar: [new Error(mensagem), new Error('membro_inativo')] } })
      const tipos = []
      const s = await iniciarSessao({ cliente: c, aoMudar: (e) => tipos.push(e.tipo) })
      expect(tipos.at(-1)).toBe('erro')
      expect(tipos).not.toContain('cidadao')
      await s.recarregar()
      expect(tipos.at(-1)).toBe('desativado')
    }
  })
  it('leitura concluída sem admin_sessao: erro, não cidadão', async () => {
    const c = clienteFalso({ respostas: { admin_sessao: [null], admin_equipe_vincular: [{ vinculado: true }], admin_equipe_listar: [{ membros: [] }] } })
    let ultimo
    await iniciarSessao({ cliente: c, aoMudar: (e) => { ultimo = e } })
    expect(ultimo).toMatchObject({ tipo: 'erro', codigo: 'desconhecido' })
  })
  it('membro ativo não é sondado', async () => {
    const c = clienteFalso({ respostas: { admin_sessao: [PRONTO] } })
    await iniciarSessao({ cliente: c, aoMudar: () => {} })
    expect(c.chamadas).toEqual(['admin_sessao'])
  })
})

describe('sessão expirada', () => {
  // Sem apagar a sessão guardada, o app mandaria #/entrar de volta para #/eu (rotas.js): a pessoa não
  // chegaria ao login.
  const comSaida = (respostas) => {
    const c = clienteFalso({ respostas })
    c.auth.signOut = vi.fn(async () => { c.usuario = null; c.emitir('SIGNED_OUT', null); return { error: null } })
    return c
  }
  it('ao abrir: apaga só a sessão deste navegador e fica em sessao_expirada', async () => {
    const c = comSaida({ admin_sessao: [new Error('JWT expired')] })
    let ultimo
    await iniciarSessao({ cliente: c, aoMudar: (e) => { ultimo = e } })
    await esperar(); await esperar()
    expect(c.auth.signOut).toHaveBeenCalledWith({ scope: 'local' })
    expect(ultimo.tipo).toBe('sessao_expirada')
  })
  it('numa chamada com a tela aberta: desmonta tudo e leva ao login', async () => {
    const c = comSaida({ admin_sessao: [PRONTO] })
    let ultimo
    const s = await iniciarSessao({ cliente: c, aoMudar: (e) => { ultimo = e } })
    await s.perdeuAcesso('sessao_expirada')
    await esperar(); await esperar()
    expect(limpeza.esvaziar).toHaveBeenCalled()
    expect(c.auth.signOut).toHaveBeenCalledWith({ scope: 'local' })
    expect(ultimo.tipo).toBe('sessao_expirada')
  })
  it('sair por vontade própria continua sendo visitante, e entrar de novo limpa o aviso', async () => {
    const c = comSaida({ admin_sessao: [new Error('JWT expired'), PRONTO] })
    let ultimo
    await iniciarSessao({ cliente: c, aoMudar: (e) => { ultimo = e } })
    await esperar(); await esperar()
    c.usuario = { id: 'u1' }
    c.emitir('SIGNED_IN', { user: { id: 'u1' } })
    await esperar(); await esperar()
    expect(ultimo.tipo).toBe('pronto')
    c.usuario = null
    c.emitir('SIGNED_OUT', null)
    await esperar(); await esperar()
    expect(ultimo.tipo).toBe('visitante')
  })
})

describe('sair', () => {
  const comTela = async (respostas = { admin_sessao: [PRONTO] }, signOut = async () => ({ error: null })) => {
    const c = clienteFalso({ respostas })
    c.auth.signOut = vi.fn(signOut)
    const tipos = []
    const saida = vi.fn(() => new Promise(() => {}))
    const s = await iniciarSessao({ cliente: c, aoMudar: (e) => tipos.push(e.tipo), sairDaConta: saida })
    tipos.length = 0
    c.chamadas.length = 0
    return { c, s, tipos, saida }
  }
  it('no clique, com o servidor mudo: a tela some, os diálogos fecham e o estado é visitante', async () => {
    const { s, tipos, saida, c } = await comTela()
    s.sair()
    expect([limpeza.esvaziar.mock.calls.length, limpeza.fecharDialogos.mock.calls.length, tipos]).toEqual([1, 1, ['visitante']])
    expect(saida).toHaveBeenCalledWith(c)
  })
  it('a sessão que ainda está guardada não traz a tela de volta enquanto a saída não acaba; depois, quem entra, entra', async () => {
    const { c, s, tipos, saida } = await comTela()
    let acabar
    saida.mockImplementation(() => new Promise((ok) => { acabar = ok }))
    const saiu = s.sair()
    c.emitir('SIGNED_IN', { user: { id: 'u1' } }) // o auth-js repete o evento quando a aba volta à frente
    await esperar(); await esperar()
    expect([tipos, c.chamadas]).toEqual([['visitante'], []])
    acabar(); await saiu
    c.emitir('SIGNED_IN', { user: { id: 'u1' } })
    await esperar(); await esperar()
    expect(tipos.at(-1)).toBe('pronto')
  })
  it('SIGNED_OUT de outra aba, com a sessão antiga ainda guardada: visitante, sem reler nem chamar admin_sessao', async () => {
    const { c, tipos } = await comTela()
    c.auth.getSession.mockClear()
    c.emitir('SIGNED_OUT', null)
    await esperar(); await esperar()
    expect([tipos, c.chamadas, c.auth.getSession.mock.calls.length, limpeza.esvaziar.mock.calls.length]).toEqual([['visitante'], [], 0, 1])
  })
  it('SIGNED_OUT com uma releitura em curso: a resposta dela não monta a tela', async () => {
    const { c, s, tipos } = await comTela()
    let responder
    c.rpc = vi.fn(() => new Promise((ok) => { responder = ok }))
    const relendo = s.recarregar()
    await esperar()
    c.emitir('SIGNED_OUT', null)
    await esperar()
    responder({ data: PRONTO, error: null })
    await relendo; await esperar()
    expect(tipos).toEqual(['carregando', 'visitante'])
  })
  it('sair e entrar de novo em seguida, com a mesma conta: a sessão nova abre', async () => {
    const { c, tipos } = await comTela()
    c.emitir('SIGNED_OUT', null)
    c.emitir('SIGNED_IN', { user: { id: 'u1' } })
    await esperar(); await esperar()
    expect(tipos).toEqual(['visitante', 'carregando', 'pronto'])
  })
})
