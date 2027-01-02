// admin-v1:e2 — E2 (Moderação): as decisões na tela de verdade, contra a pilha descartável, com o relógio fixo e os casos
// de casos-moderacao.mjs.
// 1. Aprovar, recusar, alterar status, ocultar, dispensar, liberar e manter: o botão, o motivo obrigatório, o que a ficha
//    diz, a fila que encolhe, a auditoria, e o que muda no app cidadão, lido por detalhe_problema sem conta nenhuma.
// 2. Duas abas no mesmo caso, uma depois da outra e ao mesmo tempo: uma decisão só, e quem perdeu fica sabendo com o motivo guardado.
// 3. Rede que falha antes e depois de o servidor gravar: a nova tentativa leva a mesma operação e nada se repete.
// 4. O histórico mostra a decisão, o motivo e quem decidiu.
// 5. Só com o teclado, da linha da fila ao resultado e de volta.
// 6. A atividade da conta: corrida entre dois dias, foco devolvido e troca de conta com ela aberta.
// O cenário entra no começo e sai no fim, com a auditoria dele. Só algumas partes: node e2-decisoes.mjs abas rede
import { ehPrincipal, ErroCurto, rodar, sqlDescartavel, cliente, statusDescartavel } from '../comum.mjs'
import { CENARIO, idDaConta, idDoCaso } from '../casos-moderacao.mjs'
import { entrar } from '../previa.mjs'
import { AGORA_FIXA_ISO } from '../relogio.mjs'
import {
  abrir, abrirDaFila, ateOFoco, blocoDaConta, comPrazo, contarNo, criarConferencia, enviarDe, fecharFicha, focoAtual, nomeDoMembro, procurar, rodarPartes, rpc, trocarConta,
} from './apoio.mjs'

const contador = criarConferencia()
const { conferir, igual } = contador
const VISTA = '.qtable tbody tr, .qtable + *, #qresults .empty'

// ----- o que as partes dividem -----
const protocoloDe = (id) => Number(sqlDescartavel(`select protocolo from public.problemas where id = '${id}'`))
const pendentes = () => contarNo('select count(*) from app.fila_itens()')
const naFila = (item) => contarNo(`select count(*) from app.fila_itens() where item = '${item}'`) === 1
const relatoDe = (id) => sqlDescartavel(`select id from public.relatos where problema_id = '${id}' order by criado_em, ordem limit 1`)
const decisoesDe = (objeto) => contarNo(`select count(*) from app.admin_auditoria where acao in ('aprovacao', 'recusa', 'decisao') and objeto_id = '${objeto}'`)
const ultimaDecisao = (objeto) => JSON.parse(sqlDescartavel(`select json_build_object('acao', acao, 'rotulo', contexto->>'rotulo', 'motivo', motivo, 'ator', ator_nome) from app.admin_auditoria
  where acao in ('aprovacao', 'recusa', 'decisao') and objeto_id = '${objeto}' order by id desc limit 1`) || 'null')

// O app cidadão sem conta: o que qualquer pessoa vê da ocorrência.
let anonimo
async function noApp(id) {
  if (!anonimo) { const s = statusDescartavel(); anonimo = cliente(s.url, s.anon) }
  const { data, error } = await anonimo.rpc('detalhe_problema', { p_id: id })
  return error ? error.message : { status: data.status, em_verificacao: data.em_verificacao, descricoes: data.descricoes.length }
}

// Uma página do painel com a hora do cenário.
async function daHora(page) { await page.clock.setFixedTime(new Date(AGORA_FIXA_ISO)); return page }
async function painel(o, conta = 'moderacao_teste') {
  const c = await o.contexto(conta)
  await daHora(c.page)
  return { ...c, nova: async () => daHora(await c.nova()) }
}
async function moderacao(page, base) {
  await abrir(page, base, 'moderacao')
  await page.locator(VISTA).first().waitFor()
}
const naTela = async (page) => Number((await page.locator('nav em').textContent()).replace(/\D/g, ''))
const esperarContagem = (page, n) => page.waitForFunction((x) => Number(document.querySelector('nav em')?.textContent.replace(/\D/g, '')) === x, n)

// O bloco de decisão: o único da ficha, ou o da conta.
const bloco = (page, conta) => (conta ? blocoDaConta(page, conta) : page.locator('#review-box > .decide').first())
async function escolher(page, { escolha, status, conta }) {
  await bloco(page, conta).locator(`[data-escolha="${status ? 'status' : escolha}"]`).click()
  if (status) await page.locator('#decision select').selectOption(status)
}
const falhaNaTela = (page) => page.locator('.exp-erro:not(:empty)').first().textContent()
// Os pedidos de uma RPC feitos por esta página, com os argumentos.
function ouvir(page, nome) {
  const pedidos = []
  page.on('request', (r) => { if (r.url().endsWith('/rpc/' + nome) && r.method() === 'POST') pedidos.push(r.postDataJSON()) })
  return pedidos
}

// ----- 1 -----
async function decidir(o) {
  const { ctx, page } = await painel(o)
  const quem = nomeDoMembro('moderacao_teste')
  await moderacao(page, o.base)
  igual('a fila inteira do banco no menu', await naTela(page), pendentes())

  // [caso, item, busca, decisão, rótulo do envio, o que a ficha diz, ação e rótulo da auditoria, app antes, app depois]
  const P = (nome, fila) => { const id = idDoCaso(nome); return { id, objeto: id, item: `problema:${id}:${fila}`, busca: protocoloDe(id) } }
  const R = (nome) => { const id = idDoCaso(nome); const r = relatoDe(id); return { id, objeto: r, item: 'relato:' + r, busca: protocoloDe(id) } }
  const FORA = 'nao_encontrado'
  const app = (status, descricoes = 1, em_verificacao = false) => ({ status, em_verificacao, descricoes })
  const casos = [
    ['aprovar uma publicação só de contas novas', P('novas1', 'publicacao'), { escolha: 'aprovar' }, 'Confirmar aprovação', 'A situação passou de Em validação para Em aberto.', ['aprovacao', 'Publicação aprovada'], FORA, app('aberto')],
    ['recusar uma publicação com respostas divididas', P('divididas', 'publicacao'), { escolha: 'recusar' }, 'Confirmar recusa', 'A situação passou de Em validação para Recusado.', ['recusa', 'Publicação recusada'], FORA, FORA],
    ['aprovar o conserto', P('conserto1', 'resolucao'), { escolha: 'aprovar' }, 'Confirmar aprovação', 'A situação passou de Em aberto para Resolvido.', ['aprovacao', 'Conserto aprovado'], app('aberto'), app('resolvido')],
    ['verificação: continua', P('verificar1', 'verificacao'), { escolha: 'continua', status: null }, 'Confirmar análise', 'A situação continua Em aberto.', ['decisao', 'Verificação: continua aberto'], app('aberto', 1, true), app('aberto')],
    ['verificação: resolvido', P('verificar2', 'verificacao'), { status: 'resolvido' }, 'Confirmar resolução', 'A situação passou de Em aberto para Resolvido.', ['decisao', 'Verificação: resolvido pela equipe'], app('aberto', 1, true), app('resolvido')],
    ['verificação: falso', P('verificar3', 'verificacao'), { status: 'falso' }, 'Confirmar decisão', null, ['decisao', 'Verificação: marcado como falso'], app('aberto', 1, true), FORA],
    ['ocultar um relato denunciado', R('denunciado1'), { escolha: 'ocultar' }, 'Confirmar ocultação', '2 denúncias encerradas.', ['decisao', 'Denúncia: relato ocultado'], app('aberto'), app('aberto', 0)],
    ['dispensar uma denúncia', R('denunciado2'), { escolha: 'dispensar' }, 'Confirmar dispensa', '2 denúncias encerradas.', ['decisao', 'Denúncia dispensada'], app('aberto'), app('aberto')],
  ]
  for (const [nome, c, decisao, confirma, efeito, [acao, rotulo], antes, depois] of casos) {
    const motivo = `Prova: ${nome}.`
    const total = pendentes()
    igual(`${nome}: no app, antes`, await noApp(c.id), antes)
    await abrirDaFila(page, c.item, c.busca)
    await escolher(page, decisao)
    const enviar = page.locator('#decision [type=submit]')
    igual(`${nome}: sem motivo, não envia`, [await enviar.textContent(), await enviar.isDisabled()], [confirma, true])
    await page.locator('#decision textarea').fill('   ')
    igual(`${nome}: só espaços, não envia`, await enviar.isDisabled(), true)
    await page.locator('#decision textarea').fill(motivo)
    await enviarDe(page, confirma).click()
    await page.locator('.last-review', { hasText: motivo }).first().waitFor()
    const nota = await page.locator('.last-review', { hasText: motivo }).first().innerText()
    if (efeito) conferir(`${nome}: a ficha diz o efeito`, nota.includes(efeito), nota)
    igual(`${nome}: uma decisão na auditoria, com motivo e autor`, [decisoesDe(c.objeto), ultimaDecisao(c.objeto)], [1, { acao, rotulo, motivo, ator: quem }])
    igual(`${nome}: no app, depois`, await noApp(c.id), depois)
    igual(`${nome}: saiu da fila`, naFila(c.item), false)
    await esperarContagem(page, pendentes())
    if (rotulo !== 'Verificação: marcado como falso') igual(`${nome}: a contagem do menu desceu um`, await naTela(page), total - 1)
    await fecharFicha(page)
    igual(`${nome}: a linha saiu da tela`, await page.locator(`tr[data-review="${c.item}"]`).count(), 0)
  }

  // Contas: o rótulo e o efeito vêm do servidor. Em observação: liberar ou manter. Fora dela: sem restrição ou colocar.
  const conta = (id) => sqlDescartavel(`select em_observacao || ' ' || app.conta_valida(id) from public.perfis where id = '${id}'`)
  for (const [apelido, escolha, caso, antes, depois] of [
    ['mao_dupla', 'liberar', 'Conta liberada', 'true false', 'false true'],
    ['fila_1', 'manter', 'Observação mantida', 'true false', 'true false'],
    ['vira_noite', 'liberar', 'Sinal revisado, sem restrição', 'false true', 'false true'],
    ['carro_rapido', 'manter', 'Conta colocada em observação', 'false true', 'true false'],
  ]) {
    const id = idDaConta(apelido)
    const nome = `conta ${apelido}, ${caso}`
    igual(`${nome}: antes`, conta(id), antes)
    await abrirDaFila(page, 'conta:' + id, apelido)
    await escolher(page, { escolha, conta: id })
    await page.locator('#decision textarea').fill(`Prova: ${apelido}, ${escolha}.`)
    await page.locator('#decision [type=submit]:not([aria-disabled]):enabled').click()
    const resultado = page.locator('.last-review', { hasText: `Prova: ${apelido}, ${escolha}.` }).first()
    await resultado.waitFor()
    conferir(`${nome}: a ficha diz o que houve`, (await resultado.innerText()).includes(caso), await resultado.innerText())
    igual(`${nome}: depois`, conta(id), depois)
    igual(`${nome}: uma decisão na auditoria`, [decisoesDe(id), ultimaDecisao(id)?.rotulo, naFila('conta:' + id)], [1, caso, false])
    await fecharFicha(page)
  }
  // Mantida em observação: fora da fila, e a um clique em Contas suspeitas.
  await page.locator('#qfind').fill('')
  await page.locator('.qcard[data-tipo=conta]').click()
  await page.locator('[data-foco=observadas]', { hasText: 'Em observação sem pendência' }).click()
  await page.locator(`tr[data-review="conta:${idDaConta('fila_1')}"]`).waitFor()
  conferir('a conta mantida fica na lista das em observação', true)

  // Fraude: a ficha da ocorrência traz as duas contas, cada uma com a decisão dela.
  await moderacao(page, o.base)
  const f = idDoCaso('dupla1')
  await abrirDaFila(page, 'fraude:' + f, protocoloDe(f))
  const [a, b] = ['dupla_a', 'dupla_b'].map(idDaConta)
  igual('fraude: as duas contas na ficha', [await bloco(page, a).locator('[data-escolha=liberar]').count(), await bloco(page, b).locator('[data-escolha=liberar]').count()], [1, 1])
  await escolher(page, { escolha: 'liberar', conta: b })
  await page.locator('#decision textarea').fill('Prova: são vizinhas de verdade.')
  await page.locator('#decision [type=submit]:enabled').click()
  await page.locator('.last-review', { hasText: 'Conta liberada' }).first().waitFor()
  igual('fraude: a decisão vale só para a conta escolhida', [conta(a), conta(b)], ['true false', 'false true'])
  await ctx.close()
}

// ----- 2 -----
async function abas(o) {
  const { ctx, page: a, nova } = await painel(o)
  const b = await nova()
  const preparar = async (page, item, busca, decisao, motivo) => {
    await moderacao(page, o.base)
    await abrirDaFila(page, item, busca)
    await escolher(page, decisao)
    await page.locator('#decision textarea').fill(motivo)
  }
  const id = idDoCaso('novas2')
  const item = `problema:${id}:publicacao`
  await preparar(a, item, protocoloDe(id), { escolha: 'aprovar' }, 'Prova: a primeira aba.')
  await preparar(b, item, protocoloDe(id), { escolha: 'recusar' }, 'Prova: a segunda aba.')
  await enviarDe(a, 'Confirmar aprovação').click()
  await a.locator('.last-review', { hasText: 'Prova: a primeira aba.' }).first().waitFor()
  await enviarDe(b, 'Confirmar recusa').click()
  await b.locator('.last-review', { hasText: 'Motivo que você escreveu: Prova: a segunda aba.' }).waitFor()
  const perdeu = await b.locator('#review-box').innerText()
  conferir('a segunda aba: diz que o caso mudou e que nada foi decidido por ela', perdeu.includes('Este caso não está mais na fila') && perdeu.includes('Este caso mudou enquanto você decidia.'), perdeu)
  igual('a segunda aba: a ficha já é a nova', await b.locator('#sheet .pill').first().textContent(), 'Em aberto')
  igual('uma decisão só: a da primeira', [decisoesDe(id), ultimaDecisao(id).motivo, (await noApp(id)).status], [1, 'Prova: a primeira aba.', 'aberto'])
  await fecharFicha(a)
  await fecharFicha(b)

  // Ao mesmo tempo: o banco serializa, e qualquer uma pode ganhar.
  const c = idDoCaso('conserto2')
  const doConserto = `problema:${c}:resolucao`
  const lados = [[a, 'aprovar', 'Confirmar aprovação', 'resolvido'], [b, 'recusar', 'Confirmar recusa', 'aberto']]
  for (const [page, escolha] of lados) await preparar(page, doConserto, protocoloDe(c), { escolha }, `Prova: ${escolha} ao mesmo tempo.`)
  const respostas = lados.map(([page]) => page.waitForResponse((r) => r.url().endsWith('/rpc/admin_decidir_problema')))
  await Promise.all(lados.map(([page, , confirma]) => enviarDe(page, confirma).click()))
  const deu = (await Promise.all(respostas)).map((r) => r.ok())
  igual('ao mesmo tempo: uma passa e a outra não', [...deu].sort(), [false, true])
  const ganhou = lados[deu.indexOf(true)]
  const outra = lados[deu.indexOf(false)]
  await ganhou[0].locator('.last-review', { hasText: 'Prova: ' + ganhou[1] }).first().waitFor()
  await outra[0].locator('.last-review', { hasText: `Motivo que você escreveu: Prova: ${outra[1]}` }).waitFor()
  igual('ao mesmo tempo: uma decisão na auditoria, a que passou, e o app conforme ela', [decisoesDe(c), ultimaDecisao(c).motivo, (await noApp(c)).status], [1, `Prova: ${ganhou[1]} ao mesmo tempo.`, ganhou[3]])
  await ctx.close()
}

// ----- 3 -----
async function rede(o) {
  const { ctx, page } = await painel(o)
  await moderacao(page, o.base)
  const pedidos = ouvir(page, 'admin_decidir_conta')
  const INCERTA = 'Não foi possível confirmar se a decisão foi registrada. Sem conexão. Confira sua internet e tente de novo.'
  const operacoes = (id) => contarNo(`select count(*) from app.admin_operacoes where operacao_id = '${id}'`)

  // O pedido nem sai: nada gravado; escrever outro motivo é outra intenção; repetir igual é a mesma.
  const id = idDaConta('fila_2')
  await abrirDaFila(page, 'conta:' + id, 'fila_2')
  await escolher(page, { escolha: 'liberar', conta: id })
  await page.locator('#decision textarea').fill('Prova: rede caída.')
  await page.route('**/rpc/admin_decidir_conta', (r) => r.abort())
  const enviar = page.locator('#decision [type=submit]:not([aria-disabled]):enabled')
  const tentar = async (n) => { await enviar.click(); await page.locator('#decision .exp-erro:not(:empty)').waitFor(); conferir('sem rede: o pedido saiu da tela', pedidos.length === n, String(pedidos.length)) }
  await tentar(1)
  igual('sem rede: a tela não afirma que gravou nem que não gravou', await falhaNaTela(page), INCERTA)
  igual('sem rede: o motivo fica', await page.locator('#decision textarea').inputValue(), 'Prova: rede caída.')
  igual('sem rede: nada gravado', [decisoesDe(id), operacoes(pedidos[0].p_operacao)], [0, 0])
  await tentar(2)
  igual('repetir igual: a mesma operação', pedidos[1], pedidos[0])
  await page.locator('#decision textarea').fill('Prova: rede caída, outro motivo.')
  await tentar(3)
  conferir('outro motivo: outra operação', pedidos[2].p_operacao !== pedidos[0].p_operacao)
  await page.unroute('**/rpc/admin_decidir_conta')
  await enviar.click()
  await page.locator('.last-review', { hasText: 'Prova: rede caída, outro motivo.' }).first().waitFor()
  igual('a rede voltou: a mesma operação da última tentativa, uma vez', [pedidos.length, pedidos[3].p_operacao === pedidos[2].p_operacao, decisoesDe(id), operacoes(pedidos[3].p_operacao)], [4, true, 1, 1])
  await fecharFicha(page)

  // O servidor grava e a resposta se perde: a nova tentativa devolve o que já foi feito, sem repetir.
  const outro = idDaConta('fila_3')
  pedidos.length = 0
  await abrirDaFila(page, 'conta:' + outro, 'fila_3')
  await escolher(page, { escolha: 'liberar', conta: outro })
  await page.locator('#decision textarea').fill('Prova: resposta perdida.')
  let perder = true
  await page.route('**/rpc/admin_decidir_conta', async (r) => { if (!perder) return r.continue(); perder = false; await r.fetch(); await r.abort() })
  await enviar.click()
  await page.locator('#decision .exp-erro:not(:empty)').waitFor()
  igual('resposta perdida: a tela diz a dúvida, e o banco já tem a decisão', [await falhaNaTela(page), decisoesDe(outro)], [INCERTA, 1])
  await enviar.click()
  await page.locator('.last-review', { hasText: 'Prova: resposta perdida.' }).first().waitFor()
  igual('resposta perdida: a mesma operação, uma decisão só, e a tela diz a verdade',
    [pedidos.length, pedidos[1].p_operacao === pedidos[0].p_operacao, decisoesDe(outro), (await page.locator('.last-review').first().innerText()).includes('Conta liberada')], [2, true, 1, true])
  await ctx.close()
}

// ----- 4 -----
async function historico(o) {
  const { ctx, page } = await painel(o)
  await moderacao(page, o.base)
  await page.locator('[data-aba=historico]').click()
  for (const [caso, rotulo, motivo] of [['aprovado', 'Publicação aprovada', 'A foto da rua confirma o buraco.'], ['falso', 'Verificação: marcado como falso', 'A equipe foi ao local e não havia cratera.'], ['ocultado', 'Denúncia: relato ocultado', 'O texto expõe outra pessoa.']]) {
    const id = idDoCaso(caso)
    const jo = protocoloDe(id)
    await page.locator('#qfind').fill(String(jo))
    const linha = page.locator('.qtable tbody tr', { hasText: 'JO-' + jo }).filter({ hasText: rotulo })
    await linha.first().waitFor()
    conferir(`${caso}: quem decidiu, na linha`, (await linha.first().innerText()).includes(nomeDoMembro('moderacao_teste')), await linha.first().innerText())
    await linha.first().locator('.btn').click()
    await page.locator('#sheet [data-pane="Histórico"]').click()
    const evento = page.locator('#sheet .timeline .event', { hasText: rotulo })
    await evento.waitFor()
    conferir(`${caso}: o motivo, na ficha`, (await evento.innerText()).includes(motivo), await evento.innerText())
    await fecharFicha(page)
  }
  await ctx.close()
}

// ----- 5 -----
const foco = (page) => page.evaluate(() => { const e = document.activeElement; return e.dataset.escolha ?? e.dataset.foco ?? (e.id || e.className || e.tagName) })
async function teclado(o) {
  const { ctx, page } = await painel(o)
  await moderacao(page, o.base)
  const id = idDaConta('dupla_a')
  const item = 'conta:' + id
  await page.locator('#qfind').focus()
  await page.keyboard.type('dupla_a')
  await page.locator(`tr[data-review="${item}"]`).waitFor()
  await page.waitForFunction(() => !document.querySelector('.central[aria-busy=true]'))
  await ateOFoco(page, `[data-foco="acao-${item}"]`)
  await page.keyboard.press('Enter')
  await page.locator('#sheet .casebody:not([aria-busy]) #review-box .signal').first().waitFor()
  // A ficha traz as duas contas do grupo: a decisão é da que foi aberta.
  const doAlvo = await page.locator('#sheet [data-escolha=liberar]').evaluateAll((l, b) => l.findIndex((x) => b.contains(x)), await bloco(page, id).elementHandle())
  await ateOFoco(page, '#sheet [data-escolha=liberar]', doAlvo)
  // Abrir e desistir devolve o foco ao botão.
  await page.keyboard.press('Enter')
  igual('o formulário abre com o foco no motivo', await page.evaluate(() => document.activeElement.tagName), 'TEXTAREA')
  await ateOFoco(page, '#decision .btn')
  await page.keyboard.press('Enter')
  igual('cancelar devolve o foco ao botão da decisão', await foco(page), 'liberar')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Prova: só com o teclado.')
  const antes = decisoesDe(id)
  // Enter mantido apertado no motivo escreve linhas e não envia; no botão, envia uma vez.
  const segurar = async () => { for (let i = 0; i < 5; i++) await page.keyboard.down('Enter'); await page.keyboard.up('Enter') }
  const pedidos = ouvir(page, 'admin_decidir_conta')
  await segurar()
  await page.waitForTimeout(300)
  igual('Enter mantido no motivo: só escreve linhas', [await page.locator('#decision textarea').inputValue(), pedidos.length, decisoesDe(id) - antes], ['Prova: só com o teclado.' + '\n'.repeat(5), 0, 0])
  await page.locator('#decision textarea').press('Backspace')
  await ateOFoco(page, '#decision [type=submit]')
  await segurar()
  const feita = page.locator('.last-review', { hasText: 'Prova: só com o teclado.' }).first()
  await feita.waitFor()
  igual('Enter mantido no botão: uma decisão', [pedidos.length, decisoesDe(id) - antes], [1, 1])
  await page.waitForFunction(() => document.activeElement?.closest('#sheet'))
  conferir('depois de decidir, o foco fica no resultado', await page.evaluate(() => Boolean(document.activeElement.matches('.last-review, #case-title'))), await foco(page))
  await page.keyboard.press('Escape')
  await page.locator('#sheet').waitFor({ state: 'detached' })
  conferir('Escape fecha a ficha, e o foco volta para a fila', await page.evaluate(() => Boolean(document.activeElement.closest('#qresults, .filterbar, .in-moderacao, .case-search'))), await foco(page))
  await ctx.close()
}

// ----- 6 -----
async function atividade(o) {
  const { ctx, page, falado } = await painel(o)
  await moderacao(page, o.base)
  const id = idDaConta('carro_rapido')
  const item = 'conta:' + id
  await page.locator('#qfind').fill('carro_rapido')
  const doBotao = `[data-foco="conta-${item}"]`
  await page.locator(doBotao).click()
  const dialogo = page.locator('dialog#account-review')
  await dialogo.locator('.activity').first().waitFor()
  await page.keyboard.press('Escape')
  await dialogo.waitFor({ state: 'detached' })
  igual('fechar a atividade devolve o foco ao número da conta', await focoAtual(page), 'conta-' + item)

  // Corrida: vira_noite tem dois dias. O primeiro pedido demora, a pessoa escolhe o outro, e a resposta velha chega depois.
  const noite = 'conta:' + idDaConta('vira_noite')
  const abrirNoite = async () => {
    await page.locator(`[data-foco="conta-${noite}"]`).click()
    await dialogo.locator('.activity').first().waitFor()
  }
  const dias = []
  let soltar
  const presa = new Promise((r) => { soltar = r })
  await page.route('**/rpc/admin_conta_trechos', async (r) => {
    const { p_dia } = r.request().postDataJSON()
    dias.push(p_dia)
    if (dias.length === 1) { const resposta = await r.fetch(); await presa; return r.fulfill({ response: resposta }).catch(() => {}) }
    return r.continue()
  })
  await page.locator('#qfind').fill('vira_noite')
  await abrirNoite()
  await dialogo.locator('#switchActivity').click()
  const seletor = dialogo.locator('#point-day')
  await seletor.waitFor()
  const [primeiro, segundo] = await seletor.evaluate((s) => [s.value, [...s.options].map((x) => x.value).find((v) => v && v !== s.value)])
  await comPrazo((async () => { while (!dias.length) await page.waitForTimeout(20) })(), 10000, 'o primeiro dia')
  await seletor.focus()
  await seletor.selectOption(segundo)
  await dialogo.locator('.point-list button').first().waitFor()
  const pontos = () => dialogo.locator('.point-list').innerText()
  const doSegundo = await pontos()
  soltar()
  await page.waitForTimeout(600)
  igual('corrida: a resposta velha não troca o dia à vista', [await seletor.inputValue(), await pontos(), await dialogo.locator('.point-list').count()], [segundo, doSegundo, 1])
  igual('corrida: um pedido por dia', dias, [primeiro, segundo])
  await seletor.selectOption(primeiro)
  await page.waitForFunction((t) => { const l = document.querySelector('.point-list'); return l && l.innerText !== t }, doSegundo)
  igual('voltar ao primeiro dia usa a leitura que já chegou', dias, [primeiro, segundo])
  igual('o foco fica em quem escolheu o dia', await page.evaluate(() => document.activeElement.id), 'point-day')
  await page.keyboard.press('Escape')
  await dialogo.waitFor({ state: 'detached' })
  await page.unroute('**/rpc/admin_conta_trechos')

  // Troca de conta com a atividade aberta e uma leitura a caminho: nada da conta nem da pessoa anterior fica.
  await rpc(page, 'admin_sessao')
  await abrirNoite()
  let chegar
  const caminho = new Promise((r) => { chegar = r })
  let presas = 0
  await page.route('**/rpc/admin_conta_trechos', async (r) => { const resposta = await r.fetch(); presas++; await caminho; return r.fulfill({ response: resposta }).catch(() => {}) })
  await dialogo.locator('#switchActivity').click()
  await comPrazo((async () => { while (!presas) await page.waitForTimeout(20) })(), 10000, 'a leitura do dia')
  const outra = await entrar(o.contas.consulta_teste)
  await trocarConta(page, outra)
  await page.waitForFunction(() => !document.querySelector('dialog'))
  await page.waitForFunction((n) => document.querySelector('.person-nome')?.textContent === n, nomeDoMembro('consulta_teste'))
  chegar()
  await page.waitForTimeout(500)
  igual('troca de conta: a atividade some e a resposta atrasada não a traz de volta', await page.locator('dialog').count(), 0)
  igual('troca de conta: nada da conta suspeita na página, no endereço nem no console', await procurar(page, { apelido: 'vira_noite', conta: idDaConta('vira_noite') }, falado), {})
  igual('troca de conta: quem entrou não lê a atividade', (await rpc(page, 'admin_conta_atividade', { p_usuario: id, p_grupo: 'tudo', p_dias: 365 })).erro, 'sem_permissao')
  await ctx.close()
}
// A atividade vem antes: as decisões tiram da fila as contas que ela abre.
const PARTES = { atividade, historico, decidir, abas, rede, teclado }
export const e2 = (so) => rodarPartes(contador, PARTES, so, CENARIO)

if (ehPrincipal(import.meta.url)) {
  rodar(async () => {
    const pedidas = process.argv.slice(2)
    const estranha = pedidas.find((p) => !PARTES[p])
    if (estranha) throw new ErroCurto(`Parte desconhecida: ${estranha}. Use ${Object.keys(PARTES).join(', ')}.`)
    const r = await e2(pedidas.length ? pedidas : undefined)
    console.log(`E2: ${r.total} conferências, ${r.falhas.length} falhas. ${JSON.stringify(r.porParte)}`)
    if (r.falhas.length) throw new ErroCurto('E2 reprovou.')
  })
}
