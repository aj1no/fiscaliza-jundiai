// A atividade da conta: abas, uma leitura por abertura e por dia, trechos do servidor, véspera, respostas atrasadas, erros e fechamento.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { adiada, assentar, comDado, comTexto, instalarDom } from '../../teste/dom-painel.js'
import { criarDados } from '../dados.js'
import { configurarDesmontagem, desmontarTudo } from '../sessao.js'
import { fecharTodos } from '../dialogo.js'

vi.mock('../icones.js', () => ({ icone: (n) => { const e = document.createElement('svg'); e.dataset.icone = n; return e } }))
const { abrirAtividade, botaoDaConta, botaoDoTrecho } = await import('./conta.js')

const CONTA = { conta_id: 'abcdef12-0000-0000-0000-000000000000', apelido: 'ana' }
const ponto = (km) => ({ lat: -23.18 + km / 110.7465, lng: -46.88 })
const ev = (n, tipo, em, km, extra = {}) => ({ evento: `${tipo}:${n}`, tipo, problema_id: 'p' + n, protocolo: n, categoria: 'buraco', bairro: 'Centro', criado_em: em, dia: em.slice(0, 10), alerta: false, ponto: tipo === 'apoio' ? null : ponto(km), situacao: 'aberto', registrado_em: '2026-12-01T10:30:00-03:00', descricao: 'Texto ' + n, ...extra })
// do mais recente ao mais antigo, como o servidor; 5 e 4: 6 km em 1 min; 2 e 1: 9 km em 2 min, cruzando a meia-noite
const ITENS = [
  ev(6, 'apoio', '2026-12-20T14:30:00-03:00'), ev(5, 'confirmacao', '2026-12-20T14:01:00-03:00', 6, { alerta: true }), ev(4, 'relato', '2026-12-20T14:00:00-03:00', 0, { alerta: true }), ev(3, 'relato', '2026-12-20T09:00:00-03:00', 0),
  ev(2, 'relato', '2026-12-11T00:01:00-03:00', 9, { alerta: true }), ev(1, 'relato', '2026-12-10T23:59:00-03:00', 0, { alerta: true, bairro: null }),
]
const ALERTAS = [{ dia: '2026-12-20', de_evento: 'relato:4', ate_evento: 'confirmacao:5', metros: 6000, minutos: 1, kmh_margem: 180 }, { dia: '2026-12-11', de_evento: 'relato:1', ate_evento: 'relato:2', metros: 9000, minutos: 2, kmh_margem: 180 }]
const atividade = (extra = {}) => ({ conta: CONTA, contagens: { relatos: 4, confirmacoes: 1, apoios: 1, alertas: 2 }, total: 6, itens: ITENS, alertas: ALERTAS, ...extra })
const doPonto = (n, doDia = true) => { const { ponto: p, dia: _d, alerta: _a, ...e } = ITENS.find((x) => x.protocolo === n); return { ...e, ...p, do_dia: doDia } }
const T = (de, ate, metros, minutos, kmh, margem, alerta) => ({ de_evento: de, ate_evento: ate, metros, minutos, kmh, kmh_margem: margem, alerta })
const DIAS = {
  '2026-12-20': { dia: '2026-12-20', incerteza_m: 500, pontos: [doPonto(2, false), doPonto(3), doPonto(4), doPonto(5)], trechos: [T('relato:2', 'relato:3', 9000, 13499, 0, 0, false), T('relato:3', 'relato:4', 0, 300, 0, 0, false), T('relato:4', 'confirmacao:5', 6000, 1, 360, 180, true)] },
  '2026-12-11': { dia: '2026-12-11', incerteza_m: 500, pontos: [doPonto(1, false), doPonto(2)], trechos: [T('relato:1', 'relato:2', 9000, 2, 270, 180, true)] },
  '2026-12-10': { dia: '2026-12-10', incerteza_m: 500, pontos: [doPonto(1)], trechos: [] },
}

let chamadas, responder, mapas, importar, origem
const dlg = () => document.querySelector('dialog#account-review')
const texto = () => dlg().textContent
const aba = (n) => comDado(dlg(), 'group', n)
const nomes = () => chamadas.map((c) => c.nome.replace('admin_conta_', '') + (c.args.p_dia ? ' ' + c.args.p_dia : ''))
const medidas = () => dlg().querySelector('.point-stats').textContent
const mudar = async (s, v) => { s.value = v; s.disparar('change'); await assentar() }
const dados = () => criarDados({ cliente: { rpc: (nome, args) => {
  chamadas.push({ nome, args })
  return Promise.resolve().then(() => responder(nome, args)).then((data) => ({ data }), (e) => ({ error: { message: e.message } }))
} } })
class MapaFalso {
  constructor() { this.fontes = {}; this.camadas = []; this.ouvintes = {}; this.enquadres = []; this.pinos = []; this.balao = null; mapas.push(this) }
  on(t, c, f) { this.ouvintes[f ? t + ':' + c : t] = f ?? c; if (t === 'load') c() }
  addSource(id, s) { this.fontes[id] = { data: s.data, setData(v) { this.data = v } } }
  getSource(id) { return this.fontes[id] }
  addLayer(c) { this.camadas.push(c) }
  fitBounds(b) { this.enquadres.push(b) }
  getBounds() { return { contains: () => true } }
  getCanvas() { return { style: {} } }
  remove() { this.removido = true }
}
const baseFalsa = {
  criarMapaDaConta: () => new MapaFalso(),
  marcador: (b, _p, m) => { m.pinos.push(b) },
  maplibregl: { Popup: class { remove() {} setLngLat() { return this } setText(t) { this.t = t; return this } addTo(m) { m.balao = this.t } } },
}
async function abrir(op = {}) {
  origem = document.createElement('button'); document.body.append(origem); origem.focus()
  abrirAtividade(CONTA, { dados: dados(), importar, ...op })
  await assentar(); await assentar()
}
beforeEach(() => {
  chamadas = []; mapas = []; importar = async () => baseFalsa
  responder = (nome, a) => (nome === 'admin_conta_atividade' ? atividade() : DIAS[a.p_dia])
  instalarDom()
  configurarDesmontagem({ fecharDialogos: fecharTodos, revogar() {}, esvaziar() {}, esvaziarShell() {} })
})
afterEach(async () => { desmontarTudo(); await assentar(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('lista', () => {
  it('quem é, o motivo e as quatro abas com as contagens do servidor', async () => {
    await abrir({ alerta: { rotulo: 'Deslocamento atípico', dia: '2026-12-20', evidencia: '6 km em 1 min' } })
    for (const x of ['Histórico da conta · ana', 'Conta #abcdef12', 'Deslocamento atípico', '20/12/2026', '6 km em 1 min.', 'Últimos 365 dias · Todos os bairros']) expect(texto()).toContain(x)
    expect([0, 1, 2, 3].map((n) => aba(n).textContent)).toEqual(['Tudo 6', 'Relatos 4', 'Confirmações 2', 'Ligadas ao alerta 4'])
    expect(texto()).not.toMatch(/simulad|ilustrativ|undefined|null/i)
    expect(chamadas[0].args).toEqual({ p_usuario: CONTA.conta_id, p_grupo: 'tudo', p_dias: 365 })
  })
  it('por dia, com os três tipos; cada aba filtra sem ler de novo', async () => {
    await abrir()
    const l = dlg().querySelector('.acct-list')
    expect(l.querySelectorAll('h3').map((h) => h.textContent)).toEqual(['20/12/2026', '11/12/2026', '10/12/2026'])
    for (const x of ['Relato enviado', 'Eu também vi', 'Conserto confirmado', '14:01', 'JO-00005', 'Sem bairro']) expect(l.textContent).toContain(x)
    expect(l.querySelectorAll('.alert-tag')).toHaveLength(4)
    const linhas = async (n) => { aba(n).click(); await assentar(); return l.querySelectorAll('.activity').length }
    expect([await linhas(1), await linhas(2), await linhas(3), await linhas(0)]).toEqual([4, 2, 4, 6])
    expect(aba(0).getAttribute('aria-pressed')).toBe('true')
    expect(nomes()).toEqual(['atividade'])
  })
  it('o item aberto diz situação, descrição e registro da ocorrência; sem descrição, diz que não há', async () => {
    responder = () => atividade({ itens: [ev(1, 'apoio', '2026-12-20T14:30:00-03:00', 0, { situacao: 'resolvido', descricao: '<b>Oi</b>' }), ev(2, 'relato', '2026-12-20T14:00:00-03:00', 0, { descricao: null })] })
    await abrir()
    const [um, dois] = dlg().querySelectorAll('.act-body').map((x) => x.textContent)
    for (const x of ['Centro', 'Resolvido', '<b>Oi</b>', 'Registrado em 01/12/2026 · 10:30']) expect(um).toContain(x)
    expect(dois).toContain('Sem descrição.')
  })
  it('só no relato o texto é da conta; nos outros tipos, a tela diz de onde ele vem', async () => {
    await abrir()
    const corpos = dlg().querySelectorAll('.act-body').map((x) => x.textContent)
    const origem = 'Descrição da ocorrência, do primeiro relato à vista. Pode ser de outra pessoa.'
    expect(corpos.map((x) => x.includes(origem))).toEqual([true, true, false, false, false, false])
    expect(corpos[0].indexOf(origem)).toBeLessThan(corpos[0].indexOf('Texto 6'))
  })
  it('sem descrição, não se diz de onde ela vem', async () => {
    responder = () => atividade({ itens: [ev(1, 'apoio', '2026-12-20T14:30:00-03:00', 0, { descricao: null })] })
    await abrir()
    expect(dlg().querySelector('.act-body').textContent).toContain('Sem descrição.')
    expect(texto()).not.toContain('primeiro relato')
  })
  it('relato que a moderação ocultou: a frase da ficha', async () => {
    responder = () => atividade({ itens: [ev(1, 'relato', '2026-12-20T14:30:00-03:00', 0, { oculto: true }), ev(2, 'relato', '2026-12-20T14:00:00-03:00', 0, { oculto: false })] })
    await abrir()
    expect(dlg().querySelectorAll('.act-body').map((x) => x.textContent.includes('Oculto no aplicativo pela moderação.'))).toEqual([true, false])
  })
  it('a data do alerta é a do trecho que levou à revisão', async () => {
    await abrir({ alerta: { rotulo: 'Deslocamento atípico', dia: '2026-12-19' }, trecho: { de_evento: 'relato:1', ate_evento: 'relato:2' } })
    expect(dlg().querySelector('.acct-alert').textContent).toBe('Deslocamento atípico11/12/2026')
  })
  it('aba vazia e corte de 500 ditos', async () => {
    responder = () => atividade({ itens: ITENS.slice(0, 1), total: 700, alertas: [] })
    await abrir()
    expect(texto()).toContain('as 1 mais recentes de 700')
    // Há 4 relatos, todos mais velhos que os que vieram.
    aba(1).click(); await assentar()
    expect(texto()).toContain('Nenhuma atividade deste tipo entre as 1 mais recentes.')
    expect(texto()).not.toContain('neste grupo')
    // Ligadas ao alerta: a contagem é zero, e a frase de sempre é verdadeira.
    aba(3).click(); await assentar()
    expect(texto()).toContain('Nenhuma atividade neste grupo.')
  })
  it('sem corte, a aba vazia diz só que não há nada no grupo', async () => {
    responder = () => atividade({ itens: ITENS.slice(0, 1), total: 1, alertas: [], contagens: { relatos: 0, confirmacoes: 0, apoios: 1, alertas: 0 } })
    await abrir()
    aba(1).click(); await assentar()
    expect(texto()).toContain('Nenhuma atividade neste grupo.')
  })
  it('falha com nova tentativa; o que falhou é pedido de novo', async () => {
    responder = () => { throw new Error('Failed to fetch') }
    await abrir()
    expect(aba(0).textContent).toContain('—')
    responder = () => atividade()
    dlg().querySelector('.acct-list').querySelector('button').click(); await assentar()
    expect(texto()).toContain('Conserto confirmado')
    expect(nomes()).toEqual(['atividade', 'atividade'])
  })
})

describe('mapa', () => {
  it('Ver mapa abre no dia do alerta, no trecho; Ver lista volta; nada é lido duas vezes', async () => {
    await abrir()
    dlg().querySelector('button#switchActivity').click(); await assentar()
    expect(dlg().classList.contains('is-geo')).toBe(true)
    expect(dlg().querySelector('select#point-day').children.map((o) => o.textContent)).toEqual(['20/12/2026 · Dia do alerta', '11/12/2026 · Dia do alerta', '10/12/2026'])
    expect(texto()).toContain('1 trecho para revisar')
    expect(medidas()).toBe('Em linha reta6 kmIntervalo1 minMédia teórica360 km/hCom margem180 km/h')
    dlg().querySelector('button#switchActivity').click(); await assentar()
    expect(mapas[0].removido).toBe(true)
    expect(dlg().querySelectorAll('.activity')).toHaveLength(6)
    dlg().querySelector('button#switchActivity').click(); await assentar()
    aba(1).click(); await assentar(); aba(0).click(); await assentar()
    expect(nomes()).toEqual(['atividade', 'trechos 2026-12-20'])
  })
  it('"Ver trecho" abre direto no mapa, no trecho que levou à revisão', async () => {
    await abrir({ direto: true, trecho: { de_evento: 'relato:1', ate_evento: 'relato:2' } })
    expect(nomes()).toEqual(['atividade', 'trechos 2026-12-11'])
    expect(medidas()).toContain('9 km')
    expect(mapas[0].enquadres).toHaveLength(2)
  })
  it('dois trechos com a mesma distância e o mesmo tempo: abre o da linha', async () => {
    responder = (n, a) => (n === 'admin_conta_atividade' ? atividade({ alertas: [{ ...ALERTAS[0], metros: 9000, minutos: 2 }, ALERTAS[1]] }) : DIAS[a.p_dia])
    await abrir({ direto: true, trecho: { de_evento: 'relato:1', ate_evento: 'relato:2', metros: 9000, minutos: 2 } })
    expect(dlg().querySelector('select#point-day').value).toBe('2026-12-11')
  })
  it('o trecho não está mais entre os alertas: a tela diz, sem a distância antiga, e nenhum dia abre sozinho', async () => {
    const op = { alerta: { rotulo: 'Deslocamento atípico', dia: '2026-12-15', evidencia: '5,4 km em 1 min' }, trecho: { de_evento: 'relato:90', ate_evento: 'relato:91' } }
    await abrir({ direto: true, ...op })
    const SUMIU = 'O trecho deste alerta não está mais entre os alertas da conta.'
    expect(dlg().querySelector('.acct-alert').textContent).toContain(SUMIU)
    expect(texto()).not.toContain('5,4 km')
    expect([nomes(), mapas.length]).toEqual([['atividade'], 0])
    expect(dlg().querySelector('.geo-activity').textContent).toContain('Escolha uma data para ver outros trechos.')
    const dias = dlg().querySelector('select#point-day')
    expect([dias.value, dias.children[0].textContent]).toEqual(['', 'Escolha uma data'])
    await mudar(dias, '2026-12-20')
    expect([nomes(), mapas.length]).toEqual([['atividade', 'trechos 2026-12-20'], 1])
    expect(dias.children.map((o) => o.value)).toEqual(['2026-12-20', '2026-12-11', '2026-12-10'])
    expect(dlg().querySelector('.acct-alert').textContent).toContain(SUMIU)
  })
  it('a distância do alerta só aparece depois de o trecho ser achado', async () => {
    const lenta = adiada(); responder = () => lenta.promessa
    await abrir({ alerta: { rotulo: 'Deslocamento atípico', dia: '2026-12-11', evidencia: '9 km em 2 min' }, trecho: { de_evento: 'relato:1', ate_evento: 'relato:2' } })
    expect(texto()).not.toContain('9 km')
    lenta.ok(atividade()); await assentar(); await assentar()
    expect(texto()).toContain('9 km em 2 min.')
  })
  it('a véspera fica marcada, e a atividade mais antiga não é chamada de véspera', async () => {
    await abrir({ direto: true, trecho: { de_evento: 'relato:1', ate_evento: 'relato:2' } })
    expect(comDado(dlg(), 'point', 0).textContent).toMatch(/10\/12 · 23:59 · Relato.*Véspera/)
    expect(comDado(dlg(), 'point', 1).textContent).not.toMatch(/Véspera|11\/12/)
    await mudar(dlg().querySelector('select#point-day'), '2026-12-20')
    expect(comDado(dlg(), 'point', 0).textContent).toContain('Atividade anterior')
  })
  it('"Eu também vi" não tem ponto nem entra na legenda', async () => {
    await abrir({ direto: true })
    expect(dlg().querySelector('.point-list').textContent).not.toMatch(/Apoio|JO-00006/)
    expect(dlg().querySelector('.point-bar').textContent).toContain('RelatoConserto')
    responder = (n) => (n === 'admin_conta_atividade' ? atividade({ itens: ITENS.slice(0, 1), total: 1, alertas: [] }) : null)
    fecharTodos(); await assentar()
    await abrir({ direto: true })
    expect(texto()).toContain('Nenhuma atividade com local neste grupo.')
  })
  it('o aviso aprovado, com o N do servidor', async () => {
    responder = (n, a) => (n === 'admin_conta_atividade' ? atividade() : { ...DIAS[a.p_dia], incerteza_m: 1234 })
    await abrir({ direto: true })
    expect(dlg().querySelector('.geo-caution').textContent).toBe('O traço liga locais de problemas relatados ou confirmados. Não prova a posição nem a velocidade da pessoa. A distância pode variar até 1.234 m por causa do raio de presença e do GPS.')
  })
  it('vermelho com contorno branco por cima da tracejada; clicar no traço ou no botão foca o trecho', async () => {
    await abrir({ direto: true })
    expect(mapas[0].camadas.map((c) => [c.id, c.paint['line-color'], c.paint['line-width']])).toEqual([['compare', '#054f46', 3], ['outline', '#ffffff', 8], ['anomaly', '#d51c37', 5]])
    const perna = comDado(dlg(), 'leg', 3)
    expect([perna.textContent, perna.getAttribute('aria-pressed')]).toEqual(['3 → 4', 'true'])
    comDado(dlg(), 'point', 1).click()
    expect(perna.getAttribute('aria-pressed')).toBe('false')
    expect(medidas()).not.toContain('Com margem')
    mapas[0].ouvintes['click:outline']({ features: [{ properties: { j: 3 } }] })
    expect(perna.getAttribute('aria-pressed')).toBe('true')
    comDado(dlg(), 'point', 1).click(); perna.click()
    expect(medidas()).toContain('Com margem180 km/h')
  })
  it('A e B quaisquer: a distância é medida aqui, sem alerta nem margem', async () => {
    await abrir({ direto: true })
    const [de, ate] = [dlg().querySelector('select#from-act'), dlg().querySelector('select#to-act')]
    expect([de.value, ate.value]).toEqual(['2', '3'])
    expect(ate.children[2].disabled).toBe(true)
    await mudar(de, '1')
    expect(medidas()).toBe('Em linha reta6 kmIntervalo5 h 1 minMédia teórica1,2 km/h')
  })
  it('escolher um ponto liga ao anterior e mostra o balão', async () => {
    await abrir({ direto: true })
    mapas[0].pinos[1].click()
    expect(mapas[0].balao).toBe('2 · 09:00 · Centro')
    expect(mapas[0].pinos.map((p) => p.classList.contains('chosen'))).toEqual([true, true, false, false])
    expect(comDado(dlg(), 'point', 1).getAttribute('aria-pressed')).toBe('true')
  })
  it('um par que a aba separou não é trecho', async () => {
    await abrir({ direto: true })
    aba(1).click(); await assentar()
    expect(texto()).toContain('Nenhum trecho sinalizado neste recorte')
    expect(comDado(dlg(), 'leg')).toBe(null)
  })
  it('o critério abre e fecha', async () => {
    await abrir({ direto: true })
    const b = dlg().querySelector('button#leg-help')
    b.click()
    expect([b.getAttribute('aria-expanded'), dlg().querySelector('div#leg-rule').hidden]).toEqual(['true', false])
    expect(texto()).toContain('120 km/h')
  })
  it('um dia só, com uma atividade: sem par', async () => {
    await abrir({ direto: true })
    await mudar(dlg().querySelector('select#point-day'), '2026-12-10')
    expect(dlg().querySelector('.pair').hidden).toBe(true)
  })
})

describe('respostas e falhas', () => {
  it('a resposta de um dia anterior não pinta por cima, e não é pedida de novo', async () => {
    const lenta = adiada()
    importar = () => new Promise(() => {}) // o mapa ainda não chegou: só a lista e a conta
    responder = (n, a) => (n === 'admin_conta_atividade' ? atividade() : a.p_dia === '2026-12-20' ? lenta.promessa : DIAS[a.p_dia])
    await abrir({ direto: true })
    const s = dlg().querySelector('select#point-day')
    await mudar(s, '2026-12-11')
    lenta.ok(DIAS['2026-12-20']); await assentar()
    expect(medidas()).toContain('9 km')
    expect(dlg().querySelectorAll('.pair')).toHaveLength(1)
    await mudar(s, '2026-12-20')
    expect(medidas()).toContain('6 km')
    expect(nomes().slice(1)).toEqual(['trechos 2026-12-20', 'trechos 2026-12-11'])
    expect(dlg().querySelector('select#point-day')).toBe(s)
  })
  it('um dia que falhou diz e tenta de novo; o seletor continua', async () => {
    responder = (n) => { if (n === 'admin_conta_atividade') return atividade(); throw new Error('Failed to fetch') }
    await abrir({ direto: true })
    expect(dlg().querySelector('.pair')).toBe(null)
    responder = (n, a) => DIAS[a.p_dia]
    dlg().querySelector('.geo-activity').children.at(-1).querySelector('button').click(); await assentar()
    expect(medidas()).toContain('6 km')
  })
  it('o mapa não abriu: a lista, os trechos e a conta continuam, com nova tentativa', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    importar = async () => { throw new Error('sem WebGL') }
    await abrir({ direto: true })
    expect(texto()).toContain('Não foi possível abrir o mapa')
    comDado(dlg(), 'point', 1).click()
    expect(comDado(dlg(), 'point', 1).getAttribute('aria-pressed')).toBe('true')
    importar = async () => baseFalsa
  })
  it('fechar no meio: o mapa que chega depois não é criado', async () => {
    const lento = adiada()
    importar = () => lento.promessa
    await abrir({ direto: true })
    fecharTodos(); await assentar()
    lento.ok(baseFalsa); await assentar()
    expect(mapas).toHaveLength(0)
  })
  it('troca de conta: some na hora, e a resposta atrasada não pinta nem segue para a ficha', async () => {
    const lenta = adiada(); const agir = vi.fn()
    responder = () => lenta.promessa
    await abrir({ principal: { rotulo: 'Analisar conta', agir } })
    const d = dlg()
    desmontarTudo()
    expect(d.textContent).toBe('')
    lenta.ok(atividade()); await assentar()
    expect(d.textContent).toBe('')
    expect(agir).not.toHaveBeenCalled()
  })
})

describe('abrir e fechar', () => {
  it('uma por vez; fechar devolve o foco e solta o mapa', async () => {
    await abrir({ direto: true })
    abrirAtividade(CONTA, { dados: dados(), importar })
    expect(document.querySelectorAll('dialog')).toHaveLength(1)
    comTexto(dlg(), 'button', 'Voltar à ficha').click(); await assentar()
    expect(dlg()).toBe(null)
    expect(mapas[0].removido).toBe(true)
    expect(document.activeElement).toBe(origem)
  })
  it('o botão do rodapé segue para a análise depois de fechar', async () => {
    const agir = vi.fn(() => expect(dlg()).toBe(null))
    await abrir({ principal: { rotulo: 'Analisar conta', agir } })
    comTexto(dlg(), 'button', 'Analisar conta').click(); await assentar()
    expect(agir).toHaveBeenCalledTimes(1)
  })
  it('os botões dizem de qual conta são e não abrem a linha atrás deles', () => {
    const abrirDela = vi.fn(); const stopPropagation = vi.fn()
    for (const [b, nome] of [[botaoDaConta(CONTA, abrirDela), 'Ver histórico da conta #abcdef12'], [botaoDoTrecho(CONTA, abrirDela), 'Ver trecho no mapa da conta #abcdef12']]) {
      expect(b.getAttribute('aria-label')).toBe(nome)
      b.disparar('click', { stopPropagation })
    }
    expect([abrirDela.mock.calls.length, stopPropagation.mock.calls.length]).toEqual([2, 2])
  })
})
