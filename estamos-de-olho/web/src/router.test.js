import { describe, it, expect, vi } from 'vitest'
import { rotear, iniciarRoteador } from './router.js'
import { CATEGORIAS } from './categorias.js'

describe('rotear com hash malformado', () => {
  it('percent-encoding inválido cai no mapa', () => {
    expect(rotear('#/p/%E0%A4%A')).toEqual({ tela: 'mapa', params: {} })
    expect(rotear('#/u/%')).toEqual({ tela: 'mapa', params: {} })
  })
})

describe('rotear: rotas da v5', () => {
  const INICIO = { tela: 'inicio', params: {} }
  it.each(['', '#', '#/', '#inicio-site'])('%j abre a home', (h) => {
    expect(rotear(h)).toEqual(INICIO)
  })
  it.each(['#mapa', '#/mapa'])('%s abre o mapa', (h) => {
    expect(rotear(h)).toEqual({ tela: 'mapa', params: {} })
  })
  it('#mapa/relatar abre relatar sem categoria', () => {
    expect(rotear('#mapa/relatar')).toEqual({ tela: 'relatar', params: {} })
  })
  it.each(CATEGORIAS.map((c) => c.id))('#mapa/relatar-%s', (cat) => {
    expect(rotear(`#mapa/relatar-${cat}`)).toEqual({ tela: 'relatar', params: { categoria: cat } })
  })
  it.each(['#mapa/relatar-xyz', '#mapa/relatar-', '#mapa/outra', '#mapa/relatar-buraco/x'])('%s cai no mapa', (h) => {
    expect(rotear(h)).toEqual({ tela: 'mapa', params: {} })
  })
  it.each(['todos', 'pendente', 'aberto', 'resolvido'])('#mapa/lista-%s', (filtro) => {
    expect(rotear(`#mapa/lista-${filtro}`)).toEqual({ tela: 'acompanhar', params: { filtro } })
  })
  it('lista com filtro invalido cai no mapa', () => {
    expect(rotear('#mapa/lista-xyz')).toEqual({ tela: 'mapa', params: {} })
    expect(rotear('#mapa/lista-')).toEqual({ tela: 'mapa', params: {} })
  })
  it('#sobre e #/sobre', () => {
    expect(rotear('#sobre')).toEqual({ tela: 'sobre', params: {} })
    expect(rotear('#/sobre')).toEqual({ tela: 'sobre', params: {} })
  })
  it('rotas antigas seguem iguais', () => {
    expect(rotear('#/p/abc')).toEqual({ tela: 'detalhe', params: { id: 'abc' } })
    expect(rotear('#/u/xyz')).toEqual({ tela: 'perfil', params: { id: 'xyz' } })
    expect(rotear('#/relatar?problema=p1')).toEqual({ tela: 'relatar', params: { problema: 'p1' } })
    expect(rotear('#/relatar')).toEqual({ tela: 'relatar', params: {} })
    for (const t of ['eu', 'entrar', 'apelido', 'admin']) {
      expect(rotear(`#/${t}`)).toEqual({ tela: t, params: {} })
    }
    expect(rotear('#/e-agora')).toEqual({ tela: 'e-agora', params: {} })
    expect(rotear('#/e-agora/7')).toEqual({ tela: 'e-agora', params: { id: '7' } })
  })
  it('rota desconhecida cai no mapa', () => {
    expect(rotear('#/qualquer')).toEqual({ tela: 'mapa', params: {} })
  })
})

describe('rotear', () => {
  it('rotas conhecidas', () => {
    expect(rotear('#/mapa')).toEqual({ tela: 'mapa', params: {} })
    expect(rotear('#/p/abc')).toEqual({ tela: 'detalhe', params: { id: 'abc' } })
    expect(rotear('#/relatar')).toEqual({ tela: 'relatar', params: {} })
    expect(rotear('#/eu')).toEqual({ tela: 'eu', params: {} })
    expect(rotear('#/u/xyz')).toEqual({ tela: 'perfil', params: { id: 'xyz' } })
    expect(rotear('#/entrar')).toEqual({ tela: 'entrar', params: {} })
    expect(rotear('#/apelido')).toEqual({ tela: 'apelido', params: {} })
    expect(rotear('#/sobre')).toEqual({ tela: 'sobre', params: {} })
    expect(rotear('#/admin')).toEqual({ tela: 'admin', params: {} })
  })
  it('relatar aceita ?problema= e ignora consulta nas outras rotas', () => {
    expect(rotear('#/relatar?problema=abc')).toEqual({ tela: 'relatar', params: { problema: 'abc' } })
    expect(rotear('#/relatar?outro=1')).toEqual({ tela: 'relatar', params: {} })
    expect(rotear('#/relatar?problema=')).toEqual({ tela: 'relatar', params: {} })
    expect(rotear('#/relatar/x?problema=abc')).toEqual({ tela: 'mapa', params: {} })
    expect(rotear('#/sobre?x=1')).toEqual({ tela: 'sobre', params: {} })
  })
  it('desconhecidas viram mapa', () => {
    expect(rotear('#/xyz')).toEqual({ tela: 'mapa', params: {} })
    expect(rotear('#/p')).toEqual({ tela: 'mapa', params: {} })
  })
})

describe('rotas novas', () => {
  it('numeros e ranking abrem a home com os detalhes (C6); e-agora é rota', () => {
    expect(rotear('#/numeros')).toEqual({ tela: 'inicio', params: { detalhes: true } })
    expect(rotear('#/ranking')).toEqual({ tela: 'inicio', params: { detalhes: true } })
    expect(rotear('#/e-agora')).toEqual({ tela: 'e-agora', params: {} })
    expect(rotear('#/e-agora/abc')).toEqual({ tela: 'e-agora', params: { id: 'abc' } })
  })
  it('ranking com subcaminho também abre os detalhes; numeros com subcaminho cai no mapa', () => {
    expect(rotear('#/ranking/bairros')).toEqual({ tela: 'inicio', params: { detalhes: true } })
    expect(rotear('#/numeros/x')).toEqual({ tela: 'mapa', params: {} })
  })
  it('e-agora com id inválido (%E0) volta ao mapa', () => {
    expect(rotear('#/e-agora/%E0')).toEqual({ tela: 'mapa', params: {} })
  })
})

describe('iniciarRoteador', () => {
  it('monta a tela, desmonta a anterior e mostra "Em construção" sem módulo', () => {
    const ouvintes = {}
    const janela = { location: { hash: '#/sobre' }, addEventListener: (n, f) => { ouvintes[n] = f } }
    const el = { innerHTML: '', replaceChildren() { this.innerHTML = '' }, textContent: '' }
    const desmontar = vi.fn()
    const montar = vi.fn(() => desmontar)
    const parar = iniciarRoteador({ sobre: { montar } }, el, janela)
    expect(montar).toHaveBeenCalledWith(el, {})
    janela.location.hash = '#/eu'
    ouvintes.hashchange()
    expect(desmontar).toHaveBeenCalledTimes(1)
    expect(el.textContent).toBe('Em construção')
    expect(typeof parar).toBe('function')
  })

  it('redireciono da guarda usa location.replace (sem empilhar histórico) e limpa a tela', () => {
    const replace = vi.fn()
    const janela = { location: { hash: '#/eu', replace }, addEventListener() {} }
    const el = { replaceChildren: vi.fn() }
    const montar = vi.fn()
    iniciarRoteador({ eu: { montar }, entrar: { montar } }, el, janela, () => '#/entrar')
    expect(replace).toHaveBeenCalledWith('#/entrar')
    expect(el.replaceChildren).toHaveBeenCalled()
    expect(montar).not.toHaveBeenCalled()
  })
  it('popstate que troca a busca (?p=) remonta; com a mesma busca, fica com o hashchange', () => {
    const ouvintes = {}
    const janela = { location: { hash: '#/p/1', search: '' }, addEventListener: (n, f) => { ouvintes[n] = f } }
    const el = { replaceChildren() {} }
    const montar = vi.fn()
    iniciarRoteador({ detalhe: { montar }, mapa: { montar } }, el, janela)
    expect(montar).toHaveBeenCalledTimes(1)
    janela.location.hash = '#/p/2'
    ouvintes.popstate()
    expect(montar).toHaveBeenCalledTimes(1)
    ouvintes.hashchange()
    expect(montar).toHaveBeenCalledTimes(2)
    janela.location.hash = '#mapa'
    janela.location.search = '?p=-46.88,-23.19'
    ouvintes.popstate()
    expect(montar).toHaveBeenCalledTimes(3)
    expect(montar).toHaveBeenLastCalledWith(el, {})
    ouvintes.popstate()
    expect(montar).toHaveBeenCalledTimes(3)
  })
  it('hashchange de verdade para o endereço já montado não monta de novo; o sintético monta', () => {
    const ouvintes = {}
    const janela = { location: { hash: '#/p/1', search: '' }, addEventListener: (n, f) => { ouvintes[n] = f } }
    const montar = vi.fn()
    iniciarRoteador({ detalhe: { montar }, mapa: { montar } }, { replaceChildren() {} }, janela)
    expect(montar).toHaveBeenCalledTimes(1)
    // popstate que troca a busca já montou; o hashchange real que vem junto é ignorado
    janela.location.search = '?p=1,2'
    janela.location.hash = '#mapa'
    ouvintes.popstate()
    expect(montar).toHaveBeenCalledTimes(2)
    ouvintes.hashchange({ isTrusted: true })
    expect(montar).toHaveBeenCalledTimes(2)
    // sintético (irPara para a mesma rota) monta
    ouvintes.hashchange({ isTrusted: false })
    expect(montar).toHaveBeenCalledTimes(3)
    // real, com endereço novo, monta
    janela.location.hash = '#/p/2'
    ouvintes.hashchange({ isTrusted: true })
    expect(montar).toHaveBeenCalledTimes(4)
  })
  it('sem replace (mocks), cai em location.hash', () => {
    const janela = { location: { hash: '#/eu' }, addEventListener() {} }
    iniciarRoteador({}, { replaceChildren() {} }, janela, () => '#/entrar')
    expect(janela.location.hash).toBe('#/entrar')
  })
})
