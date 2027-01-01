// Relatórios: o editor, a prévia da última resposta, as permissões e a geração. O mapa, o desenho e os arquivos são falsos aqui.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { adiada, assentar, comTexto, instalarDom } from '../../teste/dom-painel.js'
import { medidas, respostaDe, respostaSo } from '../../teste/massa-relatorio.js'
import { ErroPainel } from '../erros.js'
import { criarRecorte } from '../filtros.js'
import { fecharTodos } from '../dialogo.js'
import { configurarDesmontagem, desmontarTudo } from '../sessao.js'

const HOJE = '2026-12-22'
const falso = vi.hoisted(() => ({ captura: null, gerar: null, folhas: [], descartes: 0 }))
vi.mock('../icones.js', () => ({ icone: () => document.createElement('svg') }))
vi.mock('../relatorios/captura-mapa.js', () => ({ criarCaptura: () => ({ pedir: (...a) => falso.captura(...a), dispose: () => { falso.descartes++ } }) }))
vi.mock('../relatorios/gerar.js', () => ({ gerarRelatorio: (o) => falso.gerar(o) }))
vi.mock('../relatorios/desenho.js', () => ({
  FONTES: [],
  comporPaginas: (m) => ({ paginas: m.blocos.length > 3 ? [[], []] : [[]] }),
  desenharFolha: (m, _c, i, { mapa }) => { const e = document.createElement('canvas'); e.folha = { m, i, mapa }; return e },
}))
const { montarRelatorios } = await import('./relatorios.js')

const BAIRROS = [{ bairro_id: 2, nome: 'Eloy' }, { bairro_id: 1, nome: 'Centro' }, { bairro_id: null, nome: null }]
let ouvintes, raiz, cabecalho, tela, pedidos, responder, avisos
const id = (x) => raiz.querySelector('#' + x) ?? cabecalho.querySelector('#' + x)
const de = (nome) => pedidos.filter((p) => p.nome === nome).map((p) => p.args)
const folha = () => id('r-paper').children[0]?.folha
const recado = () => id('r-msg').textContent
const escolher = async (x, valor, tipo = 'change') => { id(x).value = valor; id(x).disparar(tipo); await assentar() }
const marcar = async (x, sim) => { id(x).checked = sim; id(x).disparar('change'); await assentar() }
async function abrir({ nega = [], recorte = criarRecorte({ hoje: HOJE }) } = {}) {
  raiz = document.createElement('div')
  cabecalho = document.createElement('header')
  document.body.append(cabecalho, raiz)
  tela = montarRelatorios({
    raiz, cabecalho, recorte, avisar: (t) => avisos.push(t),
    can: (a, l) => !nega.includes(a + l), dados: { rpc: (nome, args, o) => { pedidos.push({ nome, args, o }); return responder(nome, args) } },
  })
  await assentar()
}
beforeEach(() => {
  const doc = instalarDom()
  doc.fonts = { load: async () => {} }
  ouvintes = {}
  doc.addEventListener = (t, f) => { ouvintes[t] = f }
  pedidos = []; avisos = []
  falso.captura = async () => 'imagem'
  falso.gerar = async () => {}
  falso.descartes = 0
  responder = async (nome, a) => (nome === 'admin_mapa_bairros' ? BAIRROS : nome === 'admin_bairros_contornos' ? { fontes: ['osm'], features: [] }
    : respostaSo(a.p_secoes, { filtros: a.p_filtros }))
  configurarDesmontagem({ esvaziar: () => {}, esvaziarShell: () => {}, fecharDialogos: fecharTodos, revogar: () => {} })
})
afterEach(() => { tela?.dispose(); desmontarTudo(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('a prévia', () => {
  it('abre no Panorama dos últimos 30 dias, com o total do servidor e os botões prontos', async () => {
    await abrir()
    expect(de('admin_relatorio_dados')).toEqual([{ p_filtros: { de: '2026-11-23', ate: HOJE, bairros: [], categorias: [], situacao: null }, p_secoes: ['overview', 'map', 'trend', 'categories', 'districts', 'compare'] }])
    expect(id('r-hits').textContent).toBe('30 registros')
    expect(id('r-count').textContent).toBe('6 de 7')
    expect(id('r-page').textContent).toBe('1 de 2')
    expect(folha()).toMatchObject({ i: 0, mapa: { imagem: 'imagem' } })
    expect([id('make-pdf').disabled, id('make-xlsx').disabled, recado()]).toEqual([false, false, ''])
    expect(id('r-paper').children[0].getAttribute('aria-label')).toBe('Panorama de Jundiaí · 23/11/2026 a 22/12/2026 · 30 registros · Página 1')
  })
  it('título e observação só redesenham; o resto pede de novo', async () => {
    await abrir()
    await escolher('r-title', 'Meu título', 'input')
    await escolher('r-note', 'nota', 'input')
    expect(folha().m).toMatchObject({ titulo: 'Meu título', nota: 'nota' })
    expect(de('admin_relatorio_dados')).toHaveLength(1)
    await escolher('r-status', 'aberto')
    expect(de('admin_relatorio_dados')).toHaveLength(2)
  })
  it('a resposta atrasada de um filtro antigo não é pintada', async () => {
    await abrir()
    const velha = adiada()
    const nova = adiada()
    const fila = [velha, nova]
    responder = () => fila.shift().promessa
    await escolher('r-status', 'aberto')
    await escolher('r-status', 'resolvido')
    nova.ok(respostaDe({ atual: medidas(7), filtros: { de: HOJE, ate: HOJE, situacao: 'resolvido' } }))
    await assentar()
    velha.ok(respostaDe({ atual: medidas(99) }))
    await assentar()
    expect(id('r-hits').textContent).toBe('7 registros')
  })
  it('enquanto o mapa não chega não se baixa; a captura atrasada de outro filtro não entra', async () => {
    const primeira = adiada()
    const segunda = adiada()
    const fila = [primeira, segunda]
    falso.captura = () => fila.shift().promessa
    await abrir()
    expect([recado(), id('make-pdf').disabled, folha().mapa]).toEqual(['Preparando mapa…', true, null])
    await escolher('r-status', 'aberto')
    primeira.ok('velha')
    await assentar()
    expect([folha().mapa, id('make-pdf').disabled]).toEqual([null, true])
    segunda.ok('nova')
    await assentar()
    expect([folha().mapa.imagem, id('make-pdf').disabled]).toEqual(['nova', false])
  })
  it('sem o mapa: diz, não deixa baixar e tenta de novo', async () => {
    falso.captura = async () => { throw new Error('x') }
    await abrir()
    expect(recado()).toBe('Mapa indisponível. Tentar novamente')
    expect(folha().mapa).toEqual({ falhou: true })
    expect(id('make-pdf').disabled).toBe(true)
    falso.captura = async () => 'imagem'
    comTexto(id('r-msg'), 'button', 'Tentar').click()
    await assentar()
    expect([recado(), id('make-pdf').disabled]).toEqual(['', false])
    expect(de('admin_relatorio_dados')).toHaveLength(1)
  })
  it('erro na leitura: nenhum número à vista, e a nova tentativa', async () => {
    await abrir()
    const bom = responder
    responder = async () => { throw new ErroPainel('rede') }
    await escolher('r-status', 'aberto')
    expect([id('r-paper').children.length, id('r-hits').textContent, id('r-page').textContent]).toEqual([0, '', '—'])
    responder = bom
    comTexto(id('r-msg'), 'button', 'Tentar').click()
    await assentar()
    expect(id('r-hits').textContent).toBe('30 registros')
  })
  it('data inválida, nenhuma seção e nenhum registro: o motivo, sem folha e sem baixar', async () => {
    await abrir()
    await escolher('r-period', '0')
    expect(id('r-dates').hidden).toBe(false)
    await escolher('r-first', '2026-12-23')
    expect([id('r-err').textContent, recado(), id('make-pdf').disabled, id('r-paper').children.length]).toEqual(['Confira as datas do período.', 'Selecione um período válido.', true, 0])
    await escolher('r-period', '7')
    expect(id('r-err').textContent).toBe('')
    for (const k of ['overview', 'map', 'trend', 'categories', 'districts', 'compare']) await marcar('r-part-' + k, false)
    expect(recado()).toBe('Selecione pelo menos uma seção.')
    responder = async () => respostaDe({ atual: medidas(0) })
    await marcar('r-part-overview', true)
    expect(recado()).toBe('Nenhuma ocorrência encontrada. Tente outros filtros.')
  })
  it('vários bairros, em ordem alfabética, e "Limpar seleção"', async () => {
    await abrir()
    expect(comTexto(raiz, 'details', 'Centro').querySelectorAll('label').map((l) => l.textContent)).toEqual(['Centro', 'Eloy'])
    await marcar('sel-bairros-1', true)
    expect(id('lab-bairros').textContent).toBe('Centro')
    await marcar('sel-bairros-2', true)
    expect(id('lab-bairros').textContent).toBe('2 bairros')
    expect(de('admin_relatorio_dados').at(-1).p_filtros.bairros).toEqual([1, 2])
    expect(folha().m.escopo[0]).toBe('Centro, Eloy')
    comTexto(raiz, 'details', 'Centro').querySelectorAll('button')[0].click()
    await assentar()
    expect(id('lab-bairros').textContent).toBe('Todos os bairros')
  })
  it('clique fora e Escape fecham a lista aberta; Escape devolve o foco a ela', async () => {
    await abrir()
    const d = comTexto(raiz, 'details', 'Centro')
    d.open = true
    ouvintes.click({ type: 'click', target: d.querySelectorAll('label')[0] })
    expect(d.open).toBe(true)
    ouvintes.click({ type: 'click', target: id('r-title') })
    expect(d.open).toBe(false)
    d.open = true
    d.querySelectorAll('input')[0].focus()
    ouvintes.keydown({ type: 'keydown', key: 'Escape' })
    expect([d.open, document.activeElement]).toEqual([false, d.querySelector('summary')])
  })
  it('modelo troca título, seções e mapa; Redefinir volta tudo', async () => {
    await abrir()
    await escolher('r-status', 'aberto')
    await escolher('r-model', '1')
    expect([id('r-title').value, id('r-map').value, id('r-count').textContent, id('r-status').value]).toEqual(['Fiscalização por bairro', 'points', '4 de 7', 'aberto'])
    id('r-reset').click()
    await assentar()
    expect([id('r-title').value, id('r-status').value, id('r-period').value]).toEqual(['Panorama de Jundiaí', '', '30'])
  })
  it('com situação, o mapa de resolução fica desligado e diz por quê', async () => {
    await abrir()
    await escolher('r-map', 'resolution')
    await escolher('r-status', 'aberto')
    expect(id('r-map').value).toBe('districts')
    expect(raiz.textContent).toContain('A taxa inclui todas as situações.')
    await escolher('r-status', '')
    expect(id('r-map').value).toBe('resolution')
  })
  it('o que foi montado fica para a volta e some na troca de conta', async () => {
    await abrir()
    await escolher('r-title', 'Guardado', 'input')
    tela.dispose()
    await abrir()
    expect(id('r-title').value).toBe('Guardado')
    desmontarTudo()
    tela.dispose()
    await abrir()
    expect(id('r-title').value).toBe('Panorama de Jundiaí')
  })
  it('ao sair, o cabeçalho e a página voltam ao que eram', async () => {
    await abrir()
    expect(document.body.className).toContain('report-mode')
    tela.dispose()
    expect([document.body.className.includes('report-mode'), cabecalho.children.length, falso.descartes]).toEqual([false, 0, 1])
  })
})

describe('permissões', () => {
  it('sem o Mapa: pede a tabela no lugar dele, não pede contorno e explica', async () => {
    await abrir({ nega: ['mapar'] })
    expect(de('admin_relatorio_dados')[0].p_secoes).toEqual(['overview', 'districts', 'trend', 'categories', 'compare'])
    expect(de('admin_bairros_contornos')).toEqual([])
    expect(folha().m.blocos[0]).toBe('districts')
    expect(raiz.textContent).toContain('a tabela de bairros entra no lugar dele')
    expect(id('r-map').hidden).toBe(true)
  })
  it('o Mapa retirado com a tela aberta: a tabela com as linhas, a frase, e a geração pede o mesmo; devolvido, o mapa volta', async () => {
    falso.gerar = vi.fn(async () => {})
    await abrir()
    await escolher('r-model', '2')
    expect(folha().m.blocos).toContain('map')
    expect(folha().m.blocos).not.toContain('districts')
    const com = responder
    responder = async (nome, a) => (a.p_secoes ? respostaSo(a.p_secoes, { filtros: a.p_filtros, mapa: { com_pontos: false, pontos: null, bairros: [] } }) : com(nome, a))
    await escolher('r-status', 'aberto')
    expect([folha().m.blocos[0], folha().m.bairros.length, recado(), id('r-map').hidden]).toEqual(['districts', 3, '', true])
    expect(raiz.textContent).toContain('a tabela de bairros entra no lugar dele')
    id('make-pdf').click()
    await assentar()
    expect(falso.gerar.mock.calls[0][0].secoes).toEqual(['overview', 'map', 'trend', 'categories', 'districts', 'compare'])
    responder = com
    await escolher('r-status', '')
    expect([folha().m.blocos.includes('map'), id('r-map').hidden, raiz.textContent.includes('no lugar dele')]).toEqual([true, false, false])
  })
  it('sem exportar: a prévia, sem os botões', async () => {
    await abrir({ nega: ['relatoriosx'] })
    expect([id('make-pdf'), id('make-xlsx')]).toEqual([null, null])
    expect(folha()).toBeTruthy()
  })
  it('sem a lista: diz que o Excel sai sem as ocorrências, e é assim que ele é pedido', async () => {
    falso.gerar = vi.fn(async () => {})
    await abrir({ nega: ['listar'] })
    expect(raiz.textContent).toContain('o Excel sai sem a planilha')
    id('make-xlsx').click()
    await assentar()
    expect(falso.gerar.mock.calls[0][0]).toMatchObject({ formato: 'xlsx', comLista: false })
  })
  it('só com Relatórios, os bairros vêm do próprio relatório', async () => {
    await abrir({ nega: ['listar', 'geralr', 'mapar'] })
    expect(de('admin_mapa_bairros')).toEqual([])
    expect(de('admin_relatorio_dados')).toContainEqual({ p_filtros: { de: '2025-12-23', ate: HOJE }, p_secoes: ['districts'] })
    expect(comTexto(raiz, 'details', 'Centro')).toBeTruthy()
  })
})

describe('baixar', () => {
  it('"Gerando…", editor parado e um arquivo só para dois cliques', async () => {
    const espera = adiada()
    falso.gerar = vi.fn(() => espera.promessa)
    await abrir()
    id('make-pdf').click()
    id('make-pdf').click()
    id('make-xlsx').click()
    expect([id('make-pdf').textContent, id('make-pdf').disabled, id('make-xlsx').disabled, raiz.querySelector('.report-editor').inert]).toEqual(['Gerando…', true, true, true])
    espera.ok()
    await assentar()
    expect(falso.gerar).toHaveBeenCalledTimes(1)
    expect(falso.gerar.mock.calls[0][0].filtros).toMatchObject({ de: '2026-11-23', ate: HOJE })
    expect([id('make-pdf').textContent, id('make-pdf').disabled, raiz.querySelector('.report-editor').inert]).toEqual(['Baixar PDF', false, false])
    expect(avisos).toEqual(['Relatório gerado em PDF'])
  })
  it('a prévia passa a mostrar a leitura do arquivo', async () => {
    falso.gerar = async (o) => { const r = respostaDe({ atual: medidas(31) }); expect(await o.desenhar(o.montar(r), r)).toHaveLength(2) }
    await abrir()
    id('make-pdf').click()
    await assentar()
    expect(id('r-hits').textContent).toBe('31 registros')
  })
  it('falha: diz o motivo; se os dados mudaram, a prévia é lida de novo', async () => {
    falso.gerar = async () => { throw new ErroPainel('recorte_mudou') }
    await abrir()
    id('make-pdf').click()
    await assentar()
    expect(avisos[0]).toMatch(/^Os dados mudaram/)
    expect(de('admin_relatorio_dados')).toHaveLength(2)
    falso.gerar = async () => { throw new ErroPainel('relatorio_nao_fecha') }
    id('make-xlsx').click()
    await assentar()
    expect(avisos.pop()).toMatch(/^Os totais e a lista/)
    expect(de('admin_relatorio_dados')).toHaveLength(3)
    falso.gerar = async () => { throw new TypeError('x') }
    id('make-pdf').click()
    await assentar()
    expect(avisos[1]).toBe('Falha ao gerar arquivo. Tente novamente.')
  })
  it('sair da tela cancela a geração, em silêncio', async () => {
    let sinal
    falso.gerar = (o) => { sinal = o.sinal; return new Promise((_, n) => o.sinal.addEventListener('abort', () => n(new ErroPainel('abortado')))) }
    await abrir()
    id('make-pdf').click()
    tela.dispose()
    await assentar()
    expect([sinal.aborted, avisos]).toEqual([true, []])
  })
})
