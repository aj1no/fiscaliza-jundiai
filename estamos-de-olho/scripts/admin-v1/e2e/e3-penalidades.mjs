// admin-v1:e3 — E3 (Penalidades): suspender, expirar, banir e reverter na tela de verdade, e o que o morador passa a poder
// fazer no app, contra a pilha descartável, com o relógio dela e os casos de casos-moderacao.mjs.
// 1. Dias inválidos pela API, inclusive 1,5: nada é gravado.
// 2. Suspender pela ficha. O morador não consegue responder à pergunta que já estava aberta, nem relatar ou
//    confirmar ao abrir o app de novo, e lê até quando.
// 3. O relógio passa do término: ele volta a poder na hora, e o cron encerra a suspensão.
// 4. Banir e reverter: as três ações, os textos, a ocorrência que deixa de contar e volta, e a conta que estava em observação
//    continua em observação, desde a mesma data.
// 5. Suspensão trocada por banimento, duas abas, resposta perdida; só com o teclado; clique duplo e Enter mantido em "Revisar".
// 6. A devolução aos moradores, pela API e pela ficha: motivo, revisar, confirmar, teclado, resposta perdida, duas abas; e a
//    ocorrência que já tinha voltado por outro caminho, também a que era publicada por relatos; duas contas
//    banidas na mesma ocorrência; e o que a tela diz quando não dá para saber se a devolução valeu.
// O cenário entra em cada parte e sai no fim. Só algumas partes: node e3-penalidades.mjs dias suspender
import { randomUUID } from 'node:crypto'
import { CENARIO, idDaConta, idDoCaso, lugarDoCaso, moradorNaFila, resumo } from '../casos-moderacao.mjs'
import { cliente, ehPrincipal, ErroCurto, rodar, sqlDescartavel, statusDescartavel } from '../comum.mjs'
import { entrar } from '../previa.mjs'
import { AGORA_FIXA, fixar } from '../relogio.mjs'
import { abrir, abrirDaFila, ateOFoco, blocoDaConta, contarNo, criarConferencia, enviarDe, esperarFicha, fecharFicha, focoAtual, nomeDoMembro, rodarPartes, rpc } from './apoio.mjs'

const contador = criarConferencia()
const { conferir, igual } = contador

// ----- o que as partes dividem -----
let hora = AGORA_FIXA
const irPara = async (t) => { hora = t; await fixar(t) }
const iso = (t) => new Date(t.replace(' ', 'T').replace(/-03$/, '-03:00'))
const penalidades = (conta) => JSON.parse(sqlDescartavel(`select coalesce(json_agg(json_build_object('tipo', tipo, 'dias', dias, 'fim', encerrada_motivo, 'motivo', motivo) order by id), '[]') from app.penalidades where usuario_id = '${conta}'`))
const quantas = () => contarNo('select count(*) from app.penalidades')
const perfil = (conta) => sqlDescartavel(`select banido || ' ' || em_observacao || ' ' || coalesce((observacao_desde at time zone 'UTC')::text, '-') from public.perfis where id = '${conta}'`)
const morador = () => sqlDescartavel("select id from auth.users where email = 'cidadao_teste@teste.local'")
const abertaDe = (conta) => JSON.parse(sqlDescartavel(`select json_build_object('id', id, 'versao', versao) from app.penalidades where usuario_id = '${conta}' and encerrada_em is null`) || 'null')

async function equipe(o, conta = 'gestao_teste') {
  const c = await o.contexto(conta)
  const nova = async () => { const p = await c.nova(); await p.clock.setFixedTime(iso(hora)); return p }
  await c.page.clock.setFixedTime(iso(hora))
  return { ...c, nova }
}
// A ficha da conta, aberta da fila, com as sanções já conferidas.
async function ficha(page, base, conta, busca) {
  await abrir(page, base, 'moderacao')
  await abrirDaFila(page, 'conta:' + conta, busca)
  await page.waitForFunction(() => !document.querySelector('.penalidade')?.textContent.includes('Conferindo'))
}
// A caixa do alerta, aprovada pelo proprietário em 25/12/2026. Na captura 13 ela fica rolada para fora: é aqui que o texto é conferido
// inteiro, linha a linha, com e sem observação e em grupo. A frase da observação só aparece para quem está em observação.
async function alerta(o) {
  const g = await equipe(o)
  const FRASE = 'As contribuições desta conta não contam para publicar ou resolver ocorrências.'
  const numero = (nome) => 'Conta #' + idDaConta(nome).slice(0, 8)
  const caixas = async (nome) => {
    await ficha(g.page, o.base, idDaConta(nome), nome)
    return g.page.locator('#review-box > .signal').evaluateAll((l) => l.map((c) => c.innerText.split('\n').map((t) => t.replace(/\s+/g, ' ').trim()).filter(Boolean)
      .join(' ').replace(/ JO-\d+(?=,|$)/g, ' JO')))
  }
  const observa = (nome) => perfil(idDaConta(nome)).split(' ')[1]
  igual('no banco: mao_dupla e a dupla em observação; carro_rapido, não', ['mao_dupla', 'dupla_a', 'dupla_b', 'carro_rapido'].map(observa), ['true', 'true', 'true', 'false'])
  igual('alerta de conta em observação: o texto inteiro, com a frase', await caixas('mao_dupla'), [
    `Ações em sequência Várias ações em poucos minutos. ${numero('mao_dupla')} · mao_dupla Em observação desde 21/12/2026 ${FRASE} 5 ações em 3 minutos · Alerta de 21/12/2026 · 16:02`,
  ])
  igual('alerta de conta que não está em observação: sem a frase', await caixas('carro_rapido'), [
    `Deslocamento atípico O intervalo entre dois locais é curto para a distância. É um sinal para conferir, não uma prova. ${numero('carro_rapido')} · carro_rapido Não está em observação 5,4 km em 1 min · Alerta de 21/12/2026 · 10:45 Ver trecho`,
  ])
  const doGrupo = (uma, outra) => `${numero(uma)} · ${uma} Em observação desde 20/12/2026 ${FRASE} Atuação em grupo 3 ocorrências em comum · Alerta de 20/12/2026 · 15:30 Com ${numero(outra)} · ${outra} Em JO, JO, JO`
  igual('alerta em grupo: uma caixa por conta, cada uma com a frase uma vez', (await caixas('dupla_b')).slice(0, 3), [
    'Atuação em grupo As mesmas contas agiram juntas em várias ocorrências.', doGrupo('dupla_b', 'dupla_a'), doGrupo('dupla_a', 'dupla_b'),
  ])
  await g.ctx.close()
}
// Preenche, revisa e confirma. Devolve o texto da confirmação.
async function punir(page, conta, { banir = false, dias = null, motivo }) {
  await blocoDaConta(page, conta).locator(banir ? '.refuse[data-escolha=banir]' : '.pause-user').click()
  if (dias && [1, 7, 30].includes(dias)) await page.locator(`.periods [data-days="${dias}"]`).click()
  else if (dias) { await page.locator('.periods [data-days="0"]').click(); await page.locator('#custom-days input').fill(String(dias)) }
  await page.locator('#decision textarea').fill(motivo)
  // Quem anota se o botão de confirmar chegou a esperar é a página, a cada mudança: ler daqui poderia chegar depois dos 0,7 s.
  await page.evaluate(() => {
    window.__esperou = false
    window.__vigia?.disconnect()
    window.__vigia = new MutationObserver(() => {
      const b = document.querySelector('#decision [type=submit]')
      if (b?.textContent.includes('Confirmar') && b.getAttribute('aria-disabled') === 'true') window.__esperou = true
    })
    window.__vigia.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-disabled'] })
  })
  await enviarDe(page, 'Revisar decisão').click()
  await enviarDe(page, 'Confirmar').waitFor()
  igual(`${motivo} ao revisar, o botão de confirmar espera à vista antes de ligar`, await page.evaluate(() => window.__esperou), true)
  const texto = await page.locator('.confirm-penalty').innerText()
  // Na caixa, só a pergunta de banir diz a conta; a linha sob o título diz a conta e o apelido nas duas.
  if (banir) conferir(`${motivo} a confirmação diz qual conta`, texto.includes('#' + conta.slice(0, 8)), texto)
  igual(`${motivo} a confirmação diz o número e o apelido sob o título`, await page.locator('#decision > p').first().innerText(), `Conta #${conta.slice(0, 8)} · ` + sqlDescartavel(`select apelido from public.perfis where id = '${conta}'`))
  await enviarDe(page, banir ? 'Confirmar banimento' : 'Confirmar suspensão').click()
  await page.locator('.last-review', { hasText: motivo }).first().waitFor()
  const nota = await page.locator('.last-review', { hasText: motivo }).first().innerText()
  conferir(`${motivo} o resultado diz qual conta`, nota.includes('#' + conta.slice(0, 8)), nota)
  return { texto, nota }
}
async function abrirPenalidades(page, base, aba = 'ativas') {
  await abrir(page, base, 'penalidades')
  await page.locator(`.case-tabs [data-aba=${aba}]`).click()
  await page.waitForFunction((a) => document.querySelector(`.case-tabs [data-aba=${a}]`)?.getAttribute('aria-pressed') === 'true' && !document.querySelector('.central[aria-busy=true]'), aba)
}
const linhaDa = (page, conta) => page.locator('.penalties tbody tr', { hasText: '#' + conta.slice(0, 8) })
async function reverterNaTela(page, base, conta, motivo) {
  await abrirPenalidades(page, base)
  await page.locator('#pen-search').fill('#' + conta.slice(0, 8))
  await page.waitForFunction((c) => { const l = [...document.querySelectorAll('.penalties tbody tr')]; return l.length === 1 && l[0].textContent.includes(c) }, conta.slice(0, 8))
  await linhaDa(page, conta).locator('.btn', { hasText: 'Reverter' }).click()
  await page.locator('#revoke-form textarea').fill(motivo)
  const texto = await page.locator('#revoke-form p').first().textContent()
  await enviarDe(page, 'Confirmar reversão', '#revoke-form').click()
  await page.locator('dialog[open]').waitFor({ state: 'detached' })
  await page.waitForFunction(() => document.querySelector('#toast').textContent.startsWith('Penalidade revertida'))
  return { texto, aviso: await page.locator('#toast').textContent() }
}

// O app cidadão: a conta de teste, com GPS no lugar pedido e a hora do banco. O GPS emulado entrega uma leitura só; a última
// é repetida, com a hora da página, como em scripts/v5/fluxo.mjs.
async function app(o, nome) {
  const [latitude, longitude] = lugarDoCaso(nome)
  const c = await o.contexto('cidadao_teste', { sessao: await entrar(o.contas.cidadao_teste, 'aal1') })
  await c.ctx.grantPermissions(['geolocation'], { origin: new URL(o.base).origin })
  await c.ctx.setGeolocation({ latitude, longitude, accuracy: 10 })
  await c.ctx.route('**/rest/v1/rpc/minhas_conquistas_novas*', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '[]' }))
  await c.page.clock.setFixedTime(iso(hora))
  await c.page.addInitScript(({ latitude, longitude }) => {
    const dar = (ok) => setTimeout(() => ok({ coords: { latitude, longitude, accuracy: 10 }, timestamp: Date.now() }), 50)
    navigator.geolocation.getCurrentPosition = (ok) => { dar(ok) }
    navigator.geolocation.watchPosition = (ok) => { dar(ok); return 1 }
  }, { latitude, longitude })
  return c
}
const abrirPergunta = async (page, base) => { await page.goto(base + '#mapa', { waitUntil: 'load' }); await page.locator('#pergunta-titulo').waitFor({ timeout: 40000 }) }
async function responder(page) {
  await page.locator('#ficha .actions button', { hasText: 'Sim' }).click()
  await page.waitForFunction(() => document.querySelector('#ficha .f-erro')?.textContent || /Obrigado!/.test(document.querySelector('#ficha')?.textContent ?? ''))
  return page.evaluate(() => document.querySelector('#ficha .f-erro')?.textContent || 'respondeu')
}
async function relatar(page, base) {
  await page.goto('about:blank')
  await page.goto(base + '#mapa/relatar', { waitUntil: 'load' })
  await page.locator('.relatar-categorias .relatar-categoria', { hasText: 'Árvore' }).click()
  // Quem está bloqueado já é recusado aqui, na busca por parecidos, antes de escrever qualquer coisa.
  const confirma = page.locator('.relatar-folha button:not([disabled])', { hasText: 'Confirmar este ponto' })
  const recusa = page.locator('.relatar-folha .folha-aviso.erro')
  await confirma.or(recusa).first().waitFor()
  if (await recusa.count()) return recusa.first().textContent()
  await confirma.click()
  await page.locator('#relatar-descricao').fill('Relato da prova.')
  await page.locator('button', { hasText: 'Enviar sem foto' }).click()
  await page.waitForFunction(() => document.querySelector('.relatar-ok, .detalhe-msg.erro:not(:empty)'))
  return page.evaluate(() => (document.querySelector('.relatar-ok') ? 'relatou' : document.querySelector('.detalhe-msg.erro').textContent))
}
async function confirmar(page, base, id) {
  await page.goto('about:blank')
  await page.goto(base + '#/p/' + id, { waitUntil: 'load' })
  await page.locator('.detalhe-acoes button:not([disabled])', { hasText: 'Foi consertado' }).click()
  await page.waitForFunction(() => document.querySelector('.detalhe-msg')?.textContent)
  return page.locator('.detalhe-msg').first().textContent()
}
// As mesmas ações pela API, sem a tela: código e, na suspensão, até quando.
async function pelaApi(sessao, id, nome) {
  const s = statusDescartavel()
  const c = cliente(s.url, s.anon)
  await c.auth.setSession({ access_token: sessao.access_token, refresh_token: sessao.refresh_token })
  const [lat, lng] = lugarDoCaso(nome)
  const eu = { p_user_lat: lat, p_user_lng: lng }
  const r = {}
  for (const [acao, rpcName, args] of [
    ['relatar', 'relatar', { p_categoria: 'mato_alto', p_lat: lat, p_lng: lng, ...eu, p_precisao_m: 10 }],
    ['confirmar', 'confirmar_resolucao', { p_problema_id: id, ...eu, p_precisao_m: 10 }],
    ['contestar', 'contestar_resolucao', { p_problema_id: id, ...eu }],
    ['responder', 'responder_pergunta', { p_sorteio_id: randomUUID(), p_resposta: 'sim', ...eu }],
    ['eu também vi', 'eu_tambem_vi', { p_problema_id: id }],
  ]) { const { error } = await c.rpc(rpcName, args); r[acao] = error ? [error.message, error.details ?? null] : 'passou' }
  const ver = await c.rpc('detalhe_problema', { p_id: id })
  return { ...r, 'ver o mapa': ver.error ? ver.error.message : 'passou' }
}
const todas = (x) => Object.fromEntries([...['relatar', 'confirmar', 'contestar', 'responder', 'eu também vi'].map((a) => [a, x]), ['ver o mapa', 'passou']])
const SUSPENSA = (quando) => `Esta conta está suspensa até ${quando}. Até lá, você pode ver o mapa, mas não pode relatar, confirmar nem responder perguntas.`
const BANIDA = 'Esta conta foi banida e não pode mais relatar, confirmar nem responder perguntas.'

// ----- 1 -----
async function dias(o) {
  const { ctx, page } = await equipe(o)
  await abrir(page, o.base, 'penalidades')
  const n = quantas()
  const conta = idDaConta('carro_rapido')
  const pedir = (tipo, d) => rpc(page, 'admin_penalidade_aplicar', { p_usuario: conta, p_tipo: tipo, p_dias: d, p_motivo: 'Prova: dias inválidos.', p_operacao: randomUUID() })
  for (const d of [0, -1, 366, 100000, null]) igual(`suspensão de ${d} dias`, (await pedir('suspensao', d)).erro, 'dias_invalidos')
  for (const d of [1.5, '1,5', '1.5', 'sete', 3e9]) { const r = await pedir('suspensao', d); conferir(`suspensão de ${JSON.stringify(d)} dias: recusada pelo tipo`, ['22P02', '22003'].includes(r.codigo), JSON.stringify(r)) }
  igual('banimento com dias', (await pedir('banimento', 7)).erro, 'dias_invalidos')
  igual('tipo que não existe', (await pedir('advertencia', 7)).erro, 'parametros_invalidos')
  igual('sem motivo', (await rpc(page, 'admin_penalidade_aplicar', { p_usuario: conta, p_tipo: 'suspensao', p_dias: 7, p_motivo: '  ', p_operacao: randomUUID() })).erro, 'motivo_obrigatorio')
  // Pessoa da equipe não é punida.
  igual('alguém da equipe', (await rpc(page, 'admin_penalidade_aplicar', { p_usuario: sqlDescartavel("select id from auth.users where email = 'moderacao_teste@teste.local'"), p_tipo: 'suspensao', p_dias: 7, p_motivo: 'Prova.', p_operacao: randomUUID() })).erro, 'alvo_da_equipe')
  // Na tela: o botão não liga, e a tela diz por quê.
  await ficha(page, o.base, conta, 'carro_rapido')
  await page.locator('.sanctions .pause-user').first().click()
  await page.locator('#decision textarea').fill('Prova: dias inválidos.')
  await page.locator('.periods [data-days="0"]').click()
  for (const d of ['', '0', '366', '1.5', '-3']) {
    await page.locator('#custom-days input').fill(d)
    igual(`na tela, "${d}" dias: não segue`, [await page.locator('#until').textContent(), await page.locator('#decision [type=submit]').isDisabled()], ['Escolha de 1 a 365 dias inteiros.', true])
  }
  await page.locator('#custom-days input').fill('365')
  igual('na tela, 365 dias: segue', await page.locator('#decision [type=submit]').isDisabled(), false)
  igual('nada foi gravado', quantas(), n)
  await ctx.close()
}

// ----- 2 e 3 -----
async function suspender(o) {
  const eu = morador()
  moradorNaFila()
  const dispensado = idDoCaso('dispensado')
  const antes = await app(o, 'devolver')
  await abrirPergunta(antes.page, o.base)
  const local = await app(o, 'dispensado')
  const sessao = await entrar(o.contas.cidadao_teste, 'aal1')
  const daqui = idDoCaso('devolver')
  igual('antes de suspender, o servidor dá a pergunta do lugar', await pergunta(sessao, 'devolver'), { erro: null, problema: daqui })

  const g = await equipe(o)
  await ficha(g.page, o.base, eu, 'cidadao_teste')
  const { texto, nota } = await punir(g.page, eu, { dias: 3, motivo: 'Prova: suspender o morador.' })
  conferir('a confirmação diz os dias e o término previsto', texto.includes('Suspender por 3 dias, com término previsto em 25/12/2026') && texto.includes('Os relatos existentes permanecem inalterados.'), texto)
  conferir('o resultado traz o término do servidor', nota.includes('Suspensa por 3 dias') && /25\/12\/2026/.test(nota), nota)
  igual('uma penalidade, com os dias e o motivo', penalidades(eu), [{ tipo: 'suspensao', dias: 3, fim: null, motivo: 'Prova: suspender o morador.' }])
  igual('a conta não muda de estado', perfil(eu), 'false false -')
  igual('os relatos dela continuam', contarNo(`select count(*) from public.relatos where usuario_id = '${eu}' and not oculto`), 2)

  const ate = SUSPENSA('25/12/2026 às 15h30')
  igual('morador suspenso, com a pergunta já aberta: responder', await responder(antes.page), ate)
  igual('morador suspenso: relatar', await relatar(local.page, o.base), ate)
  igual('morador suspenso: confirmar o conserto', await confirmar(local.page, o.base, dispensado), ate)
  igual('morador suspenso, pela API', await pelaApi(sessao, dispensado, 'dispensado'), todas(['conta_suspensa', '2026-12-25T15:30']))
  igual('nada do morador entrou', contarNo(`select (select count(*) from public.relatos where usuario_id = '${eu}') + (select count(*) from public.confirmacoes_resolucao where usuario_id = '${eu}') + (select count(*) from public.vistos where usuario_id = '${eu}') + (select count(*) from public.sorteios where usuario_id = '${eu}' and resposta is not null)`), 2)
  igual('suspenso, no mesmo lugar e na mesma sessão: nenhuma pergunta, e nenhum erro', await pergunta(sessao, 'devolver'), { erro: null, problema: null })
  await antes.ctx.close()
  await local.ctx.close()
  await g.ctx.close()

  // O relógio: um minuto antes, ainda não; passado o término, na hora (o cron pode já ter encerrado a suspensão ou não; a regra sem ele é do pgTAP).
  await irPara('2026-12-25 15:29:00-03')
  igual('um minuto antes do término: ainda suspensa', (await pelaApi(sessao, dispensado, 'dispensado')).relatar, ['conta_suspensa', '2026-12-25T15:30'])
  await irPara('2026-12-25 15:31:00-03')
  const volta = await app(o, 'dispensado')
  igual('passou o término: confirma o conserto', await confirmar(volta.page, o.base, dispensado).then((t) => /Confirmação registrada\./.test(t) || t), true)
  igual('passou o término: relata', await relatar(volta.page, o.base), 'relatou')
  await volta.ctx.close()
  for (const fim = Date.now() + 90000; penalidades(eu)[0].fim === null && Date.now() < fim;) await new Promise((r) => setTimeout(r, 2000))
  igual('o cron encerrou a suspensão, sem ninguém pedir', penalidades(eu)[0].fim, 'expirou')
  const t = await equipe(o)
  await abrirPenalidades(t.page, o.base, 'encerradas')
  await t.page.locator('#pen-search').fill('#' + eu.slice(0, 8))
  await linhaDa(t.page, eu).waitFor()
  await t.page.waitForFunction(() => document.querySelectorAll('.penalties tbody tr').length === 1)
  conferir('em Encerradas: Expirada, só com Histórico', /Expirada/.test(await linhaDa(t.page, eu).innerText()) && await linhaDa(t.page, eu).locator('.btn', { hasText: 'Reverter' }).count() === 0, await linhaDa(t.page, eu).innerText())
  await linhaDa(t.page, eu).locator('.btn', { hasText: 'Histórico' }).click()
  await t.page.locator('dialog .pen-log').first().waitFor()
  const log = await t.page.locator('dialog').innerText()
  conferir('o histórico diz quem aplicou, o motivo e que terminou', [nomeDoMembro('gestao_teste'), 'Prova: suspender o morador.', 'Suspensão encerrada em'].every((x) => log.includes(x)), log)
  await t.ctx.close()
}
// A pergunta que o servidor dá a esta conta neste lugar: de qual ocorrência, ou nenhuma; o erro, se houver, à parte.
async function pergunta(sessao, nome) {
  const s = statusDescartavel()
  const c = cliente(s.url, s.anon)
  const posta = await c.auth.setSession({ access_token: sessao.access_token, refresh_token: sessao.refresh_token })
  const [lat, lng] = lugarDoCaso(nome)
  const { data, error } = await c.rpc('sortear_pergunta', { p_user_lat: lat, p_user_lng: lng })
  return { erro: posta.error?.message ?? error?.message ?? null, problema: data?.problema_id ?? null }
}

// ----- 4 -----
async function banir(o) {
  const eu = morador()
  moradorNaFila()
  const dispensado = idDoCaso('dispensado')
  const g = await equipe(o)
  const antes = await app(o, 'devolver')
  await abrirPergunta(antes.page, o.base)
  await ficha(g.page, o.base, eu, 'cidadao_teste')
  const { texto, nota } = await punir(g.page, eu, { banir: true, motivo: 'Prova: banir o morador.' })
  conferir('a confirmação diz que é definitivo e o que acontece com os relatos', texto.includes('definitivamente?') && texto.includes('Os relatos da conta continuam no mapa, mas deixam de contar'), texto)
  conferir('o resultado diz que a conta foi banida', nota.includes('Banida definitivamente'), nota)
  igual('banida, com a penalidade em aberto', [perfil(eu).split(' ')[0], penalidades(eu).at(-1)], ['true', { tipo: 'banimento', dias: null, fim: null, motivo: 'Prova: banir o morador.' }])
  igual('a conta banida sai da fila', contarNo(`select count(*) from app.fila_itens() where usuario_id = '${eu}'`), 0)
  igual('morador banido, com a pergunta já aberta: responder', await responder(antes.page), BANIDA)
  await antes.ctx.close()
  const local = await app(o, 'dispensado')
  igual('morador banido: relatar', await relatar(local.page, o.base), BANIDA)
  igual('morador banido: eu também vi, pela tela', await euTambemVi(local.page, o.base, dispensado), BANIDA)
  const sessao = await entrar(o.contas.cidadao_teste, 'aal1')
  igual('morador banido, pela API', await pelaApi(sessao, dispensado, 'dispensado'), todas(['conta_banida', null]))

  const r = await reverterNaTela(g.page, o.base, eu, 'Prova: reverter o morador.')
  conferir('reverter: a tela diz o que volta e o que não volta', r.texto.startsWith('A conta volta a poder relatar, confirmar e responder perguntas na hora. As ocorrências que o banimento mudou são reavaliadas, mas nem tudo volta ao que era.'), r.texto)
  igual('revertida', [perfil(eu).split(' ')[0], penalidades(eu).at(-1).fim], ['false', 'revertida'])
  igual('o morador volta a relatar na hora', await relatar(local.page, o.base), 'relatou')
  await local.ctx.close()

  // Em observação antes do banimento: a reversão devolve a observação, desde a mesma data.
  const observada = idDaConta('dupla_a')
  const era = perfil(observada)
  conferir('dupla_a está em observação desde o dia 20', era === 'false true 2026-12-20 18:30:00', era)
  await ficha(g.page, o.base, observada, 'dupla_a')
  await punir(g.page, observada, { banir: true, motivo: 'Prova: banir quem está em observação.' })
  conferir('dupla_a banida', perfil(observada).startsWith('true'), perfil(observada))
  const v = await reverterNaTela(g.page, o.base, observada, 'Prova: devolver a observação.')
  conferir('reverter: a tela diz que a conta está em observação', v.aviso.includes('A conta está em observação'), v.aviso)
  igual('a observação volta com a data de antes', perfil(observada), era)

  // Quem ajudou a publicar: sem a resposta dela a ocorrência sai do mapa; revertido, volta.
  const id = idDoCaso('dispensado')
  const ajudou = sqlDescartavel(`select usuario_id from public.sorteios where problema_id = '${id}' and tipo = 'publicar' and resposta = 'sim' order by respondida_em limit 1`)
  const noMapa = async () => { const s = statusDescartavel(); const { data, error } = await cliente(s.url, s.anon).rpc('detalhe_problema', { p_id: id }); return error ? error.message : data.status }
  // Quantas mudaram de situação, contado nas tabelas, ocorrência por ocorrência.
  const situacoes = () => new Map(sqlDescartavel('select id, status from public.problemas').split(/\r?\n/).map((l) => l.split('|')))
  const mudaram = (x, y) => [...x].filter(([k, v]) => y.get(k) !== v).length
  igual('no app, antes', await noMapa(), 'aberto')
  const deAntes = situacoes()
  const b = await rpc(g.page, 'admin_penalidade_aplicar', { p_usuario: ajudou, p_tipo: 'banimento', p_dias: null, p_motivo: 'Prova: quem ajudou a publicar.', p_operacao: randomUUID() })
  const comBanimento = situacoes()
  conferir('banir muda ocorrências de situação', mudaram(deAntes, comBanimento) > 0)
  igual('banir: a resposta conta as que mudaram, e a ocorrência sai do app', [b.data?.problemas_mudaram, await noMapa()], [mudaram(deAntes, comBanimento), 'nao_encontrado'])
  const aberta = abertaDe(ajudou)
  const f = await rpc(g.page, 'admin_penalidade_reverter', { p_penalidade: aberta.id, p_motivo: 'Prova: volta.', p_versao: aberta.versao, p_operacao: randomUUID() })
  igual('reverter: as mesmas voltam, nenhuma fica diferente, e a ocorrência volta ao app', [f.data?.problemas_mudaram, mudaram(deAntes, situacoes()), await noMapa()], [mudaram(deAntes, comBanimento), 0, 'aberto'])
  await g.ctx.close()
}
async function euTambemVi(page, base, id) {
  await page.goto('about:blank')
  await page.goto(base + '#/p/' + id, { waitUntil: 'load' })
  await page.locator('.detalhe-acoes button:not([disabled])', { hasText: 'Eu também vi' }).click()
  await page.waitForFunction(() => document.querySelector('.detalhe-msg')?.textContent)
  return page.locator('.detalhe-msg').first().textContent()
}

// ----- 5 -----
const temFoco = (page, s) => page.evaluate((x) => Boolean(document.activeElement?.matches(x)), s)
async function gestos(o) {
  const conta = idDaConta('mao_dupla')
  const { ctx, page, nova } = await equipe(o)
  await ficha(page, o.base, conta, 'mao_dupla')
  const sancoes = []
  page.on('request', (r) => { if (r.url().endsWith('/rpc/admin_penalidade_aplicar') && r.method() === 'POST') sancoes.push(r.postDataJSON()) })

  // Clique duplo em "Revisar": o segundo clique não confirma.
  await page.locator('.sanctions .pause-user').click()
  await page.locator('#decision textarea').fill('Prova: clique duplo.')
  await page.locator('#decision [type=submit]').dblclick()
  await page.waitForTimeout(300)
  igual('clique duplo em Revisar: parou na confirmação, sem gravar', [await page.locator('#decision [type=submit]').textContent(), penalidades(conta).length], ['Confirmar suspensão', 0])
  await page.locator('#decision .cancel-penalty').click()
  igual('Editar volta com o que foi escrito e o foco no motivo', [await page.locator('#decision textarea').inputValue(), await temFoco(page, 'textarea')], ['Prova: clique duplo.', true])
  await page.locator('#decision .close').click()
  igual('fechar o formulário devolve o foco ao botão', await temFoco(page, '.pause-user'), true)

  // Só com o teclado. Enter mantido em "Revisar" não chega a confirmar; solto e apertado de novo, sim.
  await page.keyboard.press('Enter')
  igual('o foco começa na duração', await temFoco(page, '.periods [data-days="7"]'), true)
  await ateOFoco(page, '#decision textarea')
  await page.keyboard.type('Prova: suspender com o teclado.')
  await ateOFoco(page, '#decision [type=submit]')
  for (let i = 0; i < 30; i++) { await page.keyboard.down('Enter'); await page.waitForTimeout(40) }
  await page.keyboard.up('Enter')
  // O formulário pode terminar na confirmação ou de volta à edição (o foco vai para "Editar"); o que não pode é punir.
  igual('Enter mantido em Revisar: nenhum pedido ao servidor e nada gravado', [sancoes.length, penalidades(conta).length], [0, 0])
  if (await page.locator('.confirm-penalty').isHidden()) { await ateOFoco(page, '#decision [type=submit]'); await enviarDe(page, 'Revisar').waitFor(); await page.keyboard.press('Enter') }
  await enviarDe(page, 'Confirmar suspensão').waitFor()
  await ateOFoco(page, '#decision [type=submit]')
  await page.keyboard.press('Enter')
  await page.locator('.last-review', { hasText: 'Prova: suspender com o teclado.' }).first().waitFor()
  igual('teclado: suspensa uma vez, por 7 dias', penalidades(conta), [{ tipo: 'suspensao', dias: 7, fim: null, motivo: 'Prova: suspender com o teclado.' }])
  await page.waitForFunction(() => document.activeElement?.matches('.last-review, #case-title'))
  conferir('teclado: o foco fica no resultado', true)
  await fecharFicha(page)

  // Suspensa: só cabe banir, e a tela avisa que a suspensão não volta. A resposta se perde depois de gravar.
  await ficha(page, o.base, conta, 'mao_dupla')
  igual('já suspensa: só oferece banir', [await page.locator('.sanctions .pause-user').count(), await page.locator('.sanctions .refuse').count()], [0, 1])
  const pedidos = []
  page.on('request', (r) => { if (r.url().endsWith('/rpc/admin_penalidade_aplicar') && r.method() === 'POST') pedidos.push(r.postDataJSON()) })
  let perder = true
  await page.route('**/rpc/admin_penalidade_aplicar', async (r) => { if (!perder) return r.continue(); perder = false; await r.fetch(); await r.abort() })
  await page.locator('.sanctions .refuse').click()
  conferir('banir quem está suspenso: diz que a suspensão termina e não volta', (await page.locator('.ban-info').innerText()).includes('A suspensão atual termina e não volta se o banimento for revertido.'))
  await page.locator('#decision textarea').fill('Prova: trocar a suspensão.')
  await enviarDe(page, 'Revisar decisão').click()
  await enviarDe(page, 'Confirmar banimento').click()
  const falha = page.locator('.exp-erro:not(:empty)').first()
  await falha.waitFor()
  conferir('resposta perdida: a tela diz que não sabe', (await falha.textContent()).startsWith('Não foi possível confirmar se a decisão foi registrada.'), await falha.textContent())
  igual('resposta perdida: o banco já tem o banimento, uma vez', penalidades(conta).map((p) => [p.tipo, p.fim]), [['suspensao', 'substituida'], ['banimento', null]])
  // A tela confere sozinha: a conta já está banida, e a sanção deixa de caber.
  await page.locator('.penalidade', { hasText: 'Conta banida.' }).waitFor()
  igual('a tela descobre o banimento e não oferece outro', [await page.locator('.sanctions').count(), pedidos.length], [0, 1])
  await page.unroute('**/rpc/admin_penalidade_aplicar')
  const repetida = await rpc(page, 'admin_penalidade_aplicar', pedidos[0])
  igual('repetir a mesma operação devolve a primeira resposta, sem outra penalidade', [repetida.data?.tipo, penalidades(conta).length], ['banimento', 2])
  await fecharFicha(page)

  // Duas abas revertem a mesma penalidade.
  const outra = await nova()
  for (const p of [page, outra]) {
    await abrirPenalidades(p, o.base)
    await p.locator('#pen-search').fill('#' + conta.slice(0, 8))
    await p.waitForFunction((c) => { const l = [...document.querySelectorAll('.penalties tbody tr')]; return l.length === 1 && l[0].textContent.includes(c) }, conta.slice(0, 8))
    await linhaDa(p, conta).locator('.btn', { hasText: 'Reverter' }).click()
    await p.locator('#revoke-form textarea').fill('Prova: duas abas.')
  }
  const aviso = await page.locator('#revoke-form p').first().textContent()
  conferir('reverter um banimento que trocou uma suspensão: diz que ela não retorna', aviso.includes('A suspensão que ele substituiu não retorna.'), aviso)
  await enviarDe(page, 'Confirmar reversão', '#revoke-form').click()
  await page.locator('dialog[open]').waitFor({ state: 'detached' })
  await enviarDe(outra, 'Confirmar reversão', '#revoke-form').click()
  await outra.locator('#revoke-form .exp-erro:not(:empty)').waitFor()
  igual('a segunda aba: diz que já terminou, guarda o motivo e não envia de novo', [await outra.locator('#revoke-form .exp-erro').textContent(), await outra.locator('#revoke-form textarea').inputValue(), await outra.locator('#revoke-form [type=submit]').isDisabled()],
    ['A reversão não foi registrada. Esta penalidade já terminou ou foi alterada. Confira a lista atualizada.', 'Prova: duas abas.', true])
  igual('uma reversão só', [penalidades(conta).map((p) => p.fim), contarNo(`select count(*) from app.admin_auditoria where acao = 'reversao' and objeto_id = '${conta}'`)], [['substituida', 'revertida'], 1])

  // Reverter só com o teclado, e o foco de volta à lista.
  const alvo = idDaConta('carro_rapido')
  const { data } = await rpc(page, 'admin_penalidade_aplicar', { p_usuario: alvo, p_tipo: 'suspensao', p_dias: 1, p_motivo: 'Prova: para reverter com o teclado.', p_operacao: randomUUID() })
  await abrirPenalidades(page, o.base)
  await page.locator(`[data-foco="acao-${data.penalidade_id}"]`).waitFor()
  await ateOFoco(page, `[data-foco="acao-${data.penalidade_id}"]`)
  await page.keyboard.press('Enter')
  await page.locator('#revoke-form textarea').waitFor()
  await page.keyboard.press('Escape')
  await page.locator('dialog').waitFor({ state: 'detached' })
  igual('Escape devolve o foco ao botão da linha', await focoAtual(page), 'acao-' + data.penalidade_id)
  await page.keyboard.press('Enter')
  await page.locator('#revoke-form textarea').waitFor()
  await page.keyboard.type('Prova: reverter com o teclado.')
  await enviarDe(page, 'Confirmar reversão', '#revoke-form').waitFor()
  await ateOFoco(page, '#revoke-form [type=submit]')
  await page.keyboard.press('Enter')
  await page.locator('dialog').waitFor({ state: 'detached' })
  igual('teclado: revertida', penalidades(alvo).map((p) => p.fim), ['revertida'])
  await page.waitForFunction(() => document.activeElement?.closest('.central'))
  conferir('teclado: o foco fica na lista', true)
  await ctx.close()
}

// ----- 6 -----
// A ficha pelo endereço, com o caso da devolução na tela.
async function abrirDevolucao(page, base, jo) {
  await abrir(page, base, 'lista?protocolo=' + Number(jo.slice(3)))
  await esperarFicha(page, jo)
  await page.locator('#devolucao .signal').first().waitFor()
}
const DEVOLVER = '#devolucao form'
const PONTOS_DAS_RESPOSTAS = 'Se a ocorrência voltou pelas respostas dos moradores e agora passar a valer pelos relatos, os pontos dessas respostas saem.'
// Nem no texto nem nos atributos: a conta excluída, o número dela ou o código do caso.
async function semDono(page, onde, caso) {
  const html = await page.locator('#devolucao').evaluate((e) => e.outerHTML)
  const conta = idDaConta('sem_rastro')
  conferir(`${onde} não diz de quem era a conta, nem nos atributos`, ![conta, conta.slice(0, 8), 'sem_rastro', caso].some((x) => html.includes(x)) && !/#[0-9a-f]/i.test(html), html.slice(0, 600))
}
// Os pontos da ocorrência, por pessoa: { apelido: 'tipo pontos, …' }.
const pontosDe = (id) => JSON.parse(sqlDescartavel(`select coalesce(json_object_agg(quem, o_que order by quem), '{}') from (select coalesce(pf.apelido, 'excluída') as quem, string_agg(l.tipo || ' ' || l.pontos, ', ' order by l.tipo) as o_que from public.pontos_lancamentos l join public.perfis pf on pf.id = l.usuario_id where l.problema_id = '${id}' group by 1) x`))
async function devolucao(o) {
  const id = idDoCaso('devolver')
  const g = await equipe(o)
  await abrir(g.page, o.base, 'penalidades')
  const situacao = () => sqlDescartavel(`select status from public.problemas where id = '${id}'`)
  const pontos = () => contarNo(`select coalesce(sum(pontos), 0) from public.pontos_lancamentos where problema_id = '${id}'`)
  const daExcluida = () => contarNo(`select count(*) from public.pontos_lancamentos where usuario_id = '${idDaConta('sem_rastro')}'`)
  const ver = (page = g.page) => rpc(page, 'admin_devolucao_ocorrencia', { p_problema: id })
  const { data } = await ver()
  const { publicacao, conserto, pessoas, pontos: aDevolver, outras, outro_banimento } = data.casos[0]
  igual('o caso, com quem ganha e quanto', [data.pode_devolver, data.casos.length, publicacao, conserto, pessoas, aDevolver, outras, outro_banimento], [true, 1, true, false, 2, 20, false, false])
  igual('o caso só tem estes campos', Object.keys(data.casos[0]).sort(), ['caso', 'conserto', 'estado', 'outras', 'outro_banimento', 'pessoas', 'pontos', 'publicacao'])
  conferir('a resposta não traz a conta nem a penalidade', !JSON.stringify(data).includes(idDaConta('sem_rastro')) && !/penalidade|usuario|conta/.test(JSON.stringify(data)), JSON.stringify(data))
  const { caso, estado } = data.casos[0]
  const pedir = (args = {}, page = g.page) => rpc(page, 'admin_devolver_banimento', { p_problema: id, p_caso: caso, p_motivo: 'Prova: devolver aos moradores.', p_estado: estado, p_operacao: randomUUID(), ...args })
  igual('antes: em validação, sem pontos', [situacao(), pontos()], ['pendente', 0])
  igual('estado de outra hora', (await pedir({ p_estado: 'velho' })).erro, 'estado_mudou')
  igual('caso que não é desta ocorrência', (await pedir({ p_caso: randomUUID() })).erro, 'nao_encontrado')
  igual('sem motivo', (await pedir({ p_motivo: ' ' })).erro, 'motivo_obrigatorio')
  const m = await equipe(o, 'moderacao_teste')
  await abrir(m.page, o.base, 'penalidades')
  igual('quem só vê Penalidades lê, mas não devolve', [(await ver(m.page)).data?.pode_devolver, (await pedir({}, m.page)).erro], [false, 'sem_permissao'])
  igual('nada mudou até aqui', [situacao(), pontos()], ['pendente', 0])
  await m.ctx.close()

  // Pela ficha, só com o teclado. Uma segunda aba, com o mesmo caso à vista, fica esperando.
  const { page } = g
  const jo = 'JO-' + sqlDescartavel(`select protocolo from public.problemas where id = '${id}'`)
  const outra = await g.nova()
  const escrita = await g.nova() // o motivo escrito e nunca enviado
  for (const p of [page, outra, escrita]) await abrirDevolucao(p, o.base, jo)
  await escrita.locator('#devolucao .btn', { hasText: 'Devolver aos moradores' }).click()
  await escrita.locator('#devolucao form textarea').fill('Prova: escrito e não enviado.')
  const texto = await page.locator('#devolucao .signal').innerText()
  igual('a caixa diz o que houve e quanto', texto.split(/\n+/), ['Banimento de uma conta já excluída', 'Uma conta que participou desta ocorrência foi banida e, depois, excluída. A ocorrência deixou de estar publicada e voltou a aguardar validação.', '2 pessoas perderam 20 pontos aqui.'])
  await semDono(page, 'a caixa', caso)
  const pedidos = []
  page.on('request', (r) => { if (r.url().endsWith('/rpc/admin_devolver_banimento') && r.method() === 'POST') pedidos.push(r.postDataJSON()) })
  await ateOFoco(page, '#devolucao > div > .decide .btn')
  await page.keyboard.press('Enter')
  igual('o foco vai para o motivo, e sem ele não segue', [await temFoco(page, '#devolucao textarea'), await page.locator('#devolucao form [type=submit]').isDisabled()], [true, true])
  await page.keyboard.type('   ')
  igual('só espaços também não', await page.locator('#devolucao form [type=submit]').isDisabled(), true)
  await semDono(page, 'o formulário', caso)
  conferir('ainda fora do mapa: o formulário não fala dos pontos das respostas', !(await page.locator(DEVOLVER).innerText()).includes(PONTOS_DAS_RESPOSTAS))
  await page.keyboard.type('Prova: devolver pela ficha.')
  await ateOFoco(page, '#devolucao form [type=submit]')
  for (let i = 0; i < 30; i++) { await page.keyboard.down('Enter'); await page.waitForTimeout(40) }
  await page.keyboard.up('Enter')
  igual('Enter mantido em Revisar: nenhum pedido, nada gravado', [pedidos.length, situacao(), pontos()], [0, 'pendente', 0])
  if (await page.locator('#devolucao form .confirm-penalty').isHidden()) { await ateOFoco(page, '#devolucao form [type=submit]'); await enviarDe(page, 'Revisar', DEVOLVER).waitFor(); await page.keyboard.press('Enter') }
  await enviarDe(page, 'Confirmar devolução', DEVOLVER).waitFor()
  igual('a confirmação traz o motivo e diz que não se desfaz', (await page.locator('#devolucao form .confirm-penalty').innerText()).split(/\n+/), ['Devolver aos moradores?', 'Prova: devolver pela ficha.', 'Vale uma vez só e não pode ser desfeito.'])

  // A resposta se perde depois de gravar; repetir leva a mesma operação.
  let perder = true
  await page.route('**/rpc/admin_devolver_banimento', async (r) => { if (!perder) return r.continue(); perder = false; await r.fetch(); await r.abort() })
  await ateOFoco(page, '#devolucao form [type=submit]')
  await page.keyboard.press('Enter')
  const falha = page.locator('#devolucao form .exp-erro:not(:empty)')
  await falha.waitFor()
  conferir('resposta perdida: a tela diz que não sabe', (await falha.textContent()).startsWith('Não foi possível confirmar se a devolução foi registrada.'), await falha.textContent())
  igual('resposta perdida: o banco já devolveu, uma vez', [situacao(), pontos(), daExcluida()], ['aberto', 20, 0])
  await ateOFoco(page, '#devolucao form [type=submit]')
  await page.keyboard.press('Enter')
  const nota = page.locator('#devolucao .last-review')
  await nota.waitFor()
  igual('o resultado', (await nota.innerText()).split(/\n+/), ['Devolução registrada', 'Esta ocorrência passou de Em validação para Em aberto. No total, 1 ocorrência mudou de situação e 2 pessoas receberam 20 pontos.', 'Prova: devolver pela ficha.'])
  await page.waitForFunction(() => document.activeElement?.matches('#devolucao .last-review'))
  igual('o foco fica no resultado, a ficha mostra a situação nova e a caixa do caso some', [await page.locator('#sheet .pill').first().textContent().then((t) => t.trim()), await page.locator('#devolucao .signal').count()], ['Em aberto', 0])
  igual('dois pedidos, a mesma operação', [pedidos.length, new Set(pedidos.map((p) => p.p_operacao)).size], [2, 1])
  igual('no banco: nada a mais', [situacao(), pontos(), daExcluida(), contarNo(`select count(*) from app.admin_auditoria where acao = 'reversao' and objeto_id = '${id}'`)], ['aberto', 20, 0, 1])
  const de = JSON.parse(sqlDescartavel(`select coalesce(json_object_agg(usuario_id, n), '{}') from (select usuario_id, sum(pontos) as n from public.pontos_lancamentos where problema_id = '${id}' group by 1) x`))
  igual('duas pessoas receberam', Object.keys(de).length, 2)
  await semDono(page, 'o resultado', caso)

  // A segunda aba, com o mouse: o caso já não existe.
  await outra.locator('#devolucao .btn', { hasText: 'Devolver aos moradores' }).click()
  await outra.locator('#devolucao form textarea').fill('Prova: a segunda aba.')
  await enviarDe(outra, 'Revisar devolução', DEVOLVER).click()
  await enviarDe(outra, 'Confirmar devolução', DEVOLVER).click()
  const tarde = outra.locator('#devolucao .last-review')
  await tarde.waitFor()
  const dito = await tarde.innerText()
  conferir('segunda aba: diz que não há mais o que devolver, e guarda o motivo à vista', ['Não há mais o que devolver aqui', 'A devolução não foi registrada.', 'Motivo que você escreveu: Prova: a segunda aba.'].every((x) => dito.includes(x)), dito)
  igual('segunda aba: nada mudou', [situacao(), pontos(), await outra.locator('#devolucao .signal, #devolucao form').count()], ['aberto', 20, 0])

  // A terceira, relida pela troca de aba: o que estava escrito não some calado.
  for (const aba of ['Histórico', 'Resumo']) await escrita.locator('.case-tabs button', { hasText: aba }).click()
  await escrita.locator('#devolucao .last-review').waitFor()
  igual('motivo não enviado, e outra pessoa devolveu: ele continua à vista', (await escrita.locator('#devolucao').innerText()).split(/\n+/), ['Não há mais o que devolver aqui', 'Motivo que você escreveu: Prova: escrito e não enviado.'])

  const p_operacao = pedidos[0].p_operacao
  const r = await pedir({ p_operacao, p_motivo: pedidos[0].p_motivo })
  igual('a API, com a mesma operação: a mesma resposta, sem somar de novo', [r.data?.situacao_antes, r.data?.situacao, r.data?.ocorrencias_mudaram, r.data?.pessoas, r.data?.pontos, pontos()], ['validacao', 'aberto', 1, 2, 20, 20])
  conferir('outra devolução do mesmo caso é recusada', ['nao_encontrado', 'estado_mudou', 'penalidade_mudou'].includes((await pedir()).erro))
  igual('não há mais caso nesta ocorrência', (await ver()).data.casos, [])
  igual('a conta excluída continua excluída, sem nome e sem login; só o banimento foi desfeito', sqlDescartavel(`select excluido, apelido is null, banido, exists (select 1 from auth.users u where u.id = pf.id) from public.perfis pf where id = '${idDaConta('sem_rastro')}'`), 't|t|f|f')
  await g.ctx.close()
}

// A ocorrência voltou por outro caminho antes da devolução: a tela diz a situação de agora, e não a da queda.
async function devolucaoTardia(o) {
  const id = idDoCaso('devolver')
  // Duas respostas de moradores a publicam de novo, pela regra de sempre.
  sqlDescartavel(`begin;
insert into public.sorteios (usuario_id, problema_id, ciclo, tipo, sorteada, expira_em, resposta, respondida_em)
select u, '${id}', 1, 'publicar', true, app.agora() + interval '10 minutes', 'sim', app.agora() from unnest(array['${idDaConta('vira_noite')}', '${idDaConta('carro_rapido')}']::uuid[]) u;
select app.avaliar_pendente('${id}');
commit;`)
  const situacao = () => sqlDescartavel(`select status from public.problemas where id = '${id}'`)
  igual('publicada de novo antes da devolução', situacao(), 'aberto')
  const antes = pontosDe(id)
  igual('as duas respostas novas pontuaram', ['vira_noite', 'carro_rapido'].map((c) => antes[c]), ['confirmacao_sorteada 5', 'confirmacao_sorteada 5'])
  const g = await equipe(o)
  await abrirDevolucao(g.page, o.base, 'JO-' + sqlDescartavel(`select protocolo from public.problemas where id = '${id}'`))
  const caixa = await g.page.locator('#devolucao .signal').innerText()
  conferir('a caixa diz a situação de agora', caixa.includes('A ocorrência deixou de estar publicada na época. A situação atual dela é Em aberto.') && !caixa.includes('aguardar validação'), caixa)
  await g.page.locator('#devolucao .btn', { hasText: 'Devolver aos moradores' }).click()
  const form = await g.page.locator('#devolucao form').innerText()
  conferir('os pontos perdidos são ditos "na época"', caixa.includes('pontos aqui na época.'), caixa)
  conferir('o formulário não promete a publicação, que já voltou', form.includes('voltam os pontos que ainda faltarem às outras pessoas.') && !form.includes('a publicação'), form)
  await g.page.locator('#devolucao form textarea').fill('Prova: devolver tarde.')
  await enviarDe(g.page, 'Revisar devolução', DEVOLVER).click()
  await enviarDe(g.page, 'Confirmar devolução', DEVOLVER).click()
  const nota = g.page.locator('#devolucao .last-review')
  await nota.waitFor()
  conferir('o resultado: continua Em aberto', (await nota.innerText()).includes('Esta ocorrência continua Em aberto. No total, nenhuma ocorrência mudou de situação'), await nota.innerText())
  igual('no banco: continua no app', situacao(), 'aberto')
  igual('os pontos: os de antes continuam, ninguém pontua duas vezes', pontosDe(id), antes)
  await g.ctx.close()
}

// Uma ocorrência publicada por três relatos: rua_de_cima, duas_rodas e ponto_final. Só existe com o que foi publicado antes do
// sorteio: com ele ligado, relatos sozinhos não publicam mais.
const comoConta = (quem) => `select set_config('request.jwt.claims', '{"sub":"${quem}","role":"authenticated","aal":"aal2"}', true);`
const as = (t) => `select set_config('app.agora_teste', '2026-12-22 ${t}-03', true);`
function publicarPorRelatos() {
  const relatar = (t, quem) => `${as(t)} ${comoConta(idDaConta(quem))} select public.relatar('arvore', -23.166, -46.912, -23.166, -46.912, p_descricao => 'Galho caído na calçada.', p_precisao_m => 12);`
  sqlDescartavel(`begin;
update public.config set valor = 0 where chave = 'validacao_sorteio';
${relatar('09:00', 'rua_de_cima')}
${relatar('09:30', 'duas_rodas')}
${relatar('10:00', 'ponto_final')}
update public.config set valor = 1 where chave = 'validacao_sorteio';
commit;`)
  return sqlDescartavel(`select problema_id from public.relatos where usuario_id = '${idDaConta('ponto_final')}' and criado_em = '2026-12-22 10:00-03'`)
}
function banirEExcluir(apelido, banida, excluida) {
  const conta = idDaConta(apelido)
  const daEquipe = sqlDescartavel("select usuario_id from app.admin_equipe where email = 'gestao_teste@teste.local'")
  sqlDescartavel(`begin;
${as(banida)} ${comoConta(daEquipe)} select public.admin_penalidade_aplicar('${conta}', 'banimento', null, 'Prova: banida por engano.', '${randomUUID()}');
${as(excluida)} ${comoConta(conta)} select public.excluir_minha_conta();
commit;`)
}

function voltarPelasRespostas(id, t) {
  sqlDescartavel(`begin;
${as(t)}
insert into public.sorteios (usuario_id, problema_id, ciclo, tipo, sorteada, expira_em, resposta, respondida_em)
select u, '${id}', 1, 'publicar', true, app.agora() + interval '10 minutes', 'sim', app.agora() from unnest(array['${idDaConta('vira_noite')}', '${idDaConta('carro_rapido')}']::uuid[]) u;
select app.avaliar_pendente('${id}');
commit;`)
}

// Publicada por relatos, caiu com o banimento, voltou pelas respostas dos moradores e só então foi devolvida. A regra é a da
// reversão (app.restaurar_problema): volta a publicação por relatos, e os pontos das respostas saem; as respostas ficam.
async function devolucaoPorRelatos(o) {
  const id = publicarPorRelatos()
  const estado = () => sqlDescartavel(`select status || ' ' || coalesce(publicado_sorteio_limiar::text, 'por relatos') from public.problemas where id = '${id}'`)
  const osDosRelatos = { duas_rodas: 'relato 10', rua_de_cima: 'pioneiro 5, relato 10' }
  igual('publicada por três relatos', [estado(), pontosDe(id)], ['aberto por relatos', { duas_rodas: 'relato 10', ponto_final: 'relato 10', rua_de_cima: 'pioneiro 5, relato 10' }])
  banirEExcluir('ponto_final', '11:00', '11:30')
  igual('com o banimento: volta a aguardar validação, sem pontos', [estado(), pontosDe(id)], ['pendente por relatos', {}])
  voltarPelasRespostas(id, '12:00')
  igual('de volta pelas respostas, que pontuaram', [estado(), pontosDe(id)], ['aberto 2', { carro_rapido: 'confirmacao_sorteada 5', ...osDosRelatos, vira_noite: 'confirmacao_sorteada 5' }])
  const g = await equipe(o)
  await abrirDevolucao(g.page, o.base, 'JO-' + sqlDescartavel(`select protocolo from public.problemas where id = '${id}'`))
  await g.page.locator('#devolucao .btn', { hasText: 'Devolver aos moradores' }).click()
  conferir('de volta ao mapa: o formulário avisa dos pontos das respostas', (await g.page.locator(DEVOLVER).innerText()).includes(PONTOS_DAS_RESPOSTAS))
  await g.page.locator('#devolucao form textarea').fill('Prova: publicada por relatos.')
  await enviarDe(g.page, 'Revisar devolução', DEVOLVER).click()
  await enviarDe(g.page, 'Confirmar devolução', DEVOLVER).click()
  await g.page.locator('#devolucao .last-review').waitFor()
  igual('devolvida: vale por relatos de novo, e só os pontos das respostas saem', [estado(), pontosDe(id)], ['aberto por relatos', osDosRelatos])
  igual('as respostas continuam registradas', contarNo(`select count(*) from public.sorteios where problema_id = '${id}' and resposta = 'sim'`), 2)
  await g.ctx.close()
}

// O mesmo aviso quando a devolução não basta: outra conta banida também relatou. A ocorrência continua valendo pelas respostas, e os
// pontos delas ficam. Como ela está de pé e os pontos dos relatos já voltaram, o servidor não deixa outro caso à espera.
async function devolucaoPorRelatosNaoBasta(o) {
  const id = publicarPorRelatos()
  const estado = () => sqlDescartavel(`select status || ' ' || coalesce(publicado_sorteio_limiar::text, 'por relatos') from public.problemas where id = '${id}'`)
  banirEExcluir('ponto_final', '11:00', '11:30')
  banirEExcluir('duas_rodas', '12:00', '12:30')
  voltarPelasRespostas(id, '13:00')
  const comRespostas = { carro_rapido: 'confirmacao_sorteada 5', rua_de_cima: 'pioneiro 5, relato 10', vira_noite: 'confirmacao_sorteada 5' }
  igual('dois banidos, de volta pelas respostas', [estado(), pontosDe(id)], ['aberto 2', comRespostas])
  const g = await equipe(o)
  await abrirDevolucao(g.page, o.base, 'JO-' + sqlDescartavel(`select protocolo from public.problemas where id = '${id}'`))
  await g.page.locator('#devolucao .btn', { hasText: 'Devolver aos moradores' }).first().click()
  const form = await g.page.locator(DEVOLVER).innerText()
  conferir('não basta: o formulário diz que pode não bastar e traz o aviso dos pontos das respostas', form.includes('Só esta devolução pode não bastar.') && form.includes(PONTOS_DAS_RESPOSTAS), form)
  await g.page.locator('#devolucao form textarea').fill('Prova: não basta.')
  await enviarDe(g.page, 'Revisar devolução', DEVOLVER).click()
  await enviarDe(g.page, 'Confirmar devolução', DEVOLVER).click()
  await g.page.locator('#devolucao .last-review').waitFor()
  igual('não basta: continua valendo pelas respostas, e os pontos delas ficam', [estado(), pontosDe(id)], ['aberto 2', comRespostas])
  const nota = await g.page.locator('#devolucao .last-review').innerText()
  conferir('não basta: o resultado diz que continua Em aberto e não aponta o outro banimento', nota.includes('Esta ocorrência continua Em aberto. No total,') && !nota.includes('Outra conta banida'), nota)
  igual('não basta: nenhuma queda guardada', contarNo(`select count(*) from app.penalidade_quedas where problema_id = '${id}'`), 0)
  // Pela ficha aberta de novo, com a leitura da caixa já respondida.
  const lida = g.page.waitForResponse((r) => r.url().includes('/rpc/admin_devolucao_ocorrencia') && r.request().method() === 'POST')
  await g.page.reload()
  igual('não basta: o servidor não entrega outro caso', (await (await lida).json()).casos, [])
  await g.page.locator('#sheet .casebody:not([aria-busy]) #review-box').waitFor()
  igual('não basta: nenhum caso à vista', await g.page.locator('#devolucao .signal').count(), 0)
  await g.ctx.close()
}

// Dois banimentos na mesma ocorrência, dois casos: devolvido um, o outro continua à espera, e a tela não diz que acabou.
async function devolucaoDoisCasos(o) {
  const id = publicarPorRelatos()
  banirEExcluir('ponto_final', '11:00', '11:30')
  banirEExcluir('duas_rodas', '12:00', '12:30')
  const g = await equipe(o)
  const { page } = g
  const [escrita, recusada] = [await g.nova(), await g.nova()]
  const jo = 'JO-' + sqlDescartavel(`select protocolo from public.problemas where id = '${id}'`)
  const primeiro = (p) => p.locator('#devolucao .btn', { hasText: 'Devolver aos moradores' }).first()
  for (const [p, motivo] of [[page, 'devolvido'], [escrita, 'escrito'], [recusada, 'recusado']]) {
    await abrirDevolucao(p, o.base, jo)
    igual(`${motivo}: dois casos à vista`, await p.locator('#devolucao .signal').count(), 2)
    await primeiro(p).click()
    await p.locator('#devolucao form textarea').fill(`Prova: ${motivo}.`)
  }
  for (const p of [recusada, page]) await enviarDe(p, 'Revisar devolução', DEVOLVER).click()
  await enviarDe(page, 'Confirmar devolução', DEVOLVER).click()
  await page.locator('#devolucao .last-review').waitFor()
  await page.locator('#devolucao .signal').waitFor()
  igual('devolvido um: não basta, e o outro continua à espera', [sqlDescartavel(`select status from public.problemas where id = '${id}'`), await page.locator('#devolucao .signal').count()], ['pendente', 1])

  for (const aba of ['Histórico', 'Resumo']) await escrita.locator('.case-tabs button', { hasText: aba }).click()
  await enviarDe(recusada, 'Confirmar devolução', DEVOLVER).click()
  for (const [p, onde, linhas] of [
    [escrita, 'motivo não enviado', ['Motivo que você escreveu: Prova: escrito.']],
    [recusada, 'recusa', ['A devolução não foi registrada. Este caso mudou enquanto você decidia. Confira a ficha atualizada antes de decidir.', 'Motivo que você escreveu: Prova: recusado.']],
  ]) {
    await p.locator('#devolucao .last-review').waitFor()
    igual(`${onde}: só o que foi escrito, com o outro caso à vista`, [(await p.locator('#devolucao .last-review').innerText()).split(/\n+/), await p.locator('#devolucao .signal').count()], [linhas, 1])
  }

  await primeiro(page).click()
  await page.locator('#devolucao form textarea').fill('Prova: o segundo caso.')
  await enviarDe(page, 'Revisar devolução', DEVOLVER).click()
  await enviarDe(page, 'Confirmar devolução', DEVOLVER).click()
  await page.locator('#devolucao .signal').waitFor({ state: 'detached' })
  igual('devolvidos os dois: a ocorrência volta, e só quem tem conta recebe', [sqlDescartavel(`select status from public.problemas where id = '${id}'`), pontosDe(id)], ['aberto', { rua_de_cima: 'pioneiro 5, relato 10' }])
  await g.ctx.close()
}

// Sair do Resumo durante o envio; e a resposta perdida seguida de outro motivo, que é outra operação.
async function devolucaoIncerta(o) {
  const id = idDoCaso('devolver')
  const { page, ctx } = await equipe(o)
  await abrirDevolucao(page, o.base, 'JO-' + sqlDescartavel(`select protocolo from public.problemas where id = '${id}'`))
  let soltar
  const espera = new Promise((ok) => { soltar = ok })
  const operacoes = []
  await page.route('**/rpc/admin_devolver_banimento', async (r) => {
    operacoes.push(r.request().postDataJSON().p_operacao)
    if (operacoes.length === 1) { await espera; return r.abort() } // não chega ao servidor
    if (operacoes.length === 2) { await r.fetch(); return r.abort() } // grava, e a resposta se perde
    return r.continue()
  })
  const form = page.locator(DEVOLVER)
  const falha = form.locator('.exp-erro:not(:empty)')
  await page.locator('#devolucao .btn', { hasText: 'Devolver aos moradores' }).click()
  await form.locator('textarea').fill('Prova: o primeiro motivo.')
  await enviarDe(page, 'Revisar devolução', DEVOLVER).click()
  await enviarDe(page, 'Confirmar devolução', DEVOLVER).click()
  for (const aba of ['Histórico', 'Resumo']) await page.locator('.case-tabs button', { hasText: aba }).click()
  await form.waitFor()
  igual('de volta ao Resumo, ainda enviando', [await form.getAttribute('aria-busy'), await form.locator('button:disabled').count()], ['true', 3])
  soltar()
  await falha.waitFor()
  igual('a conexão caiu: o formulário à vista volta a funcionar', [await form.getAttribute('aria-busy'), await form.locator('button:disabled').count(), sqlDescartavel(`select status from public.problemas where id = '${id}'`)], [null, 0, 'pendente'])

  await enviarDe(page, 'Confirmar devolução', DEVOLVER).click()
  await page.waitForFunction((f) => !document.querySelector(f).hasAttribute('aria-busy'), DEVOLVER)
  igual('repetir levou a mesma operação, e ela gravou', [operacoes.length, new Set(operacoes).size, sqlDescartavel(`select status from public.problemas where id = '${id}'`)], [2, 1, 'aberto'])
  await form.locator('.cancel-penalty').click()
  await form.locator('textarea').fill('Prova: o segundo motivo.')
  await enviarDe(page, 'Revisar devolução', DEVOLVER).click()
  await enviarDe(page, 'Confirmar devolução', DEVOLVER).click()
  const nota = page.locator('#devolucao .last-review')
  await nota.waitFor()
  const dito = await nota.innerText()
  conferir('com outro motivo: não diz que a devolução não foi registrada', ['Não há mais o que devolver aqui', 'Não foi possível confirmar se a devolução foi registrada.', 'Motivo que você escreveu: Prova: o segundo motivo.'].every((x) => dito.includes(x)) && !dito.includes('não foi registrada'), dito)
  igual('no banco: uma devolução, com o primeiro motivo', sqlDescartavel(`select string_agg(motivo, '|') from app.admin_auditoria where acao = 'reversao' and objeto_id = '${id}'`), 'Prova: o primeiro motivo.')
  await ctx.close()
}


// Cada parte começa com o cenário novo e a hora dele: o que uma faz com o morador, a hora ou uma ocorrência não chega à outra.
let retrato // o cenário tem de nascer igual todas as vezes
const doZero = (parte) => async (o) => {
  await CENARIO.apagar()
  await CENARIO.criar()
  hora = AGORA_FIXA
  const agora = resumo()
  if (retrato) conferir('o cenário nasce igual ao da parte anterior', agora === retrato, agora.split('\n').filter((l) => !retrato.includes(l)).slice(0, 3).join(' / '))
  retrato = agora
  await parte(o)
}
const PARTES = Object.fromEntries(Object.entries({ alerta, dias, devolucao, devolucaoTardia, devolucaoPorRelatos, devolucaoPorRelatosNaoBasta, devolucaoDoisCasos, devolucaoIncerta, gestos, suspender, banir }).map(([nome, parte]) => [nome, doZero(parte)]))
export const e3 = (so) => rodarPartes(contador, PARTES, so, { criar() {}, apagar: CENARIO.apagar })

if (ehPrincipal(import.meta.url)) {
  rodar(async () => {
    const pedidas = process.argv.slice(2)
    const estranha = pedidas.find((p) => !PARTES[p])
    if (estranha) throw new ErroCurto(`Parte desconhecida: ${estranha}. Use ${Object.keys(PARTES).join(', ')}.`)
    const r = await e3(pedidas.length ? pedidas : undefined)
    console.log(`E3: ${r.total} conferências, ${r.falhas.length} falhas. ${JSON.stringify(r.porParte)}`)
    if (r.falhas.length) throw new ErroCurto('E3 reprovou.')
  })
}
