import { describe, it, expect, vi, afterEach } from 'vitest'
import { criarDocumentoFalso } from './teste/dom-falso.js'
import {
  escalaTipos, escalaConsertos, escalaBairros, textoResolvidos,
  textoBarraTipo, textoBarraConserto, textoBarraBairro, ligarExpansor, montarDetalhes, RESSALVA,
} from './numeros-detalhes.js'

describe('escalaTipos', () => {
  it('só publicados > 0, em ordem decrescente, relativo ao maior', () => {
    const r = escalaTipos([
      { categoria: 'arvore', publicados: 3 },
      { categoria: 'buraco', publicados: 12 },
      { categoria: 'outros', publicados: 0 },
    ])
    expect(r.map((x) => x.categoria)).toEqual(['buraco', 'arvore'])
    expect(r.map((x) => x.pct)).toEqual([100, 25])
  })
  it('um único tipo com 0 dá lista vazia; entrada ausente também', () => {
    expect(escalaTipos([{ categoria: 'outros', publicados: 0 }])).toEqual([])
    expect(escalaTipos(undefined)).toEqual([])
  })
})

describe('escalaConsertos', () => {
  it('sem publicados não dá NaN', () => {
    const r = escalaConsertos([{ categoria: 'buraco', publicados: 0, publicados_resolvidos: 0 }])
    expect(r).toHaveLength(1)
    expect(r[0].pct).toBe(0)
    expect(Number.isNaN(r[0].pct)).toBe(false)
  })
  it('pct = resolvidos / publicados', () => {
    const r = escalaConsertos([{ categoria: 'buraco', publicados: 24, publicados_resolvidos: 8 }])
    expect(r[0].resolvidos).toBe(8)
    expect(r[0].publicados).toBe(24)
    expect(r[0].pct).toBeCloseTo(100 / 3)
  })
  it('pct 0 quando o servidor não manda resolvidos', () => {
    const r = escalaConsertos([{ categoria: 'buraco', publicados: 4 }])
    expect(r[0].pct).toBe(0)
    expect(Number.isNaN(r[0].pct)).toBe(false)
  })
})

describe('escalaBairros', () => {
  it('no máximo 5, relativo ao maior', () => {
    const b = [10, 8, 6, 4, 2, 1, 1].map((abertos, i) => ({ bairro: 'B' + i, abertos }))
    const r = escalaBairros(b)
    expect(r).toHaveLength(5)
    expect(r[0].pct).toBe(100)
    expect(r[1].pct).toBe(80)
  })
  it('todos com 0 dão pct 0', () => {
    expect(escalaBairros([{ bairro: 'A', abertos: 0 }, { bairro: 'B', abertos: 0 }]).map((x) => x.pct)).toEqual([0, 0])
  })
})

describe('textos', () => {
  it('textoResolvidos', () => {
    expect(textoResolvidos(8, 24)).toEqual(['8 de 24', ' problemas publicados no período já foram resolvidos.'])
    expect(textoResolvidos(1234, 2000)[0]).toBe('1.234 de 2.000')
    expect(textoResolvidos(1, 1)).toEqual(['1 de 1', ' problema publicado no período já foi resolvido.'])
    expect(textoResolvidos(0, 0)).toBeNull()
    expect(textoResolvidos(null, 5)).toBeNull()
  })
  it('textos só para leitor de tela', () => {
    expect(textoBarraTipo(1)).toBe('1 problema publicado')
    expect(textoBarraTipo(1234)).toBe('1.234 problemas publicados')
    expect(textoBarraBairro(1)).toBe('1 problema aberto')
    expect(textoBarraBairro(3)).toBe('3 problemas abertos')
    expect(textoBarraConserto(8, 24)).toBe('8 de 24 resolvidos')
    expect(textoBarraConserto(1, 1)).toBe('1 de 1 resolvido')
    expect(textoBarraConserto(0, 1)).toBe('0 de 1 resolvido')
    expect(textoBarraConserto(1, 2)).toBe('1 de 2 resolvidos')
    expect(textoBarraConserto(1234, 2000)).toBe('1.234 de 2.000 resolvidos')
  })
})

// ligarExpansor com objetos mínimos (ambiente node, sem DOM): monta uma vez, Escape fecha e devolve o
// foco ao botão, e a rolagem respeita o movimento reduzido nos dois sentidos.
describe('ligarExpansor', () => {
  const alvo = () => {
    const ouvintes = {}
    return {
      ouvintes,
      addEventListener: (t, f) => { ouvintes[t] = f },
      removeEventListener: (t, f) => { if (ouvintes[t] === f) delete ouvintes[t] },
    }
  }
  const montarCena = ({ topo = 10, reduzido = () => false } = {}) => {
    const rotulo = { textContent: 'Ver detalhes' }
    const botao = {
      ...alvo(), disabled: true, attrs: {}, focos: [], rolagens: [], topo,
      querySelector: () => rotulo,
      setAttribute(k, v) { this.attrs[k] = v },
      getBoundingClientRect() { return { top: this.topo } },
      focus(o) { this.focos.push(o) },
      scrollIntoView(o) { this.rolagens.push(o) },
    }
    const area = { ...alvo(), hidden: true }
    const fim = alvo()
    let montagens = 0
    const exp = ligarExpansor({ botao, area, fim, montar: () => { montagens++ }, reduzido, janela: { innerHeight: 800 } })
    return { botao, area, fim, rotulo, exp, montagens: () => montagens }
  }

  it('monta uma vez só, mesmo abrindo e fechando várias vezes', () => {
    const c = montarCena()
    expect(c.botao.disabled).toBe(false)
    for (let i = 0; i < 3; i++) { c.botao.ouvintes.click(); c.botao.ouvintes.click() }
    expect(c.montagens()).toBe(1)
    expect(c.area.hidden).toBe(true)
  })

  it('abre com aria-expanded e rótulo "Recolher detalhes"; Escape na área fecha e o foco volta ao botão', () => {
    const c = montarCena()
    c.botao.ouvintes.click()
    expect(c.area.hidden).toBe(false)
    expect(c.botao.attrs['aria-expanded']).toBe('true')
    expect(c.rotulo.textContent).toBe('Recolher detalhes')
    c.area.ouvintes.keydown({ key: 'Tab' })
    expect(c.area.hidden).toBe(false)
    c.area.ouvintes.keydown({ key: 'Escape' })
    expect(c.area.hidden).toBe(true)
    expect(c.botao.attrs['aria-expanded']).toBe('false')
    expect(c.rotulo.textContent).toBe('Ver detalhes')
    expect(c.botao.focos).toEqual([{ preventScroll: true }])
  })

  it('"Recolher detalhes" do fim fecha e devolve o foco', () => {
    const c = montarCena()
    c.exp.abrir()
    c.fim.ouvintes.click()
    expect(c.area.hidden).toBe(true)
    expect(c.botao.focos.length).toBe(1)
  })

  it('movimento reduzido: rola sem animação ao abrir (botão abaixo do meio) e ao fechar (botão acima da tela)', () => {
    const c = montarCena({ topo: 600, reduzido: () => true })
    c.botao.ouvintes.click()
    c.botao.topo = -50
    c.botao.ouvintes.click()
    expect(c.botao.rolagens).toEqual([{ block: 'start', behavior: 'instant' }, { block: 'center', behavior: 'instant' }])
  })

  it('sem movimento reduzido a rolagem é suave; com o botão visível não rola', () => {
    const c = montarCena({ topo: 600 })
    c.botao.ouvintes.click()
    c.botao.topo = -50
    c.botao.ouvintes.click()
    expect(c.botao.rolagens.map((r) => r.behavior)).toEqual(['smooth', 'smooth'])
    const d = montarCena({ topo: 10 })
    d.botao.ouvintes.click(); d.botao.ouvintes.click()
    expect(d.botao.rolagens).toEqual([])
  })

  it('destruir remove os ouvintes', () => {
    const c = montarCena()
    c.exp.destruir()
    expect(c.botao.ouvintes.click).toBeUndefined()
    expect(c.fim.ouvintes.click).toBeUndefined()
    expect(c.area.ouvintes.keydown).toBeUndefined()
  })
})

// Textos que a tela afirma (auditoria F-12, I-13, I-26).
describe('montarDetalhes: textos verdadeiros', () => {
  afterEach(() => { vi.unstubAllGlobals() })
  const montar = (est) => {
    vi.stubGlobal('document', criarDocumentoFalso())
    const destino = document.createElement('div')
    montarDetalhes(destino, est, { srcMascote: () => 'x.svg' })
    return destino.textContent
  }
  it('sem problema publicado no período, não diz que não há conserto', () => {
    const t = montar({ por_categoria: [], bairros: [] })
    expect(t).toContain('Nenhum problema publicado neste período.')
    expect(t).not.toContain('Ainda não há conserto')
  })
  it('a lista de bairros diz "agora" e a ressalva admite que o bairro é estimado', () => {
    const t = montar({ por_categoria: [], bairros: [{ bairro: 'Centro', abertos: 2 }] })
    expect(t).toContain('Bairros com mais problemas abertos agora')
    expect(RESSALVA).toBe('Bairro estimado pelo centro de bairro mais próximo do ponto marcado; pode não coincidir com o bairro oficial.')
    expect(t).toContain(RESSALVA)
    expect(t).not.toContain('perto da divisa')
  })
})
