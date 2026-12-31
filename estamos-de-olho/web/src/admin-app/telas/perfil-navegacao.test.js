// O perfil: as cinco abas, anterior e próximo, a ficha aberta a partir dele e a volta ao mesmo lugar, permissões, conta banida,
// respostas atrasadas e uma consulta por abertura.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { adiada, assentar, comDado, comTexto, instalarDom } from '../../teste/dom-painel.js'
import { criarDados } from '../dados.js'
import { desmontarTudo, configurarDesmontagem } from '../sessao.js'
import { fecharTodos } from '../dialogo.js'
import { escolhaDasPenalidades } from '../penalidade.js'

vi.mock('../icones.js', () => ({ icone: (n) => { const e = document.createElement('svg'); e.dataset.icone = n; return e } }))
const { abrirPerfil } = await import('./perfil.js')
const { montarModeracao } = await import('./moderacao.js')

const AGORA = '2026-12-22T18:30:00Z'
const id = (n) => String(n).padStart(8, '0') + '-0000-4000-8000-000000000000'
const conta = (n, extra = {}) => ({ conta_id: id(n), apelido: 'conta_' + n, criado_em: '2026-01-02T12:00:00Z', situacao: 'regular', relatos: 8, apoios: 1, consertos: 5, emblemas: 4, penalidades: 0, top3: [], ultima_atividade: null, ...extra })
const TIPOS = ['relato', 'apoio', 'confirmacao']
const atividade = (n, tipo = TIPOS[n % 3]) => ({ evento: `${tipo}:${n}`, tipo, problema_id: 'p' + n, protocolo: 40000 + n, categoria: 'buraco', bairro: n % 2 ? 'Centro' : null, criado_em: '2026-12-22T17:49:00Z', foto_path: n === 1 ? 'f1.jpg' : null })
const perfil = (n, extra = {}) => ({
  conta_id: id(n), apelido: 'conta_' + n, criado_em: '2026-01-02T12:00:00Z', situacao: 'regular', contagens: { relatos: 20, apoios: 3, consertos: 22, emblemas: 1 },
  recentes: [1, 2, 3, 4, 5].map((i) => atividade(i)), conquistas: [{ codigo: 'confirmador', nivel: 2 }], agora: AGORA,
  moderacao: { alertas: [], item_fila: null, ultima_revisao: null }, penalidades: { total: 0, em_vigor: 0, itens: [] }, ...extra,
})
const atividades = ({ p_tipo, p_pagina }) => {
  const tipo = { relatos: 'relato', apoios: 'apoio', consertos: 'confirmacao' }[p_tipo]
  const total = p_tipo === 'tudo' ? 45 : p_tipo === 'consertos' ? 22 : p_tipo === 'relatos' ? 20 : 3
  const de = (p_pagina - 1) * 20
  return { itens: Array.from({ length: Math.min(20, total - de) }, (_, i) => atividade(de + i + 1, tipo)), total, pagina: p_pagina, tamanho: 20, contagens: { tudo: 45, relatos: 20, apoios: 3, consertos: 22 }, agora: AGORA }
}
const EMBLEMAS = [{ codigo: 'confirmador', nivel: 1, total: 5, variedade: 5, proxima: { q: 10, v: 3 } }, { codigo: 'primeiro_relato', nivel: 1, total: 1, variedade: 1, proxima: null }, { codigo: 'fiscal_do_bairro', nivel: 0, total: 1, variedade: 1, proxima: { q: 5, v: 2 } }, { codigo: 'cacador_buracos', nivel: 0, total: 0, variedade: 0, proxima: { q: 3, v: 0 } }]
const ALERTA = { sinal_id: 's1', regra: 'deslocamento', rotulo: 'Deslocamento atípico', explicacao: 'Explicação do servidor.', criado_em: '2026-12-20T17:01:00Z', evidencia: { metros: 6000, minutos: 1, de_evento: 'relato:4', ate_evento: 'confirmacao:5' }, contas_ligadas: [], ocorrencias: [{ problema_id: 'p4', protocolo: 40004 }] }
const DESLOCAMENTO = { metros: 6000, minutos: 1, dia: '2026-12-20', de_evento: 'relato:4', ate_evento: 'confirmacao:5', tambem: [] }
const ev = (n, tipo, em, lat) => ({ evento: `${tipo}:${n}`, tipo, problema_id: 'p' + n, protocolo: n, categoria: 'buraco', bairro: 'Centro', criado_em: em, dia: em.slice(0, 10), alerta: false, ponto: tipo === 'apoio' ? null : { lat, lng: -46.88 }, situacao: 'aberto', registrado_em: em, descricao: 'x' })
const EVENTOS = [ev(9, 'apoio', '2026-12-21T10:00:00-03:00'), ev(8, 'relato', '2026-12-21T09:00:00-03:00', -23.1), ev(5, 'confirmacao', '2026-12-20T14:01:00-03:00', -23.12), ev(4, 'relato', '2026-12-20T14:00:00-03:00', -23.18)]
const doPonto = (e) => ({ ...e, ...e.ponto, do_dia: true })
const TRECHOS = {
  '2026-12-20': { dia: '2026-12-20', incerteza_m: 500, pontos: [doPonto(EVENTOS[3]), doPonto(EVENTOS[2])], trechos: [{ de_evento: 'relato:4', ate_evento: 'confirmacao:5', metros: 6000, minutos: 1, kmh: 360, kmh_margem: 180, alerta: true }] },
  '2026-12-21': { dia: '2026-12-21', incerteza_m: 500, pontos: [doPonto(EVENTOS[1])], trechos: [] },
}
const ATIVIDADE = { conta: {}, contagens: { relatos: 2, confirmacoes: 1, apoios: 1, alertas: 1 }, total: 4, itens: EVENTOS, alertas: [{ dia: '2026-12-20', de_evento: 'relato:4', ate_evento: 'confirmacao:5', metros: 6000, minutos: 1, kmh_margem: 180 }] }
const ficha = (a) => ({ protocolo: 40000 + Number(a.p_problema.slice(1)), categoria: 'buraco', bairro: 'Centro', situacao: 'aberto', registrado_em: AGORA, apoios: 3, ponto: { lat: -23.18, lng: -46.88 }, relatos: [{ relato_id: 'r', autor: { conta_id: id(1), apelido: 'x' }, descricao: 'd', foto_path: null, oculto: false, criado_em: AGORA }], linha_do_tempo: { eventos: [], ciclos: [], decisoes: [] }, notas: [], acompanhando: false, moderacao: { itens: [{}], pode_decidir: true }, possiveis_duplicatas: [] })

let chamadas, responder, mapas, origem, contaNa, navegar, op
const TUDO = { comunidade: 'RX', lista: 'RW', moderacao: 'RW', penalidades: 'RW' }
const dlg = () => document.querySelector('dialog#member')
const sheet = () => document.querySelector('dialog#sheet')
const texto = () => dlg().textContent
const corpo = () => dlg().querySelector('.member-content').textContent
const lidas = (nome) => chamadas.filter((c) => c.nome === nome)
const aba = async (t) => { comTexto(dlg().querySelector('.case-tabs'), 'button', t).click(); await assentar(); await assentar() }
const grupo = async (g) => { comDado(dlg(), 'which', g).click(); await assentar(); await assentar() }
const abas = () => dlg().querySelector('.case-tabs').children.map((b) => b.textContent)
const acionar = async (b) => { b.focus(); b.click(); await assentar(); await assentar() }
const evento = (e) => comDado(dlg(), 'event', e)
class MapaFalso { constructor() { mapas.push(this) } on() {} fitBounds() {} getSource() {} getBounds() { return { contains: () => true } } remove() { this.removido = true } resize() {} }
const base = { criarMapaDaConta: () => new MapaFalso(), criarMapaDaFicha: () => new MapaFalso(), marcador() {}, maplibregl: { Popup: class { remove() {} } } }

async function abrir({ letras = TUDO, n = 1, total = 25, item = conta(n), ...extra } = {}) {
  const cliente = {
    rpc: (nome, args) => { chamadas.push({ nome, args }); return Promise.resolve().then(() => responder(nome, args)).then((data) => ({ data }), (e) => ({ error: { message: e.message } })) },
    storage: { from: () => ({ createSignedUrls: async (ps) => ({ data: ps.map((p) => ({ path: p, signedUrl: 'https://assinada/' + p, error: null })) }) }) },
  }
  op = { n, total, contaNa, dados: criarDados({ cliente }), cliente, can: (a, l) => (letras[a] ?? '').includes(l.toUpperCase()), avisar: vi.fn(), navegar, foco: () => origem, reserva: () => null, importar: async () => base, ...extra }
  abrirPerfil(item, op)
  await assentar(); await assentar()
}
beforeEach(() => {
  chamadas = []; mapas = []; navegar = vi.fn()
  contaNa = vi.fn(async (n) => ({ item: conta(n), n, total: 25 }))
  responder = (nome, a) => ({ admin_perfil: () => perfil(Number(a.p_usuario.slice(0, 8))), admin_perfil_atividades: () => atividades(a), admin_perfil_emblemas: () => EMBLEMAS, admin_conta_atividade: () => ATIVIDADE, admin_conta_trechos: () => TRECHOS[a.p_dia], admin_ocorrencia_ficha: () => ficha(a) }[nome]())
  instalarDom()
  vi.stubGlobal('location', { hash: '#comunidade' })
  configurarDesmontagem({ fecharDialogos: fecharTodos, revogar() {}, esvaziar() {}, esvaziarShell() {} })
  origem = document.createElement('button'); document.body.append(origem); origem.focus()
})
afterEach(async () => { desmontarTudo(); await assentar(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('resumo', () => {
  it('quem é, as contagens, as cinco mais novas e as conquistas; uma consulta só, em qualquer aba', async () => {
    await abrir()
    for (const x of ['conta_1', 'Conta #00000001 · Cadastro em 02/01/2026', 'Regular', '20Relatos', '3Apoios', '22Consertos confirmados', '1Emblemas', 'Atividades recentes', 'Hoje · 14:49', 'JO-40001', 'Sem bairro', 'Confirmador', 'Sem penalidades', '1 de 25 perfis']) expect(texto()).toContain(x)
    expect(dlg().querySelectorAll('.member-event')).toHaveLength(5)
    expect(texto()).toMatch(/relatos ocultos, ações em ocorrências recusadas e confirmações anuladas/)
    expect(texto()).not.toMatch(/simulad|undefined|null|Participação por bairro|mais frequente/i)
    for (const t of ['Atividades', 'Emblemas', 'Moderação', 'Resumo', 'Atividades', 'Resumo']) await aba(t)
    expect([lidas('admin_perfil').length, lidas('admin_perfil_atividades').length, lidas('admin_perfil_emblemas').length]).toEqual([1, 1, 1])
  })
  it('a miniatura é a foto como fundo do quadro, como no kit: um recorte ali muda a suavização das letras da lista', async () => {
    const criar = document.createElement.bind(document); const imagens = []
    vi.spyOn(document, 'createElement').mockImplementation((t) => { const e = criar(t); if (t === 'img') imagens.push(e); return e })
    await abrir()
    expect(dlg().querySelectorAll('.activity-thumb')).toHaveLength(0)
    imagens.find((i) => i.src === 'https://assinada/f1.jpg').disparar('load'); await assentar()
    const quadros = dlg().querySelectorAll('.activity-thumb')
    expect(quadros).toHaveLength(1)
    expect(quadros[0].style.backgroundImage).toBe('url("https://assinada/f1.jpg")')
    expect(quadros[0].querySelectorAll('img')).toHaveLength(0)
    // Sem foto, ou enquanto ela não abre, fica o ícone.
    expect(dlg().querySelectorAll('.act-icon')).toHaveLength(4)
  })
  it('sem apelido, só o número; sem atividade e sem conquista, os textos do kit', async () => {
    responder = () => perfil(1, { apelido: null, recentes: [], conquistas: [] })
    await abrir({ item: conta(1, { apelido: null }) })
    expect(dlg().querySelector('h2').textContent).toBe('Conta #00000001')
    expect(texto().match(/#00000001/g)).toHaveLength(1)
    expect(texto()).toContain('Sem atividades nos últimos 365 dias.')
    expect(texto()).toContain('Aguardando a primeira conquista.')
  })
  it('banida: emblemas com travessão, e não zero', async () => {
    const certo = responder
    responder = (n, a) => (n === 'admin_perfil' ? perfil(1, { situacao: 'banida', contagens: { relatos: 1, apoios: 0, consertos: 0, emblemas: null }, conquistas: null }) : n === 'admin_perfil_emblemas' ? EMBLEMAS.map((e) => ({ codigo: e.codigo, nivel: null, total: null, variedade: null, proxima: null })) : certo(n, a))
    await abrir()
    expect(texto()).toContain('—Emblemas')
    expect(texto()).not.toContain('Aguardando a primeira conquista')
    const frase = 'Os emblemas não são calculados enquanto a conta está banida. Se o banimento for revertido, eles voltam a ser calculados.'
    expect(corpo()).toContain(frase)
    await aba('Emblemas')
    expect(corpo()).toContain(frase)
    expect(corpo()).not.toMatch(/\d de 13|Em progresso|0 de|Nível|Concluído|null/)
    expect(dlg().querySelectorAll('article')).toHaveLength(4)
  })
  it('os cartões levam às atividades daquele tipo e aos emblemas', async () => {
    await abrir()
    await acionar(comDado(dlg(), 'stat', 'consertos'))
    expect(lidas('admin_perfil_atividades').at(-1).args).toMatchObject({ p_tipo: 'consertos', p_pagina: 1 })
    expect(comDado(dlg(), 'which', 'consertos').getAttribute('aria-pressed')).toBe('true')
    expect(document.activeElement.textContent).toBe('Atividades')
    await aba('Resumo')
    await acionar(comDado(dlg(), 'stat', 'emblemas'))
    expect(corpo()).toContain('2 de 4 emblemas conquistados')
  })
})

describe('emblemas', () => {
  it('nível, progresso com semanas ou categorias, conquista única e concluído', async () => {
    await abrir(); await aba('Emblemas')
    for (const x of ['Nível 1Confirmador5 de 10 · 5/3 semanas', 'Conquista únicaPrimeiro relatoConcluído', 'Em progressoFiscal do bairro1 de 5 · 1/2 categorias', 'Em progressoCaçador de buracos0 de 3']) expect(corpo()).toContain(x)
    expect(corpo()).not.toMatch(/0\/0|simulad/)
    expect(dlg().querySelectorAll('.locked')).toHaveLength(2)
  })
})

describe('anterior e próximo', () => {
  // No navegador, tirar do documento o bloco que tem o foco e pôr de volta perde o foco.
  it('a resposta do perfil repinta o cabeçalho sem tirar o título do lugar', async () => {
    const r = adiada()
    responder = (nome) => (nome === 'admin_perfil' ? r.promessa : null)
    await abrir()
    const linha = dlg().querySelector('.member-name')
    const trocas = vi.spyOn(linha, 'replaceChildren')
    r.ok(perfil(1, { situacao: 'banida' })); await assentar(); await assentar()
    expect(linha.textContent).toContain('Banida')
    expect(trocas).not.toHaveBeenCalled()
  })
  it('troca a pessoa, mantém a aba e o filtro, e o foco vai para o nome', async () => {
    await abrir()
    await aba('Atividades'); await grupo('consertos')
    await acionar(comTexto(dlg(), 'button', 'Próximo'))
    expect(contaNa).toHaveBeenCalledWith(2, expect.anything())
    expect(dlg().querySelector('h2').textContent).toBe('conta_2')
    expect(document.activeElement).toBe(dlg().querySelector('h2'))
    expect(lidas('admin_perfil_atividades').at(-1).args).toEqual({ p_usuario: id(2), p_tipo: 'consertos', p_pagina: 1 })
    expect(texto()).toContain('2 de 25 perfis')
    expect(lidas('admin_perfil')).toHaveLength(2)
  })
  it('nas pontas, o botão fica desligado', async () => {
    await abrir({ n: 25 })
    expect([comTexto(dlg(), 'button', 'Anterior').disabled, comTexto(dlg(), 'button', 'Próximo').disabled]).toEqual([false, true])
  })
  it('a resposta atrasada de um perfil nunca pinta outro, em nenhuma aba', async () => {
    const lentas = Object.fromEntries(['admin_perfil', 'admin_perfil_atividades', 'admin_perfil_emblemas', 'admin_conta_atividade'].map((n) => [n, adiada()]))
    const certo = responder
    responder = (n, a) => (a.p_usuario === id(1) && lentas[n] ? lentas[n].promessa : certo(n, a))
    await abrir()
    for (const t of ['Atividades', 'Emblemas', 'Mapa']) await aba(t)
    await acionar(comTexto(dlg(), 'button', 'Próximo'))
    lentas.admin_perfil.ok(perfil(1, { apelido: 'intrusa', situacao: 'banida' })); lentas.admin_perfil_atividades.ok({ ...atividades({ p_tipo: 'apoios', p_pagina: 1 }), itens: [atividade(999)] })
    lentas.admin_perfil_emblemas.ok(EMBLEMAS.slice(0, 1)); lentas.admin_conta_atividade.ok({ ...ATIVIDADE, contagens: { relatos: 777, confirmacoes: 0, apoios: 0, alertas: 0 } })
    await assentar(); await assentar()
    for (const t of ['Mapa', 'Emblemas', 'Atividades']) { await aba(t); expect(texto()).not.toMatch(/intrusa|Banida|40999|777|de 1 emblema/) }
    expect(lidas('admin_conta_atividade').map((c) => c.args.p_usuario)).toEqual([id(1), id(2)])
    await aba('Resumo')
    expect(texto()).toContain('conta_2')
  })
  it('a outra página não chegou: o perfil à vista continua, e a tela diz', async () => {
    await abrir({ n: 10 })
    contaNa.mockRejectedValueOnce(Object.assign(new Error('Sem conexão. Confira sua internet e tente de novo.'), { codigo: 'rede' }))
    await acionar(comTexto(dlg(), 'button', 'Próximo'))
    expect(dlg().querySelector('h2').textContent).toBe('conta_10')
    expect(texto()).toContain('Sem conexão.')
    await acionar(comTexto(dlg(), 'button', 'Próximo'))
    expect(texto()).toContain('11 de 25 perfis')
  })
  it('dois cliques seguidos andam duas pessoas', async () => {
    await abrir()
    const b = comTexto(dlg(), 'button', 'Próximo')
    b.click(); b.click(); await assentar(); await assentar()
    expect(texto()).toContain('3 de 25 perfis')
    expect(lidas('admin_perfil').map((c) => c.args.p_usuario)).toEqual([id(1), id(3)])
  })
})

describe('a ficha aberta do perfil', () => {
  it('modo perfil: quem fez, sem decisão, e as atividades filtradas em ordem', async () => {
    await abrir()
    await aba('Atividades'); await grupo('consertos')
    await acionar(evento('confirmacao:3'))
    expect(sheet().className).toContain('from-member')
    for (const x of ['Voltar ao perfil', 'conta_1 · confirmou o conserto', '22/12/2026 · 14:49', '3 de 22']) expect(sheet().textContent).toContain(x)
    expect(sheet().querySelector('div#review-box')).toBe(null)
    await acionar(sheet().querySelector('button#nextrec'))
    expect(sheet().textContent).toContain('JO-40004')
    expect(sheet().textContent).toContain('4 de 22')
  })
  it('atravessa a página das atividades e volta ao mesmo perfil, com aba, filtro, página e foco', async () => {
    await abrir()
    await aba('Atividades'); await grupo('consertos')
    await acionar(evento('confirmacao:20'))
    await acionar(sheet().querySelector('button#nextrec'))
    expect(sheet().textContent).toContain('21 de 22')
    await acionar(sheet().querySelector('button#back-member'))
    expect(sheet()).toBe(null)
    expect(comDado(dlg(), 'which', 'consertos').getAttribute('aria-pressed')).toBe('true')
    expect(corpo()).toContain('21–22 de 22')
    expect(document.activeElement).toBe(evento('confirmacao:21'))
    expect([lidas('admin_perfil').length, lidas('admin_perfil_atividades').length]).toEqual([1, 3])
  })
  it('do resumo, anda por todas as atividades e volta para a linha de onde saiu', async () => {
    await abrir()
    const b = evento(atividade(5).evento)
    await acionar(b)
    expect(sheet().textContent).toContain('5 de 45')
    await acionar(sheet().querySelector('button#nextrec'))
    expect(sheet().textContent).toContain('6 de 45')
    await acionar(sheet().querySelector('button#back-member'))
    expect(document.activeElement).toBe(b)
    expect(corpo()).toContain('Atividades recentes')
  })
  it('sem Ocorrências, a atividade aparece, não abre a ficha, e a tela explica', async () => {
    await abrir({ letras: { comunidade: 'R' } })
    await aba('Atividades')
    expect(corpo()).toContain('JO-40001')
    expect(evento('relato:3')).toBe(null)
    expect(corpo()).toContain('Ocorrências')
  })
})

describe('atividades', () => {
  it('filtros com os totais, páginas de 20 e vazio', async () => {
    await abrir(); await aba('Atividades')
    expect(['tudo', 'relatos', 'apoios', 'consertos'].map((g) => comDado(dlg(), 'which', g).textContent)).toEqual(['Tudo · 45', 'Relatos · 20', 'Apoios · 3', 'Consertos · 22'])
    expect(corpo()).toContain('1–20 de 45')
    await acionar(comDado(dlg(), 'foco', 'proxima'))
    expect(corpo()).toContain('21–40 de 45')
    expect(document.activeElement.dataset.foco).toBe('proxima')
    responder = () => ({ itens: [], total: 0, pagina: 1, tamanho: 20, contagens: { tudo: 45, relatos: 20, apoios: 0, consertos: 22 }, agora: AGORA })
    await grupo('apoios')
    expect(corpo()).toContain('Sem atividades deste tipo nos últimos 365 dias.')
  })
  it('falha com nova tentativa, sem perder o filtro', async () => {
    const certo = responder
    await abrir()
    responder = () => { throw new Error('Failed to fetch') }
    await aba('Atividades')
    expect(corpo()).toContain('Sem conexão')
    responder = certo
    await acionar(comTexto(dlg(), 'button', 'Tentar novamente'))
    expect(corpo()).toContain('1–20 de 45')
  })
})

describe('mapa e moderação', () => {
  const comAlerta = (extra = {}) => { const certo = responder; responder = (n, a) => (n === 'admin_perfil' ? perfil(1, { situacao: extra.item_fila === null ? 'regular' : 'em_analise', moderacao: { alertas: [ALERTA], item_fila: { item: 'conta:' + id(1), tipo: 'conta', causa: 'deslocamento', causa_rotulo: 'Deslocamento atípico', pendente: true, deslocamento: DESLOCAMENTO }, ultima_revisao: null, ...extra } }) : certo(n, a)) }
  it('o mapa é por dia, uma leitura por abertura; apoio não tem local; trocar de aba solta o mapa', async () => {
    await abrir(); await aba('Mapa')
    expect(corpo()).not.toContain('A lista de datas')
    expect(dlg().querySelector('select#point-day').children.map((o) => o.textContent)).toEqual(['21/12/2026', '20/12/2026 · Dia do alerta'])
    await grupo('apoios')
    expect(corpo()).toContain('Nenhuma atividade com local neste grupo.')
    await grupo('tudo'); await aba('Resumo')
    expect(mapas.every((m) => m.removido)).toBe(true)
    await aba('Mapa')
    expect(lidas('admin_conta_atividade')).toHaveLength(1)
  })
  it('alerta: causa, trecho e os dois caminhos', async () => {
    comAlerta()
    await abrir()
    expect(corpo()).toContain('Revisão pendente')
    await aba('Moderação')
    for (const x of ['0 penalidades registradas · 0 em vigor', 'Deslocamento atípico', '6 km em 1 min', 'Aguardando análise', 'Explicação do servidor.']) expect(corpo()).toContain(x)
    expect(corpo()).not.toContain('Não há caso')
    await acionar(dlg().querySelector('button#go-trip'))
    expect(dlg().querySelector('select#point-day').value).toBe('2026-12-20')
    expect(corpo()).toContain('1 trecho para revisar')
    await aba('Moderação')
    dlg().querySelector('button#go-queue').click()
    expect(navegar.mock.calls[0][0]).toBe('moderacao')
    const pedidos = []
    const tela = montarModeracao({ raiz: document.createElement('div'), recorte: { atual: () => ({}), hoje: () => '2026-12-22' }, rota: {}, can: () => true, cliente: {}, dados: { rpc: async (n, a) => { pedidos.push([n, a]); return { itens: [], total: 0, contagens: {} } } }, definirBairros() {}, personalizarFiltros: () => () => {} })
    expect(pedidos.find(([n]) => n === 'admin_fila_listar')[1]).toMatchObject({ p_aba: 'pendentes', p_tipo: 'conta', p_filtros: { busca: '#00000001' } })
    tela.dispose()
  })
  it('fraude: a fila acha pela ocorrência, porque o item não é da conta', async () => {
    comAlerta({ item_fila: { item: 'fraude:p4', tipo: 'fraude', causa: 'grupinho', causa_rotulo: 'Contas que agem juntas', pendente: true } })
    await abrir(); await aba('Moderação')
    dlg().querySelector('button#go-queue').click()
    const pedidos = []
    const tela = montarModeracao({ raiz: document.createElement('div'), recorte: { atual: () => ({}), hoje: () => '2026-12-22' }, rota: {}, can: () => true, cliente: {}, dados: { rpc: async (n, a) => { pedidos.push([n, a]); return { itens: [], total: 0, contagens: {} } } }, definirBairros() {}, personalizarFiltros: () => () => {} })
    expect(pedidos.find(([n]) => n === 'admin_fila_listar')[1]).toMatchObject({ p_tipo: 'fraude', p_filtros: { busca: 'JO-40004' } })
    tela.dispose()
  })
  it('lista do mapa cortada: o tipo com atividade fora da lista não é "sem atividades"', async () => {
    const certo = responder
    responder = (n, a) => (n === 'admin_conta_atividade' ? { ...ATIVIDADE, contagens: { relatos: 5, confirmacoes: 0, apoios: 501, alertas: 0 }, alertas: [], total: 506, itens: [EVENTOS[0]] } : certo(n, a))
    await abrir(); await aba('Mapa')
    expect(corpo()).toContain('Nenhuma atividade com local entre as 1 mais recentes.')
    expect(corpo()).not.toMatch(/com local neste grupo|A lista de datas/)
    await grupo('relatos')
    expect(corpo()).not.toContain('A lista de datas')
    expect(corpo()).toContain('Relatos · 5')
    expect(corpo()).toContain('Nenhuma atividade deste tipo entre as 1 mais recentes.')
    expect(corpo()).not.toMatch(/Sem atividades|No mapa, as/)
    await grupo('consertos')
    expect(corpo()).toContain('Sem atividades deste tipo nos últimos 365 dias.')
    await grupo('apoios')
    expect(corpo()).toContain('Nenhuma atividade com local neste grupo.')
    expect(corpo()).not.toContain('A lista de datas')
  })
  it('lista do mapa cortada, com datas: cada tipo diz de onde elas vêm', async () => {
    const certo = responder
    responder = (n, a) => (n === 'admin_conta_atividade' ? { ...ATIVIDADE, contagens: { relatos: 600, confirmacoes: 1, apoios: 1, alertas: 1 }, total: 602 } : certo(n, a))
    await abrir(); await aba('Mapa')
    expect(corpo()).toContain('A lista de datas vem das 4 atividades mais recentes de 602 e dos alertas. Apoios não têm ponto no mapa.')
    for (const g of ['relatos', 'consertos']) {
      await grupo(g)
      expect(corpo()).toContain('A lista de datas vem das 4 atividades mais recentes de 602, de todos os tipos.')
      expect(corpo()).not.toContain('e dos alertas')
    }
    await grupo('apoios')
    expect(corpo()).not.toContain('A lista de datas')
  })
  it.each([['com', TUDO, {}], ['sem', { comunidade: 'R', moderacao: 'R' }, { penalidades: undefined }]])('Resumo, alerta sem revisão e sem item na fila, %s Penalidades: a tela diz o alerta', async (_n, letras, extra) => {
    comAlerta({ item_fila: null })
    const certo = responder
    responder = async (n, a) => (n === 'admin_perfil' ? { ...(await certo(n, a)), ...extra } : certo(n, a))
    await abrir({ letras })
    expect(corpo()).toContain('Alerta ainda sem revisão')
    expect(dlg().textContent).toContain('Regular') // sem caso aberto, o servidor não diz "em análise"
    expect(corpo()).not.toMatch(/Sem revisão pendente|Sem penalidades/)
  })
  it('sem Penalidades: a tela diz quem as vê, e não que nada foi revisto', async () => {
    responder = () => perfil(1, { penalidades: undefined, situacao: 'banida' })
    await abrir({ letras: { comunidade: 'R', moderacao: 'R' } })
    expect(corpo()).toContain('Sem revisão pendente')
    await aba('Moderação')
    expect(corpo()).toContain('Penalidades só aparecem para quem tem acesso a Penalidades.')
    expect(corpo()).not.toContain('Nenhuma revisão registrada')
  })
  it('fraude sem ocorrência para buscar: não oferece a fila inteira como se fosse a da conta', async () => {
    comAlerta({ alertas: [{ ...ALERTA, ocorrencias: [] }], item_fila: { item: 'fraude:p4', tipo: 'fraude', causa: 'grupinho', causa_rotulo: 'x', pendente: true } })
    await abrir(); await aba('Moderação')
    expect(corpo()).toContain('Aguardando análise')
    expect(dlg().querySelector('button#go-queue')).toBe(null)
  })
  it('o que resta da suspensão anda com o relógio ao reabrir a aba', async () => {
    let local = 1_000_000
    vi.spyOn(Date, 'now').mockImplementation(() => local)
    const pena = { penalidade_id: 1, tipo: 'suspensao', dias: 7, inicio: '2026-12-15T19:30:00Z', termina_em: '2026-12-22T19:30:00Z', motivo: 'Abuso', situacao: 'ativa', aplicada_por_nome: 'Bia' }
    responder = (n) => (n === 'admin_perfil' ? perfil(1, { penalidades: { total: 1, em_vigor: 1, itens: [pena] } }) : EMBLEMAS)
    await abrir(); await aba('Moderação')
    expect(corpo()).toContain('Restam 1 h')
    await aba('Emblemas'); local += 20 * 60_000; await aba('Moderação')
    expect(corpo()).toContain('Restam 40 min')
  })
  it('alerta sem item na fila: aparece, sem "Analisar"; mantida em observação: nada a analisar', async () => {
    comAlerta({ item_fila: null })
    await abrir(); await aba('Moderação')
    expect(corpo()).toContain('Deslocamento atípico')
    expect(corpo()).not.toContain('Aguardando análise')
    expect(corpo()).toContain('Alerta ainda sem revisão. Não há caso aberto na fila para este alerta.')
    expect(dlg().querySelector('button#go-queue')).toBe(null)
    fecharTodos(); await assentar()
    comAlerta({ alertas: [], item_fila: { item: 'conta:x', tipo: 'conta', causa: 'rajada', causa_rotulo: 'Muitas ações seguidas', pendente: false }, ultima_revisao: { decisao: 'manter', rotulo: 'Observação mantida', motivo: 'Conferido.', criado_em: AGORA } })
    await abrir()
    expect(corpo()).not.toContain('Revisão pendente')
    await aba('Moderação')
    for (const x of ['Muitas ações seguidas', 'Última revisão da conta: Observação mantida, em ', 'Conferido.']) expect(corpo()).toContain(x)
    expect(corpo()).not.toMatch(/Última decisão|Não há caso/)
    expect(dlg().querySelector('button#go-queue')).toBe(null)
  })
  it('penalidades: em vigor, revertida e o caminho para a aba certa', async () => {
    const p = (extra) => ({ penalidade_id: 1, tipo: 'suspensao', dias: 7, inicio: '2026-12-20T12:00:00Z', termina_em: '2026-12-27T12:00:00Z', motivo: 'Abuso', situacao: 'ativa', encerrada_em: null, encerrada_motivo: null, revertida_em: null, motivo_reversao: null, aplicada_por_nome: 'Bia', ...extra })
    const certo = responder
    const com = (itens, em_vigor) => { responder = (n, a) => (n === 'admin_perfil' ? perfil(1, { penalidades: { total: itens.length, em_vigor, itens } }) : certo(n, a)) }
    com([p(), p({ tipo: 'banimento', dias: null, termina_em: null, situacao: 'revertida', encerrada_motivo: 'revertida', revertida_em: '2026-12-21T12:00:00Z', motivo_reversao: 'Engano' })], 1)
    await abrir()
    expect(corpo()).toContain('2 penalidades')
    await aba('Moderação')
    for (const x of ['2 penalidades registradas · 1 em vigor', 'Suspensa por 7 dias', 'Bia · 20/12/2026', 'Restam 4 d', 'Abuso', 'Banimento definitivo', 'Revertida em 21/12/2026', 'Engano']) expect(corpo()).toContain(x)
    comTexto(dlg(), 'button', 'Consultar penalidades').click()
    expect([escolhaDasPenalidades.aba, escolhaDasPenalidades.busca, location.hash]).toEqual(['ativas', '#00000001', '#penalidades'])
    fecharTodos(); await assentar()
    com([p({ situacao: 'encerrada', encerrada_em: '2026-12-21T12:00:00Z', encerrada_motivo: 'expirou' })], 0)
    await abrir(); await aba('Moderação')
    comTexto(dlg(), 'button', 'Consultar penalidades').click()
    expect(escolhaDasPenalidades.aba).toBe('encerradas')
  })
  it('sem as letras, as abas e os blocos somem, e nada é afirmado sobre o que não se vê', async () => {
    responder = (n, a) => (n === 'admin_perfil' ? (({ moderacao: _m, penalidades: _p, ...r }) => r)(perfil(1)) : atividades(a))
    await abrir({ letras: { comunidade: 'R', lista: 'R' } })
    expect(abas()).toEqual(['Resumo', 'Atividades', 'Emblemas'])
    expect(corpo()).not.toMatch(/penalidade|revisão/i)
    fecharTodos(); await assentar()
    responder = () => { const { moderacao: _m, ...r } = perfil(1); return r }
    await abrir({ letras: { comunidade: 'R', penalidades: 'R' } })
    expect(abas()).toEqual(['Resumo', 'Atividades', 'Emblemas', 'Moderação'])
    await aba('Moderação')
    expect(corpo()).toContain('Nenhuma penalidade registrada.')
    expect(corpo()).not.toContain('ou revisão')
  })
})

describe('fechar e perder o acesso', () => {
  it('fechar devolve o foco à linha e solta o mapa', async () => {
    await abrir(); await aba('Mapa')
    comDado(dlg(), 'foco', 'fechar').click(); await assentar()
    expect(dlg()).toBe(null)
    expect(document.activeElement).toBe(origem)
    expect(mapas.every((m) => m.removido)).toBe(true)
  })
  it('o servidor pede o código de novo com o perfil aberto: o painel é avisado, e nada fica na tela', async () => {
    const codigos = []
    await abrir()
    fecharTodos(); await assentar()
    const cliente = op.cliente
    abrirPerfil(conta(1), { ...op, dados: criarDados({ cliente, aoPerderAcesso: (c) => { codigos.push(c); desmontarTudo() } }) })
    await assentar(); await assentar()
    const d = dlg()
    expect(d.textContent).toContain('conta_1')
    responder = () => { throw new Error('mfa_necessario') }
    await aba('Emblemas')
    expect(codigos).toEqual(['mfa_necessario'])
    expect(d.textContent).toBe('')
  })
  it('o endereço da miniatura sai com o perfil: ao fechar, ao passar para outra conta e ao perder o acesso', async () => {
    const enderecos = (d) => d.querySelectorAll('.activity-thumb').map((q) => q.style.backgroundImage)
    const criar = document.createElement.bind(document); let imagens = []
    vi.spyOn(document, 'createElement').mockImplementation((t) => { const e = criar(t); if (t === 'img') imagens.push(e); return e })
    const abrirComFoto = async () => { imagens = []; await abrir(); imagens.find((i) => i.src === 'https://assinada/f1.jpg').disparar('load'); await assentar(); return dlg() }
    let d = await abrirComFoto()
    expect(enderecos(d)).toEqual(['url("https://assinada/f1.jpg")'])
    comDado(d, 'foco', 'fechar').click(); await assentar()
    expect([dlg(), enderecos(document)]).toEqual([null, []]) // a caixa inteira sai da página
    d = await abrirComFoto()
    responder = () => ({ ...perfil(2), recentes: [atividade(2)] })
    expect(enderecos(d)).toHaveLength(1)
    await acionar(comTexto(d, 'button', 'Próximo'))
    expect([texto().includes('conta_2'), enderecos(d)]).toEqual([true, []])
    fecharTodos(); await assentar()
    responder = () => perfil(1)
    d = await abrirComFoto()
    expect(enderecos(d)).toHaveLength(1)
    desmontarTudo()
    expect(enderecos(d)).toEqual([])
  })
  it('perda de acesso ou troca de conta: some na hora, e a resposta que chega depois não pinta', async () => {
    const lenta = adiada()
    responder = () => lenta.promessa
    await abrir()
    const d = dlg()
    desmontarTudo()
    expect(d.textContent).toBe('')
    lenta.ok(perfil(1)); await assentar()
    expect(d.textContent).toBe('')
  })
})
