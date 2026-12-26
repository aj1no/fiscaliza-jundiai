import { beforeEach, describe, expect, it } from 'vitest'
import { criarHistoria } from './historia.js'

// Histórico do navegador falso: entradas {url, state}, com a posição atual.
function navegadorFalso(hash = '#geral', search = '') {
  const h = { itens: [{ url: '/admin.html' + search + hash, state: null }], i: 0 }
  const local = {
    get pathname() { return '/admin.html' },
    get search() { return /\?[^#]*(?=#|$)/.exec(h.itens[h.i].url.split('#')[0])?.[0] ?? '' },
    get hash() { const p = h.itens[h.i].url.indexOf('#'); return p < 0 ? '' : h.itens[h.i].url.slice(p) },
  }
  const resolver = (url) => (url.startsWith('#') ? local.pathname + local.search + url : url)
  h.historia = {
    get state() { return h.itens[h.i].state },
    replaceState(state, _t, url) { h.itens[h.i] = { url: resolver(url), state } },
    pushState(state, _t, url) { h.itens = [...h.itens.slice(0, h.i + 1), { url: resolver(url), state }]; h.i++ },
  }
  h.local = local
  h.voltar = (n = 1) => { h.i -= n }
  // Um link <a href="#…"> ou location.hash = …: entrada nova, sem estado.
  h.link = (hash) => { h.historia.pushState(null, '', hash) }
  // O que o navegador avisa: popstate em toda volta ou link; hashchange, depois, só quando nada muda antes do #.
  h.alvo = new EventTarget()
  h.avisar = (antes) => {
    h.alvo.dispatchEvent(new Event('popstate'))
    const [a, b] = [antes, h.itens[h.i].url].map((u) => u.split('#'))
    return Promise.resolve().then(() => { if (a[0] === b[0] && a[1] !== b[1]) h.alvo.dispatchEvent(new Event('hashchange')) })
  }
  h.ir = (n) => { const antes = h.itens[h.i].url; h.i += n; return h.avisar(antes) }
  return h
}

let nav
let membro
let historia
const montar = (hash, search) => {
  nav = navegadorFalso(hash, search)
  historia = criarHistoria({ historia: nav.historia, local: nav.local, membro: () => membro })
}
const agora = () => [nav.local.search + nav.local.hash, nav.historia.state?.membro ?? null]
beforeEach(() => { membro = 'dono'; montar() })

describe('cada entrada do histórico leva o membro que a abriu', () => {
  it('a entrada sem carimbo é aceita como está e ganha o carimbo ao ser mostrada', () => {
    montar('#lista?bairro=3&protocolo=12', '?camada=calor')
    historia.conferir()
    expect(agora()).toEqual(['?camada=calor#lista?bairro=3&protocolo=12', 'dono'])
  })
  it('abrir e trocar carimbam', () => {
    historia.abrir('#lista?bairro=3')
    expect(agora()).toEqual(['#lista?bairro=3', 'dono'])
    historia.trocar('#lista?bairro=4')
    expect(agora()).toEqual(['#lista?bairro=4', 'dono'])
    expect(nav.itens).toHaveLength(2)
  })
  it('Voltar, na outra conta, não traz filtros, ficha nem pessoa da anterior', () => {
    historia.abrir('#lista?bairro=3&protocolo=12')
    nav.link('#historico?admin=abc'); historia.conferir()
    nav.link('#geral'); historia.conferir()
    membro = 'moderacao'
    historia.conferir()
    nav.voltar(); historia.conferir()
    expect(agora()).toEqual(['#historico', 'moderacao'])
    nav.voltar(); historia.conferir()
    expect(agora()).toEqual(['#lista', 'moderacao'])
  })
  it('Voltar, na mesma conta, guarda os filtros', () => {
    historia.abrir('#lista?bairro=3'); nav.link('#geral'); historia.conferir()
    nav.voltar(); historia.conferir()
    expect(agora()).toEqual(['#lista?bairro=3', 'dono'])
  })
  it('sem membro (a sessão acabou), a troca de endereço não apaga o carimbo que havia', () => {
    historia.abrir('#lista?bairro=3')
    membro = null
    historia.trocar('#lista')
    expect(agora()).toEqual(['#lista', 'dono'])
  })
})

describe('troca de conta: os parâmetros saem do endereço', () => {
  const depois = (dados) => { montar('#lista?bairro=3&protocolo=12', '?camada=calor'); historia.sairDaConta(dados); return nav.local.search + nav.local.hash }
  it('havia uma conta: com tela aberta, ou em qualquer estado que já a conhecia', () => {
    expect(depois({ comTela: true, estado: 'carregando' })).toBe('?camada=calor#lista')
    for (const estado of ['pronto', 'segunda_etapa', 'cidadao', 'desativado', 'sessao_expirada', 'erro']) expect(depois({ comTela: false, estado }), estado).toBe('?camada=calor#lista')
  })
  it('não havia conta: o endereço que a pessoa abriu continua', () => {
    for (const estado of ['carregando', 'visitante']) expect(depois({ comTela: false, estado }), estado).toBe('?camada=calor#lista?bairro=3&protocolo=12')
  })
})

describe('Voltar e Avançar pintam a tela do endereço, uma vez', () => {
  let pintadas
  beforeEach(() => {
    pintadas = []
    historia.ouvir(nav.alvo, () => { historia.conferir(); pintadas.push(nav.local.search + nav.local.hash) })
  })
  it('também quando muda o que vem antes do # (?camada=), em que o navegador não avisa hashchange', async () => {
    historia.abrir('/admin.html?camada=calor#mapa?bairro=3')
    await nav.ir(-1)
    await nav.ir(1)
    expect(pintadas).toEqual(['#geral', '?camada=calor#mapa?bairro=3'])
  })
  it('só o # muda: os dois avisos chegam, e a tela é pintada uma vez', async () => {
    historia.abrir('#lista?bairro=3')
    await nav.ir(-1)
    expect(pintadas).toEqual(['#geral'])
  })
  it('um link do menu', async () => {
    nav.link('#moderacao')
    await nav.avisar('/admin.html#geral')
    expect(pintadas).toEqual(['#moderacao'])
  })
  it('abrir e trocar não pintam: quem os chama já pinta', async () => {
    historia.abrir('#lista')
    historia.trocar('#lista?bairro=3')
    await nav.avisar('/admin.html#lista?bairro=3')
    expect(pintadas).toEqual([])
  })
  it('a tela só é trocada depois de quem mudou o endereço terminar', async () => {
    nav.link('#penalidades')
    const fim = nav.avisar('/admin.html#geral')
    expect(pintadas).toEqual([])
    await fim
    expect(pintadas).toEqual(['#penalidades'])
  })
})
