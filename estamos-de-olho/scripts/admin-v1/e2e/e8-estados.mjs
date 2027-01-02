// admin-v1:e8 — E8 (Ocorrências): os estados da lista e da ficha, contra a pilha descartável.
// 1. Vazio: período sem registro, busca sem resultado, protocolo fora do período, que aparece e diz isso, e protocolo que não existe.
// 2. Erro do servidor e falta de conexão, na lista e na ficha, com a volta pelo "Tentar novamente".
// 3. Sessão que expira com a ficha aberta.
// 4. Foto que não abre, conta excluída (a foto não abre para ninguém) e relato oculto.
// 5. As 12 telas nos dois temas (axe-core sem violação séria nem crítica, foco do teclado à mostra) e em 1320,
//    1366 e 1920 de largura; só o teclado; nome e motivo nos limites do servidor; erro, falta de conexão, rede
//    lenta e recorte vazio em cada tela; escrita só aparece como feita depois do sucesso.
//    Nestas partes nada é gravado: os textos longos e as falhas são postos na resposta, no caminho.
// Os números esperados saem das tabelas, sem as funções do painel. O que a prova muda volta, também se
// ela for interrompida (guarda.mjs).
// Para rodar só algumas partes: node e8-estados.mjs vazio fotos
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { cliente, ehPrincipal, ErroCurto, lit, rodar, sqlDescartavel, statusDescartavel, WEB } from '../comum.mjs'
import { desenharFotos } from '../fotos-prova.mjs'
import { entrar } from '../previa.mjs'
import {
  abrir, abrirDaLista, abrirLista, ateOFoco, buscarNaLista, contarNo, criarConferencia, esperarFicha, fecharFicha,
  linhas, noPeriodo, numeroDe, procurar, rodarPartes, rpc, SITUACAO, totalDaTela,
} from './apoio.mjs'

const contador = criarConferencia()
const { igual, conferir } = contador
const LISTAR = '**/rpc/admin_ocorrencias_listar'
const FICHA = '**/rpc/admin_ocorrencia_ficha'

const contar = (mais = 'true') => contarNo(`select count(*) from public.problemas p where ${noPeriodo} and ${mais}`)
const contagens = (page) => page.locator('.case-tabs b').evaluateAll((l) => l.map((b) => Number(b.textContent.replaceAll('.', ''))))
const daTabela = () => { const n = (s) => contar(`${SITUACAO} = '${s}'`); return [contar(), ...['aberto', 'validacao', 'resolvido', 'recusado', 'expirado'].map(n)] }
const naOrdem = (mais) => linhas(`select 'JO-' || p.protocolo from public.problemas p where ${noPeriodo} and ${mais} order by p.criado_em desc, p.protocolo desc limit 20`)
const erroDoServidor = (rota) => rota.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ code: 'XX000', message: 'detalhe interno do banco' }) })

async function vazio({ base, contexto }) {
  const { ctx, page } = await contexto('consulta_teste')
  const hoje = sqlDescartavel("select (now() at time zone 'America/Sao_Paulo')::date")
  igual('hoje não há registro na semente', contarNo(`select count(*) from public.problemas where (criado_em at time zone 'America/Sao_Paulo')::date = '${hoje}'`), 0)
  await abrir(page, base, `lista?de=${hoje}&ate=${hoje}`)
  igual('período sem registro: zero é número', [await totalDaTela(page, 'lista'), await contagens(page)], [0, [0, 0, 0, 0, 0, 0]])
  const vazia = page.locator('#case-data .empty')
  igual('e a tela diz', (await vazia.textContent()).trim(), 'Nenhuma ocorrência encontrada. Limpar filtros')

  igual('lista cheia: as abas contam as tabelas', [await abrirLista(page, base), await contagens(page)], [contar(), daTabela()])
  await buscarNaLista(page, 'zzz nada tem isto')
  igual('busca sem resultado', [await contagens(page), (await vazia.textContent()).trim(), await page.locator('tr[data-record]').count()], [[0, 0, 0, 0, 0, 0], 'Nenhuma ocorrência encontrada. Limpar filtros', 0])
  await vazia.getByRole('button', { name: 'Limpar filtros' }).click()
  const trinta = contarNo("select count(*) from public.problemas where (criado_em at time zone 'America/Sao_Paulo')::date > (now() at time zone 'America/Sao_Paulo')::date - 30")
  // A semente acaba em 22/12/2026: um mês depois, os últimos 30 dias estão vazios, e a tela tem de dizer.
  await page.waitForFunction((n) => document.querySelector('#findcase').value === '' && document.querySelector('[data-foco="aba-todas"] b')?.textContent === n
    && document.querySelector(n === '0' ? '#case-data .empty' : 'tr[data-record]'), trinta.toLocaleString('pt-BR'))
  igual('"Limpar filtros" volta aos últimos 30 dias, com a busca vazia', [await totalDaTela(page, 'lista'), await page.inputValue('#findcase')], [trinta, ''])

  const [velha, bairro, dia] = sqlDescartavel("select protocolo || '|' || bairro_id || '|' || to_char(criado_em at time zone 'America/Sao_Paulo', 'DD/MM/YYYY') from public.problemas where criado_em between '2026-02-01' and '2026-09-01' and bairro_id is not null order by protocolo limit 1").split('|')
  await abrirLista(page, base)
  await buscarNaLista(page, velha)
  const textos = () => page.locator('#case-data .empty.protocolo p').allTextContents()
  const achadas = () => page.locator('tr[data-record]').evaluateAll((l) => l.map((t) => t.dataset.record))
  const rodape = () => page.locator('.footcase > span').textContent()
  igual('protocolo fora do período: ela aparece, e a tela diz que está fora dele', [await achadas(), await rodape()], [['JO-' + velha], `1–1 de 1 ocorrência · registrada em ${dia}, fora do período escolhido`])
  await buscarNaLista(page, '999999999')
  igual('protocolo que não existe', await textos(), ['Nenhuma ocorrência com o protocolo JO-999999999.', 'A busca por protocolo olha todas as datas.'])
  await abrirLista(page, base, { bairro })
  await buscarNaLista(page, 'jo-' + velha)
  igual('no bairro dela, fora do período, ela aparece', await achadas(), ['JO-' + velha])
  const outro = sqlDescartavel(`select bairro_id from public.problemas where bairro_id is not null and bairro_id <> ${Number(bairro)} order by bairro_id limit 1`)
  await abrirLista(page, base, { bairro: outro })
  await buscarNaLista(page, velha)
  igual('em outro bairro, não, e a tela diz que o filtro vale', await textos(), [`Nenhuma ocorrência com o protocolo JO-${velha} e os outros filtros escolhidos.`, 'A busca por protocolo olha todas as datas, mas os outros filtros continuam valendo.'])
  await abrir(page, base, 'lista?de=2026-01-02&ate=2026-12-20')
  await totalDaTela(page, 'lista')
  await buscarNaLista(page, velha)
  igual('no período certo, ela aparece sem o aviso', [await achadas(), await rodape()], [['JO-' + velha], '1–1 de 1 ocorrência'])
  await ctx.close()
}

async function falhasDeLeitura({ base, contexto }) {
  const { ctx, page } = await contexto('gestao_teste')
  const [a, b] = naOrdem('true')
  await abrirLista(page, base)
  const resolvidas = page.locator('[data-foco="aba-resolvido"]')
  const estado = (tipo) => page.locator(`#case-data .estado-${tipo}`)
  const tentar = (onde) => page.locator(onde).getByRole('button', { name: 'Tentar novamente' }).click()
  const deVolta = async (nome) => {
    await tentar('#case-data')
    await page.locator('tr[data-record]').first().waitFor()
    igual(nome, await contagens(page), daTabela())
  }

  await page.route(LISTAR, erroDoServidor)
  await resolvidas.click()
  await estado('erro').waitFor()
  igual('erro: a tela diz, sem número velho nem detalhe interno', [await estado('erro').locator('p').textContent(), await page.locator('tr[data-record], .case-tabs').count(), (await page.locator('body').textContent()).includes('detalhe interno')], ['Algo deu errado. Tente novamente.', 0, false])
  await page.unroute(LISTAR)
  await deVolta('erro: tentar de novo traz a lista')
  igual('na aba que a pessoa tinha pedido', await resolvidas.getAttribute('aria-pressed'), 'true')

  await ctx.setOffline(true)
  await page.locator('[data-foco="aba-todas"]').click()
  await estado('offline').waitFor()
  igual('sem conexão: a tela diz, sem número velho', [await estado('offline').locator('h2').textContent(), await page.locator('tr[data-record], .case-tabs').count()], ['Sem conexão', 0])
  await ctx.setOffline(false)
  await deVolta('a conexão volta: tentar de novo traz a lista')

  // Na ficha.
  await page.route(FICHA, erroDoServidor)
  await page.locator(`tr[data-record="${a}"] .opencase`).click()
  await page.locator('#sheet .estado-erro').waitFor()
  igual('ficha com erro: sem aba nem dado', [await page.locator('#case-title').textContent(), await page.locator('#sheet .case-tabs').isVisible(), await page.locator('#sheet .relato').count()], ['Ficha indisponível', false, 0])
  await page.unroute(FICHA)
  await tentar('#sheet .casebody')
  await esperarFicha(page, a)
  igual('tentar de novo abre a ficha', await page.locator('#sheet .relato').count() > 0, true)
  await ctx.setOffline(true)
  await page.locator('#nextrec').click()
  await page.locator('#sheet .estado-offline').waitFor()
  igual('sem conexão ao andar: nada da ficha anterior', [await page.locator('#sheet .protocol').textContent(), await page.locator('#sheet .relato').count()], ['', 0])
  await ctx.setOffline(false)
  await tentar('#sheet .casebody')
  await esperarFicha(page, b)
  conferir('a conexão volta: a ficha seguinte abre', true)
  await ctx.close()
}

async function sessao({ base, contexto }) {
  const c = await contexto('gestao_teste')
  const { ctx, page } = c
  const jo = naOrdem('exists (select 1 from public.relatos r where r.problema_id = p.id and r.foto_path is not null)')[0]
  await abrirLista(page, base)
  await abrirDaLista(page, jo)
  await page.locator('#sheet button.photo:not([aria-busy])').waitFor()
  igual('controle: a ficha e a foto estão na página', await procurar(page, { jo, foto: '/object/sign/' }, c.falado), { jo: ['pagina'], foto: ['pagina'] })
  // O token deixa de valer: a assinatura trocada chega ao servidor, que recusa.
  let recusas = 0
  page.on('response', (r) => { if (r.url().includes('/rest/v1/rpc/') && r.status() === 401) recusas++ })
  await page.route('**/rest/v1/rpc/**', (rota) => {
    const h = rota.request().headers()
    return rota.continue({ headers: { ...h, authorization: h.authorization?.replace(/[^.]+$/, 'A'.repeat(43)) } })
  })
  await page.locator('#nextrec').click()
  await page.locator('#work > .estado-sessao_expirada').waitFor()
  conferir('quem recusou foi o servidor', recusas > 0)
  igual('a ficha fecha e nada dela fica', [await page.locator('dialog[open]').count(), await procurar(page, { jo, foto: '/object/sign/' }, c.falado)], [0, {}])
  igual('com o caminho para entrar', await page.locator('#work > .estado a').getAttribute('href'), './#/entrar')
  await ctx.close()
}

// Assinar a foto como cada um: 'abre' só se o endereço devolvido entrega o arquivo. `arquivo` é o controle, com a
// chave de serviço: sem ele, "não abre" também seria o resultado de um arquivo que falta ou do serviço fora do ar.
async function quemAbre(sessoes, caminho) {
  const s = statusDescartavel()
  const r = { arquivo: (await cliente(s.url, s.service).storage.from('fotos').download(caminho)).error ? 'falta' : 'existe' }
  for (const [nome, sessaoDe] of Object.entries(sessoes)) {
    const c = cliente(s.url, s.anon)
    if (sessaoDe) await c.auth.setSession({ access_token: sessaoDe.access_token, refresh_token: sessaoDe.refresh_token })
    const { data } = await c.storage.from('fotos').createSignedUrl(caminho, 60)
    const assinada = data?.signedUrl ? (await fetch(data.signedUrl)).ok : false
    const direta = !(await c.storage.from('fotos').download(caminho)).error
    r[nome] = assinada || direta ? 'abre' : 'não abre'
  }
  return r
}

async function fotos({ base, contas, contexto, guarda }) {
  const s = statusDescartavel()
  const bucket = cliente(s.url, s.service).storage.from('fotos')
  const [bytes] = await desenharFotos(1)
  const caminho = `e8-${randomUUID()}.jpg`
  // Aberta, com um relato só: a foto também é do cidadão até a conta sair.
  const jo = naOrdem("p.status = 'aberto' and (select count(*) from public.relatos r where r.problema_id = p.id) = 1")[0]
  const problema = sqlDescartavel(`select id from public.problemas where protocolo = ${jo.slice(3)}`)
  const autor = sqlDescartavel(`select usuario_id from public.relatos where problema_id = '${problema}'`)
  guarda.lembrar('public.relatos', 'foto_path, oculto', `problema_id = '${problema}'`)
  guarda.lembrarFoto(caminho)
  guarda.lembrar('public.perfis', 'excluido, apelido', `id = '${autor}'`)
  const { ctx, page } = await contexto('gestao_teste')
  const pedidas = []
  page.on('request', (r) => { if (r.url().includes('/object/sign/')) pedidas.push(r.method()) })
  const camera = () => page.locator(`tr[data-record="${jo}"] [aria-label="Com foto"]`).count()
  const abrirAFicha = async () => { await abrirLista(page, base); await buscarNaLista(page, jo); pedidas.length = 0; await abrirDaLista(page, jo) }
  sqlDescartavel(`update public.relatos set foto_path = ${lit(caminho)}, oculto = false where problema_id = '${problema}'`)
  await abrirAFicha()
  await page.locator('#sheet .absent', { hasText: 'Foto indisponível' }).waitFor()
  igual('foto que falta: a ficha diz e o resto abre', [await page.locator('#sheet .descricao').count(), await page.locator('#sheet button.photo').count()], [1, 0])
  const { error } = await bucket.upload(caminho, bytes, { contentType: 'image/jpeg' })
  if (error) throw new ErroCurto(`foto da prova: ${error.message}`)
  await page.locator('#sheet .relato').getByRole('button', { name: 'Tentar novamente' }).click()
  await page.waitForFunction(() => document.querySelector('#sheet button.photo:not([aria-busy]) img')?.naturalWidth > 0)
  igual('com o arquivo de volta, tentar de novo mostra a foto', await page.locator('#sheet .absent').count(), 0)
  await fecharFicha(page)

  const sessoes = { equipe: await entrar(contas.gestao_teste), dono: await entrar(contas.dono_teste), cidadao: await entrar(contas.cidadao_teste, 'aal1'), visitante: null }
  igual('controle: antes, a foto de uma ocorrência aberta abre para todos', await quemAbre(sessoes, caminho), { arquivo: 'existe', equipe: 'abre', dono: 'abre', cidadao: 'abre', visitante: 'abre' })

  sqlDescartavel(`update public.relatos set oculto = true where problema_id = '${problema}'`)
  await abrirAFicha()
  await page.locator('#sheet button.photo:not([aria-busy])').waitFor()
  igual('relato oculto: a equipe vê, com a marca, e a lista não anuncia a foto', [await page.locator('#sheet .relato small').allTextContents(), await camera()], [['Oculto no aplicativo pela moderação.'], 0])
  igual('a foto do relato oculto só abre para a equipe', await quemAbre(sessoes, caminho), { arquivo: 'existe', equipe: 'abre', dono: 'abre', cidadao: 'não abre', visitante: 'não abre' })
  await fecharFicha(page)

  sqlDescartavel(`update public.relatos set oculto = false where problema_id = '${problema}'; update public.perfis set excluido = true, apelido = null where id = '${autor}'`)
  await abrirAFicha()
  igual('conta excluída: a ficha diz, sem imagem e sem pedir a foto', [await page.locator('#sheet .absent').textContent(), await page.locator('#sheet .relato img').count(), pedidas.length, await camera()], ['Conta excluída: fotos não são exibidas', 0, 0, 0])
  const doServidor = await rpc(page, 'admin_ocorrencia_ficha', { p_problema: problema })
  igual('o servidor não manda o caminho nem a conta', [doServidor.data.relatos[0].foto_path, doServidor.data.relatos[0].autor], [null, { excluida: true }])
  igual('a foto de conta excluída não abre para ninguém', await quemAbre(sessoes, caminho), { arquivo: 'existe', equipe: 'não abre', dono: 'não abre', cidadao: 'não abre', visitante: 'não abre' })
  await ctx.close()
}

// ===== as telas =====
const AXE = createRequire(join(WEB, 'package.json')).resolve('axe-core/axe.min.js')
const MENU_DAS_TELAS = ['geral', 'mapa', 'lista', 'moderacao', 'penalidades', 'comunidade', 'estatisticas', 'relatorios', 'configuracoes', 'administradores', 'historico']
const TELAS_12 = [...MENU_DAS_TELAS, 'ficha']

// A tela pronta: sem "Carregando…", sem bloco ocupado e com a rede parada.
async function pronta(page) {
  await page.waitForLoadState('networkidle')
  await page.waitForFunction(() => !document.querySelector('.estado-carregando, main [aria-busy=true], dialog [aria-busy=true]'))
}

async function abrirTela(page, base, tela) {
  if (tela === 'ficha') {
    await abrirLista(page, base)
    await page.locator('tr[data-record] .opencase').first().click()
    await page.locator('#sheet .case-tabs').waitFor()
  } else await abrir(page, base, tela)
  await pronta(page)
}

const temaEscuro = async (page) => {
  await page.locator('#theme').evaluate((b) => b.click())
  await page.waitForFunction(() => document.body.classList.contains('dark'))
  await pronta(page)
}

// O que o axe reprova e é cor ou nome já aprovado (o CSS é o do kit): não se muda sem o
// proprietário (docs/admin-v1/pendencias.md). Qualquer outra violação reprova.
const DO_KIT = [
  // nome falado diferente do escrito: o botão do tema e o item "Moderação" com o número das pendências
  /^label-content-name-mismatch (#theme|\.active|a\[href\$="#moderacao"\]|a\[aria-label="Moderação, [\d.]+ pendências"\])$/,
  // o .off geral do kit (opacidade 0,5) na legenda desligada e no "Desativado" da equipe
  /^color-contrast \.off /,
  // número branco sobre o verde claro da matriz bairro × categoria
  /^color-contrast button\[data-cross=/,
]

async function axe(page) {
  await page.evaluate(readFileSync(AXE, 'utf8'))
  return page.evaluate(async () => {
    const r = await window.axe.run(document, { resultTypes: ['violations'] })
    return r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')
      .flatMap((v) => v.nodes.map((n) => `${v.id} ${n.target.join(' ')}${v.id === 'color-contrast' ? ` [${n.any[0]?.data?.fgColor} em ${n.any[0]?.data?.bgColor}, ${n.any[0]?.data?.contrastRatio}]` : ''}`))
  })
}

// Os primeiros 60 passos do Tab: em cada parada, algo do desenho tem de mudar em relação ao mesmo elemento sem foco.
async function focoInvisivel(page) {
  await page.evaluate(() => {
    const sem = new CSSStyleSheet()
    sem.replaceSync('*, *::before, *::after { transition: none !important }')
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sem]
    document.activeElement?.blur()
    window.retratoDoFoco = (e) => [e, e.parentElement, e.parentElement?.parentElement].filter(Boolean).flatMap((x) => ['', '::before', '::after'].map((p) => {
      const c = getComputedStyle(x, p)
      return [c.outlineStyle === 'none' ? '' : `${c.outlineWidth} ${c.outlineStyle} ${c.outlineColor}`, c.boxShadow, c.borderColor, c.borderWidth, c.backgroundColor, c.color, c.textDecorationLine].join('|')
    })).join('¦')
    window.paradas = []
  })
  for (let i = 0; i < 60; i++) {
    await page.keyboard.press('Tab')
    const fim = await page.evaluate(() => {
      const e = document.activeElement
      if (!e || e === document.body) return false
      if (window.paradas.some((p) => p.e === e)) return true
      window.paradas.push({ e, com: window.retratoDoFoco(e) })
      return false
    })
    if (fim) break
  }
  return page.evaluate(() => {
    document.activeElement?.blur()
    const nome = (e) => `${e.tagName.toLowerCase()}${e.id ? '#' + e.id : ''}${e.classList[0] ? '.' + e.classList[0] : ''}`
    return { total: window.paradas.length, sem: [...new Set(window.paradas.filter((p) => p.e.isConnected && window.retratoDoFoco(p.e) === p.com).map((p) => nome(p.e)))] }
  })
}

const sobraNaLargura = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)

async function telas({ base, contexto }) {
  const { ctx, page } = await contexto('dono_teste')
  for (const tela of TELAS_12) {
    for (const tema of ['claro', 'escuro']) {
      await abrirTela(page, base, tela)
      if (tema === 'escuro') {
        // Com a ficha aberta, o botão do tema está atrás do diálogo: a classe é a mesma que ele põe.
        if (tela === 'ficha') await page.evaluate(() => document.body.classList.add('dark'))
        else await temaEscuro(page)
      }
      igual(`${tela}, ${tema}: axe sem violação séria nem crítica além das do kit`, (await axe(page)).filter((v) => !DO_KIT.some((k) => k.test(v))), [])
      const foco = await focoInvisivel(page)
      igual(`${tela}, ${tema}: foco do teclado à mostra (${foco.total} paradas)`, [foco.total > 3, foco.sem], [true, []])
      const texto = await page.locator('body').innerText()
      igual(`${tela}, ${tema}: sem "undefined", "NaN" nem "null" na tela`, texto.match(/\b(undefined|NaN|null)\b/g), null)
    }
    for (const largura of [1320, 1366, 1920]) {
      await page.setViewportSize({ width: largura, height: 1000 })
      await abrirTela(page, base, tela)
      igual(`${tela}: ${largura} sem rolagem horizontal do documento`, await sobraNaLargura(page), 0)
    }
    await page.setViewportSize({ width: 1440, height: 1000 })
  }
  await ctx.close()
}

async function teclado({ base, contexto }) {
  const { ctx, page } = await contexto('gestao_teste')
  await abrirTela(page, base, 'geral')
  await ateOFoco(page, 'aside nav a[href$="#lista"]')
  await page.keyboard.press('Enter')
  await page.locator('tr[data-record]').first().waitFor()
  await pronta(page)
  igual('menu pelo teclado: abre Ocorrências', await page.locator('main header h1').textContent(), 'Central de ocorrências')
  const filtro = '#filters select[data-filter="c"]'
  await ateOFoco(page, filtro)
  const antes = await page.inputValue(filtro)
  await page.keyboard.press('ArrowDown')
  await page.waitForFunction(([s, v]) => document.querySelector(s).value !== v, [filtro, antes])
  await pronta(page)
  conferir('filtro pelo teclado: o valor muda e a lista responde', await page.inputValue(filtro) !== antes)

  await abrirLista(page, base)
  await ateOFoco(page, 'tr[data-record] .opencase')
  const abridor = () => page.evaluate(() => document.activeElement?.closest('tr')?.dataset.record ?? null)
  const registro = await abridor()
  await page.keyboard.press('Enter')
  await page.locator('#sheet .case-tabs').waitFor()
  await pronta(page)
  conferir('a ficha abre com o foco dentro dela', await page.evaluate(() => Boolean(document.activeElement?.closest('#sheet'))))
  await page.keyboard.press('Escape')
  await page.locator('#sheet').waitFor({ state: 'detached' })
  igual('Esc fecha a ficha e o foco volta à linha', await abridor(), registro)

  await ateOFocoVoltando(page, '#export')
  await page.keyboard.press('Enter')
  await page.locator('dialog[open] #format').waitFor()
  conferir('o diálogo abre com o foco dentro dele', await page.evaluate(() => Boolean(document.activeElement?.closest('dialog'))))
  await page.keyboard.press('Escape')
  await page.locator('dialog[open]').waitFor({ state: 'detached' })
  igual('Esc fecha o diálogo e o foco volta ao botão', await page.evaluate(() => document.activeElement?.id), 'export')
  await ctx.close()
}

// Shift+Tab até o elemento: o que está no cabeçalho fica antes do que acabou de ser usado.
async function ateOFocoVoltando(page, seletor) {
  for (let i = 0; i < 120; i++) {
    if (await page.locator(seletor).evaluate((e) => e === document.activeElement)) return
    await page.keyboard.press('Shift+Tab')
  }
  throw new ErroCurto(`o teclado não voltou a ${seletor}`)
}

// ===== nos limites =====
// Com acento e do tamanho exato que o servidor aceita: nome 70, motivo 500.
const encher = (base, n) => base.repeat(Math.ceil(n / base.length)).slice(0, n)
const NOMES = { 'com espaços': encher('Antônia Conceição Araújo Guimarães Évora ', 70), 'sem espaço': encher('Çãéíõúâêô', 70) }
const MOTIVOS = { 'com espaços': encher('Revisão após reclamação: não há indício de má-fé nem repetição. ', 500), 'sem espaço': encher('açãoéíõú', 500) }

// O que passa da borda: o documento, uma caixa que ganhou rolagem para o lado ou um texto longo fora do pai.
const estouros = (page, textos) => page.evaluate((textos) => {
  const nome = (e) => `${e.tagName.toLowerCase()}${e.id ? '#' + e.id : ''}${e.classList[0] ? '.' + e.classList[0] : ''}`
  const achados = []
  if (document.documentElement.scrollWidth > document.documentElement.clientWidth) achados.push('documento')
  let vistos = 0
  const andar = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  for (let no = andar.nextNode(); no; no = andar.nextNode()) {
    if (!textos.some((t) => no.textContent.includes(t))) continue
    const faixa = document.createRange()
    faixa.selectNodeContents(no)
    const rects = [...faixa.getClientRects()]
    if (!rects.length) continue
    vistos++
    const direita = Math.max(...rects.map((r) => r.right))
    // Sobe até a primeira caixa que corta (aí está contido) ou que desenha uma borda ou um fundo.
    for (let e = no.parentElement; e && e !== document.body; e = e.parentElement) {
      const c = getComputedStyle(e)
      if (c.overflowX === 'hidden' || c.overflowX === 'clip') break
      const desenha = c.overflowX !== 'visible' || c.borderRightStyle !== 'none' || c.backgroundColor !== 'rgba(0, 0, 0, 0)' || e.tagName === 'DIALOG'
      if (!desenha) continue
      if (c.overflowX !== 'visible' ? e.scrollWidth > e.clientWidth + 1 : direita > e.getBoundingClientRect().right + 1) achados.push(nome(e))
      break
    }
  }
  return { vistos: vistos > 0, achados: [...new Set(achados)] }
}, textos)

// A resposta do servidor passa com os nomes e os motivos trocados pelos do limite.
async function alongar(page, rpcs, nome, motivo) {
  const trocar = (v, k) => Array.isArray(v) ? v.map((x) => trocar(x, k))
    : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([c, x]) => [c, trocar(x, c)]))
      : typeof v === 'string' && v && (k === 'nome' || k === 'ator_nome') ? nome
        : typeof v === 'string' && v && (k === 'motivo' || k === 'motivo_reversao') ? motivo : v
  for (const r of rpcs) await page.route(`**/rpc/${r}`, async (rota) => { const resposta = await rota.fetch(); await rota.fulfill({ response: resposta, json: trocar(await resposta.json()) }) })
}

async function limites({ base, contexto }) {
  const { ctx, page } = await contexto('dono_teste')
  // Os campos param no limite do servidor.
  await abrirTela(page, base, 'administradores')
  await page.locator('#tm-new').click()
  const pessoa = page.locator('.tm-form [name=person]')
  await pessoa.fill('')
  await pessoa.focus()
  await page.keyboard.insertText(encher('É', 80))
  igual('o campo do nome para em 70', (await pessoa.inputValue()).length, 70)
  const recusa = await rpc(page, 'admin_equipe_salvar', { p_membro: null, p_nome: encher('É', 71), p_email: 'limite_e8@teste.local', p_perfil: 'consulta', p_matriz: null, p_versao: null, p_operacao: randomUUID() })
  conferir('o servidor recusa o nome de 71', Boolean(recusa.erro))

  const EQUIPE = ['admin_sessao', 'admin_equipe_listar', 'admin_auditoria_listar', 'admin_auditoria_item', 'admin_penalidades_listar', 'admin_penalidade_detalhe', 'admin_fila_listar', 'admin_ocorrencia_ficha', 'admin_config_historico']
  for (const caso of Object.keys(NOMES)) {
    const [nome, motivo] = [NOMES[caso], MOTIVOS[caso]]
    await page.unrouteAll({ behavior: 'wait' })
    await alongar(page, EQUIPE, nome, motivo)
    for (const largura of [1320, 1440]) {
      await page.setViewportSize({ width: largura, height: 1000 })
      for (const tela of ['administradores', 'historico', 'penalidades', 'geral']) {
        await abrirTela(page, base, tela)
        const r = await estouros(page, [nome, motivo])
        igual(`${tela}, ${largura}, nome e motivo no limite ${caso}: nada estoura`, r.achados, [])
      }
    }
  }
  await page.unrouteAll({ behavior: 'wait' })
  await ctx.close()
}

// ===== os estados de cada tela =====
const DE_LEITURA = /\/rpc\/admin_(?!sessao|registrar_acesso|fila_contagem)/
const deNovo = (page) => page.getByRole('button', { name: /^Tentar (de novo|novamente)$/ })
const avisos = async (page) => (await page.locator('[role=alert]:visible, [role=status]:visible, .estado-erro, .estado-offline').allInnerTexts()).filter((t) => t.trim())

async function voltar(page, nome) {
  for (let i = 0; i < 8 && await deNovo(page).count(); i++) {
    await deNovo(page).first().click({ timeout: 2000 }).catch(() => {}) // a retomada de um bloco pode tirar o botão do outro
    await pronta(page)
  }
  igual(`${nome}: "Tentar" traz a tela de volta`, [await deNovo(page).count(), await page.locator('.estado-erro, .estado-offline').count()], [0, 0])
}

async function estados({ base, contexto }) {
  const { ctx, page } = await contexto('dono_teste')
  for (const tela of MENU_DAS_TELAS) {
    await page.route(DE_LEITURA, erroDoServidor)
    await abrir(page, base, tela)
    await pronta(page)
    const doErro = await avisos(page)
    igual(`${tela}, erro do servidor: a tela diz, oferece tentar de novo e não mostra o detalhe`, [doErro.length > 0, await deNovo(page).count() > 0, (await page.locator('body').innerText()).includes('detalhe interno')], [true, true, false])
    await page.unroute(DE_LEITURA)
    await voltar(page, `${tela}, depois do erro`)

    // Rede lenta: enquanto a resposta não vem, a tela diz que está lendo, sem erro.
    let soltar
    const preso = new Promise((r) => { soltar = r })
    const segurar = async (rota) => { await preso; await rota.continue() }
    await page.route(DE_LEITURA, segurar)
    await abrir(page, base, tela)
    await page.waitForTimeout(700)
    igual(`${tela}, rede lenta: sem erro enquanto espera`, await page.locator('.estado-erro, .estado-offline').count(), 0)
    conferir(`${tela}, rede lenta: a tela diz que está lendo`, await page.locator('.estado-carregando, [aria-busy=true], [role=status]:visible').count() > 0)
    soltar()
    await pronta(page)
    await page.unroute(DE_LEITURA, segurar)

    // Sem internet: entra-se na tela pelo menu, com o painel já aberto em outra.
    await abrir(page, base, tela === 'geral' ? 'lista' : 'geral')
    await pronta(page)
    await ctx.setOffline(true)
    await page.evaluate((t) => { location.hash = t }, tela)
    await page.waitForTimeout(1500)
    conferir(`${tela}, sem internet: a tela diz e oferece tentar de novo`, (await avisos(page)).length > 0 && await deNovo(page).count() > 0)
    await ctx.setOffline(false)
    await voltar(page, `${tela}, a internet volta`)
  }

  const hoje = sqlDescartavel("select (now() at time zone 'America/Sao_Paulo')::date")
  for (const tela of ['geral', 'mapa', 'estatisticas']) {
    await abrir(page, base, `${tela}?de=${hoje}&ate=${hoje}`)
    await pronta(page)
    igual(`${tela}, período sem registro: sem erro nem valor quebrado`, [await page.locator('.estado-erro').count(), (await page.locator('body').innerText()).match(/\b(undefined|NaN|null|Infinity)\b/g)], [0, null])
  }
  for (const [tela, campo] of [['moderacao', '#qfind'], ['penalidades', '#pen-search'], ['comunidade', '#member-query']]) {
    await abrirTela(page, base, tela)
    await page.locator(campo).first().fill('zzz nada tem isto')
    await page.waitForTimeout(800)
    await pronta(page)
    conferir(`${tela}, busca sem resultado: a tela diz`, await page.locator('#work .empty:visible, #work .estado-vazio:visible').count() > 0)
  }
  await ctx.close()
}

// ===== escrita =====
async function escrita({ base, contexto }) {
  const { ctx, page } = await contexto('dono_teste')
  const SALVAR = '**/rpc/admin_equipe_salvar'
  await abrirTela(page, base, 'administradores')
  await page.locator('#tm-new').click()
  await page.locator('.tm-form [name=person]').fill('Prova de Escrita')
  await page.locator('.tm-form [name=email]').fill('escrita_e8@teste.local')
  let soltar
  const preso = new Promise((r) => { soltar = r })
  await page.route(SALVAR, async (rota) => { await preso; await erroDoServidor(rota) })
  await page.locator('#tm-save').click()
  await page.waitForTimeout(600)
  const dito = async () => [await page.locator('#toast').textContent(), await page.locator('#tm-list').innerText().then((t) => t.includes('Prova de Escrita'))]
  igual('gravação sem resposta: nada é dito como feito', await dito(), ['', false])
  soltar()
  await page.locator('#tm-error').filter({ hasText: /\S/ }).waitFor()
  igual('gravação com erro: continua sem dizer que foi, e o digitado fica', [await dito(), await page.inputValue('.tm-form [name=person]')], [['', false], 'Prova de Escrita'])
  igual('e o banco não mudou', contarNo("select count(*) from app.admin_equipe where email = 'escrita_e8@teste.local'"), 0)
  await ctx.close()
}

const PARTES = { vazio, falhas: falhasDeLeitura, sessao, fotos, telas, teclado, limites, estados, escrita }

export const e8 = (so) => rodarPartes(contador, PARTES, so)

if (ehPrincipal(import.meta.url)) {
  rodar(async () => {
    const so = process.argv.slice(2)
    if (so.some((p) => !PARTES[p])) throw new ErroCurto(`Partes: ${Object.keys(PARTES).join(', ')}`)
    const r = await e8(so.length ? so : undefined)
    console.log(`E8 (estados): ${r.total} conferências, ${r.falhas.length} falhas. ${JSON.stringify(r.porParte)}`)
    if (r.falhas.length) throw new ErroCurto('E8 reprovou.')
  })
}
