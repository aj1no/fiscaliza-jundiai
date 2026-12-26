// Tela Comunidade: indicadores, filtros, ordens, páginas, "Por bairro", exportação e respostas fora de ordem.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { adiada, assentar, comDado, comTexto, instalarDom } from '../../teste/dom-painel.js'
import { ErroPainel } from '../erros.js'
import { desmontarTudo } from '../sessao.js'
import { fecharTodos } from '../dialogo.js'

const perfis = vi.hoisted(() => [])
vi.mock('../icones.js', () => ({ icone: (n) => { const e = document.createElement('svg'); e.dataset.icone = n; return e } }))
vi.mock('./perfil.js', () => ({ abrirPerfil: (item, op) => perfis.push({ item, ...op }) }))
const { montarComunidade } = await import('./comunidade.js')
const { abrirExportacao } = await import('../exportar.js')

const AGORA = '2026-12-22T18:30:00Z'
const id = (n) => String(n).padStart(8, '0') + '-0000-4000-8000-000000000000'
const conta = (n, extra = {}) => ({ conta_id: id(n), apelido: 'conta_' + n, criado_em: '2026-01-02T12:00:00Z', situacao: 'regular', relatos: 8, apoios: 1, consertos: 5, emblemas: 4, penalidades: 0,
  top3: [{ codigo: 'confirmador', nivel: 2 }, { codigo: 'pioneiro', nivel: 1 }, { codigo: 'primeiro_relato', nivel: 1 }], ultima_atividade: { em: '2026-12-22T17:49:00Z', bairro: 'Centro' }, ...extra })
const BAIRROS = [{ bairro_id: 7, bairro: 'Vila Rio', autores: 3, relatos: 4, media: 1.3 }, { bairro_id: 3, bairro: 'Centro', autores: 1, relatos: 2, media: 2 }, { bairro_id: null, bairro: null, autores: 1, relatos: 1, media: 1 }]

let vezes, avisos, pedidos, responder, lista, raiz, barra, tela, exportado
const listas = () => pedidos.filter((p) => p.nome === 'admin_comunidade_listar').map((p) => p.args)
const ultima = () => listas().at(-1)
const texto = () => raiz.textContent
const [campo, bairro, situacao, limpar, porBairro] = [0, 1, 2, 3, 4].map((i) => () => (i ? barra.antes[i] : barra.antes[0].querySelector('input')))
const mudar = async (s, v) => { s.value = v; s.disparar('change'); await assentar() }
const linhas = () => raiz.querySelectorAll('tr').filter((t) => 'member' in t.dataset)

async function abrir(letras = { comunidade: 'RX' }) {
  raiz = document.createElement('div')
  document.body.append(raiz)
  tela = montarComunidade({
    raiz, can: (a, l) => (letras[a] ?? '').includes(l.toUpperCase()), cliente: {}, navegar() {}, avisar: (t) => avisos.push(t), recorte: { hoje: () => '2026-12-22' },
    dados: { rpc: async (nome, args, o = {}) => { pedidos.push({ nome, args, ...o }); return responder(nome, args) } },
    personalizarFiltros: (b) => { barra = b; return () => { barra = null } }, exportarDados: (e) => { exportado = e; vezes++ },
  })
  await assentar(); await assentar()
}
beforeEach(() => {
  vezes = 0; avisos = []; pedidos = []; perfis.length = 0; exportado = null
  lista = (a) => ({ itens: Array.from({ length: 10 }, (_, i) => conta((a.p_pagina - 1) * 10 + i + 1)), total: 25, agora: AGORA })
  responder = (n, a) => (n === 'admin_comunidade_listar' ? lista(a) : n === 'admin_comunidade_bairros' ? BAIRROS : { contas: 1856, ativos_30d: 1286, confirmacoes_365d: 6879, com_emblemas: 0 })
  instalarDom()
})
afterEach(() => { tela?.dispose(); fecharTodos(); desmontarTudo(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('indicadores e diretório', () => {
  it('os quatro números do servidor (zero é número) e a lista pela atividade recente', async () => {
    await abrir()
    expect(raiz.querySelectorAll('.metric').map((m) => m.textContent)).toEqual(['Contas cadastradas1.856Todas as contas', 'Participantes ativos1.286Últimos 30 dias', 'Confirmações6.879De consertos em 365 dias', 'Com emblemas0Ao menos uma conquista'])
    expect(ultima()).toEqual({ p_filtros: { busca: null, bairro: null, situacao: null }, p_ordem: 'recente', p_pagina: 1 })
    expect(linhas()).toHaveLength(10)
    for (const x of ['conta_1', 'Conta #00000001', 'Regular', '1 apoio', '+1', 'Hoje · 14:49', 'Centro', '1–10 de 25 contas', '1 / 3']) expect(texto()).toContain(x)
    expect(barra.semRecorte).toBe(true)
  })
  it('a tela diz o que as contagens incluem, e nada do kit que seria falso', async () => {
    await abrir()
    expect(raiz.querySelector('.info').textContent).toBe('Relatos, consertos e apoios dos últimos 365 dias, incluindo relatos ocultos, ações em ocorrências recusadas e confirmações anuladas. O filtro de bairro inclui quem relatou na região nesse período. A tabela mostra o bairro da última atividade, de qualquer data. “Com emblemas” não conta as contas banidas.')
    expect(texto()).not.toMatch(/simulad|fictíci|prévia|mais frequente/i)
  })
  it('sem apelido, só o número; banida, sem número de emblemas; sem atividade; sem bairro', async () => {
    lista = () => ({ itens: [conta(1, { apelido: null }), conta(2, { situacao: 'banida', emblemas: null, top3: null, penalidades: 2 }), conta(3, { ultima_atividade: null, emblemas: 0, top3: [] }), conta(4, { ultima_atividade: { em: '2026-12-21T12:00:00Z', bairro: null } })], total: 4, agora: AGORA })
    await abrir()
    const [a, b, c, d] = linhas().map((l) => l.textContent)
    expect(a.match(/Conta #00000001/g)).toHaveLength(1)
    expect(a).not.toContain('null')
    expect(b).toContain('Banida'); expect(b).toContain('2 penalidades'); expect(b).toContain('—')
    expect(c).toContain('—'); expect(c).toContain('Sem atividade'); expect(c).not.toContain('Sem bairro')
    expect(d).toContain('Ontem · 09:00'); expect(d).toContain('Sem bairro')
  })
  it('as quatro ordens e as páginas; a ordem volta à primeira página', async () => {
    await abrir()
    comDado(raiz, 'foco', 'proxima').click(); await assentar()
    expect(ultima().p_pagina).toBe(2)
    expect(texto()).toContain('11–20 de 25 contas')
    for (const [rotulo, ordem] of [['Mais participativos', 'participativos'], ['Mais emblemas', 'emblemas'], ['Mais penalidades', 'penalidades'], ['Atividade recente', 'recente']]) {
      comTexto(raiz, 'button', rotulo).click(); await assentar()
      expect(ultima()).toMatchObject({ p_ordem: ordem, p_pagina: 1 })
      expect(comTexto(raiz, 'button', rotulo).getAttribute('aria-pressed')).toBe('true')
    }
  })
  it('a lista encolheu com a pessoa no fim dela: vai para a última página', async () => {
    await abrir()
    lista = (a) => ({ itens: a.p_pagina > 1 ? [] : [conta(1)], total: 1, agora: AGORA })
    comDado(raiz, 'foco', 'proxima').click(); await assentar(); await assentar()
    expect(texto()).toContain('1–1 de 1 conta')
    expect(texto()).not.toContain('contas1')
  })
})

describe('filtros', () => {
  it('busca com "Conta #", bairro e situação vão ao servidor; Limpar volta a tudo', async () => {
    await abrir()
    expect(campo().placeholder).toBe('Buscar apelido ou número da conta')
    campo().value = ' Conta #0000 '; campo().disparar('keydown', { key: 'Enter', preventDefault() {} }); await assentar()
    expect(bairro().children.map((o) => o.textContent)).toEqual(['Todos os bairros', 'Centro', 'Vila Rio'])
    await mudar(bairro(), '7'); await mudar(situacao(), 'suspensa')
    expect(ultima().p_filtros).toEqual({ busca: '#0000', bairro: 7, situacao: 'suspensa' })
    comTexto(raiz, 'button', 'Mais emblemas').click(); await assentar()
    limpar().click(); await assentar()
    expect(ultima()).toEqual({ p_filtros: { busca: null, bairro: null, situacao: null }, p_ordem: 'recente', p_pagina: 1 })
    expect([campo().value, bairro().value, situacao().value]).toEqual(['', '', ''])
  })
  it('vazio, com como sair dele', async () => {
    lista = (a) => (a.p_filtros.situacao ? { itens: [], total: 0, agora: AGORA } : { itens: [conta(1)], total: 1, agora: AGORA })
    await abrir()
    await mudar(situacao(), 'banida')
    expect(texto()).toContain('Nenhuma conta encontrada.')
    comTexto(raiz, 'button', 'Limpar filtros').click(); await assentar()
    expect(linhas()).toHaveLength(1)
  })
  it('a escolha continua ao voltar para a tela, e não passa para outra conta', async () => {
    await abrir()
    await mudar(situacao(), 'suspensa')
    tela.dispose(); await abrir()
    expect(ultima().p_filtros.situacao).toBe('suspensa')
    tela.dispose(); desmontarTudo(); await abrir()
    expect(ultima().p_filtros.situacao).toBe(null)
  })
  it('a resposta de um filtro anterior não pinta por cima', async () => {
    await abrir()
    const lenta = adiada(); const outra = lista
    lista = () => lenta.promessa
    await mudar(situacao(), 'suspensa')
    lista = () => ({ itens: [conta(77)], total: 1, agora: AGORA })
    await mudar(situacao(), 'banida')
    lenta.ok(outra({ p_pagina: 1 })); await assentar()
    expect(linhas()).toHaveLength(1)
    expect(texto()).toContain('conta_77')
  })
})

describe('por bairro', () => {
  it('escolher um bairro filtra e tira busca e situação; o que não tem bairro não é filtro', async () => {
    await abrir()
    campo().value = 'ana'; campo().disparar('keydown', { key: 'Enter', preventDefault() {} })
    await mudar(situacao(), 'suspensa')
    porBairro().click(); await assentar()
    const d = document.querySelector('dialog')
    for (const x of ['Participação por bairro', 'Autores', 'Vila Rio', '1,3', 'Sem bairro']) expect(d.textContent).toContain(x)
    expect(comTexto(d, 'button', 'Sem bairro')).toBe(null)
    comTexto(d, 'button', 'Vila Rio').click(); await assentar()
    expect(document.querySelector('dialog')).toBe(null)
    expect(ultima().p_filtros).toEqual({ busca: null, bairro: 7, situacao: null })
    expect(bairro().value).toBe('7')
  })
  it('diz o que entra nos números; sem nenhum relato, também', async () => {
    await abrir()
    porBairro().click(); await assentar()
    expect(document.querySelector('dialog').textContent).toContain('Autores de relatos nos últimos 365 dias, incluindo relatos ocultos e em ocorrências recusadas. Selecione um bairro para ver essas contas.')
    fecharTodos(); tela.dispose()
    const certo = responder
    responder = (n, a) => (n === 'admin_comunidade_bairros' ? [] : certo(n, a))
    await abrir()
    porBairro().click(); await assentar()
    expect(document.querySelector('dialog').textContent).toContain('Nenhum relato das contas cadastradas nos últimos 365 dias.')
  })
  it('a lista de bairros falhou: o diálogo diz e tenta de novo', async () => {
    const certo = responder
    responder = (n, a) => { if (n === 'admin_comunidade_bairros') throw new ErroPainel('rede'); return certo(n, a) }
    await abrir()
    porBairro().click(); await assentar()
    expect(document.querySelector('dialog').textContent).toContain('Sem conexão')
    responder = certo
    comTexto(document.querySelector('dialog'), 'button', 'Tentar novamente').click(); await assentar()
    expect(document.querySelector('dialog').textContent).toContain('Vila Rio')
    expect(bairro().children).toHaveLength(3)
  })
})

// Enquanto a lista nova não chega, as linhas à vista são da anterior: a posição e as vizinhas delas já não valem.
describe('enquanto a lista é lida', () => {
  const casos = [
    ['a próxima página', () => comDado(raiz, 'foco', 'proxima').click()],
    ['outro filtro', () => { situacao().value = 'suspensa'; situacao().disparar('change') }],
    ['outra ordem', () => comTexto(raiz, 'button', 'Mais emblemas').click()],
    ['a busca, antes mesmo do pedido', () => { campo().value = 'ana'; campo().disparar('input') }],
  ]
  it.each(casos)('%s: a linha velha não abre, nem pelo botão', async (_nome, agir) => {
    await abrir()
    const lenta = adiada()
    lista = () => lenta.promessa
    agir()
    linhas()[2].disparar('click')
    comDado(raiz, 'foco', 'abrir-' + id(3)).click()
    expect(perfis).toHaveLength(0)
    expect(raiz.querySelector('section#directory').getAttribute('aria-busy')).toBe('true')
  })
  it('digitar com uma leitura no ar: a resposta dela não solta as linhas antes da busca nova', async () => {
    await abrir()
    const lenta = adiada(); const outra = lista
    lista = () => lenta.promessa
    comDado(raiz, 'foco', 'proxima').click()
    campo().value = 'ana'; campo().disparar('input')
    lenta.ok(outra({ p_pagina: 2 })); await assentar(); await assentar()
    linhas()[2].disparar('click')
    expect(perfis).toHaveLength(0)
    expect(raiz.querySelector('section#directory').getAttribute('aria-busy')).toBe('true')
    lista = outra
    campo().disparar('keydown', { key: 'Enter', preventDefault() {} }); await assentar()
    linhas()[2].disparar('click')
    expect(perfis[0].n).toBe(3)
  })
  it('os botões das linhas dizem que estão parados, e voltam', async () => {
    await abrir()
    const outra = lista
    const parados = () => linhas().flatMap((l) => l.querySelectorAll('button')).map((b) => b.getAttribute('aria-disabled') === 'true')
    expect(parados()).not.toContain(true)
    for (const [certo, agir] of [[true, () => comTexto(raiz, 'button', 'Mais emblemas').click()], [false, () => { campo().value = 'ana'; campo().disparar('input'); campo().disparar('keydown', { key: 'Enter', preventDefault() {} }) }]]) {
      const lenta = adiada()
      lista = () => lenta.promessa
      agir()
      expect(parados()).toHaveLength(20); expect(parados()).not.toContain(false)
      expect(comDado(raiz, 'foco', 'proxima').getAttribute('aria-disabled')).not.toBe('true')
      if (certo) { lenta.ok(outra({ p_pagina: 1 })); await assentar(); expect(parados()).not.toContain(true) } else {
        lenta.falha(new ErroPainel('rede')); await assentar(); lista = outra
        comTexto(raiz, 'button', 'Tentar novamente').click(); await assentar()
        expect(parados()).toHaveLength(20); expect(parados()).not.toContain(true)
      }
    }
  })
  it('chegou: a linha abre na posição da página nova', async () => {
    await abrir()
    const lenta = adiada(); const outra = lista
    lista = () => lenta.promessa
    comDado(raiz, 'foco', 'proxima').click()
    lenta.ok(outra({ p_pagina: 2 })); await assentar()
    linhas()[2].disparar('click')
    expect([perfis[0].item.conta_id, perfis[0].n]).toEqual([id(13), 13])
  })
  it('quem usa as setas ou digita na busca não perde o foco', async () => {
    await abrir()
    const lenta = adiada(); const outra = lista
    lista = () => lenta.promessa
    const seta = comDado(raiz, 'foco', 'proxima')
    seta.focus(); seta.click()
    expect(document.activeElement).toBe(seta)
    for (let e = seta; e; e = e.parentNode) expect(e.inert).not.toBe(true)
    lenta.ok(outra({ p_pagina: 2 })); await assentar()
    expect(document.activeElement).toBe(comDado(raiz, 'foco', 'proxima'))
    campo().focus()
    campo().value = 'a'; campo().disparar('keydown', { key: 'Enter', preventDefault() {} }); await assentar()
    expect(document.activeElement).toBe(campo())
  })
  it('exportar: o total só vale para os filtros com que foi contado', async () => {
    await abrir()
    const lenta = adiada()
    lista = () => lenta.promessa
    comDado(raiz, 'foco', 'proxima').click(); await tela.exportar()
    expect(exportado.total).toBe(25)
    campo().value = 'ana'; campo().disparar('input'); await tela.exportar()
    expect(exportado).toMatchObject({ total: null, filtros: { busca: 'ana' } })
    await mudar(situacao(), 'suspensa'); await tela.exportar()
    expect(exportado.total).toBe(null)
    lenta.ok({ itens: [], total: 0, agora: AGORA }); await assentar(); await tela.exportar()
    expect(exportado.total).toBe(0)
  })
})

describe('falhas, perfil e exportação', () => {
  it('sem os nomes dos bairros, exportar lê de novo; se falhar, diz, e o número interno nunca vai no lugar do nome', async () => {
    await abrir()
    await mudar(bairro(), '7')
    tela.dispose()
    const certo = responder
    responder = (n, a) => { if (n === 'admin_comunidade_bairros') throw new ErroPainel('rede'); return certo(n, a) }
    await abrir()
    await tela.exportar()
    expect(exportado).toBe(null)
    expect(avisos).toEqual([new ErroPainel('rede').message])
    responder = certo
    await tela.exportar()
    expect(exportado.nomeBairro).toBe('Vila Rio')
    responder = (n, a) => (n === 'admin_comunidade_bairros' ? [] : certo(n, a))
    tela.dispose(); await abrir(); await tela.exportar()
    expect(exportado.nomeBairro).toBe(null)
    expect(bairro().children.at(-1).textContent).toBe('Bairro selecionado')
  })
  it('dois cliques em exportar com os bairros a caminho: um diálogo só, e depois volta a valer', async () => {
    await abrir(); await mudar(bairro(), '7'); tela.dispose()
    const certo = responder; const lenta = adiada()
    responder = (n, a) => (n === 'admin_comunidade_bairros' ? lenta.promessa : certo(n, a))
    await abrir()
    vezes = 0
    const [a, b] = [tela.exportar(), tela.exportar()]
    lenta.ok(BAIRROS); await a; await b
    expect(vezes).toBe(1)
    await tela.exportar()
    expect(vezes).toBe(2)
  })
  it('os bairros da abertura da tela chegam entre os dois cliques: ainda um diálogo só', async () => {
    await abrir(); await mudar(bairro(), '7'); tela.dispose()
    const certo = responder; const [daTela, doClique] = [adiada(), adiada()]; const filas = [daTela, doClique]
    responder = (n, a) => (n === 'admin_comunidade_bairros' ? filas.shift().promessa : certo(n, a))
    await abrir()
    vezes = 0
    const a = tela.exportar()
    daTela.ok(BAIRROS); await assentar()
    const b = tela.exportar()
    doClique.ok(BAIRROS); await a; await b
    expect(vezes).toBe(1)
  })
  it('o nível do emblema está no nome da imagem, e não só na dica', async () => {
    await abrir()
    expect(linhas()[0].querySelectorAll('img').map((i) => i.alt)).toEqual(['Confirmador · Nível 2', 'Pioneiro · Nível 1', 'Primeiro relato'])
  })
  it('cada bloco falha sozinho e tenta de novo', async () => {
    const certo = responder
    responder = (n, a) => { if (n === 'admin_comunidade_resumo') throw new ErroPainel('rede'); return certo(n, a) }
    await abrir()
    expect(linhas()).toHaveLength(10)
    expect(raiz.querySelector('.estado')).not.toBe(null)
    responder = (n, a) => { if (n === 'admin_comunidade_listar') throw new ErroPainel('desconhecido'); return certo(n, a) }
    comTexto(raiz, 'button', 'Tentar novamente').click(); await assentar()
    expect(texto()).toContain('1.856')
    comTexto(raiz, 'button', 'Mais emblemas').click(); await assentar()
    expect(linhas()).toHaveLength(0)
    responder = certo
    comTexto(raiz, 'button', 'Tentar novamente').click(); await assentar()
    expect(linhas()).toHaveLength(10)
  })
  it('a linha abre o perfil na posição dela; andar para outra página leva o diretório junto', async () => {
    await abrir()
    linhas()[9].disparar('click')
    const p = perfis[0]
    expect([p.item.conta_id, p.n, p.total]).toEqual([id(10), 10, 25])
    const antes = listas().length
    expect((await p.contaNa(9)).item.conta_id).toBe(id(9))
    expect(listas()).toHaveLength(antes)
    const r = await p.contaNa(11)
    expect([r.item.conta_id, r.n, r.total]).toEqual([id(11), 11, 25])
    expect(texto()).toContain('11–20 de 25 contas')
    expect(p.foco(r.item).dataset.foco).toBe('abrir-' + id(11))
  })
  it('a posição pedida não existe mais: a última que existe', async () => {
    await abrir()
    linhas()[9].disparar('click')
    lista = (a) => ({ itens: a.p_pagina > 1 ? [] : [conta(1), conta(2)], total: 2, agora: AGORA })
    expect(await perfis[0].contaNa(11)).toMatchObject({ n: 2, total: 2, item: { conta_id: id(2) } })
  })
  it('o diálogo de exportar diz o que as contagens incluem; o das outras áreas, não', async () => {
    const op = { dados: {}, can: () => true, recorte: { de: '2025-12-23', ate: '2026-12-22' }, filtros: {}, total: 3, avisar() {} }
    abrirExportacao({ ...op, area: 'comunidade', tipo: 'diretorio' })
    expect(document.querySelector('dialog').textContent).toContain('Relatos, consertos e apoios dos últimos 365 dias, incluindo relatos ocultos, ações em ocorrências recusadas e confirmações anuladas. Emblemas contam desde o cadastro, e penalidades são de qualquer data, incluindo as encerradas e as revertidas.')
    fecharTodos(); await assentar()
    expect(document.querySelector('dialog')).toBe(null)
    abrirExportacao({ ...op, area: 'geral' })
    expect(document.querySelector('dialog').textContent).toContain('Exportar dados')
    expect(document.querySelector('dialog').textContent).not.toContain('desde o cadastro')
  })
  it('exporta o filtro da tela, com o nome do bairro', async () => {
    await abrir()
    await mudar(bairro(), '7')
    await tela.exportar()
    expect(exportado).toMatchObject({ total: 25, tipo: 'diretorio', filtros: { busca: null, bairro: 7, situacao: null }, nomeBairro: 'Vila Rio', recorte: { de: '2025-12-23', ate: '2026-12-22' } })
  })
})
