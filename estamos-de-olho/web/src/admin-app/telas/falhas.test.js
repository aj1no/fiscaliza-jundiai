// O que as duas telas mostram quando uma recarga falha: nada do recorte anterior pode ficar à vista.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { criarDocumentoFalso } from '../../teste/dom-falso.js'
import { criarRecorte } from '../filtros.js'
import { ErroPainel } from '../erros.js'

const mini = vi.hoisted(() => ({ opcoes: null, mostrar: null }))
vi.mock('../icones.js', () => ({ icone: () => document.createElement('svg') }))
vi.mock('../mapa-mini.js', () => ({ montarMini: (_c, o) => { mini.opcoes = o; mini.mostrar = vi.fn(); return { mostrar: mini.mostrar, dispose() {} } } }))
vi.mock('../mapa-controle.js', () => ({ criarControleDoMapa: () => ({ pintarModo() {}, mostrar() {}, vazio() {}, dispose() {} }) }))

const { montarGeral } = await import('./geral.js')
const { montarMapa } = await import('./mapa.js')

const HOJE = '2026-12-22'
const totais = { recebidos: 3, abertos: 1, validacao: 1, resolvidos: 1, expirados: 0, tempo_medio: 2, tempo_mediano: 2 }
const bairro = { bairro_id: 1, nome: 'Centro', total: 3, resolvidos: 1, tem_contorno: true, centro: { lat: 0, lng: 0 } }
const RESPOSTAS = {
  admin_painel_geral: { atual: totais, anterior: null, variacao: null, comparavel: false, motivo_sem_comparacao: 'antes_do_inicio', por_categoria: [], por_bairro: [], consertos_no_periodo: 1, inicio_dados: HOJE },
  // A caixa mais antiga é parcial: a tela diz isso sob o gráfico.
  admin_painel_serie: [{ de: '2026-12-13', ate: '2026-12-15', parcial: true, recebidos: 1, resolvidos: 0, anterior: null }, { de: '2026-12-16', ate: HOJE, parcial: false, recebidos: 2, resolvidos: 1, anterior: null }],
  admin_painel_ultimas: [],
  admin_mapa_bairros: [bairro],
  admin_mapa_pontos: { pontos: [{ protocolo: 1, lat: 0, lng: 0, categoria: 'buraco', situacao: 'aberto', bairro_id: 1, bairro: 'Centro' }], total: 1 },
  admin_matriz_bairro_categoria: { categorias: [], linhas: [], total: 0 },
  admin_bairros_contornos: { type: 'FeatureCollection', features: [] },
}
let falhar
let raiz
const abrir = (montar, extra = {}) => {
  raiz = document.createElement('div')
  document.body.append(raiz)
  return montar({
    raiz, can: () => true, recorte: criarRecorte({ hoje: HOJE }), rota: { consulta: {} },
    dados: { rpc: async (nome) => { if (falhar) throw new ErroPainel('rede'); return RESPOSTAS[nome] } },
    navegar() {}, mudar() {}, avisar() {}, definirBairros() {}, travarSituacao() {}, guardarCamada() {}, exportarDados() {}, ...extra,
  })
}
const assentar = () => new Promise((ok) => setTimeout(ok))

beforeEach(() => {
  falhar = false
  const doc = criarDocumentoFalso()
  const comum = (criar) => (...a) => {
    const e = criar(...a)
    e.classList = { toggle() {}, add() {}, remove() {}, contains: () => false }
    e.removeAttribute = (k) => e.attributes.delete(k)
    e.clientWidth = 600; e.clientHeight = 220
    return e
  }
  doc.createElement = comum(doc.createElement)
  doc.createElementNS = comum(doc.createElementNS)
  doc.createTextNode = (t) => { const e = doc.createElement('texto'); e.textContent = t; return e }
  vi.stubGlobal('document', doc)
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  // O DOM falso só anexa nós; as telas anexam textos também.
  const { append } = Object.getPrototypeOf(doc.body)
  vi.spyOn(Object.getPrototypeOf(doc.body), 'append').mockImplementation(function (...nos) { append.apply(this, nos.map((n) => (typeof n === 'string' ? doc.createTextNode(n) : n))) })
})
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('Visão geral', () => {
  it('a linha do intervalo parcial some quando a recarga da série falha', async () => {
    const tela = abrir(montarGeral)
    await assentar()
    const parcial = raiz.querySelector('.parcial')
    expect(parcial.hidden).toBe(false)
    expect(parcial.textContent).toContain('Intervalo parcial: 3 de')
    falhar = true
    tela.aoMudarRecorte()
    await assentar()
    expect(parcial.hidden).toBe(true)
    falhar = false
    tela.aoMudarRecorte()
    await assentar()
    expect(parcial.hidden).toBe(false)
  })
  it('minimapa que não abre: o aviso do Mapa, com "Tentar novamente"', async () => {
    abrir(montarGeral)
    await assentar()
    const tentar = vi.fn()
    mini.opcoes.aoFalhar(tentar)
    const aviso = raiz.querySelector('.loading-geo')
    expect(aviso.getAttribute('role')).toBe('alert')
    expect(aviso.textContent).toContain('Não foi possível abrir o mapa.')
    const botao = aviso.querySelector('button')
    expect(botao.textContent).toBe('Tentar novamente')
    botao.click()
    expect(tentar).toHaveBeenCalledTimes(1)
    expect(raiz.querySelector('.loading-geo').getAttribute('role')).toBe('status')
  })
})

describe('Mapa', () => {
  it('aberto pelas Estatísticas na taxa, já mostra a taxa; com situação escolhida, não', async () => {
    const legenda = async (situacao) => {
      const recorte = criarRecorte({ hoje: HOJE })
      recorte.mudar({ situacao })
      abrir(montarMapa, { recorte, rota: { consulta: { camada: 'bairros' }, params: { medida: 'taxa' } } })
      await assentar()
      return raiz.textContent
    }
    expect(await legenda(null)).toContain('Taxa = resolvidos ÷ total registrado')
    expect(await legenda('aberto')).toContain('A escala acompanha o maior total filtrado.')
  })
  it('voltar para "Quantidade" tira a taxa do endereço: recarregar não a traz de volta', async () => {
    const guardarCamada = vi.fn()
    abrir(montarMapa, { guardarCamada, rota: { consulta: { camada: 'bairros' }, params: { medida: 'taxa' } } })
    await assentar()
    expect(guardarCamada).not.toHaveBeenCalled()
    raiz.querySelector('#metricGeo').querySelector = () => ({ focus() {} }) // o DOM falso não lê [data-measure=…]
    raiz.querySelectorAll('button').find((b) => b.dataset.measure === 'total').click()
    expect(guardarCamada).toHaveBeenCalledTimes(1)
    expect(guardarCamada).toHaveBeenCalledWith('bairros')
    expect(raiz.textContent).toContain('A escala acompanha o maior total filtrado.')
  })
  it('em Bairros, o texto sob o mapa some quando a recarga falha e volta com a resposta seguinte', async () => {
    const tela = abrir(montarMapa, { rota: { consulta: { camada: 'bairros' } } })
    await assentar()
    const info = raiz.querySelector('.geo-info')
    expect(info.textContent).toContain('A escala acompanha o maior total filtrado.')
    falhar = true
    tela.aoMudarRecorte()
    await assentar()
    expect(info.textContent).toBe('')
    expect(info.children).toHaveLength(0)
    falhar = false
    tela.aoMudarRecorte()
    await assentar()
    expect(info.textContent).toContain('A escala acompanha o maior total filtrado.')
  })
})
