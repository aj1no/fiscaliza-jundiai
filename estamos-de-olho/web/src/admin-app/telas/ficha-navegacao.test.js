// A ficha única: sequência, Escape, foco, respostas atrasadas, notas, acompanhar e limpeza das fotos.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { adiada, assentar, comDado, comTexto, instalarDom } from '../../teste/dom-painel.js'
import { criarDados } from '../dados.js'
import { desmontarTudo, configurarDesmontagem } from '../sessao.js'
import { abrirDialogo, dialogosAbertos, fecharTodos } from '../dialogo.js'
import { fichaAberta } from './ficha-aberta.js'

vi.mock('../icones.js', () => ({ icone: (n) => { const e = document.createElement('svg'); e.dataset.icone = n; return e } }))
const { abrirFicha } = await import('./ficha.js')

const relato = (extra = {}) => ({ relato_id: 'r1', autor: { conta_id: 'abcdef12-0000-0000-0000-000000000000', apelido: 'ana' }, descricao: 'Buraco <b>fundo</b>', foto_path: 'f1.jpg', oculto: false, criado_em: '2026-12-20T05:34:00Z', ...extra })
const fichaDe = (n, extra = {}) => ({
  protocolo: n, categoria: 'buraco', bairro: 'Centro', situacao: 'aberto', registrado_em: '2026-12-20T05:34:00Z', apoios: 3, ponto: { lat: -23.18, lng: -46.88 },
  relatos: [relato()], linha_do_tempo: { eventos: [{ tipo: 'relatado', ciclo: 1, criado_em: '2026-12-20T05:34:00Z' }], ciclos: [], decisoes: [] },
  notas: [], acompanhando: false, moderacao: null, possiveis_duplicatas: [], ...extra,
})

let chamadas
let responder
let mapas
let opcoes
let abridor
let assinaturas
const sheet = () => document.querySelector('dialog#sheet')
const nomes = () => chamadas.map((c) => c.nome)
const aba = (t) => comDado(sheet(), 'pane', t).click()
const item = (n) => ({ id: 'id-' + n })
const carregarFotos = async () => { await assentar(); for (const i of document.querySelectorAll('img')) if (i.src?.startsWith('https://assinada')) i.disparar('load'); await assentar() }

function abrir(extra = {}, letras = 'RW') {
  const cliente = {
    rpc: (nome, args) => { chamadas.push({ nome, args }); const r = Promise.resolve().then(() => responder(nome, args)); return r.then((data) => ({ data }), (e) => ({ error: { message: e.message } })) },
    storage: { from: () => ({ createSignedUrls: async (ps) => { assinaturas.push(ps); return { data: ps.map((p) => ({ path: p, signedUrl: 'https://assinada/' + p, error: null })) } } }) },
  }
  opcoes = {
    dados: criarDados({ cliente }), cliente, can: (a, l) => a !== 'penalidades' && letras.includes(l.toUpperCase()), avisar: vi.fn(),
    importar: async () => ({ criarMapaDaFicha: () => { const m = { remove: vi.fn(), resize() {} }; mapas.push(m); return m } }),
    sequencia: {
      lugar: vi.fn(async (i) => { const n = Number(i.id.slice(3)); return { anterior: n > 1 ? item(n - 1) : null, proxima: n < 3 ? item(n + 1) : null, fora: false, rotulo: `${n} de 3` } }),
      aoMostrar: vi.fn(), aoMarcar: vi.fn(),
    },
    ...extra,
  }
  abrirFicha(item(1), opcoes)
}

beforeEach(() => {
  chamadas = []; mapas = []; assinaturas = []
  responder = (nome, a) => (nome === 'admin_ocorrencia_ficha' ? fichaDe(Number(a.p_problema.slice(3))) : nome === 'admin_nota_adicionar' ? { autor_nome: 'Dono', criado_em: '2026-12-22T18:00:00Z', texto: a.p_texto } : { acompanhando: a.p_ligado })
  instalarDom()
  configurarDesmontagem({ fecharDialogos: fecharTodos, revogar() {} })
  abridor = document.createElement('button')
  document.body.append(abridor)
  abridor.focus()
})
afterEach(async () => { desmontarTudo(); await assentar(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('abrir, navegar e fechar', () => {
  it('uma leitura por ficha, sem admin_registrar_acesso e sem buscar as vizinhas antes', async () => {
    abrir()
    await assentar()
    expect(nomes()).toEqual(['admin_ocorrencia_ficha'])
    expect(sheet().textContent).toContain('JO-00001')
    expect(sheet().textContent).toContain('1 de 3')
    expect(sheet().getAttribute('aria-labelledby')).toBe('case-title')
  })
  it('na prévia, sem saber o que a pessoa acompanha, não há marcador', async () => {
    abrir()
    await assentar()
    expect(sheet().querySelectorAll('.mark')).toHaveLength(1)
    fecharTodos()
    await assentar()
    const antes = responder
    responder = (nome, a) => ({ ...antes(nome, a), acompanhando: null })
    abrir()
    await assentar()
    expect(sheet().textContent).toContain('JO-00001')
    expect(sheet().querySelectorAll('.mark')).toHaveLength(0)
  })
  it('com Penalidades, a ficha é lida uma vez e o que há a devolver é outra leitura', async () => {
    const antes = responder
    responder = (nome, a) => (nome === 'admin_devolucao_ocorrencia' ? { pode_devolver: true, casos: [] } : antes(nome, a))
    abrir({ can: () => true })
    await assentar()
    expect(nomes()).toEqual(['admin_ocorrencia_ficha', 'admin_devolucao_ocorrencia'])
    expect(sheet().querySelector('div#devolucao').textContent).toBe('')
  })
  it('depois de devolver, a ficha é relida e o resultado fica à vista', async () => {
    const antes = responder
    let casos = [{ caso: 'c1', estado: 'e1', publicacao: true, conserto: false, pessoas: 2, pontos: 25, outras: false, outro_banimento: false }]
    const aoDecidir = vi.fn()
    responder = (nome, a) => {
      if (nome === 'admin_devolucao_ocorrencia') return { pode_devolver: true, casos }
      if (nome !== 'admin_devolver_banimento') return antes(nome, a)
      casos = []
      return { protocolo: 1, situacao_antes: 'validacao', situacao: 'aberto', ocorrencias_mudaram: 1, pessoas: 2, pontos: 25 }
    }
    abrir({ can: () => true, aoDecidir })
    await assentar()
    const bloco = () => sheet().querySelector('div#devolucao')
    comTexto(bloco(), 'button', 'Devolver aos moradores').click()
    expect(bloco().textContent).toContain('A situação atual dela é Em aberto.') // a da ficha
    const campo = bloco().querySelector('textarea')
    campo.value = 'Engano'
    campo.disparar('input')
    for (let i = 0; i < 2; i++) { bloco().querySelector('form').disparar('submit', { preventDefault() {} }); await assentar() }
    expect(nomes().filter((n) => n === 'admin_ocorrencia_ficha')).toHaveLength(2)
    expect(aoDecidir).toHaveBeenCalledTimes(1)
    expect(bloco().textContent).toContain('Devolução registrada')
    expect(bloco().textContent).not.toContain('Banimento de uma conta já excluída')
  })
  it('se o caso mudou, a ficha inteira é relida e o foco volta ao motivo', async () => {
    const antes = responder
    const casos = [{ caso: 'c9', estado: 'e1', publicacao: true, conserto: false, pessoas: 2, pontos: 25, outras: false, outro_banimento: false }]
    responder = (nome, a) => {
      if (nome === 'admin_devolucao_ocorrencia') return { pode_devolver: true, casos }
      if (nome === 'admin_devolver_banimento') throw new Error('estado_mudou')
      return antes(nome, a)
    }
    abrir({ can: () => true })
    await assentar()
    const bloco = () => sheet().querySelector('div#devolucao')
    comTexto(bloco(), 'button', 'Devolver aos moradores').click()
    const campo = bloco().querySelector('textarea')
    campo.value = 'Engano'
    campo.disparar('input')
    for (let i = 0; i < 2; i++) { bloco().querySelector('form').disparar('submit', { preventDefault() {} }); await assentar() }
    await assentar()
    expect(nomes().filter((n) => n === 'admin_ocorrencia_ficha')).toHaveLength(2)
    expect(bloco().querySelector('textarea').value).toBe('Engano')
    expect(document.activeElement).toBe(bloco().querySelector('textarea'))
  })
  it('o texto do cidadão entra como texto', async () => {
    abrir()
    await assentar()
    expect(sheet().textContent).toContain('Buraco <b>fundo</b>')
  })
  it('Próxima mantém a aba e avisa a lista; nas pontas o botão desliga', async () => {
    abrir()
    await assentar()
    expect(sheet().querySelector('#prevrec').disabled).toBe(true)
    aba('Histórico')
    sheet().querySelector('#nextrec').click()
    await assentar()
    expect(sheet().textContent).toContain('JO-00002')
    expect(comDado(sheet(), 'pane', 'Histórico').getAttribute('aria-pressed')).toBe('true')
    expect(opcoes.sequencia.aoMostrar.mock.calls.map((c) => c[0].id)).toEqual(['id-1', 'id-2'])
    sheet().querySelector('#nextrec').click()
    await assentar()
    expect(sheet().querySelector('#nextrec').disabled).toBe(true)
  })
  it('ficha atrasada não escreve por cima da mais nova', async () => {
    const lenta = adiada()
    abrir()
    await assentar()
    responder = (_n, a) => (a.p_problema === 'id-2' ? lenta.promessa : fichaDe(3))
    sheet().querySelector('#nextrec').click()
    await assentar()
    sheet().querySelector('#nextrec').click()
    await assentar()
    lenta.ok(fichaDe(2))
    await assentar()
    expect(sheet().textContent).toContain('JO-00003')
    expect(sheet().textContent).not.toContain('JO-00002')
  })
  it('o foco vai para a aba escolhida e, ao fechar, volta para quem abriu', async () => {
    abrir()
    await assentar()
    aba('Notas')
    expect(document.activeElement.dataset.pane).toBe('Notas')
    document.teclarEscape()
    await assentar()
    expect(sheet()).toBe(null)
    expect(document.activeElement).toBe(abridor)
  })
  it('a lista pode dizer para onde o foco volta', async () => {
    const outro = document.createElement('button')
    document.body.append(outro)
    abrir({ foco: () => outro })
    await assentar()
    sheet().querySelector('#dismiss').click()
    await assentar()
    expect(document.activeElement).toBe(outro)
  })
  it('sem ninguém para receber o foco de volta, vai para a reserva', async () => {
    const reserva = document.createElement('button')
    document.body.append(reserva)
    abrir({ foco: () => null, reserva: () => reserva })
    await assentar()
    abridor.remove()
    document.teclarEscape()
    await assentar()
    expect(document.activeElement).toBe(reserva)
  })
  it('Escape fecha a foto primeiro, depois a ficha', async () => {
    abrir()
    await carregarFotos()
    sheet().querySelector('button.photo').click()
    expect(dialogosAbertos()).toBe(2)
    document.teclarEscape()
    await assentar()
    expect(document.querySelector('dialog.fullpic')).toBe(null)
    expect(sheet().open).toBe(true)
    document.teclarEscape()
    await assentar()
    expect(dialogosAbertos()).toBe(0)
  })
  it('clique no fundo, à esquerda da ficha, fecha; dentro dela, não', async () => {
    abrir()
    await assentar()
    const s = sheet()
    s.disparar('click', { clientX: 950 })
    expect(s.open).toBe(true)
    s.disparar('click', { clientX: 100 })
    expect(s.open).toBe(false)
  })
  it('falha ao abrir: o erro com nova tentativa', async () => {
    responder = () => { throw new Error('nao_encontrado') }
    abrir()
    await assentar()
    expect(sheet().textContent).toContain('Não encontramos este registro.')
    responder = () => fichaDe(1)
    comTexto(sheet(), 'button', 'Tentar novamente').click()
    await assentar()
    expect(sheet().textContent).toContain('JO-00001')
  })
})

describe('conteúdo honesto', () => {
  it('sem decisão e sem afirmar que a moderação está em dia', async () => {
    abrir()
    await assentar()
    expect(sheet().textContent).not.toMatch(/Sem pendências|Aprovar|Recusar/)
    expect(sheet().querySelector('#review-box').hidden).toBe(true)
  })
  it('em validação: aguardando a comunidade', async () => {
    responder = () => fichaDe(1, { situacao: 'validacao' })
    abrir()
    await assentar()
    expect(sheet().querySelector('#review-box').textContent).toBe('Aguardando validação da comunidade')
  })
  it('em análise: espera a equipe, também quando já está aberta; a comunidade não é citada', async () => {
    for (const situacao of ['validacao', 'aberto']) {
      responder = () => fichaDe(1, { situacao, em_analise: true })
      abrir()
      await assentar()
      expect(sheet().querySelector('#review-box').hidden).toBe(false)
      expect(sheet().querySelector('#review-box').textContent).toBe('Aguardando análise da equipe')
      aba('Histórico')
      expect(sheet().querySelectorAll('.event').at(-1).textContent).toContain('Aguardando análise da equipe')
      expect(sheet().textContent).not.toMatch(/comunidade|Aguardando verificação/)
      fecharTodos(); await assentar()
    }
  })
  it('os relatos seguintes entram na linha do tempo, com autor e hora de cada um', async () => {
    responder = () => fichaDe(1, { relatos: [relato(), relato({ relato_id: 'r2', autor: { conta_id: '99999999-0000-0000-0000-000000000000', apelido: 'beto' }, criado_em: '2026-12-21T12:00:00Z' }), relato({ relato_id: 'r3', autor: { excluida: true }, criado_em: '2026-12-23T12:00:00Z' })],
      linha_do_tempo: { ciclos: [], decisoes: [], eventos: [{ tipo: 'relatado', ciclo: 1, criado_em: '2026-12-20T05:34:00Z' }, { tipo: 'publicado', ciclo: 1, criado_em: '2026-12-22T05:34:00Z' }] } })
    abrir()
    await assentar()
    aba('Histórico')
    const eventos = sheet().querySelectorAll('.event')
    expect(eventos.map((e) => e.querySelector('b').textContent)).toEqual(['Relato recebido', 'Novo relato', 'Publicado no mapa', 'Novo relato'])
    expect(eventos[0].textContent).toContain('ana')
    expect(eventos[1].textContent).toContain('beto')
    expect(eventos[3].textContent).toContain('conta excluída')
  })
  it('sem o primeiro relato, o que sobrou não vira o original', async () => {
    responder = () => fichaDe(1, { relatos: [relato({ autor: { conta_id: '99999999-0000-0000-0000-000000000000', apelido: 'beto' }, criado_em: '2026-12-21T12:00:00Z' })] })
    abrir()
    await assentar()
    aba('Histórico')
    const eventos = sheet().querySelectorAll('.event')
    expect(eventos.map((e) => e.querySelector('b').textContent)).toEqual(['Relato recebido', 'Novo relato'])
    expect(eventos[0].textContent).not.toContain('beto')
  })
  it('sem foto, foto que não assina e conta excluída são três coisas', async () => {
    responder = () => fichaDe(1, { relatos: [relato({ foto_path: null })] })
    abrir()
    await assentar()
    expect(sheet().textContent).toContain('Sem foto anexada')
    fecharTodos(); await assentar()
    responder = () => fichaDe(1, { relatos: [relato({ autor: { excluida: true }, foto_path: null })] })
    abrir()
    await assentar()
    expect(sheet().textContent).toContain('Conta excluída: fotos não são exibidas')
    fecharTodos(); await assentar()
    responder = () => fichaDe(1)
    abrir({ cliente: { storage: { from: () => ({ createSignedUrls: async () => ({ data: null, error: {} }) }) } } })
    await assentar()
    expect(sheet().textContent).toContain('Foto indisponível')
    expect(sheet().textContent).not.toContain('Sem foto anexada')
  })
  it('a linha do tempo junta eventos e decisões em ordem, com autor e motivo', async () => {
    responder = () => fichaDe(1, { situacao: 'recusado', linha_do_tempo: { ciclos: [], eventos: [{ tipo: 'relatado', ciclo: 1, criado_em: '2026-12-20T05:34:00Z' }, { tipo: 'expirado', ciclo: 1, criado_em: '2026-12-22T05:34:00Z' }],
      decisoes: [{ acao: 'recusa', rotulo: 'Análise recusada', ator_nome: null, criado_em: '2026-12-21T05:34:00Z', motivo: 'Foto de outro lugar', de: 'pendente', para: 'expirado', decisao: null, relato_id: null }] } })
    abrir()
    await assentar()
    aba('Histórico')
    const eventos = sheet().querySelectorAll('.event')
    expect(eventos.map((e) => e.querySelector('b').textContent)).toEqual(['Relato recebido', 'Análise recusada', 'Expirada'])
    expect(eventos[1].textContent).toContain('Sistema')
    expect(eventos[1].textContent).toContain('Foto de outro lugar')
  })
  it('possíveis duplicatas são só contexto e abrem a outra ficha', async () => {
    responder = (_n, a) => fichaDe(Number(a.p_problema.slice(3)), a.p_problema === 'id-1' ? { possiveis_duplicatas: [{ problema_id: 'id-3', protocolo: 3, situacao: 'aberto', registrado_em: '2026-12-20T05:34:00Z', distancia_m: 40 }] } : {})
    abrir()
    await assentar()
    comTexto(sheet(), 'button', 'JO-00003').click()
    await assentar()
    expect(sheet().querySelector('.protocol').textContent).toBe('JO-00003')
    expect(document.activeElement.id).toBe('case-title')
  })
  it('tentar a foto de novo não perde o foco, dê certo ou não', async () => {
    let certo = false
    abrir({ cliente: { storage: { from: () => ({ createSignedUrls: async (ps) => (certo ? { data: ps.map((p) => ({ path: p, signedUrl: 'https://assinada/' + p, error: null })) } : { data: null, error: {} }) }) } } })
    await assentar()
    const tentar = () => { const b = comTexto(sheet(), 'button', 'Tentar novamente'); b.focus(); b.click() }
    tentar()
    await assentar()
    expect(document.activeElement.textContent).toBe('Tentar novamente')
    expect(document.activeElement.isConnected).toBe(true)
    certo = true
    tentar()
    await carregarFotos()
    expect(document.activeElement).toBe(sheet().querySelector('button.photo'))
  })
  it('sem a posição, dá para pedir só ela de novo, sem outra consulta à ficha', async () => {
    const lugar = vi.fn().mockRejectedValueOnce(new Error('x')).mockResolvedValue({ anterior: null, proxima: item(2), fora: false, rotulo: '1 de 3' })
    abrir({ sequencia: { lugar } })
    await assentar()
    expect(sheet().textContent).toContain('Posição indisponível')
    const b = sheet().querySelector('#retry-place')
    expect(b.hidden).toBe(false)
    b.focus()
    b.click()
    await assentar()
    expect(sheet().textContent).toContain('1 de 3')
    expect(b.hidden).toBe(true)
    expect(document.activeElement).toBe(sheet().querySelector('#nextrec'))
    expect(nomes()).toEqual(['admin_ocorrencia_ficha'])
  })
})

describe('notas', () => {
  const escrever = (t) => { sheet().querySelector('textarea').value = t; sheet().querySelector('textarea').disparar('input') }
  const salvar = () => sheet().querySelector('form#draft').disparar('submit', { preventDefault() {} })
  const notas = () => chamadas.filter((c) => c.nome === 'admin_nota_adicionar').map((c) => c.args)
  it('falha guarda o texto, e a nova tentativa usa a mesma operação; texto novo, outra', async () => {
    abrir()
    await assentar()
    aba('Notas')
    const certo = responder
    responder = () => { throw new Error('Failed to fetch') }
    escrever('Primeira')
    salvar()
    await assentar()
    expect(sheet().querySelector('textarea').value).toBe('Primeira')
    expect(sheet().querySelector('#log').textContent).not.toContain('Primeira')
    expect(sheet().textContent).toContain('Sem conexão')
    responder = certo
    salvar()
    await assentar()
    expect(sheet().querySelector('textarea').value).toBe('')
    expect(sheet().querySelector('#log').textContent).toContain('Primeira')
    escrever('Segunda')
    salvar()
    await assentar()
    const [a, b, c] = notas()
    expect(a.p_operacao).toBe(b.p_operacao)
    expect(c.p_operacao).not.toBe(b.p_operacao)
    expect(nomes().filter((n) => n === 'admin_ocorrencia_ficha')).toHaveLength(1)
  })
  it('dois cliques seguidos gravam uma vez', async () => {
    abrir()
    await assentar()
    aba('Notas')
    escrever('Uma')
    salvar(); salvar()
    await assentar()
    expect(notas()).toHaveLength(1)
  })
  it('o rascunho fica com a ficha dele: outra ficha abre vazia, e na volta o texto está lá', async () => {
    abrir()
    await assentar()
    aba('Notas')
    escrever('Rascunho da 1')
    sheet().querySelector('#nextrec').click()
    await assentar()
    expect(sheet().querySelector('textarea').value).toBe('')
    sheet().querySelector('#prevrec').click()
    await assentar()
    expect(sheet().querySelector('textarea').value).toBe('Rascunho da 1')
  })
  it('a nota que chega depois da troca de ficha não aparece na outra', async () => {
    const lenta = adiada()
    abrir()
    await assentar()
    aba('Notas')
    const certo = responder
    responder = (n, a) => (n === 'admin_nota_adicionar' ? lenta.promessa : certo(n, a))
    escrever('Da primeira')
    salvar()
    sheet().querySelector('#nextrec').click()
    await assentar()
    lenta.ok({ autor_nome: 'Dono', criado_em: '2026-12-22T18:00:00Z', texto: 'Da primeira' })
    await assentar()
    expect(sheet().textContent).not.toContain('Da primeira')
  })
  it('fechar e reabrir com a nota ainda indo: ela aparece uma vez, e o campo esvazia', async () => {
    const lenta = adiada()
    abrir()
    await assentar()
    aba('Notas')
    const certo = responder
    responder = (n, a) => (n === 'admin_nota_adicionar' ? lenta.promessa : certo(n, a))
    escrever('Em trânsito')
    salvar()
    fecharTodos(); await assentar()
    abrir()
    await assentar()
    aba('Notas')
    expect(sheet().querySelector('textarea').value).toBe('Em trânsito')
    lenta.ok({ autor_nome: 'Dono', criado_em: '2026-12-22T18:00:00Z', texto: 'Em trânsito' })
    await assentar()
    expect(sheet().querySelector('#log').querySelectorAll('article')).toHaveLength(1)
    expect(sheet().querySelector('textarea').value).toBe('')
  })
  // Salva na ficha 1 com a resposta presa; devolve como soltá-la.
  async function presa(texto) {
    const lenta = adiada()
    abrir()
    await assentar()
    aba('Notas')
    const certo = responder
    responder = (n, a) => (n === 'admin_nota_adicionar' ? lenta.promessa : certo(n, a))
    escrever(texto)
    salvar()
    await assentar()
    return lenta
  }
  const alerta = () => { const a = sheet().querySelector('.shead').querySelector('.ficha-aviso'); return a.hidden ? '' : a.textContent }
  const salva = (texto) => ({ autor_nome: 'Dono', criado_em: '2026-12-22T18:00:00Z', texto })
  it('falha com outra aba à vista: o aviso está na ficha', async () => {
    const lenta = await presa('Perdida')
    aba('Resumo')
    lenta.falha(new Error('Failed to fetch'))
    await assentar()
    expect(alerta()).toContain('A nota não foi salva')
    expect(alerta()).toContain('Sem conexão')
    expect(opcoes.avisar).not.toHaveBeenCalled()
    aba('Notas')
    expect(sheet().querySelector('textarea').value).toBe('Perdida')
  })
  it('falha com outra ficha aberta: o aviso está nela e diz de qual protocolo é', async () => {
    const lenta = await presa('Perdida')
    sheet().querySelector('#nextrec').click()
    await assentar()
    lenta.falha(new Error('Failed to fetch'))
    await assentar()
    expect(sheet().textContent).toContain('JO-00002')
    expect(alerta()).toContain('JO-00001')
    expect(opcoes.avisar).not.toHaveBeenCalled()
  })
  it('falha com a ficha fechada: o aviso comum diz o protocolo, e a ficha repete ao reabrir', async () => {
    const lenta = await presa('Perdida')
    fecharTodos(); await assentar()
    lenta.falha(new Error('Failed to fetch'))
    await assentar()
    expect(opcoes.avisar.mock.calls[0][0]).toContain('JO-00001')
    abrir()
    await assentar()
    expect(alerta()).toContain('A nota não foi salva')
  })
  it('apagar o texto que não foi salvo tira o aviso, também ao reabrir', async () => {
    const lenta = await presa('Desisti')
    lenta.falha(new Error('Failed to fetch'))
    await assentar()
    escrever('Desist')
    expect(alerta()).toContain('A nota não foi salva')
    escrever('  ')
    expect(alerta()).toBe('')
    fecharTodos(); await assentar()
    abrir()
    await assentar()
    expect(alerta()).toBe('')
  })
  it('apagar o texto não tira o aviso de outra coisa', async () => {
    const lenta = await presa('Desisti')
    lenta.falha(new Error('Failed to fetch'))
    await assentar()
    responder = () => { throw new Error('sem_permissao') }
    sheet().querySelector('.mark').click()
    await assentar()
    const doOutro = alerta()
    expect(doOutro).not.toContain('A nota não foi salva')
    expect(doOutro).not.toBe('')
    escrever('')
    expect(alerta()).toBe(doOutro)
  })
  it('salva, fecha, reabre e fica no Resumo: a nota está lá quando a pessoa for às Notas', async () => {
    const lenta = await presa('Chega depois')
    fecharTodos(); await assentar()
    abrir()
    await assentar()
    lenta.ok(salva('Chega depois'))
    await assentar()
    aba('Notas')
    expect(sheet().querySelector('#log').querySelectorAll('article')).toHaveLength(1)
    expect(sheet().querySelector('textarea').value).toBe('')
  })
  it('a nota confirmada enquanto a ficha reabre não se perde, nem aparece duas vezes', async () => {
    for (const ja of [false, true]) {
      const lenta = await presa('No meio')
      fecharTodos(); await assentar()
      const leitura = adiada()
      responder = (n) => (n === 'admin_ocorrencia_ficha' ? leitura.promessa : lenta.promessa)
      abrir()
      lenta.ok(salva('No meio'))
      await assentar()
      leitura.ok(fichaDe(1, { notas: ja ? [salva('No meio')] : [] }))
      await assentar()
      aba('Notas')
      expect(sheet().querySelector('#log').querySelectorAll('article')).toHaveLength(1)
      desmontarTudo(); await assentar()
      responder = (n, a) => (n === 'admin_ocorrencia_ficha' ? fichaDe(1) : salva(a.p_texto))
    }
  })
  it('sem Alterar: lê as notas, sem formulário e sem marcador', async () => {
    responder = () => fichaDe(1, { notas: [{ autor_nome: 'Dono', criado_em: '2026-12-22T18:00:00Z', texto: 'Nota lida' }] })
    abrir({}, 'R')
    await assentar()
    aba('Notas')
    expect(sheet().textContent).toContain('Nota lida')
    expect(sheet().querySelector('form')).toBe(null)
    expect(sheet().querySelector('.mark')).toBe(null)
  })
})

describe('acompanhar', () => {
  it('só muda depois do sucesso, repete a operação e não relê a ficha', async () => {
    abrir()
    await assentar()
    const certo = responder
    responder = () => { throw new Error('Failed to fetch') }
    sheet().querySelector('.mark').click()
    await assentar()
    expect(sheet().querySelector('.mark').getAttribute('aria-pressed')).toBe('false')
    responder = certo
    sheet().querySelector('.mark').click()
    await assentar()
    expect(sheet().querySelector('.mark').getAttribute('aria-pressed')).toBe('true')
    const ops = chamadas.filter((c) => c.nome === 'admin_acompanhar').map((c) => c.args.p_operacao)
    expect(ops[0]).toBe(ops[1])
    expect(opcoes.sequencia.aoMarcar).toHaveBeenCalledWith('id-1', true)
    expect(nomes().filter((n) => n === 'admin_ocorrencia_ficha')).toHaveLength(1)
  })
  it('falha que chega com outra ficha aberta: aviso nela, com o protocolo', async () => {
    const lenta = adiada()
    abrir()
    await assentar()
    const certo = responder
    responder = (n, a) => (n === 'admin_acompanhar' ? lenta.promessa : certo(n, a))
    sheet().querySelector('.mark').click()
    sheet().querySelector('#nextrec').click()
    await assentar()
    lenta.falha(new Error('Failed to fetch'))
    await assentar()
    const a = sheet().querySelector('.shead').querySelector('.ficha-aviso')
    expect(a.hidden).toBe(false)
    expect(a.textContent).toContain('JO-00001')
    expect(opcoes.avisar).not.toHaveBeenCalled()
  })
  it('sucesso que chega depois de reabrir a mesma ficha marca a que está aberta', async () => {
    const lenta = adiada()
    abrir()
    await assentar()
    const certo = responder
    responder = (n, a) => (n === 'admin_acompanhar' ? lenta.promessa : certo(n, a))
    sheet().querySelector('.mark').click()
    fecharTodos(); await assentar()
    abrir()
    await assentar()
    lenta.ok({ acompanhando: true })
    await assentar()
    expect(sheet().querySelector('.mark').getAttribute('aria-pressed')).toBe('true')
  })
})

// A resposta da devolução chega depois de a pessoa ter saído do Resumo ou da ficha, e voltado.
describe('devolver, sair e voltar durante o envio', () => {
  const FEITO = { protocolo: 1, situacao_antes: 'validacao', situacao: 'aberto', ocorrencias_mudaram: 1, pessoas: 2, pontos: 25 }
  const bloco = () => sheet().querySelector('div#devolucao')
  const submeter = async () => { bloco().querySelector('form').disparar('submit', { preventDefault() {} }); await assentar() }
  let casos, lenta
  async function escrever(extra = {}) {
    const antes = responder
    casos = [{ caso: 'c1', estado: 'e1', publicacao: true, conserto: false, pessoas: 2, pontos: 25, outras: false, outro_banimento: false }]
    lenta = adiada()
    responder = (nome, a) => {
      if (nome === 'admin_devolucao_ocorrencia') return { pode_devolver: true, casos: a.p_problema === 'id-1' ? casos : [] }
      return nome === 'admin_devolver_banimento' ? lenta.promessa : antes(nome, a)
    }
    abrir({ can: () => true, ...extra })
    await assentar()
    comTexto(bloco(), 'button', 'Devolver aos moradores').click()
    const campo = bloco().querySelector('textarea')
    campo.value = 'Engano'
    campo.disparar('input')
  }
  const enviar = async () => { await escrever(); await submeter(); await submeter() }
  const trocarDeAba = async () => { aba('Histórico'); aba('Resumo'); await assentar() }
  const irEVoltar = async () => { for (const b of ['#nextrec', '#prevrec']) { sheet().querySelector(b).click(); await assentar() } }
  const desligados = () => bloco().querySelectorAll('button').filter((b) => b.disabled).length

  it.each([['outra aba', trocarDeAba], ['outra ocorrência', irEVoltar]])('%s, e a conexão falha: o formulário à vista diz isso e volta a funcionar', async (_, sair) => {
    await enviar()
    await sair()
    expect(desligados()).toBe(3) // refeito, ainda enviando
    lenta.falha(new Error('Failed to fetch'))
    await assentar()
    expect(desligados()).toBe(0)
    expect(bloco().querySelector('form').getAttribute('aria-busy')).toBe(null)
    expect(bloco().querySelector('.exp-erro').textContent).toContain('Não foi possível confirmar se a devolução foi registrada.')
    lenta = adiada()
    lenta.ok(FEITO)
    casos = []
    await submeter()
    const ops = chamadas.filter((c) => c.nome === 'admin_devolver_banimento').map((c) => c.args.p_operacao)
    expect(ops).toHaveLength(2)
    expect(ops[0]).toBe(ops[1])
    expect(bloco().textContent).toContain('Devolução registrada')
  })
  it.each([['outra aba', trocarDeAba], ['outra ocorrência', irEVoltar]])('%s, e a devolução é registrada: a ficha à vista é relida, com o resultado', async (_, sair) => {
    await enviar()
    await sair()
    casos = []
    lenta.ok(FEITO)
    await assentar()
    expect(bloco().querySelector('form')).toBe(null)
    expect(bloco().textContent).toContain('Devolução registrada')
  })
  // Volta à ocorrência em Histórico, sem passar pelo Resumo: a caixa da devolução não chega a ser desenhada.
  const voltarSemResumo = async () => { aba('Histórico'); await irEVoltar() }
  it('volta sem abrir o Resumo, e a devolução é registrada: o cabeçalho traz a situação nova', async () => {
    let situacao = 'validacao'
    const antes = responder
    responder = (nome, a) => { const r = antes(nome, a); return nome === 'admin_ocorrencia_ficha' ? { ...r, situacao } : r }
    await enviar()
    await voltarSemResumo()
    expect(sheet().querySelector('.iconsline').textContent).toContain('Em validação')
    situacao = 'aberto'
    casos = []
    lenta.ok(FEITO)
    await assentar()
    expect(sheet().querySelector('.iconsline').textContent).toContain('Em aberto')
    expect(sheet().querySelector('.ficha-aviso').textContent).toContain('Devolução registrada')
    aba('Resumo')
    await assentar()
    expect(bloco().textContent).toContain('Devolução registrada')
  })
  it('a resposta chega com a ficha ainda abrindo, em Histórico: é relida, e o resultado é dito', async () => {
    await enviar()
    aba('Histórico')
    sheet().querySelector('#nextrec').click()
    await assentar()
    const presa = adiada()
    const antes = responder
    responder = (nome, a) => (nome === 'admin_ocorrencia_ficha' ? presa.promessa.then(() => antes(nome, a)) : antes(nome, a))
    sheet().querySelector('#prevrec').click()
    await assentar()
    casos = []
    lenta.ok(FEITO)
    await assentar()
    presa.ok()
    await assentar()
    expect(sheet().querySelector('.ficha-aviso').textContent).toContain('Devolução registrada')
    expect(sheet().textContent).toContain('JO-00001')
  })
  it('resposta perdida e "o caso mudou" dito em Histórico: o Resumo prova que nada valeu, e o aviso também muda', async () => {
    await enviar()
    lenta.falha(new Error('Failed to fetch'))
    await assentar()
    lenta = adiada()
    await submeter()
    aba('Histórico')
    lenta.falha(new Error('estado_mudou'))
    await assentar()
    const aviso = () => sheet().querySelector('.ficha-aviso').textContent
    expect(aviso()).toContain('Não foi possível confirmar se a devolução foi registrada.')
    aba('Resumo')
    await assentar()
    expect(aviso()).toContain('A devolução não foi registrada.')
    expect(bloco().querySelector('.exp-erro').textContent).toBe(aviso())
  })
  // Registrada, e a pessoa sai enquanto a ficha é relida: o resultado é dito uma vez, com o protocolo.
  const DITO = 'Devolução registrada: JO-00001. Esta ocorrência passou de Em validação para Em aberto. No total, 1 ocorrência mudou de situação e 2 pessoas receberam 25 pontos.'
  async function registrarEPrender() {
    await enviar()
    const presa = adiada()
    const antes = responder
    responder = (nome, a) => (nome === 'admin_ocorrencia_ficha' && a.p_problema === 'id-1' ? presa.promessa.then(() => antes(nome, a)) : antes(nome, a))
    casos = []
    lenta.ok(FEITO)
    await assentar()
    return presa
  }
  it('registrada, e a pessoa troca de ocorrência durante a releitura: a outra ficha diz o resultado', async () => {
    const presa = await registrarEPrender()
    sheet().querySelector('#nextrec').click()
    await assentar()
    presa.ok()
    await assentar()
    expect(sheet().textContent).toContain('JO-00002')
    expect(sheet().querySelector('.ficha-aviso').textContent).toBe(DITO)
    expect(opcoes.avisar).not.toHaveBeenCalled()
    sheet().querySelector('#prevrec').click()
    await assentar()
    expect(sheet().querySelector('.ficha-aviso').textContent).toBe('') // não é dito outra vez
  })
  it('registrada, e a pessoa fecha a ficha durante a releitura: o aviso comum diz o resultado, uma vez', async () => {
    const presa = await registrarEPrender()
    sheet().querySelector('#dismiss').click()
    await assentar()
    presa.ok()
    await assentar()
    expect(sheet()).toBe(null)
    expect(opcoes.avisar.mock.calls.map((c) => c[0])).toEqual([DITO])
  })
  it('registrada, e a pessoa espera: o resultado fica na caixa, sem aviso a mais', async () => {
    const presa = await registrarEPrender()
    presa.ok()
    await assentar()
    expect(bloco().textContent).toContain('Devolução registrada')
    expect(sheet().querySelector('.ficha-aviso').textContent).toBe('')
    sheet().querySelector('#dismiss').click()
    await assentar()
    expect(opcoes.avisar).not.toHaveBeenCalled()
  })
  // A recusa só aparece com a caixa lida, depois da ficha.
  const RECUSA = 'JO-00001: A devolução não foi registrada. Este caso mudou enquanto você decidia. Confira a ficha atualizada antes de decidir.'
  async function recusarEPrenderACaixa() {
    await enviar()
    const presa = adiada()
    const antes = responder
    responder = (nome, a) => (nome === 'admin_devolucao_ocorrencia' && a.p_problema === 'id-1' ? presa.promessa.then(() => antes(nome, a)) : antes(nome, a))
    lenta.falha(new Error('estado_mudou'))
    await assentar()
    expect(bloco().textContent).toBe('')
    return presa
  }
  it('recusada, e a pessoa fecha antes de a caixa ser lida: o aviso comum diz', async () => {
    await recusarEPrenderACaixa()
    sheet().querySelector('#dismiss').click()
    await assentar()
    expect(opcoes.avisar.mock.calls.map((c) => c[0])).toEqual([RECUSA])
  })
  it('recusada, e a pessoa troca de ocorrência antes de a caixa ser lida: a outra ficha diz', async () => {
    await recusarEPrenderACaixa()
    sheet().querySelector('#nextrec').click()
    await assentar()
    expect(sheet().querySelector('.ficha-aviso').textContent).toBe(RECUSA)
  })
  it('recusada, e a pessoa espera a caixa: a recusa fica nela, sem aviso a mais', async () => {
    const presa = await recusarEPrenderACaixa()
    presa.ok()
    await assentar()
    expect(bloco().querySelector('.exp-erro').textContent).toContain('A devolução não foi registrada.')
    sheet().querySelector('#dismiss').click()
    await assentar()
    expect(opcoes.avisar).not.toHaveBeenCalled()
  })
  it('decisão e devolução na mesma releitura, e a pessoa fecha: as duas são ditas', async () => {
    await escrever()
    const antes = responder
    const presa = adiada()
    responder = (nome, a) => (nome === 'admin_ocorrencia_ficha' ? presa.promessa.then(() => antes(nome, a)) : antes(nome, a))
    fichaAberta().releu({ titulo: 'Relato aprovado', efeito: '' }, 'Decisão registrada: JO-00001.')
    fichaAberta().devolveu({ titulo: 'Devolução registrada' }, 'Devolução registrada.', 'Devolução registrada: JO-00001.')
    sheet().querySelector('#dismiss').click()
    await assentar()
    expect(opcoes.avisar.mock.calls.map((c) => c[0]).join(' ')).toBe('Decisão registrada: JO-00001. Devolução registrada: JO-00001.')
  })
  it('a falha não tira o foco de quem está em outra parte da ficha', async () => {
    await enviar()
    const marca = sheet().querySelector('.mark')
    marca.focus()
    lenta.falha(new Error('Failed to fetch'))
    await assentar()
    expect(document.activeElement).toBe(marca)
  })
  it.each([['o motivo por enviar', false], ['o envio no caminho', true]])('%s segura a ficha que deixou de caber no filtro', async (_, enviando) => {
    let fora = false
    const sequencia = { lugar: async () => ({ anterior: null, proxima: null, fora, rotulo: '1 de 1' }), aoMarcar: () => { fora = true; return true } }
    await escrever({ sequencia })
    if (enviando) { await submeter(); await submeter() }
    sheet().querySelector('.mark').click()
    await assentar()
    expect(sheet()).not.toBe(null)
    expect(bloco().querySelector('form')).not.toBe(null)
  })
  it('depois de cancelar a devolução, a ficha que deixou de caber fecha, como antes', async () => {
    let fora = false
    const sequencia = { lugar: async () => ({ anterior: null, proxima: null, fora, rotulo: '1 de 1' }), aoMarcar: () => { fora = true; return true } }
    await escrever({ sequencia })
    comTexto(bloco(), 'button', 'Cancelar').click()
    sheet().querySelector('.mark').click()
    await assentar()
    expect(sheet()).toBe(null)
  })
})

describe('fotos e saída', () => {
  const comSrc = () => document.querySelectorAll('img').filter((i) => i.src?.startsWith('https://assinada'))
  it('uma assinatura para todas as fotos da ficha', async () => {
    responder = () => fichaDe(1, { relatos: [relato(), relato({ relato_id: 'r2', foto_path: 'f2.jpg' })] })
    abrir()
    await carregarFotos()
    expect(assinaturas).toEqual([['f1.jpg', 'f2.jpg']])
    expect(comSrc()).toHaveLength(2)
  })
  it('trocar de ficha ou fechar limpa os src e desfaz o mapa', async () => {
    abrir()
    await carregarFotos()
    const [img] = comSrc()
    sheet().querySelector('#nextrec').click()
    expect(img.src).toBe('')
    expect(mapas[0].remove).toHaveBeenCalled()
    await carregarFotos()
    const [outra] = comSrc()
    sheet().querySelector('#dismiss').click()
    await assentar()
    expect(outra.src).toBe('')
  })
  it('sair da conta esvazia na hora, também a foto aberta, e o que chegar depois não pinta', async () => {
    abrir()
    await carregarFotos()
    sheet().querySelector('button.photo').click()
    await carregarFotos()
    const s = sheet()
    const imgs = comSrc()
    expect(imgs).toHaveLength(2)
    desmontarTudo()
    expect(imgs.map((i) => i.src)).toEqual(['', ''])
    expect(s.textContent).toBe('')
    expect(dialogosAbertos()).toBe(0)
  })
  it('a assinatura que chega depois de fechar não vira src', async () => {
    const lenta = adiada()
    abrir({ cliente: { storage: { from: () => ({ createSignedUrls: () => lenta.promessa }) } } })
    await assentar()
    const img = sheet().querySelector('button.photo').querySelector('img')
    desmontarTudo()
    lenta.ok({ data: [{ path: 'f1.jpg', signedUrl: 'https://assinada/f1.jpg', error: null }] })
    await assentar()
    expect(img.src ?? '').toBe('')
  })
})

describe('a partir do histórico', () => {
  it('as duas de uma recorrência: a volta diz para onde, com e sem o mapa, e não há caixa de moderação', async () => {
    abrir({ modo: 'par' })
    await assentar()
    expect([sheet().querySelector('#back-member').textContent, sheet().querySelector('#review-box')]).toEqual(['Voltar ao mapa', null])
    sheet().querySelector('#back-member').click()
    await assentar()
    abrir({ modo: 'par', can: (a) => a === 'lista' })
    await assentar()
    expect(sheet().querySelector('#back-member').textContent).toBe('Voltar às recorrências')
  })
  it('"Voltar ao histórico", a decisão no topo e o autor do relato original', async () => {
    const contexto = document.createElement('div')
    contexto.textContent = 'Relato aprovado'
    abrir({ modo: 'historico', contexto: () => contexto })
    await assentar()
    expect(sheet().querySelector('#back-member').textContent).toBe('Voltar ao histórico')
    expect(sheet().querySelector('.casebody').textContent).toMatch(/^Relato aprovado/)
    expect(sheet().textContent).toContain('Relato original · Conta #abcdef12')
    expect(sheet().querySelector('#review-box')).toBe(null)
    sheet().querySelector('#back-member').click()
    await assentar()
    expect(document.activeElement).toBe(abridor)
  })
})

it('abrirDialogo continua igual', async () => {
  const { dialogo } = abrirDialogo({ titulo: 'Oi' })
  expect(dialogo.querySelector('h2').textContent).toBe('Oi')
})
