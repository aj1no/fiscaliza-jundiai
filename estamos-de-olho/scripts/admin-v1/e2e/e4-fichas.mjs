// admin-v1:e4 — E4 (Ocorrências): a lista e a ficha, contra a pilha descartável.
// 1. As abas contam o que as tabelas contam, e a ordem da tela é a delas.
// 2. Anterior e Próxima atravessam as páginas; fora do filtro, voltam para onde a pessoa estava. Cada ficha aberta
//    grava uma consulta, e só uma.
// 3. Foto ampliada, ordem do Escape, foco devolvido, corte da foto e mapa ampliado.
// 4. Nota: fica depois de recarregar; a falha guarda o texto; a repetição não duplica.
// 5. Acompanhar é de cada membro e fica depois de recarregar. Análise só lê.
// 6. Decisões de verdade (admin_decidir_analise) abrem a própria ocorrência pelo histórico, também na outra página.
//    Depois de recarregar, a busca pelo protocolo acha a decisão gravada, e fechar a ficha devolve a busca, o foco e a rolagem.
// 7. Sair ou trocar de conta com a ficha aberta, e Voltar: nada da conta anterior. Sair vale mesmo se o servidor não responde ou falha.
// 8. A parte de decisão da ficha, papel por papel: quem vê a revisão, quem decide, quem pune, quem reverte e quem devolve. Usa o cenário
//    de casos-moderacao.mjs, com o relógio fixo, e o tira no fim. Decidir e punir de verdade são do E2 e do E3.
// 9. O perfil da Comunidade: a ficha aberta a partir dele, a volta ao mesmo lugar, a pessoa seguinte, uma consulta por abertura, a
//    resposta atrasada, a permissão perdida no meio e os caminhos para a Moderação e as Penalidades.
// 10. O livro de emblemas do perfil diz o mesmo que a página Eu do aplicativo mostra à própria pessoa: nível e progresso dos 13.
// O esperado sai das tabelas, sem as funções do painel. O que a prova muda volta, também se ela for interrompida
// (guarda.mjs); a auditoria fica (só acrescenta).
// Para rodar só algumas partes: node e4-fichas.mjs navegacao nota
import { randomUUID } from 'node:crypto'
import { CENARIO, idDaConta, idDoCaso } from '../casos-moderacao.mjs'
import { matrizDe } from '../contas.mjs'
import { ehPrincipal, ErroCurto, lit, rodar, sqlDescartavel } from '../comum.mjs'
import { decodificar } from '../png.mjs'
import { entrar, sessaoDoMorador } from '../previa.mjs'
import { AGORA_FIXA_ISO } from '../relogio.mjs'
import {
  abaDaFicha, abrir, abrirDaFila, abrirDaLista, abrirLista, buscarNaLista, comPrazo, contarNo, criarConferencia, eDe, esperarFicha,
  fecharFicha, focoAtual, idDoMembro, linhas, lugarNaFicha, nomeDoMembro, noPeriodo, numeroDe, procurar, rodarPartes, rpc, SITUACAO, totalDaTela, trocarConta,
} from './apoio.mjs'

const contador = criarConferencia()
const { conferir, igual } = contador
const pt = (n) => n.toLocaleString('pt-BR')

// Os protocolos na ordem da tela (registro, do mais novo ao mais velho).
const naOrdem = (mais = 'true') => linhas(`select 'JO-' || p.protocolo from public.problemas p where ${noPeriodo} and ${mais} order by p.criado_em desc, p.protocolo desc`)
const idDe = (jo) => sqlDescartavel(`select id from public.problemas where protocolo = ${Number(jo.slice(3))}`)
const consultas = (conta) => contarNo(`select count(*) from app.admin_auditoria where acao = 'consulta' and objeto_tipo = 'ficha' and ${eDe(conta)}`)
const ultimaConsulta = (conta) => sqlDescartavel(`select objeto_id from app.admin_auditoria where acao = 'consulta' and objeto_tipo = 'ficha' and ${eDe(conta)} order by id desc limit 1`)
const paginaDaLista = async (page) => (await page.locator('.footcase .tools').textContent()).match(/([\d.]+) \/ ([\d.]+)$/).slice(1).map(numeroDe)
const semOcupado = (page) => page.waitForFunction(() => !document.querySelector('#work [aria-busy=true]'))

async function navegacao({ base, contexto }) {
  const { ctx, page } = await contexto('gestao_teste')
  const ordem = naOrdem()
  igual('total na tela', await abrirLista(page, base), ordem.length)
  const daTabela = Object.fromEntries(linhas(`select s || '|' || count(*) from (select ${SITUACAO} as s from public.problemas p where ${noPeriodo}) x group by s`).map((l) => l.split('|')))
  for (const aba of ['aberto', 'validacao', 'resolvido', 'recusado', 'expirado']) {
    igual(`aba ${aba}`, numeroDe(await page.locator(`[data-foco="aba-${aba}"] b`).textContent()), Number(daTabela[aba] ?? 0))
  }
  igual('a primeira página, na ordem', await page.locator('tr[data-record]').evaluateAll((l) => l.map((t) => t.dataset.record)), ordem.slice(0, 10))

  let antes = consultas('gestao_teste')
  await abrirDaLista(page, ordem[9])
  igual('a 10ª da primeira página', await lugarNaFicha(page), `10 de ${pt(ordem.length)}`)
  igual('abrir grava uma consulta, desta ocorrência', [consultas('gestao_teste') - antes, ultimaConsulta('gestao_teste')], [1, idDe(ordem[9])])
  await page.locator('#nextrec').click()
  await esperarFicha(page, ordem[10])
  await semOcupado(page)
  igual('Próxima atravessa a página: a 11ª, com a lista na página 2', [await lugarNaFicha(page), (await paginaDaLista(page))[0]], [`11 de ${pt(ordem.length)}`, 2])
  igual('andar grava uma consulta', [consultas('gestao_teste') - antes, ultimaConsulta('gestao_teste')], [2, idDe(ordem[10])])
  await page.locator('#prevrec').click()
  await esperarFicha(page, ordem[9])
  await semOcupado(page)
  igual('Anterior volta para a página 1', [await lugarNaFicha(page), (await paginaDaLista(page))[0]], [`10 de ${pt(ordem.length)}`, 1])
  await page.locator('#nextrec').click()
  await esperarFicha(page, ordem[10])
  await semOcupado(page)
  for (const aba of ['Histórico', 'Notas', 'Resumo']) await abaDaFicha(page, aba)
  await fecharFicha(page)
  igual('fechar devolve o foco à linha da ficha que estava aberta', await focoAtual(page), 'abrir-' + idDe(ordem[10]))
  igual('trocar de aba e fechar não gravam consulta', consultas('gestao_teste') - antes, 4)

  // As pontas: um recorte pequeno, inteiro numa página.
  const [bairro, n] = linhas(`select p.bairro_id || '|' || count(*) from public.problemas p where ${noPeriodo} and p.categoria = 'outros' and p.bairro_id is not null group by p.bairro_id having count(*) between 3 and 9 order by count(*) desc, p.bairro_id limit 1`)[0].split('|').map(Number)
  const pequena = naOrdem(`p.categoria = 'outros' and p.bairro_id = ${bairro}`)
  igual('recorte pequeno: total', [await abrirLista(page, base, { categoria: 'outros', bairro }), pequena.length], [n, n])
  await abrirDaLista(page, pequena[0])
  igual('na primeira não há Anterior', [await page.locator('#prevrec').isDisabled(), await page.locator('#nextrec').isDisabled()], [true, false])
  for (const jo of pequena.slice(1)) { await page.locator('#nextrec').click(); await esperarFicha(page, jo) }
  igual('na última não há Próxima, e o foco fica no rodapé', [await page.locator('#nextrec').isDisabled(), await page.evaluate(() => document.activeElement.id)], [true, 'prevrec'])
  await fecharFicha(page)

  // Fora do filtro: uma possível duplicata em validação, aberta a partir da aba "Em aberto".
  const pares = linhas(`select distinct on (p.protocolo) p.protocolo || '|' || o.protocolo || '|' || p.bairro_id || '|' || p.categoria from public.problemas p
    join public.problemas o on o.id <> p.id and o.categoria = p.categoria and o.status = 'pendente' and ST_DWithin(o.ponto, p.ponto, 100)
    where ${noPeriodo} and p.status = 'aberto' and p.bairro_id is not null`).map((l) => l.split('|'))
  let caso = null
  for (const [dentro, fora, b, categoria] of pares) {
    const l = naOrdem(`p.status = 'aberto' and p.bairro_id = ${b} and p.categoria = '${categoria}'`)
    const i = l.indexOf('JO-' + dentro)
    if (i >= 1 && i < 10) { caso = { l, i, fora: 'JO-' + fora, f: { situacao: 'aberto', bairro: b, categoria } }; break }
  }
  if (!caso) throw new ErroCurto('A semente não tem duplicata em validação para a prova de fora do filtro.')
  await abrirLista(page, base, caso.f)
  await abrirDaLista(page, caso.l[caso.i])
  antes = consultas('gestao_teste')
  await page.locator('#sheet .duplicata', { hasText: caso.fora }).click()
  await esperarFicha(page, caso.fora)
  igual('a duplicata está fora do filtro', await lugarNaFicha(page), 'Fora do filtro')
  igual('abrir a duplicata grava uma consulta', consultas('gestao_teste') - antes, 1)
  await page.locator('#nextrec').click()
  await esperarFicha(page, caso.l[caso.i])
  igual('Próxima volta para o lugar de onde saiu', await lugarNaFicha(page), `${caso.i + 1} de ${caso.l.length}`)
  await page.locator('#sheet .duplicata', { hasText: caso.fora }).click()
  await esperarFicha(page, caso.fora)
  await page.locator('#prevrec').click()
  await esperarFicha(page, caso.l[caso.i - 1])
  igual('Anterior vai para quem vem antes dele', await lugarNaFicha(page), `${caso.i} de ${caso.l.length}`)
  await ctx.close()
}

// Três faixas: vermelha até a linha 126, cinza, azul a partir da 319. O quadro mostra o meio da foto quadrada.
const faixas = (page) => page.evaluate(() => {
  const c = Object.assign(document.createElement('canvas'), { width: 445, height: 445 })
  const x = c.getContext('2d')
  for (const [cor, de, ate] of [['#f00', 0, 126], ['#888', 126, 319], ['#00f', 319, 445]]) { x.fillStyle = cor; x.fillRect(0, de, 445, ate - de) }
  return c.toDataURL('image/png').split(',')[1]
}).then((b) => Buffer.from(b, 'base64'))

async function foto({ base, contexto }) {
  const { ctx, page } = await contexto('gestao_teste')
  const jo = naOrdem('exists (select 1 from public.relatos r where r.problema_id = p.id and r.foto_path is not null)')[0]
  await abrirLista(page, base)
  const imagem = await faixas(page)
  await page.route('**/storage/v1/object/sign/fotos/**', (rota) => (rota.request().method() === 'GET' ? rota.fulfill({ contentType: 'image/png', body: imagem }) : rota.continue()))
  await abrirDaLista(page, jo)
  const quadro = page.locator('#sheet button.photo:not([aria-busy])')
  await quadro.waitFor()
  const tela = decodificar(await quadro.screenshot())
  const cor = (y) => { const i = (y * tela.largura + (tela.largura >> 1)) * 3; return tela.px[i] > 200 && tela.px[i + 2] < 60 ? 'v' : tela.px[i + 2] > 200 && tela.px[i] < 60 ? 'a' : '-' }
  const coluna = Array.from({ length: tela.altura }, (_, y) => cor(y)).join('')
  const [emCima, embaixo] = ['v', 'a'].map((c) => coluna.split(c).length - 1)
  conferir('o quadro mostra o meio da foto, com o mesmo corte em cima e embaixo', emCima >= 3 && emCima <= 8 && Math.abs(emCima - embaixo) <= 2, `${emCima} e ${embaixo} linhas`)
  await page.unroute('**/storage/v1/object/sign/fotos/**')

  const antes = consultas('gestao_teste')
  await quadro.click()
  await page.waitForFunction(() => document.querySelector('dialog.fullpic img')?.naturalWidth > 0)
  igual('a foto ampliada abre por cima da ficha', await page.locator('dialog[open]').count(), 2)
  await page.keyboard.press('Escape')
  await page.locator('dialog.fullpic').waitFor({ state: 'detached' })
  igual('o primeiro Escape fecha só a foto, com o foco nela', [await page.locator('#sheet').isVisible(), await page.evaluate(() => document.activeElement.className)], [true, 'photo'])

  const mapa = page.locator('#sheet #smallmap')
  await mapa.locator('canvas').waitFor()
  const alto = async () => (await mapa.boundingBox()).height
  const pequeno = await alto()
  await page.locator('#expand-local').click()
  await page.waitForFunction((h) => document.querySelector('#smallmap canvas').getBoundingClientRect().height > h * 2, pequeno)
  igual('mapa ampliado', [Math.round(await alto()), await page.locator('#expand-local').getAttribute('aria-expanded'), (await page.locator('#expand-local').textContent()).trim()], [480, 'true', 'Recolher'])
  await page.locator('#expand-local').click()
  igual('e recolhido', [await alto(), await page.locator('#expand-local').getAttribute('aria-expanded')], [pequeno, 'false'])

  await page.keyboard.press('Escape')
  await page.locator('#sheet').waitFor({ state: 'detached' })
  igual('o segundo Escape fecha a ficha, com o foco na linha dela', await focoAtual(page), 'abrir-' + idDe(jo))
  igual('foto e mapa não gravam consulta', consultas('gestao_teste') - antes, 0)
  await ctx.close()
}

async function nota({ base, contexto }) {
  const { ctx, page } = await contexto('gestao_teste')
  const jo = naOrdem()[1]
  const id = idDe(jo)
  const noBanco = (texto) => contarNo(`select count(*) from app.admin_notas where problema_id = '${id}' and texto = ${lit(texto)}`)
  const naTela = (texto) => page.locator('#log article p').evaluateAll((l, t) => l.filter((p) => p.textContent === t).length, texto)
  const campo = page.locator('#draft textarea')
  const salvar = page.locator('#draft button')
  const abrirNotas = async () => { await abrirDaLista(page, jo); await abaDaFicha(page, 'Notas') }
  await abrirLista(page, base)
  await abrirNotas()
  const antes = consultas('gestao_teste')
  const boa = `Conferir no local. ${randomUUID()}`
  await campo.fill(boa)
  await salvar.click()
  await page.locator('#log article p', { hasText: boa }).waitFor()
  igual('nota salva: uma na tabela, uma na tela, campo vazio', [noBanco(boa), await naTela(boa), await campo.inputValue()], [1, 1, ''])
  const [autor, dia, hora, idade] = sqlDescartavel(`select e.nome || '|' || to_char(n.criado_em at time zone 'America/Sao_Paulo', 'DD/MM/YYYY|HH24:MI') || '|' || (now() - n.criado_em < interval '1 minute') from app.admin_notas n join app.admin_equipe e on e.id = n.autor where n.texto = ${lit(boa)}`).split('|')
  igual('na tabela, o autor e a hora de verdade', [autor, idade], [nomeDoMembro('gestao_teste'), 'true'])
  const assinatura = await page.locator('#log article', { hasText: boa }).locator('small').textContent()
  conferir('na tela, os mesmos', assinatura.startsWith(autor) && assinatura.includes(dia) && assinatura.includes(hora), assinatura)
  igual('salvar não grava consulta', consultas('gestao_teste') - antes, 0)
  await page.reload()
  await totalDaTela(page, 'lista')
  await abrirNotas()
  igual('depois de recarregar, a nota continua', await naTela(boa), 1)

  // A conexão cai antes de o servidor receber.
  const ruim = `Texto que não pode se perder. ${randomUUID()}`
  const aviso = page.locator('#sheet .ficha-aviso')
  const operacoes = []
  let modo = 'cair'
  await page.route('**/rpc/admin_nota_adicionar', async (rota) => {
    operacoes.push(rota.request().postDataJSON().p_operacao)
    if (modo === 'cair') return rota.abort()
    if (modo === 'perder') { await rota.fetch(); return rota.abort() } // gravou, e a resposta se perdeu
    return rota.continue()
  })
  await campo.fill(ruim)
  await salvar.click()
  await aviso.waitFor()
  igual('falha: aviso, texto no campo, nada na tabela', [await aviso.textContent(), await campo.inputValue(), noBanco(ruim)], ['A nota não foi salva. Sem conexão. Confira sua internet e tente de novo.', ruim, 0])
  await fecharFicha(page)
  await abrirNotas()
  igual('fechar e reabrir a ficha guarda o texto e o aviso', [await campo.inputValue(), await aviso.isVisible()], [ruim, true])
  modo = 'perder'
  await salvar.click()
  await page.waitForFunction(() => !document.querySelector('#draft button').disabled && !document.querySelector('.ficha-aviso').hidden)
  igual('gravou e a resposta se perdeu: a tela não dá por salva', [noBanco(ruim), await naTela(ruim), await campo.inputValue()], [1, 0, ruim])
  modo = 'passar'
  await salvar.click()
  await page.locator('#log article p', { hasText: ruim }).waitFor()
  igual('repetir não duplica: uma na tabela e uma na tela', [noBanco(ruim), await naTela(ruim), await campo.inputValue(), await aviso.isVisible()], [1, 1, '', false])
  igual('as três tentativas levam a mesma operação', [operacoes.length, new Set(operacoes).size], [3, 1])
  await ctx.close()
}

async function acompanhamento({ base, contexto }) {
  const jo = naOrdem()[2]
  const id = idDe(jo)
  const seguem = () => linhas(`select membro_id from app.admin_acompanhamentos where problema_id = '${id}'`)
  const estado = async (page) => {
    const naLista = await page.locator(`[data-foco="marca-${id}"]`).getAttribute('aria-pressed')
    await abrirDaLista(page, jo)
    return [naLista, await page.locator('#sheet .mark').getAttribute('aria-pressed')]
  }
  const { ctx, page } = await contexto('gestao_teste')
  await abrirLista(page, base)
  igual('no começo ninguém acompanha', [await estado(page), seguem()], [['false', 'false'], []])
  await page.locator('#sheet .mark').click()
  await page.locator('#sheet .mark[aria-pressed=true]').waitFor()
  igual('na tabela, só o membro que marcou', seguem(), [idDoMembro('gestao_teste')])
  await page.reload()
  await totalDaTela(page, 'lista')
  igual('depois de recarregar, continua na lista e na ficha', await estado(page), ['true', 'true'])
  const outra = await contexto('moderacao_teste')
  await abrirLista(outra.page, base)
  igual('outro membro não vê', await estado(outra.page), ['false', 'false'])
  await outra.page.locator('#sheet .mark').click()
  await outra.page.locator('#sheet .mark[aria-pressed=true]').waitFor()
  await outra.page.locator('#sheet .mark').click()
  await outra.page.locator('#sheet .mark[aria-pressed=false]').waitFor()
  igual('o outro marcar e desmarcar não mexe no primeiro', seguem(), [idDoMembro('gestao_teste')])
  await outra.ctx.close()
  await fecharFicha(page)

  await page.locator('#morecase').click()
  await page.locator('dialog[open] #special').selectOption('acompanhadas')
  await page.locator('dialog[open] form button.primary').click()
  await page.locator('dialog[open]').waitFor({ state: 'detached' })
  await page.waitForFunction(() => document.querySelectorAll('tr[data-record]').length === 1)
  igual('"Somente as que acompanho" traz só ela', await page.locator('tr[data-record]').evaluateAll((l) => l.map((t) => t.dataset.record)), [jo])
  await abrirDaLista(page, jo)
  await page.locator('#sheet .mark').click()
  await page.locator('#sheet').waitFor({ state: 'detached' })
  await page.locator('#case-data .empty').waitFor()
  igual('deixar de acompanhar nesse filtro fecha a ficha e esvazia a lista', seguem(), [])
  await ctx.close()

  const leitura = await contexto('analise_teste')
  await abrirLista(leitura.page, base)
  await abrirDaLista(leitura.page, jo)
  await abaDaFicha(leitura.page, 'Notas')
  igual('Análise só lê: sem marca e sem campo de nota', [await leitura.page.locator('.mark:visible').count(), await leitura.page.locator('#draft').count()], [0, 0])
  await leitura.ctx.close()
}

async function historico({ base, contexto, guarda }) {
  // Onze recusas e uma aprovação de verdade, pela RPC direta, sem passar pela tela.
  const fila = linhas("select id from public.problemas where em_analise and analise_motivo = 'publicacao' order by protocolo limit 12")
  igual('há análises para decidir', fila.length, 12)
  guarda.lembrar('public.problemas', 'status, em_analise, analise_motivo, analise_recusada_em, publicado_em', `id in (${fila.map(lit).join(', ')})`)
  // Uma das recusadas não tem foto.
  guarda.lembrar('public.relatos', 'foto_path', `problema_id = '${fila[9]}'`)
  sqlDescartavel(`update public.relatos set foto_path = null where problema_id = '${fila[9]}'`)
  const quem = await contexto('moderacao_teste')
  await abrir(quem.page, base, 'lista')
  for (const [i, id] of fila.entries()) {
    const r = await rpc(quem.page, 'admin_decidir_analise', { p_problema: id, p_aprovar: i === 11 })
    if (r.erro) conferir(`decidir ${i + 1}`, false, r.erro)
  }
  await quem.ctx.close()
  const decisoes = (acao) => linhas(`select 'JO-' || protocolo from app.admin_auditoria where acao = '${acao}' and objeto_tipo = 'problema' and ${eDe('moderacao_teste')} order by criado_em desc, id desc`)
  const recusas = decisoes('recusa')
  const { ctx, page } = await contexto('dono_teste')
  await abrir(page, base, 'historico')
  await page.locator('.au-item').first().waitFor()
  const filtrar = async (tipo, n) => {
    await page.locator('#au-person').selectOption(idDoMembro('moderacao_teste'))
    await page.locator('#au-period').selectOption('tudo')
    await page.locator('#au-kind').selectOption(tipo)
    await page.waitForFunction((t) => document.querySelector('#au-count').textContent === t && document.querySelector('.au-item[aria-haspopup]'), pt(n))
  }
  await filtrar('recusa', recusas.length)
  const antes = consultas('dono_teste')
  await page.locator('.au-item').nth(9).click()
  await esperarFicha(page, recusas[9])
  igual('a 10ª decisão abre a ocorrência dela', [await lugarNaFicha(page), ultimaConsulta('dono_teste')], [`Ficha 10 de ${pt(recusas.length)}`, idDe(recusas[9])])
  const topo = await page.locator('#sheet .au-decision').textContent()
  conferir('com a decisão e quem decidiu no topo', topo.includes('Análise recusada') && topo.includes(nomeDoMembro('moderacao_teste')), topo)
  await page.locator('#nextrec').click()
  await esperarFicha(page, recusas[10])
  igual('Próxima atravessa a página do histórico', [await lugarNaFicha(page), await page.locator('.au-nav').textContent().then((t) => /Página 1 de/.test(t))], [`Ficha 11 de ${pt(recusas.length)}`, true])
  await page.locator('#prevrec').click()
  await esperarFicha(page, recusas[9])
  igual('cada ficha do histórico grava uma consulta', consultas('dono_teste') - antes, 3)
  await page.locator('#back-member').click()
  await page.locator('#sheet').waitFor({ state: 'detached' })
  igual('fechar volta à página 1, com o foco na 10ª', await page.evaluate(() => [...document.querySelectorAll('.au-item')].indexOf(document.activeElement)), 9)
  await page.locator('#au-next').click()
  await page.waitForFunction(() => /Página 2 de/.test(document.querySelector('.au-nav').textContent))
  await page.locator('.au-item').first().click()
  await esperarFicha(page, recusas[10])
  await page.locator('#prevrec').click()
  await esperarFicha(page, recusas[9])
  igual('da página 2, Anterior volta para a 10ª', await lugarNaFicha(page), `Ficha 10 de ${pt(recusas.length)}`)
  await fecharFicha(page)
  const aprovacoes = decisoes('aprovacao')
  await filtrar('aprovacao', aprovacoes.length)
  await page.locator('.au-item').first().click()
  await esperarFicha(page, aprovacoes[0])
  igual('a aprovação abre a ocorrência aprovada', ultimaConsulta('dono_teste'), fila[11])
  await fecharFicha(page)
  await depoisDeRecarregar({ page, recusas, aprovacao: aprovacoes[0], contexto, base })

  // Uma exportação, com os nomes do painel, na linha e no detalhe.
  const pedida = await rpc(page, 'admin_exportacao_registrar', { p_operacao: randomUUID(), p_area: 'lista', p_tipo: 'all', p_formato: 'csv', p_filtros: {}, p_fase: 'solicitada', p_linhas: null })
  if (pedida.erro) conferir('registrar a exportação', false, pedida.erro)
  await page.reload()
  await page.locator('.au-item').first().waitFor()
  await page.locator('#au-kind').selectOption('exportacao')
  await page.waitForFunction(() => [...document.querySelectorAll('.au-item strong')].every((s) => s.textContent.startsWith('Exportação')) && document.querySelector('.au-alvo')?.textContent.includes('CSV'))
  const EXPORTADA = 'Central de ocorrências · Ocorrências detalhadas · CSV'
  igual('a exportação diz a tela, o conteúdo e o formato', [(await page.locator('.au-item small').first().textContent()).endsWith(' · ' + EXPORTADA), await page.locator('.au-alvo').textContent()], [true, EXPORTADA])
  await ctx.close()

  // Na lista, a recusada muda de aba.
  const lista = await contexto('gestao_teste')
  await abrir(lista.page, base, 'lista?de=2026-01-02&ate=2026-12-20')
  await totalDaTela(lista.page, 'lista')
  await buscarNaLista(lista.page, recusas[0])
  igual('a recusada conta na aba Recusadas', await lista.page.locator('[data-foco="aba-recusado"] b').textContent(), '1')
  await lista.ctx.close()
}

// A busca por protocolo depois de recarregar: com recusa, aprovação, recusa sem foto e nota.
async function depoisDeRecarregar({ page, recusas, aprovacao, contexto, base }) {
  const nota = `Nota do histórico ${randomUUID()}`
  const jo = naOrdem()[3]
  const autor = await contexto('gestao_teste')
  await abrir(autor.page, base, 'geral')
  const salva = await rpc(autor.page, 'admin_nota_adicionar', { p_problema: idDe(jo), p_texto: nota, p_operacao: randomUUID() })
  if (salva.erro) conferir('salvar a nota', false, salva.erro)
  await autor.ctx.close()

  const procurarNoHistorico = async (protocolo, acao) => {
    await page.reload()
    await page.locator('.au-item').first().waitFor()
    const chegou = page.waitForResponse((r) => r.url().endsWith('/rpc/admin_auditoria_listar') && r.request().postDataJSON().p_filtros.busca === protocolo)
    await page.locator('#au-query').fill(protocolo)
    await chegou
    await page.waitForFunction(({ t }) => [...document.querySelectorAll('.au-item small')].every((s) => s.textContent.endsWith(t)) && document.querySelector('.au-item'), { t: protocolo })
    return page.locator('.au-item', { hasText: acao }).first()
  }
  const estadoDoHistorico = () => page.evaluate(() => ({
    busca: document.querySelector('#au-query').value, conta: document.querySelector('#au-count').textContent, rolagem: window.scrollY,
    escolhida: [...document.querySelectorAll('.au-item')].findIndex((b) => b.getAttribute('aria-pressed') === 'true'),
  }))
  const comFoto = () => page.locator('#sheet button.photo').count()
  for (const [nome, protocolo, acao, sair, foto] of [
    ['recusa', recusas[0], 'Análise recusada', () => page.locator('#dismiss').click(), 1],
    ['aprovação', aprovacao, 'Análise aprovada', () => page.keyboard.press('Escape'), 1],
    ['recusa sem foto', recusas[1], 'Análise recusada', () => page.locator('#back-member').click(), 0],
  ]) {
    const item = await procurarNoHistorico(protocolo, acao)
    await page.evaluate(() => window.scrollTo(0, 60))
    const antes = consultas('dono_teste')
    await item.click()
    await esperarFicha(page, protocolo)
    const aberto = await estadoDoHistorico()
    conferir(`${nome}: a faixa diz a decisão gravada`, (await page.locator('#sheet .au-decision b').textContent()) === acao)
    igual(`${nome}: a foto, quando há`, await comFoto(), foto)
    igual(`${nome}: sem decidir nem punir por ali`, await page.locator('#sheet #decision, #sheet .decide button').count(), 0)
    await sair()
    await page.locator('#sheet').waitFor({ state: 'detached' })
    igual(`${nome}: fechar devolve busca, contagem, escolha e rolagem`, await estadoDoHistorico(), aberto)
    igual(`${nome}: a busca é o protocolo, e o foco volta à linha`, [aberto.busca, await item.evaluate((b) => b === document.activeElement)], [protocolo, true])
    igual(`${nome}: uma consulta gravada`, consultas('dono_teste') - antes, 1)
  }

  const item = await procurarNoHistorico(jo, 'Nota')
  const antes = consultas('dono_teste')
  await item.click()
  await page.locator('.au-extra p', { hasText: nota }).waitFor()
  igual('nota: o texto no detalhe, sem ficha e sem consulta', [await page.locator('#sheet').count(), await page.locator('#au-open').count(), consultas('dono_teste') - antes], [0, 0, 0])

  // O dono sempre vê as Ocorrências: a resposta "sem permissão" do servidor só existe aqui trocada no caminho.
  await page.route('**/rpc/admin_auditoria_ficha', async (rota) => {
    const r = await rota.fetch()
    const { decisao } = await r.json()
    return rota.fulfill({ response: r, json: { decisao, indisponivel: 'sem_permissao' } })
  })
  await (await procurarNoHistorico(recusas[2], 'Análise recusada')).click()
  await page.locator('#sheet .casebody', { hasText: 'Você não tem permissão para ver esta ficha.' }).waitFor()
  igual('sem Ocorrências no meio: fica a decisão, sem nada da ficha', [await page.locator('#sheet .au-decision b').textContent(), await comFoto()], ['Análise recusada', 0])
  await fecharFicha(page)
  await page.unroute('**/rpc/admin_auditoria_ficha')

  // Deixar de ser da equipe com a ficha aberta: o painel inteiro sai, com ela.
  await page.reload()
  await page.locator('.au-item').first().waitFor()
  await page.locator('#au-kind').selectOption('recusa')
  await page.locator('.au-item', { hasText: recusas[0] }).first().click()
  await esperarFicha(page, recusas[0])
  // O banco não deixa desativar o dono: a resposta é a que o servidor dá a quem foi desativado, trocada no caminho.
  for (const nome of ['admin_auditoria_ficha', 'admin_equipe_listar']) {
    await page.route(`**/rpc/${nome}`, (rota) => rota.fulfill({ status: 400, json: { code: 'P0001', message: 'membro_inativo', details: null, hint: null } }))
  }
  await page.route('**/rpc/admin_sessao', (rota) => rota.fulfill({ json: null }))
  await page.locator('#nextrec').click()
  await page.locator('#work > .estado-desativado').waitFor()
  igual('acesso perdido com a ficha aberta: nem ficha, nem histórico, nem menu', await page.evaluate(() => [document.querySelectorAll('#sheet, .au-item, aside nav a').length, document.body.textContent.includes('JO-')]), [0, false])
}

async function saida({ base, contas, contexto, guarda }) {
  // Uma ocorrência fora do que a conta seguinte vê ao entrar, com um texto que só existe aqui.
  const jo = naOrdem("p.criado_em < '2026-11-01' and exists (select 1 from public.relatos r where r.problema_id = p.id and r.foto_path is not null)")[0]
  const id = idDe(jo)
  const palavra = 'sigilo' + randomUUID().slice(0, 8)
  const escrita = `Nota ${randomUUID()}`
  const rascunho = `Rascunho ${randomUUID()}`
  guarda.lembrar('public.relatos', 'descricao', `problema_id = '${id}'`)
  sqlDescartavel(`update public.relatos set descricao = descricao || ' ${palavra}' where problema_id = '${id}'`)
  const noEndereco = `lista?de=2026-09-24&ate=2026-12-20&protocolo=${jo.slice(3)}`
  const segredos = { protocolo: jo, link: `protocolo=${jo.slice(3)}`, busca: palavra, nota: escrita, rascunho, foto: '/object/sign/', id }

  // Deixa a página com busca, ficha, foto, nota salva e rascunho desta conta.
  const encher = async (conta) => {
    const c = await contexto(conta)
    const { page } = c
    await abrir(page, base, 'geral')
    await totalDaTela(page, 'geral')
    await page.evaluate((h) => { location.hash = h }, noEndereco)
    await esperarFicha(page, jo)
    await fecharFicha(page)
    await buscarNaLista(page, palavra)
    await abrirDaLista(page, jo)
    await abaDaFicha(page, 'Notas')
    await page.locator('#draft textarea').fill(escrita)
    await page.locator('#draft button').click()
    await page.locator('#log article p', { hasText: escrita }).waitFor()
    await page.locator('#draft textarea').fill(rascunho)
    // Controle: a busca acha o que está à vista, e em cada um dos seis lugares.
    const comNotas = await procurar(page, segredos, c.falado)
    await abaDaFicha(page, 'Resumo')
    await page.locator('#sheet button.photo:not([aria-busy])').waitFor()
    const comFoto = await procurar(page, segredos, c.falado)
    igual(`${conta}: controle: nota, rascunho, busca e protocolo achados na página`, ['nota', 'rascunho', 'busca', 'protocolo'].map((s) => comNotas[s] ?? []), Array(4).fill(['pagina']))
    igual(`${conta}: controle: o endereço assinado da foto está só na página`, comFoto.foto, ['pagina'])
    await rpc(page, 'admin_sessao')
    return c
  }
  const vazio = async (nome, { page, falado }) => igual(nome, [await procurar(page, segredos, falado), await page.locator('dialog[open]').count()], [{}, 0])

  const c = await encher('gestao_teste')
  // Controle dos outros cinco lugares, com uma marca que não é dado de ninguém.
  const marca = 'controle-' + randomUUID()
  await c.page.evaluate((m) => {
    sessionStorage.setItem('x', m); localStorage.setItem('x', m); console.log(m)
    window.__volta = [history.state, location.href]
    history.replaceState({ x: m }, '', location.pathname + '?x=' + m + location.hash)
  }, marca)
  igual('controle: a busca enxerga endereço, history.state, armazenamentos e console', (await procurar(c.page, { marca }, c.falado)).marca, ['endereco', 'estado', 'sessionStorage', 'localStorage', 'console'])
  await c.page.evaluate(() => { sessionStorage.removeItem('x'); localStorage.removeItem('x'); history.replaceState(window.__volta[0], '', window.__volta[1]) })

  // Sair em outra aba do navegador, com a ficha aberta nesta.
  const outraAba = await c.nova()
  await abrir(outraAba, base, 'geral')
  await outraAba.locator('#sair').click()
  await outraAba.locator('#work > .estado-visitante').waitFor()
  await c.page.locator('#work > .estado-visitante').waitFor()
  await vazio('sair com a ficha aberta: nada fica', c)
  await outraAba.close()
  await trocarConta(c.page, await entrar(contas.moderacao_teste))
  await c.page.waitForFunction((n) => document.querySelector('.person-nome').textContent === n, nomeDoMembro('moderacao_teste'))
  await totalDaTela(c.page, 'lista')
  await vazio('a conta seguinte entra: nada da anterior', c)
  igual('com a busca vazia', await c.page.inputValue('#findcase'), '')
  await c.page.goBack()
  await c.page.waitForFunction(() => location.hash.startsWith('#geral'))
  await totalDaTela(c.page, 'geral')
  await vazio('Voltar: nada da anterior', c)
  await c.page.goForward()
  await c.page.waitForFunction(() => location.hash.startsWith('#lista'))
  await totalDaTela(c.page, 'lista')
  await vazio('Avançar: nada da anterior, nem a ficha pelo endereço', c)
  // A mesma ocorrência, aberta pela conta seguinte: a nota salva é da equipe; o rascunho, não.
  await c.page.evaluate((h) => { location.hash = h }, noEndereco)
  await esperarFicha(c.page, jo)
  await abaDaFicha(c.page, 'Notas')
  igual('na mesma ocorrência, a nota aparece e o rascunho não', [await c.page.locator('#log article p', { hasText: escrita }).count(), await c.page.locator('#draft textarea').inputValue()], [1, ''])
  await c.ctx.close()

  // Troca direta, com a ficha aberta pelo endereço (o protocolo está nele) e a resposta de admin_sessao presa: some
  // antes de o servidor responder.
  const d = await encher('gestao_teste')
  await fecharFicha(d.page)
  await d.page.evaluate((h) => { location.hash = h }, noEndereco)
  await esperarFicha(d.page, jo)
  await d.page.locator('#sheet button.photo:not([aria-busy])').waitFor()
  igual('controle: a ficha pelo endereço deixa o protocolo nele', (await procurar(d.page, segredos, d.falado)).link, ['endereco'])
  let soltar
  const preso = new Promise((ok) => { soltar = ok })
  let avisarPedido
  const pediu = new Promise((ok) => { avisarPedido = ok })
  await d.page.route('**/rpc/admin_sessao', async (rota) => { avisarPedido(); await preso; await rota.continue() })
  const entrou = trocarConta(d.page, await entrar(contas.moderacao_teste), { esperar: false })
  await comPrazo(pediu, 20000, 'troca de conta: admin_sessao não foi pedida')
  await vazio('troca direta: nada fica, antes da resposta do servidor', d)
  soltar()
  await entrou
  await d.page.waitForFunction((n) => document.querySelector('.person-nome').textContent === n, nomeDoMembro('moderacao_teste'))
  await totalDaTela(d.page, 'lista')
  await vazio('troca direta: nada da anterior na tela nova', d)
  await d.page.evaluate(() => history.go(-2)) // a visita à lista antes da ficha, e a Visão geral
  await d.page.waitForFunction(() => location.hash.startsWith('#geral'))
  await totalDaTela(d.page, 'geral')
  await vazio('troca direta e Voltar: nada da anterior', d)
  await d.ctx.close()

  // O endereço da ficha ficou para trás no histórico do navegador: o Voltar da conta seguinte chega nele.
  const e = await contexto('gestao_teste')
  await abrir(e.page, base, noEndereco)
  await esperarFicha(e.page, jo)
  await e.page.evaluate(() => { location.hash = 'geral' })
  await totalDaTela(e.page, 'geral')
  await rpc(e.page, 'admin_sessao')
  await trocarConta(e.page, await entrar(contas.moderacao_teste))
  await e.page.waitForFunction((n) => document.querySelector('.person-nome').textContent === n, nomeDoMembro('moderacao_teste'))
  await e.page.goBack()
  await e.page.waitForFunction(() => location.hash.startsWith('#lista'))
  await totalDaTela(e.page, 'lista')
  await vazio('Voltar até o endereço da ficha: ela não abre e o protocolo sai dele', e)
  await e.ctx.close()

  // Sair com o servidor sem responder e, depois, falhando: a tela e a sessão guardada somem nas duas abas do mesmo jeito.
  for (const [nome, responder] of [['sem resposta', null], ['com erro', (rota) => rota.fulfill({ status: 500, contentType: 'application/json', body: '{}' })]]) {
    const f = await contexto('gestao_teste')
    const naOutra = await f.nova()
    const abas = [['na aba da ficha', f.page], ['na aba em que se saiu', naOutra]]
    let largar
    const preso = new Promise((ok) => { largar = ok })
    let pedidos = 0
    await f.ctx.route('**/auth/v1/logout*', async (rota) => { pedidos++; if (responder) return responder(rota); await preso; await rota.abort() })
    await abrir(f.page, base, noEndereco)
    await esperarFicha(f.page, jo)
    await abrir(naOutra, base, 'geral')
    await naOutra.locator('#sair').click()
    const comoFicou = async (quando) => {
      for (const [aba, page] of abas) {
        const visitante = await page.locator('#work > .estado-visitante').waitFor({ timeout: 5000 }).then(() => true, () => false)
        const guardada = await page.evaluate(() => Object.keys(localStorage).some((k) => k.endsWith('-auth-token')))
        igual(`saída ${nome}, ${quando}, ${aba}: visitante, sem sessão guardada e nada da conta`, [visitante, guardada, await procurar(page, segredos, f.falado), await page.locator('dialog[open]').count()], [true, false, {}, 0])
      }
    }
    await comoFicou('logo depois do clique')
    igual(`saída ${nome}: o servidor foi avisado`, pedidos, 1)
    largar()
    for (const [, page] of abas) await page.reload()
    await comoFicou('ao recarregar')
    await f.ctx.close()
  }
}

// ----- o perfil da Comunidade -----
async function perfil({ base, contexto }) {
  const doPerfil = (conta) => contarNo(`select count(*) from app.admin_auditoria where acao = 'consulta' and objeto_tipo = 'perfil' and ${eDe(conta)}`)
  const diretorio = (page) => page.locator('#directory:not([aria-busy]) tr[data-member]').first().waitFor()
  const pronto = (page) => page.locator('#member .member-content:not([aria-busy])').waitFor()
  const aba = async (page, nome) => { await page.locator('#member .case-tabs button', { hasText: nome }).click(); await pronto(page) }
  const nomeNoPerfil = (page) => page.locator('#member-title').textContent()
  const evento = (page) => page.evaluate(() => document.activeElement?.dataset.event ?? '')
  const daConta = (sql) => contarNo(sql)
  const desde = "((now() at time zone 'America/Sao_Paulo')::date - 364)::timestamp at time zone 'America/Sao_Paulo'"
  const { ctx, page } = await contexto('gestao_teste')
  await abrir(page, base, 'comunidade')
  await diretorio(page)
  const listar = async (p) => (await rpc(page, 'admin_comunidade_listar', { p_filtros: {}, p_ordem: 'participativos', p_pagina: p })).data
  const [um, dois] = [await listar(1), await listar(2)]
  await page.locator('#directory .case-tabs button', { hasText: 'Mais participativos' }).click()
  await page.locator(`tr[data-member="${um.itens[9].conta_id}"]`).waitFor()
  igual('o diretório, na ordem do servidor', await page.locator('tr[data-member]').evaluateAll((l) => l.map((t) => t.dataset.member)), um.itens.map((c) => c.conta_id))

  // Abrir pelo teclado, andar para a outra página do diretório e voltar com o foco na linha certa.
  let antes = doPerfil('gestao_teste')
  await page.locator(`tr[data-member="${um.itens[9].conta_id}"] .member-name`).focus()
  await page.keyboard.press('Enter')
  await pronto(page)
  const conta = um.itens[9]
  igual('os relatos do perfil são os da tabela', numeroDe(await page.locator('#member [data-stat=relatos] strong').textContent()), daConta(`select count(*) from public.relatos where usuario_id = '${conta.conta_id}' and criado_em >= ${desde}`))
  for (const t of ['Atividades', 'Emblemas', 'Moderação', 'Resumo']) await aba(page, t)
  igual('uma consulta por perfil aberto, em qualquer aba', doPerfil('gestao_teste') - antes, 1)
  await aba(page, 'Atividades')
  await page.locator('#member [data-which=apoios]').click()
  await pronto(page)
  await page.locator('#member .member-footer button', { hasText: 'Próximo' }).click()
  await page.waitForFunction((n) => document.querySelector('#member-title').textContent === n, dois.itens[0].apelido)
  await pronto(page)
  igual('a próxima pessoa: posição, mesma aba, mesmo filtro e foco no nome', [await page.locator('#member .member-footer small').textContent(), await page.locator('#member .case-tabs [aria-pressed=true]').textContent(), await page.locator('#member [data-which=apoios]').getAttribute('aria-pressed'), await page.evaluate(() => document.activeElement.id)],
    [`11 de ${pt(um.total)} perfis`, 'Atividades', 'true', 'member-title'])
  igual('andar grava uma consulta', doPerfil('gestao_teste') - antes, 2)
  await page.keyboard.press('Escape')
  await page.locator('#member').waitFor({ state: 'detached' })
  igual('fechar: o diretório na página dela, e o foco na linha', [await focoAtual(page), (await paginaDaLista(page))[0]], ['abrir-' + dois.itens[0].conta_id, 2])

  // A ficha, a partir do 20º apoio: atravessa a página das atividades e volta ao mesmo lugar.
  await page.locator('#directory [data-foco=anterior]').click()
  await page.locator(`tr[data-member="${um.itens[0].conta_id}"]`).click()
  await pronto(page)
  await page.locator('#member [data-stat=apoios]').click()
  await pronto(page)
  const apoios = [1, 2].map((p) => rpc(page, 'admin_perfil_atividades', { p_usuario: um.itens[0].conta_id, p_tipo: 'apoios', p_pagina: p }))
  const [p1, p2] = (await Promise.all(apoios)).map((r) => r.data)
  if (!p2.itens.length) throw new ErroCurto('A conta mais participativa não tem duas páginas de apoios.')
  antes = consultas('gestao_teste')
  const perfisAntes = doPerfil('gestao_teste')
  const jo = (a) => 'JO-' + String(a.protocolo).padStart(5, '0')
  await page.locator(`#member [data-event="${p1.itens[19].evento}"]`).click()
  await esperarFicha(page, jo(p1.itens[19]))
  igual('a ficha diz de quem e o quê, a posição, e não traz decisão', [await page.locator('#sheet .activity-source b').textContent(), await lugarNaFicha(page), await page.locator('#sheet #review-box, #sheet #devolucao').count()],
    [`${um.itens[0].apelido} · apoiou o relato`, `20 de ${pt(p1.total)}`, 0])
  await page.locator('#nextrec').click()
  await esperarFicha(page, jo(p2.itens[0]))
  igual('Próxima atravessa a página das atividades', await lugarNaFicha(page), `21 de ${pt(p1.total)}`)
  await page.locator('#back-member').click()
  await page.locator('#sheet').waitFor({ state: 'detached' })
  igual('Voltar ao perfil: mesma pessoa, aba, filtro, página e foco', [await nomeNoPerfil(page), await page.locator('#member .case-tabs [aria-pressed=true]').textContent(), await page.locator('#member [data-which=apoios]').getAttribute('aria-pressed'), (await page.locator('#member .footcase > span').textContent()).split('–')[0], await evento(page)],
    [um.itens[0].apelido, 'Atividades', 'true', '21', p2.itens[0].evento])
  igual('duas fichas, duas consultas, e nenhuma nova do perfil', [consultas('gestao_teste') - antes, doPerfil('gestao_teste') - perfisAntes], [2, 0])

  // A resposta de uma pessoa chega quando outra já está à vista.
  let soltar
  const presa = new Promise((ok) => { soltar = ok })
  await page.locator('#member .close').click()
  await page.route('**/rpc/admin_perfil', async (rota) => { if (rota.request().postDataJSON().p_usuario === um.itens[1].conta_id) await presa; await rota.continue().catch(() => {}) })
  await page.locator(`tr[data-member="${um.itens[1].conta_id}"]`).click()
  await page.locator('#member .member-footer button', { hasText: 'Próximo' }).click()
  await pronto(page)
  soltar()
  await page.waitForTimeout(500)
  igual('a resposta atrasada não pinta outra pessoa', [await nomeNoPerfil(page), numeroDe(await page.locator('#member [data-stat=relatos] strong').textContent())], [um.itens[2].apelido, um.itens[2].relatos])
  await page.unroute('**/rpc/admin_perfil')
  await ctx.close()

  // A permissão sai com o perfil aberto.
  const m = await contexto('moderacao_teste')
  await abrir(m.page, base, 'comunidade')
  await diretorio(m.page)
  await m.page.locator('#directory .member-name').first().click()
  await pronto(m.page)
  const quem = await nomeNoPerfil(m.page)
  const letra = (v) => sqlDescartavel(`update app.admin_permissoes set ler = ${v} where area = 'comunidade' and membro_id = '${idDoMembro('moderacao_teste')}'`)
  letra(false)
  try {
    await m.page.locator('#member .case-tabs button', { hasText: 'Emblemas' }).click()
    await m.page.locator('#member').waitFor({ state: 'detached' })
    await m.page.waitForFunction(() => location.hash !== '#comunidade' && document.querySelector('aside nav a.active'))
    igual('sem a Comunidade: o perfil fecha, a tela sai e o nome não fica', [await m.page.locator('nav [href="#comunidade"]').count(), (await m.page.locator('body').textContent()).includes(quem)], [0, false])
  } finally { letra(true) }
  await m.ctx.close()

  // Os caminhos para a Moderação e as Penalidades, com o caso de cada uma.
  await CENARIO.criar()
  try {
    const g = await contexto('gestao_teste')
    await g.page.clock.setFixedTime(new Date(AGORA_FIXA_ISO))
    const abrirConta = async (apelido) => {
      await abrir(g.page, base, 'comunidade')
      await g.page.locator('#member-query').fill(apelido)
      await g.page.waitForFunction((id) => { const l = document.querySelectorAll('tr[data-member]'); return l.length === 1 && l[0].dataset.member === id }, idDaConta(apelido))
      await g.page.locator('#directory .member-name').click()
      await pronto(g.page)
      await aba(g.page, 'Moderação')
    }
    await abrirConta('carro_rapido')
    await g.page.locator('#go-trip').click()
    await g.page.locator('#point-map canvas').first().waitFor()
    igual('Ver trecho: a aba Mapa, no dia do alerta', [await g.page.locator('#member .case-tabs [aria-pressed=true]').textContent(), await g.page.locator('#point-day option:checked').textContent()], ['Mapa', '21/12/2026 · Dia do alerta'])
    await aba(g.page, 'Moderação')
    await g.page.locator('#go-queue').click()
    await g.page.locator(`.qtable tr[data-review="conta:${idDaConta('carro_rapido')}"]`).waitFor()
    igual('Analisar na moderação: a fila, só com a conta', [new URL(g.page.url()).hash.split('?')[0], await g.page.locator('.qtable tbody tr').count()], ['#moderacao', 1])
    await abrirConta('segunda_vez')
    await g.page.locator('#member .manage-pen').click()
    await g.page.locator('.penalties tbody tr').first().waitFor()
    igual('Consultar penalidades: só as da conta', [new URL(g.page.url()).hash, await g.page.locator('.penalties tbody tr').count()], ['#penalidades', 1])
    await g.ctx.close()
  } finally { await CENARIO.apagar() }
}

// ----- o livro de emblemas e a página Eu, da mesma conta -----
// Nas duas telas: { nome: [nível, [[quanto tem, quanto falta alcançar], …]] }. No emblema de conquista única a página Eu não mostra metas.
const doPainel = (l) => Object.fromEntries(l.map((a) => {
  const [nivel, conta] = [...a.querySelectorAll('small')].map((s) => s.textContent)
  const n = (t) => Number(t.replace(/\./g, ''))
  const partes = /^([\d.]+) de ([\d.]+)(?: · ([\d.]+)\/([\d.]+) \S+)?$/.exec(conta)
  const unica = nivel === 'Conquista única'
  return [a.querySelector('h4').textContent, [unica ? 1 : Number(/^Nível (\d)$/.exec(nivel)?.[1] ?? 0), partes ? [[partes[1], partes[2]], [partes[3], partes[4]]].filter(([x]) => x).map((x) => x.map(n)) : conta]]
}))
const daPaginaEu = (l) => Object.fromEntries(l.map((b) => {
  const n = (t) => Number(t.replace(/\./g, ''))
  const metas = [...b.querySelectorAll('.conta')].map((c) => { const [, x, y] = /^([\d.]+) de ([\d.]+) /.exec(c.textContent) ?? /^([\d.]+) .* · meta de ([\d.]+)$/.exec(c.textContent); return [n(x), n(y)] })
  return [b.querySelector('.nomeSelo').textContent, [Number(/cor(\d)/.exec(b.querySelector('.tag').className)[1]), metas.length ? metas : b.querySelector('.feito').textContent]]
}))
async function emblemas({ base, contexto }) {
  // A mais participativa, a de níveis mais altos, e uma sem nenhum relato publicado.
  const contas = JSON.parse(sqlDescartavel(`with e as (select p.id, p.apelido, sum(d.nivel) s, max(d.nivel) m, sum(d.total) t, max(d.nivel) filter (where d.codigo = 'primeiro_relato') pr
    from public.perfis p cross join lateral app.emblemas_de(p.id) d where p.apelido like 'conta\\_%' and not p.banido group by 1, 2)
    select json_agg(distinct jsonb_build_object('id', id, 'apelido', apelido)) from ((select * from e order by t desc, id limit 1) union all (select * from e order by m desc, s desc, id limit 1) union all (select * from e where pr = 0 order by t desc, id limit 1)) x`))
  conferir('há contas diferentes para comparar', contas.length >= 2, contas.length)
  const g = await contexto('gestao_teste')
  let [concluidos, comMeta, semNada] = [0, 0, 0]
  for (const c of contas) {
    await abrir(g.page, base, 'comunidade')
    await g.page.locator('#member-query').fill(c.apelido)
    await g.page.locator(`tr[data-member="${c.id}"] .member-name`).click()
    await g.page.locator('#member .member-content:not([aria-busy])').waitFor()
    await g.page.locator('#member [data-mtab=emblemas]').click()
    await g.page.locator('#member .badge-book article').first().waitFor()
    const livro = await g.page.locator('#member .badge-book article').evaluateAll(doPainel)
    const sessao = sessaoDoMorador(c.id)
    const m = await contexto('morador', { sessao })
    // As contas da semente não existem no Auth: só a pergunta "quem é" é respondida aqui. O perfil e os emblemas vêm do servidor.
    await m.page.route('**/auth/v1/user', (rota) => rota.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(sessao.user) }))
    // Abrir o app como morador reservaria as conquistas dele para a comemoração (grava em app.conquistas_exibicao). Aqui não há nenhuma nova.
    await m.page.route('**/rest/v1/rpc/minhas_conquistas_novas', (rota) => rota.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '[]' }))
    await m.page.goto(base + '#/eu?emblemas')
    await m.page.locator('#lista .selo').first().waitFor()
    const eu = await m.page.locator('#lista .selo').evaluateAll(daPaginaEu)
    await m.ctx.close()
    igual(`${c.apelido}: os 13 emblemas`, [Object.keys(livro).length, Object.keys(eu).length], [13, 13])
    // O que cada tela escreve onde não há meta a mostrar: conta como o mesmo estado.
    const comum = ([nivel, metas], nome) => [nivel, nome === 'Primeiro relato' ? 'única' : typeof metas === 'string' ? 'completo' : metas]
    const lado = (x) => Object.fromEntries(Object.entries(x).sort(([a], [b]) => a.localeCompare(b)).map(([nome, v]) => [nome, comum(v, nome)]))
    igual(`${c.apelido}: o livro do painel e a página Eu, nível e progresso`, lado(livro), lado(eu))
    for (const [nivel, metas] of Object.values(eu)) { if (nivel === 3) concluidos++; if (Array.isArray(metas) && metas[0][0]) comMeta++; if (!nivel) semNada++ }
  }
  conferir('a comparação passou por emblemas completos, sem nível e com progresso no meio', concluidos > 0 && comMeta > 0 && semNada > 0, { concluidos, comMeta, semNada })
  await g.ctx.close()
}

// ----- a decisão, por papel -----
async function decisao({ base, contexto }) {
  await CENARIO.criar()
  try {
    const publicacao = idDoCaso('divididas')
    const jo = 'JO-' + sqlDescartavel(`select protocolo from public.problemas where id = '${publicacao}'`)
    const joDevolver = 'JO-' + sqlDescartavel(`select protocolo from public.problemas where id = '${idDoCaso('devolver')}'`)
    const conta = idDaConta('carro_rapido')
    const escolhas = (page) => page.locator('#review-box [data-escolha]').evaluateAll((l) => l.map((b) => b.dataset.escolha))
    const fichaLida = (page) => page.locator('#sheet .casebody:not([aria-busy])').waitFor()
    for (const quem of ['dono_teste', 'gestao_teste', 'moderacao_teste', 'personalizado_teste', 'analise_teste', 'consulta_teste']) {
      const m = quem === 'dono_teste' ? null : matrizDe(quem)
      const tem = (area, letra) => !m || (m[area] ?? '').includes(letra)
      const [ve, decide, vePenas, pune] = [tem('moderacao', 'R'), tem('moderacao', 'W'), tem('penalidades', 'R'), tem('penalidades', 'W')]
      const { ctx, page } = await contexto(quem)
      await page.clock.setFixedTime(new Date(AGORA_FIXA_ISO))
      // A mesma ocorrência, pela lista: a revisão só existe para quem vê a Moderação; os botões, para quem altera.
      await abrirLista(page, base)
      await buscarNaLista(page, jo)
      await abrirDaLista(page, jo)
      igual(`${quem}: a revisão na ficha da ocorrência`, await page.locator('#review-box .signal').count() > 0, ve)
      igual(`${quem}: as decisões na ficha da ocorrência`, await escolhas(page), decide ? ['aprovar', 'recusar'] : [])
      await fecharFicha(page)
      // A devolução aos moradores: a caixa é de quem vê Penalidades; o botão, de quem altera; a leitura, só de quem vê.
      const leituras = []
      page.on('request', (r) => { if (r.url().endsWith('/rpc/admin_devolucao_ocorrencia') && r.method() === 'POST') leituras.push(1) })
      await buscarNaLista(page, joDevolver)
      await abrirDaLista(page, joDevolver)
      if (vePenas) await page.locator('#devolucao .signal').waitFor()
      else await page.waitForLoadState('networkidle')
      igual(`${quem}: a devolução na ficha: caixa, botão e leitura`, [await page.locator('#devolucao .signal').count(), await page.locator('#devolucao .btn', { hasText: 'Devolver aos moradores' }).count(), leituras.length], [Number(vePenas), Number(pune), Number(vePenas)])
      await fecharFicha(page)
      igual(`${quem}: Moderação e Penalidades no menu`, [await page.locator('nav [href="#moderacao"]').count(), await page.locator('nav [href="#penalidades"]').count()], [Number(ve), Number(vePenas)])
      if (ve) {
        await abrir(page, base, 'moderacao')
        await abrirDaFila(page, 'conta:' + conta, 'carro_rapido')
        await fichaLida(page)
        await page.waitForFunction(() => !document.querySelector('.penalidade')?.textContent.includes('Conferindo'))
        igual(`${quem}: as decisões na ficha da conta, e as sanções`, [await escolhas(page), await page.locator('.sanctions .pause-user').count(), await page.locator('.sanctions .refuse').count()],
          [[...(decide ? ['liberar', 'manter'] : []), ...(pune ? ['suspender', 'banir'] : [])], pune ? 1 : 0, pune ? 1 : 0])
        await fecharFicha(page)
      }
      if (vePenas) {
        await abrir(page, base, 'penalidades')
        await page.locator('.penalties tbody tr').first().waitFor()
        const linhas = await page.locator('.penalties tbody tr').count()
        igual(`${quem}: Reverter em cada linha, ou em nenhuma`, await page.locator('.penalties .btn', { hasText: 'Reverter' }).count(), pune ? linhas : 0)
      }
      await ctx.close()
    }
  } finally { await CENARIO.apagar() }
}

// Por último: só as duas mexem no relógio.
const PARTES = { navegacao, foto, nota, acompanhamento, historico, saida, perfil, emblemas, decisao }

export const e4 = (so) => rodarPartes(contador, PARTES, so, { criar() {}, apagar: CENARIO.apagar })

if (ehPrincipal(import.meta.url)) {
  rodar(async () => {
    const so = process.argv.slice(2)
    if (so.some((p) => !PARTES[p])) throw new ErroCurto(`Partes: ${Object.keys(PARTES).join(', ')}`)
    const r = await e4(so.length ? so : undefined)
    console.log(`E4 (lista, ficha e perfil): ${r.total} conferências, ${r.falhas.length} falhas. ${JSON.stringify(r.porParte)}`)
    if (r.falhas.length) throw new ErroCurto('E4 reprovou.')
  })
}
