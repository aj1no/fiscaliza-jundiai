// Tela Penalidades: o que vai ao servidor, cartões e abas, tempo pela hora do servidor, atualização sem atrapalhar
// quem escreve, uma consulta registrada por abertura e a reversão, que não promete o que não volta.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { adiada, assentar, comDado, comTexto, instalarDom } from '../../teste/dom-painel.js'
import { criarDados } from '../dados.js'
import { escolhaDasPenalidades } from '../penalidade.js'
import { configurarDesmontagem, desmontarTudo } from '../sessao.js'
import { fecharTodos } from '../dialogo.js'

vi.mock('../icones.js', () => ({ icone: (n) => { const e = document.createElement('svg'); e.dataset.icone = n; return e } }))
const { montarPenalidades } = await import('./penalidades.js')
const { abrirExportacao } = await import('../exportar.js')

const AGORA = '2026-12-22T18:30:00Z'
const CONTA = 'abcdef12-0000-0000-0000-000000000000'
const pen = (n, extra = {}) => ({
  penalidade_id: n, conta: { conta_id: CONTA, apelido: 'ana' }, tipo: 'suspensao', dias: 7, inicio: '2026-12-21T11:18:00Z', termina_em: '2026-12-28T11:18:00Z', motivo: 'Fotos <b>repetidas</b>', situacao: 'ativa',
  encerrada_em: null, encerrada_motivo: null, revertida_em: null, motivo_reversao: null, aplicada_por_nome: 'Bia', revertida_por_nome: null, versao: 3, ...extra,
})
const banida = (n) => pen(n, { tipo: 'banimento', dias: null, termina_em: null })
const revertida = (n) => pen(n, { situacao: 'revertida', encerrada_em: '2026-12-22T12:00:00Z', encerrada_motivo: 'revertida', revertida_em: '2026-12-22T12:00:00Z', motivo_reversao: 'Engano', revertida_por_nome: 'Caio' })
const contagens = { ativas: 12, suspensas: 8, banidas: 4, encerradas: 5, expiram_24h: 1, revertidas: 2 }

let pedidos, lista, detalhe, reverter, raiz, barra, tela, avisar, aoDecidir, dono, exportado
const listas = () => pedidos.filter((p) => p.nome === 'admin_penalidades_listar').map((p) => p.args)
const detalhes = () => pedidos.filter((p) => p.nome === 'admin_penalidade_detalhe').length
const reversoes = () => pedidos.filter((p) => p.nome === 'admin_penalidade_reverter').map((p) => p.args)
const botaoDe = (t, em = raiz) => comTexto(em, 'button', t)
const aba = (k) => raiz.querySelectorAll('button').find((b) => b.dataset.aba === k)
const dialogo = () => document.querySelector('dialog')
const campo = () => barra.antes[0].querySelector('input')
const motivo = () => dialogo().querySelector('textarea')
const escrever = (t) => { motivo().value = t; motivo().disparar('input') }
const submeter = async () => { dialogo().querySelector('form#revoke-form').disparar('submit', { preventDefault() {} }); await assentar() }

async function abrir(letras = { moderacao: 'RW', penalidades: 'RW' }) {
  raiz = document.createElement('div')
  document.body.append(raiz)
  const cliente = { rpc: (nome, args) => {
    pedidos.push({ nome, args })
    const f = { admin_penalidades_listar: () => lista(args), admin_penalidade_detalhe: () => detalhe(args), admin_penalidade_reverter: () => reverter(args) }[nome]
    return Promise.resolve().then(f).then((data) => ({ data }), (e) => ({ error: { message: e.message } }))
  } }
  tela = montarPenalidades({ raiz, dados: criarDados({ cliente }), can: (a, l) => (letras[a] ?? '').includes(l.toUpperCase()), avisar, aoDecidir, exportarDados: (e) => { exportado = e }, personalizarFiltros: (b) => { barra = b; return () => { barra = null } } })
  dono = tela
  await assentar()
}
beforeEach(() => {
  pedidos = []; exportado = null; avisar = vi.fn(); aoDecidir = vi.fn(() => dono?.aoDecidir())
  lista = () => ({ itens: [pen(1), banida(2)], total: 12, contagens, agora: AGORA })
  detalhe = ({ p_penalidade: n }) => ({ ...pen(n), pode_reverter: true, historico: [], outras: [], agora: AGORA })
  reverter = (a) => ({ penalidade_id: a.p_penalidade, conta_id: CONTA, tipo: 'suspensao', revertida_em: AGORA, agora: AGORA, versao: 4, em_observacao: false, problemas_mudaram: 0 })
  instalarDom()
  configurarDesmontagem({ fecharDialogos: fecharTodos, revogar() {} })
})
afterEach(async () => { vi.useRealTimers(); tela?.dispose(); desmontarTudo(); await assentar(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('lista', () => {
  it('abre nas ativas, mais recentes; cartões, abas e linhas', async () => {
    await abrir()
    expect(listas()).toEqual([{ p_filtros: { aba: 'ativas', ordem: 'recentes', busca: null }, p_pagina: 1 }])
    const cartoes = raiz.querySelectorAll('button.metric').map((b) => b.textContent)
    expect(cartoes).toEqual(['Suspensas8', 'Banidas4', 'Expiram em 24 horas1', 'Revertidas2'])
    expect(raiz.querySelector('.case-tabs').children.map((b) => b.textContent)).toEqual(['Todas as ativas 12', 'Suspensas 8', 'Banidas 4', 'Encerradas 5'])
    const t = raiz.textContent
    for (const x of ['Conta #abcdef12', '21/12/2026, 08:18', '7 dias', '5 d 16 h', '28/12/2026, 08:18', 'Permanente', 'Sem vencimento', 'Definitivo', '12 registros', '1 / 2', 'Fotos <b>repetidas</b>']) expect(t).toContain(x)
    expect(raiz.querySelectorAll('progress')).toHaveLength(1)
    expect(t).not.toMatch(/simula|navegador/i)
  })
  it('o cartão abre o filtro dele, que ganha aba enquanto está escolhido, e limpa a busca', async () => {
    escolhaDasPenalidades.busca = 'foto'
    await abrir()
    expect([campo().value, listas()[0].p_filtros.busca]).toEqual(['foto', 'foto'])
    botaoDe('Expiram em 24 horas').click(); await assentar()
    expect(listas().at(-1)).toEqual({ p_filtros: { aba: 'expiram_24h', ordem: 'recentes', busca: null }, p_pagina: 1 })
    expect([campo().value, aba('expiram_24h').getAttribute('aria-pressed')]).toEqual(['', 'true'])
    lista = () => ({ itens: [revertida(1)], total: 1, contagens, agora: AGORA })
    aba('encerradas').click(); await assentar()
    expect(aba('expiram_24h')).toBeFalsy()
    for (const x of ['Encerramento', 'Revertida', '22/12/2026, 09:00', 'Histórico', '1 registro']) expect(raiz.textContent).toContain(x)
  })
  it('expirada e substituída não se confundem', async () => {
    lista = () => ({ itens: [pen(1, { situacao: 'encerrada', encerrada_em: '2026-12-22T11:00:00Z', encerrada_motivo: 'expirou' }), pen(2, { situacao: 'encerrada', encerrada_em: '2026-12-22T11:00:00Z', encerrada_motivo: 'substituida' })], total: 2, contagens, agora: AGORA })
    await abrir()
    expect(raiz.textContent).toContain('Expirada')
    expect(raiz.textContent).toContain('Substituída por banimento')
  })
  it('busca por "Conta #…", ordem e páginas', async () => {
    await abrir()
    campo().value = ' Conta #abcdef12 '; campo().disparar('input'); campo().disparar('keydown', { key: 'Enter', preventDefault() {} }); await assentar()
    expect(listas().at(-1).p_filtros.busca).toBe('#abcdef12')
    const ordem = barra.antes[1]
    ordem.value = 'vencimento'; ordem.disparar('change'); await assentar()
    expect(listas().at(-1).p_filtros.ordem).toBe('vencimento')
    comDado(raiz, 'foco', 'proxima').click(); await assentar()
    expect(listas().at(-1).p_pagina).toBe(2)
    expect(barra.semRecorte).toBe(true)
  })
  it('vazio leva às ativas; erro não deixa a lista velha', async () => {
    escolhaDasPenalidades.aba = 'revertidas'
    lista = () => ({ itens: [], total: 0, contagens, agora: AGORA })
    await abrir()
    expect(raiz.textContent).toContain('Nenhuma penalidade neste filtro.')
    lista = () => { throw new Error('Failed to fetch') }
    botaoDe('Ver ativas').click(); await assentar()
    expect(listas().at(-1).p_filtros.aba).toBe('ativas')
    expect(raiz.textContent).toContain('Sem conexão')
    expect(raiz.querySelector('.metric').textContent).toBe('Suspensas—')
  })
  it('resposta antiga não pinta por cima; página que deixou de existir volta à última', async () => {
    await abrir()
    const lenta = adiada()
    lista = () => lenta.promessa
    aba('banidas').click()
    lista = () => ({ itens: [banida(7)], total: 1, contagens, agora: AGORA })
    aba('suspensas').click(); await assentar()
    lenta.ok({ itens: [], total: 0, contagens, agora: AGORA }); await assentar()
    expect(raiz.textContent).toContain('1 registro')
  })
  it('só leitura: sem Reverter na linha nem no detalhe', async () => {
    detalhe = () => ({ ...pen(1), pode_reverter: false, historico: [], outras: [], agora: AGORA })
    await abrir({ moderacao: 'R', penalidades: 'R' })
    expect(botaoDe('Reverter')).toBe(null)
    botaoDe('Conta #abcdef12').click(); await assentar()
    expect(comTexto(dialogo(), 'button', 'Reverter')).toBe(null)
    expect(dialogo().textContent).not.toContain('sua própria conta')
  })
})

describe('atualização a cada 60 s', () => {
  const passar = async (ms) => { await vi.advanceTimersByTimeAsync(ms) }
  it('relê a lista, anda o tempo e deixa o foco e o que se digita', async () => {
    await abrir(); tela.dispose(); raiz.remove()
    vi.useFakeTimers()
    lista = () => ({ itens: [pen(1)], total: 1, contagens, agora: new Date(Date.parse(AGORA) + 3600000 * (listas().length > 2 ? 1 : 0)).toISOString() })
    const p = abrir(); await passar(1); await p
    expect(raiz.textContent).toContain('5 d 16 h')
    campo().value = 'meia pal'
    const linha = comDado(raiz, 'foco', 'acao-1'); linha.focus()
    const antes = listas().length
    await passar(60000)
    expect(listas().length).toBe(antes + 1)
    expect(raiz.textContent).toContain('5 d 15 h')
    expect(document.activeElement).toBe(comDado(raiz, 'foco', 'acao-1'))
    expect(campo().value).toBe('meia pal')
    expect(detalhes()).toBe(0)
  })
  it('com um diálogo aberto não relê, nem registra outra consulta', async () => {
    vi.useFakeTimers()
    const p = abrir(); await passar(1); await p
    botaoDe('Reverter').click(); await passar(1)
    escrever('Pela metade')
    const antes = pedidos.length
    await passar(180000)
    expect([pedidos.length, detalhes(), motivo().value]).toEqual([antes, 1, 'Pela metade'])
  })
  it('falhou sozinha: a lista fica, o tempo anda e a tela diz de quando ela é', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(AGORA))
    const p = abrir(); await passar(1); await p
    lista = () => { throw new Error('Failed to fetch') }
    await passar(60000)
    expect(raiz.textContent).toContain('Conta #abcdef12')
    expect(raiz.textContent).toContain('Não foi possível atualizar. Esta é a lista de 22/12/2026, 15:30.')
  })
  it('ao sair da tela, para', async () => {
    vi.useFakeTimers()
    const p = abrir(); await passar(1); await p
    tela.dispose()
    const antes = pedidos.length
    await passar(120000)
    expect(pedidos.length).toBe(antes)
  })
})

describe('detalhe e reversão', () => {
  it('uma consulta por abertura: do histórico para a reversão não relê', async () => {
    await abrir()
    botaoDe('Conta #abcdef12').click(); await assentar()
    for (const x of ['Histórico da penalidade', 'Conta #abcdef12 · Suspensão', 'Bia · 21/12/2026, 08:18', 'Término previsto em 28/12/2026, 08:18']) expect(dialogo().textContent).toContain(x)
    comTexto(dialogo(), 'button', 'Reverter suspensão').click()
    expect(dialogo().querySelector('h2').textContent).toBe('Reverter suspensão?')
    expect([detalhes(), document.activeElement]).toEqual([1, motivo()])
  })
  it('revertida e encerrada contam o que houve', async () => {
    lista = () => ({ itens: [revertida(1)], total: 1, contagens, agora: AGORA })
    detalhe = () => ({ ...revertida(1), pode_reverter: false, historico: [], outras: [], agora: AGORA })
    await abrir()
    botaoDe('Histórico').click(); await assentar()
    for (const x of ['Decisão revertida', 'Caio · 22/12/2026, 09:00', 'Engano']) expect(dialogo().textContent).toContain(x)
    fecharTodos(); await assentar()
    detalhe = () => ({ ...pen(1, { situacao: 'encerrada', encerrada_em: '2026-12-28T11:18:00Z', encerrada_motivo: 'expirou' }), pode_reverter: false, historico: [], outras: [], agora: AGORA })
    botaoDe('Histórico').click(); await assentar()
    expect(dialogo().textContent).toContain('Suspensão encerrada em 28/12/2026, 08:18.')
  })
  it('suspensão: a conta volta a agir na hora, sem falar de ocorrências', async () => {
    await abrir()
    botaoDe('Reverter').click(); await assentar()
    const t = dialogo().querySelector('form#revoke-form').textContent
    expect(t).toMatch(/volta a poder relatar, confirmar e responder perguntas na hora/)
    expect(t).not.toMatch(/ocorrências|simulação/)
  })
  it('banimento: diz que nem tudo volta e não promete devolver', async () => {
    detalhe = () => ({ ...banida(2), pode_reverter: true, historico: [], outras: [], agora: AGORA })
    await abrir()
    comDado(raiz, 'foco', 'acao-2').click(); await assentar()
    const t = dialogo().querySelector('form#revoke-form').textContent
    expect(t).toContain('A conta volta a poder relatar, confirmar e responder perguntas na hora. As ocorrências que o banimento mudou são reavaliadas, mas nem tudo volta ao que era. O histórico é preservado.')
    fecharTodos(); await assentar()
    // Só fala da suspensão que este banimento substituiu: nem a que expirou, nem a substituída por outro.
    const outra = (extra) => pen(1, { situacao: 'encerrada', encerrada_motivo: 'substituida', encerrada_em: banida(2).inicio, ...extra })
    const texto = async (outras) => {
      detalhe = () => ({ ...banida(2), pode_reverter: true, historico: [], outras, agora: AGORA })
      comDado(raiz, 'foco', 'acao-2').click(); await assentar()
      const s = dialogo().querySelector('form#revoke-form').textContent
      fecharTodos(); await assentar()
      return s
    }
    expect(await texto([outra({ encerrada_motivo: 'expirou' }), outra({ encerrada_em: '2026-11-01T00:00:00Z' })])).not.toContain('substituiu')
    expect(await texto([outra()])).toContain('nem tudo volta ao que era. A suspensão que ele substituiu não retorna. O histórico é preservado.')
  })
  it('o clique que abre a reversão, com o motivo guardado, não a confirma', async () => {
    await abrir()
    botaoDe('Reverter').click(); await assentar(); escrever('Guardado')
    fecharTodos(); await assentar()
    botaoDe('Reverter').click(); await assentar()
    const preventDefault = vi.fn()
    const clique = (ev) => comTexto(dialogo(), 'button', 'Confirmar reversão').disparar('click', { detail: 1, timeStamp: performance.now(), preventDefault, ...ev })
    expect(comTexto(dialogo(), 'button', 'Confirmar reversão').getAttribute('aria-disabled')).toBe('true')
    clique(); clique({ detail: 2 })
    expect(preventDefault).toHaveBeenCalledTimes(2)
    clique({ detail: 3, timeStamp: performance.now() + 5000 })
    expect(preventDefault).toHaveBeenCalledTimes(2)
  })
  it('resultado com outra penalidade aberta: dito dentro do diálogo dela, e a falha espera na primeira', async () => {
    const vista = () => dialogo().querySelector('p.recado')
    let lenta = adiada(); const certo = reverter; reverter = () => lenta.promessa
    await abrir()
    botaoDe('Reverter').click(); await assentar(); escrever('Engano'); await submeter()
    fecharTodos(); await assentar()
    comDado(raiz, 'foco', 'conta-2').click(); await assentar()
    expect(vista().hidden).toBe(true)
    lenta.falha(new Error('versao_conflito')); await assentar()
    expect([vista().hidden, vista().getAttribute('role'), avisar.mock.calls.length]).toEqual([false, 'alert', 0])
    expect(vista().textContent).toMatch(/A reversão não foi registrada: Conta #abcdef12/)
    fecharTodos(); await assentar()
    botaoDe('Reverter').click(); await assentar()
    expect([motivo().value, dialogo().querySelector('.exp-erro').textContent]).toEqual(['Engano', expect.stringMatching(/^A reversão não foi registrada\./)])
    lenta = adiada(); await submeter()
    fecharTodos(); await assentar()
    comDado(raiz, 'foco', 'conta-2').click(); await assentar()
    lenta.ok(certo({ p_penalidade: 1 })); await assentar()
    expect(vista().textContent).toContain('Penalidade revertida · Conta #abcdef12')
    expect(avisar).not.toHaveBeenCalled()
  })
  it('a falha chega com a mesma penalidade aberta só no histórico: também é dita', async () => {
    const lenta = adiada(); reverter = () => lenta.promessa
    await abrir()
    botaoDe('Reverter').click(); await assentar(); escrever('Engano'); await submeter()
    fecharTodos(); await assentar()
    botaoDe('Conta #abcdef12').click(); await assentar()
    lenta.falha(new Error('Failed to fetch')); await assentar()
    expect(dialogo().textContent).toContain('Não foi possível confirmar se a reversão foi registrada')
  })
  it('envia motivo e versão uma vez, avisa, relê a lista e o que está em volta', async () => {
    const lenta = adiada(); const certo = reverter; reverter = () => lenta.promessa
    await abrir()
    botaoDe('Reverter').click(); await assentar()
    const confirmar = comTexto(dialogo(), 'button', 'Confirmar reversão')
    expect([confirmar.disabled, motivo().maxLength]).toEqual([true, 500])
    escrever('  Engano  '); await submeter(); await submeter()
    const { p_operacao, ...args } = reversoes()[0]
    expect(args).toEqual({ p_penalidade: 1, p_motivo: 'Engano', p_versao: 3 })
    expect([p_operacao.length, reversoes().length]).toEqual([36, 1])
    const antes = listas().length
    lenta.ok(certo({ p_penalidade: 1 })); await assentar()
    expect([dialogo(), listas().length, aoDecidir.mock.calls.length]).toEqual([null, antes + 1, 1])
    expect(avisar).toHaveBeenCalledWith('Penalidade revertida · Conta #abcdef12 · Veja em Encerradas')
  })
  it('resposta perdida: não afirma, e a nova tentativa, mesmo reaberta, leva a mesma operação', async () => {
    const certo = reverter
    reverter = () => { throw new Error('Failed to fetch') }
    await abrir()
    botaoDe('Reverter').click(); await assentar()
    escrever('Engano'); await submeter()
    expect(dialogo().textContent).toContain('Não foi possível confirmar se a reversão foi registrada.')
    fecharTodos(); await assentar()
    botaoDe('Reverter').click(); await assentar()
    expect(motivo().value).toBe('Engano')
    reverter = certo
    await submeter()
    expect(reversoes()[1].p_operacao).toBe(reversoes()[0].p_operacao)
  })
  it('mudou no meio: diz, mostra o motivo escrito, relê a lista e não deixa repetir com a versão velha', async () => {
    reverter = () => { throw new Error('penalidade_mudou') }
    await abrir()
    botaoDe('Reverter').click(); await assentar()
    escrever('Meu texto')
    const antes = listas().length
    await submeter()
    expect(dialogo().textContent).toContain('Esta penalidade já terminou ou foi alterada.')
    expect([motivo().value, comTexto(dialogo(), 'button', 'Confirmar reversão').disabled, listas().length]).toEqual(['Meu texto', true, antes + 1])
  })
  it('as ocorrências mudaram no meio: texto da reversão, e dá para tentar de novo', async () => {
    reverter = () => { throw new Error('estado_mudou') }
    await abrir()
    botaoDe('Reverter').click(); await assentar()
    escrever('x'); await submeter()
    expect(dialogo().textContent).toMatch(/ocorrências desta conta mudaram.*Tente de novo/)
    expect(comTexto(dialogo(), 'button', 'Confirmar reversão').disabled).toBe(false)
  })
  it('a própria penalidade: explica que outra pessoa precisa reverter', async () => {
    detalhe = () => ({ ...pen(1), pode_reverter: false, historico: [], outras: [], agora: AGORA })
    await abrir()
    botaoDe('Reverter').click(); await assentar()
    expect(dialogo().querySelector('form#revoke-form')).toBe(null)
    expect(dialogo().textContent).toMatch(/sua própria conta.*Outra pessoa da equipe/)
    fecharTodos(); await assentar()
    detalhe = () => ({ ...pen(1), pode_reverter: true, historico: [], outras: [], agora: AGORA })
    reverter = () => { throw new Error('alvo_da_equipe') }
    botaoDe('Reverter').click(); await assentar()
    escrever('x'); await submeter()
    expect(dialogo().textContent).toMatch(/Outra pessoa da equipe/)
  })
  it('já tinha terminado quando abriu para reverter: mostra o histórico, sem formulário', async () => {
    detalhe = () => ({ ...revertida(1), pode_reverter: false, historico: [], outras: [], agora: AGORA })
    await abrir()
    botaoDe('Reverter').click(); await assentar()
    expect(dialogo().querySelector('h2').textContent).toBe('Histórico da penalidade')
    expect(dialogo().querySelector('form#revoke-form')).toBe(null)
  })
  it('fechou enquanto enviava: o resultado chega pelo aviso; trocou de conta: nada', async () => {
    let lenta = adiada(); reverter = () => lenta.promessa
    await abrir()
    botaoDe('Reverter').click(); await assentar(); escrever('x'); await submeter()
    fecharTodos(); await assentar()
    lenta.falha(new Error('Failed to fetch')); await assentar()
    expect(avisar.mock.calls[0][0]).toMatch(/Não foi possível confirmar se a reversão.*Conta #abcdef12/)
    avisar.mockClear(); lenta = adiada()
    botaoDe('Reverter').click(); await assentar(); await submeter()
    desmontarTudo()
    lenta.ok({}); await assentar()
    expect(avisar).not.toHaveBeenCalled()
  })
  it('detalhe que falha: erro no diálogo, com nova tentativa', async () => {
    const certo = detalhe
    detalhe = () => { throw new Error('Failed to fetch') }
    await abrir()
    botaoDe('Reverter').click(); await assentar()
    expect(dialogo().textContent).toContain('Sem conexão')
    detalhe = certo
    comTexto(dialogo(), 'button', 'Tentar novamente').click(); await assentar()
    expect(motivo()).toBeTruthy()
  })
})

describe('exportar', () => {
  const aoDialogo = (e) => abrirExportacao({ area: 'penalidades', dados: {}, can: () => true, avisar() {}, ...e })
  it('leva a aba, a ordem e a busca, sem período', async () => {
    await abrir()
    aba('encerradas').click()
    await assentar()
    barra.antes[1].value = 'vencimento'
    barra.antes[1].disparar('change')
    campo().value = 'Conta #abcdef12'
    campo().disparar('input')
    campo().disparar('keydown', { key: 'Enter', preventDefault() {} })
    await assentar()
    tela.exportar()
    expect(exportado).toEqual({ tipo: 'penalidades', total: 12, recorte: null, filtros: { aba: 'encerradas', ordem: 'vencimento', busca: '#abcdef12' } })
    aoDialogo(exportado)
    const t = dialogo().textContent
    expect(t).toContain('12 penalidades do filtro atual, em todas as páginas. Inclui motivos e reversões.')
    expect(t).toContain('Inclui apelido e número da conta. Os motivos saem como a equipe os escreveu. CSV em UTF-8')
    expect(t).not.toMatch(/2026|ocorrência|Conteúdo|Recusadas/)
  })
  it('uma só, e a que ainda não foi lida', async () => {
    lista = () => ({ itens: [pen(1)], total: 1, contagens, agora: AGORA })
    await abrir()
    tela.exportar()
    aoDialogo(exportado)
    expect(dialogo().textContent).toContain('1 penalidade do filtro atual')
    fecharTodos()
    campo().value = 'foto'
    campo().disparar('input')
    tela.exportar()
    expect(exportado).toMatchObject({ total: null, filtros: { busca: 'foto' } })
  })
})
