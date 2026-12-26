// admin-v1:e5 — E5 (Estatísticas e recorrências): as quatro abas, contra a pilha descartável.
// 1. Os números, as situações, a grade e os pares contados direto nas tabelas, sem as funções do painel; a distância é a do PostGIS.
// 2. Comparar períodos: outra referência, sem comparação e o motivo; trocar de indicador ou voltar de Ocorrências não perde a análise.
// 3. Um lugar só da prova, com a resposta conhecida: o conserto mais recente dentro do raio e não o mais perto, outro conserto escolhido,
//    as duas fichas sem perder o par, só fora do raio, 150 m, outra categoria e o mesmo dia.
// 4. O arquivo leva o par automático, também com outro conserto na tela, e a tela diz isso.
// 5. Resposta atrasada, tempo esgotado e clique durante a leitura.
// 6. Sem o Mapa as Estatísticas não trazem ponto nenhum; sem Ocorrências as fichas não abrem; sem Estatísticas, no meio, a tela sai.
// 7. Voltar e Avançar do navegador, por todas as áreas: cada endereço mostra a tela dele, com os filtros, e é pintado uma vez só.
// O que a prova cria tem protocolo acima da semente: CENARIO.apagar tira, também depois de uma execução interrompida.
// Para rodar só algumas partes: node e5-recorrencias.mjs numeros par
import { CENARIO, ULTIMO_PROTOCOLO } from '../casos-moderacao.mjs'
import { ehPrincipal, ErroCurto, lit, rodar, sqlDescartavel } from '../comum.mjs'
import {
  abrir, baixarPelaTela, contarNo, criarConferencia, eDe, esperarFicha, fecharFicha, idDoMembro, lerCSV, linhas, lugarNaFicha, numeroDe, rodarPartes, SITUACAO, ultimaExportacao,
} from './apoio.mjs'

const contador = criarConferencia()
const { conferir, igual } = contador
const [DE, ATE, REF_DE, REF_ATE] = ['2026-11-23', '2026-12-22', '2026-10-24', '2026-11-22']
const dia = (c) => `(${c} at time zone 'America/Sao_Paulo')::date`
const entre = (de, ate) => `${dia('p.criado_em')} between '${de}' and '${ate}' and ${SITUACAO} <> 'recusado'`

// Os pares de um período, por força bruta: [dentro, fora, todos].
const paresDe = (raio, de, ate, mais = 'true') => sqlDescartavel(`with n as (
    select p.id, (select min(round(st_distance(a.ponto, p.ponto)::numeric, 2)) from public.problemas a join public.ciclos c on c.problema_id = a.id
       where a.categoria = p.categoria and a.id <> p.id and st_dwithin(a.ponto, p.ponto, 101) and ${dia('c.fim')} < ${dia('p.criado_em')}
         and a.analise_recusada_em is null and not (a.status = 'expirado' and a.publicado_em is not null)) as perto
      from public.problemas p where ${entre(de, ate)} and ${mais})
  select count(*) filter (where perto <= ${raio}) || '|' || count(*) filter (where perto > ${raio} and perto <= 100) || '|' || count(*) filter (where perto <= 100) from n`).split('|').map(Number)

// ===== a tela =====
const hash = (f = {}) => `estatisticas?${new URLSearchParams({ de: DE, ate: ATE, ...f })}`
const pronta = (page) => page.waitForFunction(() => document.querySelector('.stat-note')?.textContent && !document.querySelector('#insights [aria-busy=true]') && !document.querySelector('#insights .estado-carregando'))
const aba = async (page, i) => { await page.locator(`[data-stat-tab="${i}"]`).click(); await pronta(page) }
const irPara = async (page, base, f) => { await abrir(page, base, hash(f)); await pronta(page) }
async function irAosPares(page, base, f) {
  await irPara(page, base, f)
  await aba(page, 3)
}
const totais = (page) => page.locator('#repeat-summary strong').allTextContents().then((l) => l.map(numeroDe))
const daReferencia = (page) => page.locator('#repeat-summary small').allTextContents().then((l) => l.map((t) => numeroDe(t.replace(/^\D+/, ''))))
const raio = async (page, r) => { await page.locator('#repeat-radius').selectOption(String(r)); await pronta(page) }
const doPar = (page) => page.locator('.pair-summary').textContent()
const lados = (page) => page.locator('.point-facts').evaluate((e) => [...e.children].map((c) => c.textContent.match(/JO-\d+/)[0]))
const ouvir = (page, nome) => { const l = []; page.on('request', (r) => { if (r.url().endsWith('/rpc/' + nome)) l.push(r.postDataJSON()) }); return l }

// ===== o lugar da prova: um bairro sem nenhuma ocorrência na semente e um ponto a mais de 300 m de todas =====
const P = Object.fromEntries(['perto', 'recente', 'nova', 'nova_fora', 'de_60m', 'nova_150', 'de_150m', 'nova_categoria', 'mesmo_dia', 'nova_mesmo_dia'].map((n, i) => [n, ULTIMO_PROTOCOLO + 1 + i]))
const jo = (n) => 'JO-' + P[n]
let bairro
function criar() {
  // nome, categoria, metros da base, registro, conserto
  const casos = [
    ['perto', 'buraco', 3, '2026-08-01', '2026-10-01'], ['recente', 'buraco', 12, '2026-09-01', '2026-11-10'], ['nova', 'buraco', 0, '2026-12-10', null],
    ['nova_fora', 'mato_alto', 0, '2026-12-11', null], ['de_60m', 'mato_alto', 60, '2026-09-01', '2026-11-11'],
    ['nova_150', 'iluminacao', 0, '2026-12-12', null], ['de_150m', 'iluminacao', 150, '2026-09-01', '2026-11-12'],
    ['nova_categoria', 'arvore', 0, '2026-12-13', null],
    ['mesmo_dia', 'lixo_entulho', 5, '2026-09-02', '2026-12-14'], ['nova_mesmo_dia', 'lixo_entulho', 0, '2026-12-14', null],
  ]
  bairro = Number(sqlDescartavel(`begin;
create temp table lugar on commit drop as select b.id, st_pointonsurface(b.geom)::geography as g from public.bairros b
 where b.geom is not null and not exists (select 1 from public.problemas p where p.bairro_id = b.id) and not exists (select 1 from public.problemas p where st_dwithin(p.ponto, st_pointonsurface(b.geom)::geography, 300)) order by b.id limit 1;
create temp table caso on commit drop as select gen_random_uuid() as id, v.*, st_project(l.g, v.m, radians(37)) as ponto, l.id as bairro from lugar l, (values
  ${casos.map(([n, c, m, criado, fim]) => `(${P[n]}, '${c}'::public.categoria, ${m}::float8, timestamptz '${criado} 10:00-03', ${fim ? `timestamptz '${fim} 10:00-03'` : 'null'})`).join(',\n  ')}) v(protocolo, cat, m, criado, fim);
insert into public.problemas (id, protocolo, categoria, ponto, bairro_id, status, criado_em, publicado_em, resolvido_em) select id, protocolo, cat, ponto, bairro, case when fim is null then 'aberto' else 'resolvido' end::public.status_problema, criado, criado, fim from caso;
insert into public.ciclos (problema_id, numero, inicio, fim, limiar_resolucao) select id, 1, criado, fim, case when fim is not null then 3 end from caso;
insert into public.relatos (problema_id, ciclo, usuario_id, categoria, ponto, descricao, criado_em) select c.id, 1, u.id, c.cat, c.ponto, 'Relato da prova das recorrências.', c.criado from caso c, auth.users u where u.email = 'cidadao_teste@teste.local';
select id from lugar;
commit;`).split(/\r?\n/).find((l) => /^\d+$/.test(l)))
  if (!bairro) throw new ErroCurto('E5: nenhum bairro livre para o cenário.')
}

// ===== partes =====
async function numeros({ base, contexto }) {
  const { ctx, page } = await contexto('gestao_teste')
  const leituras = ouvir(page, 'admin_estatisticas')
  await irPara(page, base)
  const total = (de, ate, mais = 'true') => contarNo(`select count(*) from public.problemas p where ${entre(de, ate)} and ${mais}`)
  const participantes = (de, ate) => contarNo(`select count(distinct r.usuario_id) from public.problemas p join public.relatos r on r.problema_id = p.id join public.perfis f on f.id = r.usuario_id and not f.excluido where ${entre(de, ate)}`)
  const cartao = async (k) => numeroDe(await page.locator(`[data-indicator="${k}"] strong`).textContent())
  igual('recebidas e participantes das tabelas', [await cartao('recebidos'), await cartao('participantes')], [total(DE, ATE), participantes(DE, ATE)])
  igual('as da referência', numeroDe((await page.locator('[data-indicator="recebidos"] small').textContent()).split('antes ')[1]), total(REF_DE, REF_ATE))
  const situacoes = await page.locator('[data-slice]').evaluateAll((l) => l.map((b) => [b.dataset.slice, b.querySelector('b').textContent]))
  igual('cada situação das tabelas', situacoes.map(([s, n]) => [s, numeroDe(n)]), situacoes.map(([s]) => [s, total(DE, ATE, `${SITUACAO} = '${s}'`)]))
  conferir('as situações somam o total', situacoes.reduce((n, [, x]) => n + numeroDe(x), 0) === total(DE, ATE))
  igual('nenhum texto de simulação', await page.getByText(/simulad/i).count(), 0)

  await page.locator('#stat-indicator').selectOption('taxa')
  igual('outro indicador não lê de novo', [await page.locator('[data-indicator="taxa"]').getAttribute('aria-pressed'), leituras.length], ['true', 1])
  // A série pelo teclado: do último ponto para o anterior.
  const ponto = () => page.locator('#bin-details').textContent()
  const antes = await ponto()
  await page.locator('[data-foco="serie"]').focus()
  await page.keyboard.press('ArrowLeft')
  const depois = await ponto()
  conferir('a seta muda o ponto da série', depois !== antes && depois.startsWith('21 dez'), depois)
  igual('dia a dia, nenhum intervalo parcial', await page.locator('#trend-partial').isVisible(), false)
  await page.locator('#bin-size').selectOption('7')
  await pronta(page)
  igual('de 7 em 7, o primeiro intervalo é dito sem levar o cursor até ele', [await page.locator('#trend-partial').textContent(), await page.locator('#trend-partial').isVisible(), (await ponto()).startsWith('16 dez – 22 dez')], ['23 nov – 24 nov · Intervalo parcial: 2 de 7 dias', true, true])
  await page.locator('#stats-map').click()
  await page.locator('[data-measure="rate"][aria-pressed="true"]').waitFor()
  const noEndereco = () => new URL(page.url()).hash.includes('medida')
  const vinda = noEndereco()
  await page.locator('[data-measure="total"]').click()
  igual('o Mapa abre na taxa, e a volta para "Quantidade" fica no endereço', [vinda, noEndereco()], [true, false])
  await irPara(page, base)

  await aba(page, 2)
  const celulas = await page.locator('[data-cell]').allTextContents()
  igual('a grade conta as tabelas, casa por casa', celulas.map(numeroDe), linhas(`select count(p.id) from generate_series(0, 6) d cross join generate_series(0, 7) f
    left join public.problemas p on extract(isodow from p.criado_em at time zone 'America/Sao_Paulo') = d + 1 and floor(extract(hour from p.criado_em at time zone 'America/Sao_Paulo') / 3) = f and ${entre(DE, ATE)} group by d, f order by d, f`).map(Number))
  igual('a grade é uma parada só do Tab', await page.locator('[data-cell][tabindex="0"]').count(), 1)
  await page.locator('[data-cell="0,0"]').focus()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  igual('a grade pelo teclado', [await page.locator('[data-cell="1,0"]').getAttribute('aria-pressed'), (await page.locator('#cell-info').textContent()).startsWith('Ter · 0h até 3h')], ['true', true])

  await aba(page, 3)
  for (const r of [25, 10, 100]) {
    await raio(page, r)
    igual(`pares até ${r} m, pela distância das tabelas`, [await totais(page), await daReferencia(page)], [paresDe(r, DE, ATE), paresDe(r, REF_DE, REF_ATE)])
  }
  await raio(page, 25)
  igual('blocos de 40', await page.locator('[data-pair]').count(), 40)
  const primeiros = await page.locator('[data-pair]').evaluateAll((l) => l.map((b) => b.dataset.pair))
  await page.locator('#repeat-items [data-offset="2"]').click()
  await pronta(page)
  const segundos = await page.locator('[data-pair]').evaluateAll((l) => l.map((b) => b.dataset.pair))
  igual('o segundo bloco não repete o primeiro, e o foco vai para ele', [segundos.length, segundos.filter((x) => primeiros.includes(x)).length, await page.evaluate(() => document.activeElement.dataset.pair)], [40, 0, segundos[0]])
  await ctx.close()
}

async function comparar({ base, contexto }) {
  const { ctx, page } = await contexto('gestao_teste')
  await irPara(page, base)
  const botao = page.locator('#compare-dates')
  igual('o período anterior, por padrão', await botao.textContent(), 'Comparar com 24 out – 22 nov')
  const aplicar = async (modo, refDe) => {
    await botao.click()
    await page.locator('dialog[open] #mode-b').selectOption(modo)
    if (refDe) await page.locator('dialog[open] #start-b').fill(refDe)
  }
  await aplicar('manual', '2026-11-20')
  igual('referência que encosta no período: não aplica, e diz por quê', [await page.locator('dialog[open] .primary').isDisabled(), (await page.locator('dialog[open] [role=status]').textContent()).startsWith('A referência precisa terminar antes do período principal')], [true, true])
  await page.locator('dialog[open] #start-b').fill('2026-09-01')
  await page.locator('dialog[open] .primary').click()
  await pronta(page)
  igual('outra referência: o botão e o número', [await botao.textContent(), numeroDe((await page.locator('[data-indicator="recebidos"] small').textContent()).split('antes ')[1])],
    ['Comparar com 01 set – 30 set', contarNo(`select count(*) from public.problemas p where ${entre('2026-09-01', '2026-09-30')}`)])
  await page.locator('[data-slice="resolvido"]').click()
  await page.locator('tr[data-record]').first().waitFor()
  await page.getByRole('link', { name: 'Voltar à análise' }).click()
  await pronta(page)
  igual('de Ocorrências, "Voltar à análise" traz a mesma comparação e nenhuma situação', [new URL(page.url()).hash.split('?')[0], await botao.textContent(), await page.locator('[data-slice]').count() > 2], ['#estatisticas', 'Comparar com 01 set – 30 set', true])
  await aplicar('off')
  await page.locator('dialog[open] .primary').click()
  await pronta(page)
  igual('sem comparação: nenhuma variação na tela', [await botao.textContent(), await page.locator('.stat-table th').allTextContents(), await page.locator('#insights').getByText(/^antes|[+-][\d,]+%|p\.p\./).count()], ['Comparar períodos', ['Indicador', '23/11/2026 – 22/12/2026'], 0])
  // Um lugar sem nada na referência é "Sem comparação", com o motivo, e nunca 0%.
  await irPara(page, base, { bairro: String(bairro) })
  await page.locator('.clear-report').click() // tira também o "sem comparação", que a tela guarda
  await irPara(page, base, { bairro: String(bairro) })
  const base0 = page.locator('[data-indicator="recebidos"] b')
  igual('referência zero: sem comparação, e por quê', [await base0.textContent(), await base0.getAttribute('title')], ['Sem comparação', 'Este indicador é zero na referência.'])
  const motivo = page.locator(`#${await page.locator('[data-indicator="recebidos"]').getAttribute('aria-describedby')}`)
  igual('o motivo também é texto à vista, e o cartão aponta para ele', [await motivo.isVisible(), /^Sem comparação · Ocorrências recebidas, .+\. Estes indicadores são zero na referência\.$/.test(await motivo.textContent())], [true, true])
  await ctx.close()
}

async function par({ base, contexto }) {
  const { ctx, page } = await contexto('gestao_teste')
  const f = { bairro: String(bairro) }
  const listas = ouvir(page, 'admin_recorrencias')
  await irAosPares(page, base, f)
  igual('um par dentro, um fora; 150 m, outra categoria e o mesmo dia não formam par', [await totais(page), paresDe(25, DE, ATE, `p.bairro_id = ${bairro}`)], [[1, 1, 2], [1, 1, 2]])
  igual('o automático é o conserto mais recente no raio, e não o mais perto', [await lados(page), await doPar(page)], [[jo('recente'), jo('nova')], '30 dias depois12 m · Dentro do raioEnquadrar'])
  const marcadores = page.locator('#repeat-map .recur-marker')
  await marcadores.nth(1).waitFor()
  igual('no mapa, A e B', await marcadores.allTextContents(), ['A', 'B'])

  const opcoes = page.locator('.repeat-choices select')
  await opcoes.waitFor()
  igual('os dois consertos, com o automático dito', await opcoes.locator('option').allTextContents(), [`10/11/2026 · 12 m · ${jo('recente')} (automático)`, `01/10/2026 · 3 m · ${jo('perto')}`])
  await opcoes.selectOption('1')
  const lidas = listas.length
  igual('outro conserto muda só a comparação', [await lados(page), await doPar(page), await totais(page), await page.locator('.recur-auto').isVisible()], [[jo('perto'), jo('nova')], '70 dias depois3 m · Dentro do raioEnquadrar', [1, 1, 2], true])

  // As duas fichas: A, a seguinte é B, e ao fechar o par e a escolha continuam.
  const consultas = () => contarNo(`select count(*) from app.admin_auditoria where acao = 'consulta' and objeto_tipo = 'ficha' and ${eDe('gestao_teste')}`)
  const antes = consultas()
  await page.locator('[data-original="0"]').click()
  await esperarFicha(page, jo('perto'))
  igual('a ficha do conserto escolhido', [await lugarNaFicha(page), await page.locator('#sheet .activity-source b').textContent()], ['1 de 2', 'A · Conserto em 01/10/2026'])
  await page.locator('#nextrec').click()
  await esperarFicha(page, jo('nova'))
  igual('a seguinte é a nova; cada uma grava uma consulta', [await lugarNaFicha(page), await page.locator('#sheet .activity-source b').textContent(), consultas() - antes], ['2 de 2', 'B · Novo relato em 10/12/2026', 2])
  await fecharFicha(page)
  igual('fechar não relê nem perde o par, e o foco volta', [listas.length, await lados(page), await opcoes.inputValue(), await page.evaluate(() => document.activeElement.dataset.original)], [lidas, [jo('perto'), jo('nova')], '1', '1'])
  await marcadores.first().click()
  await esperarFicha(page, jo('perto'))
  await fecharFicha(page)

  // O arquivo, com outro conserto na tela.
  await page.locator('#export').click()
  const doDialogo = async () => { const t = await page.locator('dialog[open]').textContent(); return [t.includes('O arquivo leva o par automático de cada ocorrência, e não o outro conserto escolhido na tela.'), t.includes('Referência de 24/10/2026 – 22/11/2026.')] }
  const ditos = [await doDialogo()]
  for (const tipo of ['insight-hours', 'all']) { await page.locator('dialog[open] #kind').selectOption(tipo); ditos.push(await doDialogo()) }
  igual('o diálogo fala do par automático só no arquivo de pares, e da referência só onde ela vai', ditos, [[true, true], [false, true], [false, false]])
  await page.locator('dialog[open] .close').click()
  const [cabecalho, ...dados] = lerCSV((await baixarPelaTela(page, { tipo: 'insight-points', formato: 'csv' })).bytes)
  const c = Object.fromEntries(cabecalho.map((h, i) => [h, i]))
  igual('o arquivo: um par, o automático, sem rua nem coordenada', [dados.map((l) => [l[c['Protocolo anterior']], l[c['Novo protocolo']], l[c['Distância (m)']], l[c['Dentro do raio']]]), cabecalho.filter((h) => /rua|via|latitude|longitude/i.test(h))], [[[jo('recente'), jo('nova'), '12', 'Sim']], []])
  const o = ultimaExportacao()
  igual('auditoria: o raio, o escopo e a ordem da tela', [o.area, o.tipo, o.fases, ...['raio', 'escopo', 'ordem'].map((k) => o.filtros[0][k])], ['estatisticas', 'insight-points', ['solicitada', 'concluida'], 25, 'dentro', 'recentes'])

  await raio(page, 10)
  igual('com raio de 10 m, só o mais perto está dentro', [await lados(page), await doPar(page)], [[jo('perto'), jo('nova')], '70 dias depois3 m · Dentro do raioEnquadrar'])
  await irAosPares(page, base, { ...f, categoria: 'mato_alto' })
  igual('só fora do raio: mostra, avisa e continua dizendo a distância', [await totais(page), await page.locator('.recur-troca').textContent(), await doPar(page)], [[0, 1, 1], 'Nenhum par até 25 m; mostrando todos até 100 m.', '30 dias depois60 m · Fora do raioEnquadrar'])
  for (const categoria of ['iluminacao', 'arvore', 'lixo_entulho']) {
    await irAosPares(page, base, { ...f, categoria })
    const vazio = await page.locator('#repeat-items').textContent()
    igual(`${categoria}: nenhum par, sem dizer que não houve problema de novo`, [await totais(page), vazio.startsWith('Nenhum par neste recorte.'), /reabrir a mesma ocorrência/.test(vazio), await page.locator('[data-pair]').count()], [[0, 0, 0], true, true, 0])
  }
  await ctx.close()
}

async function atrasos({ base, contexto }) {
  const { ctx, page } = await contexto('gestao_teste')
  await irAosPares(page, base)
  const certos = await totais(page)
  // 50 m demora; a pessoa já voltou a 25 m quando ele responde.
  let soltar
  const espera = new Promise((ok) => { soltar = ok })
  await page.route('**/rpc/admin_recorrencias', async (rota) => { if (rota.request().postDataJSON().p_raio === 50) await espera; await rota.continue().catch(() => {}) })
  await page.locator('#repeat-radius').selectOption('50')
  await page.waitForFunction(() => document.querySelector('.recur-view').getAttribute('aria-busy') === 'true')
  const antes = await doPar(page)
  await page.locator('[data-pair]').nth(3).click()
  await page.locator('[data-original="0"]').click()
  igual('clique durante a leitura não troca o par nem abre a ficha', [await doPar(page), await page.locator('#sheet').count()], [antes, 0])
  await page.locator('#export').click()
  igual('nem exporta o que ainda não chegou', [await page.locator('dialog[open]').count(), await page.locator('#toast').textContent()], [0, 'Espere a análise carregar para exportar.'])
  await raio(page, 25)
  soltar()
  await page.waitForTimeout(1500)
  igual('a resposta atrasada não pinta outro raio', [await totais(page), await page.locator('#repeat-summary [data-scope="dentro"] span').evaluate((e) => e.firstChild.textContent)], [certos, 'Dentro de 25 m'])
  await page.unroute('**/rpc/admin_recorrencias')

  // O banco corta a leitura longa com 57014: é erro, com nova tentativa.
  const cortada = (rota) => rota.fulfill({ status: 500, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ code: '57014', message: 'canceling statement due to statement timeout', details: null, hint: null }) })
  await page.route('**/rpc/admin_recorrencias', cortada)
  await raio(page, 100)
  const texto = await page.locator('.recur-panel').textContent()
  igual('tempo esgotado é erro, e nunca "nenhum par"', [texto.includes('O servidor demorou demais para responder. Tente de novo.'), /Nenhum par/.test(texto), await page.locator('#repeat-summary strong').allTextContents()], [true, false, ['—', '—', '—']])
  await page.unroute('**/rpc/admin_recorrencias')
  await page.getByRole('button', { name: 'Tentar novamente' }).click()
  await page.locator('[data-pair]').first().waitFor()
  await pronta(page)
  igual('tentar de novo lê o raio à vista', await totais(page), paresDe(100, DE, ATE))

  await aba(page, 0)
  await page.route('**/rpc/admin_estatisticas', cortada)
  await page.locator('[data-filter="c"]').selectOption('buraco')
  await page.getByText('O servidor demorou demais para responder.').waitFor()
  igual('na primeira aba, o erro tira o que era do filtro anterior', [await page.locator('.metric, .stat-table').count(), await page.locator('.stat-note').textContent()], [0, ''])
  await page.unroute('**/rpc/admin_estatisticas')
  await ctx.close()
}

async function permissoes({ base, contexto }) {
  const id = idDoMembro('analise_teste')
  const guardado = sqlDescartavel(`select json_agg(p) from app.admin_permissoes p where membro_id = ${lit(id)}`)
  const tirar = (area) => sqlDescartavel(`update app.admin_permissoes set ler = false, alterar = false, exportar = false where membro_id = ${lit(id)} and area = '${area}'`)
  try {
    tirar('mapa')
    const { ctx, page } = await contexto('analise_teste')
    const respostas = []
    page.on('response', (r) => { if (/\/rpc\/admin_(recorr|estat)/.test(r.url()) && r.request().method() === 'POST') respostas.push(r.text().catch(() => '')) })
    const blocos = []
    page.on('request', (r) => { if (/mapa-(par|base)|maplibre/.test(r.url())) blocos.push(r.url()) })
    await irAosPares(page, base, { bairro: String(bairro) })
    await page.locator('.repeat-choices select').waitFor()
    igual('sem o Mapa: o par, a distância e o motivo, sem o mapa', [await lados(page), await doPar(page), await page.locator('#repeat-map').isVisible(), await page.locator('.recur-sem-mapa').textContent(), await page.locator('#stats-map').count()],
      [[jo('recente'), jo('nova')], '30 dias depois12 m · Dentro do raio', false, 'O mapa das recorrências só aparece para quem tem acesso a Mapa.', 0])
    igual('o mapa nem é baixado', blocos, []) // a ficha de Ocorrências tem o mapa dela (lote 04)
    await page.locator('[data-original="1"]').click()
    await esperarFicha(page, jo('nova'))
    igual('a ficha abre e volta para as recorrências', await page.locator('#sheet #back-member').textContent(), 'Voltar às recorrências')
    await fecharFicha(page)
    const textos = await Promise.all(respostas)
    conferir('nenhuma resposta das Estatísticas traz ponto', textos.length >= 3 && !textos.some((t) => /"(lat|lng|latitude|longitude)":\s*-?\d/.test(t)), `${textos.length} respostas`)

    tirar('lista')
    await page.reload()
    await pronta(page)
    await irAosPares(page, base, { bairro: String(bairro) })
    igual('sem Ocorrências: o par aparece, sem botões, e nenhum caminho para a lista', [await page.locator('.point-facts button').count(), await lados(page)], [0, [jo('recente'), jo('nova')]])
    await page.locator('#export').click()
    igual('nem os arquivos de uma linha por ocorrência', await page.locator('dialog[open] #kind option').evaluateAll((l) => l.map((x) => x.value)), ['insight', 'insight-groups', 'insight-days', 'insight-hours'])
    await page.locator('dialog[open] .close').click()

    tirar('estatisticas')
    await page.locator('#repeat-radius').selectOption('50')
    await page.waitForFunction(() => location.hash !== '#estatisticas' && !document.querySelector('#insights') && document.querySelector('nav a.active'))
    igual('sem Estatísticas, no meio: a tela sai, com tudo o que era dela', [await page.locator('nav [href="#estatisticas"]').count(), (await page.locator('body').textContent()).includes(jo('nova'))], [0, false])
    await ctx.close()
  } finally {
    sqlDescartavel(`update app.admin_permissoes p set ler = v.ler, alterar = v.alterar, exportar = v.exportar from json_populate_recordset(null::app.admin_permissoes, ${lit(guardado)}::json) v where p.membro_id = v.membro_id and p.area = v.area`)
  }
}

// Cada volta é um endereço, a tela dele e um desenho só. O endereço muda antes do # (?camada=) ao abrir o Mapa: aí o navegador não avisa hashchange.
async function voltar({ base, contexto }) {
  const { ctx, page } = await contexto('dono_teste')
  // O que está à vista: a área do menu, o título, o modo do mapa e o bairro do filtro.
  const vista = () => page.evaluate(() => [
    document.querySelector('nav a.active')?.getAttribute('href') ?? null, document.querySelector('header h1').textContent,
    document.querySelector('[data-layer][aria-pressed=true]')?.dataset.layer ?? null, document.querySelector('[data-filter="b"]')?.closest('[hidden]') ? null : document.querySelector('[data-filter="b"]')?.value || null,
  ])
  const quieta = () => page.waitForFunction(() => document.querySelector('nav a.active') && !document.querySelector('#work [aria-busy=true], #work .estado-carregando'))
  // Cada desenho troca o conteúdo de #work uma vez.
  const contar = () => page.evaluate(() => { window.__desenhos = 0; window.__olho ??= new MutationObserver((l) => { window.__desenhos += l.length }); window.__olho.observe(document.querySelector('#work'), { childList: true }) })
  const mover = async (n) => {
    const antes = page.url()
    await contar()
    await page.evaluate((x) => { history.go(x) }, n)
    await page.waitForFunction((u) => location.href !== u, antes)
    await page.waitForTimeout(250) // um segundo desenho chegaria aqui
    await quieta()
    return [new URL(page.url()).search + new URL(page.url()).hash, await vista(), await page.evaluate(() => [window.__desenhos, scrollY, document.querySelectorAll('dialog').length])]
  }
  const visto = async () => [new URL(page.url()).search + new URL(page.url()).hash, await vista(), [1, 0, 0]]
  const passos = [
    () => abrir(page, base, 'geral'),
    () => page.getByRole('button', { name: /Mapa de calor/ }).click(),
    () => page.locator('nav [href="#lista"]').click(),
    () => page.locator('[data-filter="b"]').selectOption({ index: 2 }),
    () => page.locator('nav [href="#estatisticas"]').click(),
    () => page.locator('#stats-map').click(),
    ...['moderacao', 'penalidades', 'comunidade', 'relatorios', 'configuracoes', 'administradores'].map((t) => () => page.locator(`nav [href="#${t}"]`).click()),
    () => page.locator('#tm-history').click(),
    () => page.locator('nav [href="#geral"]').click(),
  ]
  const telas = []
  for (const p of passos) {
    await p()
    await page.waitForTimeout(250)
    await quieta()
    const v = await visto()
    if (telas.at(-1)?.[0] === v[0]) telas.pop() // um filtro não abre endereço
    telas.push(v)
  }
  conferir('o caminho passa por todas as áreas e pelos dois modos do Mapa', new Set(telas.map(([, [href, h1]]) => href + h1)).size === 11 && ['heat', 'areas'].every((m) => telas.some(([, v]) => v[2] === m)), JSON.stringify(telas.map(([u, v]) => [u, v[2]])))
  for (const sentido of [-1, 1]) {
    const nome = sentido < 0 ? 'Voltar' : 'Avançar'
    let i = sentido < 0 ? telas.length - 1 : 0
    while (telas[i + sentido]) {
      i += sentido
      // Sem filtro no endereço, vale o que está na memória: ele é o de quem está à vista, e não o de quando a tela foi aberta.
      const [endereco, [area, titulo, modo], uma] = telas[i]
      const [u, v, d] = await mover(sentido)
      igual(`${nome}: ${endereco}`, [u, v.slice(0, 3), d], [endereco, [area, titulo, modo], uma])
      const bairroDoEndereco = new URLSearchParams(endereco.split('#')[1].split('?')[1]).get('bairro')
      if (bairroDoEndereco) igual(`${nome}: o bairro do endereço está no filtro`, v[3], bairroDoEndereco)
    }
  }

  // Com a ficha e com um diálogo abertos: eles fecham, e a tela é a do endereço.
  await irPara(page, base)
  await page.locator('[data-slice="resolvido"]').click()
  await page.locator('tr[data-record] .opencase').first().click()
  await page.locator('#sheet .casebody:not([aria-busy])').waitFor()
  igual('Voltar com a ficha aberta', (await mover(-1)).slice(1), [['#estatisticas', 'Inteligência e Estatísticas', null, null], [1, 0, 0]])
  await pronta(page)
  await page.locator('#stats-map').click()
  await quieta()
  await page.locator('#date').click()
  await page.locator('dialog[open]').waitFor()
  igual('Voltar com um diálogo aberto', (await mover(-1)).slice(1), [['#estatisticas', 'Inteligência e Estatísticas', null, null], [1, 0, 0]])
  await page.locator('#compare-dates').click()
  await page.locator('dialog[open]').waitFor()
  igual('Avançar com um diálogo aberto', (await mover(1)).slice(1), [['#mapa', 'Mapa de ocorrências', 'areas', null], [1, 0, 0]])
  // Três toques sem esperar um pelo outro: a tela que fica é a do endereço que ficou.
  for (const t of ['lista', 'penalidades']) { await page.locator(`nav [href="#${t}"]`).click(); await quieta() }
  await page.evaluate(() => { history.back(); setTimeout(() => history.back(), 5); setTimeout(() => history.forward(), 10) })
  await page.waitForTimeout(800)
  await quieta()
  igual('toques seguidos: a tela é a do endereço', (await vista())[0], new URL(page.url()).hash.split('?')[0])
  await ctx.close()
}

const PARTES = { numeros, comparar, par, atrasos, permissoes, voltar }
export const e5 = (so) => rodarPartes(contador, PARTES, so, { criar, apagar: CENARIO.apagar })

if (ehPrincipal(import.meta.url)) {
  rodar(async () => {
    const so = process.argv.slice(2)
    if (so.some((p) => !PARTES[p])) throw new ErroCurto(`Partes: ${Object.keys(PARTES).join(', ')}`)
    const r = await e5(so.length ? so : undefined)
    console.log(`E5 (Estatísticas e recorrências): ${r.total} conferências, ${r.falhas.length} falhas. ${JSON.stringify(r.porParte)}`)
    if (r.falhas.length) throw new ErroCurto('E5 reprovou.')
  })
}
