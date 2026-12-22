// v5:comparar — prova visual da etapa 1.
// Fotografa a home e a página do projeto. A home é comparada com a prévia das 10:13 de 17/12
// aprovada pelo dono (docs/v5/referencia-previa-1013/, gravada por referencia-previa.mjs: "Números
// da cidade" no lugar dos atalhos); a página do projeto, com as capturas de referência da v5; as
// telas antigas, com a base de docs/v5/antes (recapturada depois do restyle do dono de 17/12; as de
// antes da etapa 1 ficam em docs/v5/antes-original). Confere o comportamento (um link para o mapa,
// os 4 números da cidade iguais aos do banco local, nenhuma chamada a geolocation na home, #sobre
// com voltar/recarregar/foco, isolamento de estilo, barra de abas escondida no celular, mascotes na
// escolha do problema) e roda o axe. Grava docs/v5/depois/, docs/v5/comparacao-etapa1.html e
// docs/v5/etapa1.md.
// Uso: V5_DIR=<pasta do pacote da v5> npm run v5:comparar   (V5_DIR é obrigatória: aponta para a pasta
// Juntos-de-Olho-v5-Claude-Code, de onde saem as capturas de referência; exige `npm run build`; as telas antigas, os números da
// home e a escolha do problema pedem o Supabase local com `teste:criar`)
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, subirPreview, WEB, compararImagens as comparar, avaliarPares, sqlLocal, SEM_FIXTURE_RODOLFO } from './comum.mjs'
import { ambienteLocal, cliente } from '../teste/comum.mjs'

const RAIZ = fileURLToPath(new URL('../../', import.meta.url))
const DOCS = join(RAIZ, 'docs/v5/')
const V5 = process.env.V5_DIR
if (!V5) throw new Error('Defina V5_DIR com a pasta do pacote da v5 (Juntos-de-Olho-v5-Claude-Code).')
const PREVIAS = join(V5, 'juntos-verde/previas/')
// Referências da home: a prévia das 10:13 de 17/12 aprovada pelo dono (gravadas por referencia-previa.mjs).
const REF_PREVIA = DOCS + 'referencia-previa-1013/'
const TOLERANCIA = 16 // por canal
const TETO_PADRAO = 0.5 // % de pixels diferentes aceito por par

// Por que cada par difere. Chave = id do par. O valor é o texto, ou { texto, teto } com o teto de
// diferença em % daquele par. Sem teto, vale TETO_PADRAO. Diferença sem explicação reprova.
const EXPLICACOES = JSON.parse(readFileSync(new URL('./comparar-explicacoes.json', import.meta.url), 'utf8'))

for (const d of ['depois', 'referencia', 'diferenca']) mkdirSync(DOCS + d, { recursive: true })
// Todas as imagens referenciadas pelo HTML ficam dentro de docs/v5 (caminhos relativos, sem caminho local).
// A home deixou de seguir as prévias originais da v5 (abertura, home-completa, home-celular-completa e
// rodape, que ficam em docs/v5/referencia/ como registro): os pares dela usam docs/v5/referencia-previa-1013/.
for (const arq of ['projeto', 'projeto-celular']) copyFileSync(PREVIAS + arq + '.png', DOCS + `referencia/${arq}.png`)
for (const arq of ['abertura', 'home-completa', 'home-celular-completa', 'rodape']) {
  if (!existsSync(REF_PREVIA + arq + '.png')) throw new Error(`Falta docs/v5/referencia-previa-1013/${arq}.png: rode \`npm run v5:referencia-previa\`.`)
}
const salvar = (arq, buf) => writeFileSync(arq, buf)

// Topo (px, na captura do rodapé) do recorte que se compara: só o rodapé, que fica colado no fim da página.
// A seção "Números da cidade" acima dele tem texto aprovado mais longo e dados vivos do banco; ela já é
// comparada inteira nos pares inicio-completa e inicio-celular-completa e não entra neste.
let rodapeY = 0
async function recortarAPartirDe(pagina, arquivo, y0, destino) {
  const b64 = await pagina.evaluate(async ({ a64, y0 }) => {
    const img = await new Promise((ok, falha) => { const i = new Image(); i.onload = () => ok(i); i.onerror = falha; i.src = 'data:image/png;base64,' + a64 })
    const c = document.createElement('canvas'); c.width = img.width; c.height = Math.max(1, img.height - y0)
    c.getContext('2d').drawImage(img, 0, y0, img.width, c.height, 0, 0, img.width, c.height)
    return c.toDataURL('image/png').split(',')[1]
  }, { a64: readFileSync(arquivo).toString('base64'), y0 })
  salvar(destino, Buffer.from(b64, 'base64'))
}

const resultados = [] // { id, grupo, tela, ref, app, r }
async function par(pagina, { id, grupo, tela, ref, app }) {
  const r = await comparar(pagina, ref, app, TOLERANCIA)
  const pct = (r.pixels / r.area) * 100
  if (r.pixels > 0) salvar(DOCS + `diferenca/${id}.png`, Buffer.from(r.mapa, 'base64'))
  delete r.mapa
  resultados.push({ id, grupo, tela, ref, app, r, pct })
  console.log(`${id}: ${pct.toFixed(3)}%  (${r.larguraA}x${r.alturaA} vs ${r.larguraB}x${r.alturaB})`)
}

// ---- verificações de comportamento ----
const checagens = []
const checar = (nome, ok, detalhe = '') => {
  checagens.push({ nome, ok: !!ok, detalhe })
  console.log(`${ok ? 'OK ' : 'FALHA'} ${nome}${detalhe ? ' — ' + detalhe : ''}`)
}

const ESPIAO = () => {
  const chamar = (m) => { try { window.__geoChamada(m) } catch {} }
  const g = navigator.geolocation
  if (!g) return
  for (const m of ['getCurrentPosition', 'watchPosition']) {
    const original = g[m].bind(g)
    g[m] = (...a) => { chamar(m); return original(...a) }
  }
}

const esperarEstavel = async (page) => {
  await page.evaluate(() => document.fonts.ready)
  await page.waitForLoadState('networkidle').catch(() => {})
  await page.waitForTimeout(400)
}
// Home pronta: os números da cidade carregados (ou o erro, que a checagem dos números reprova).
const esperarHome = async (page) => {
  await page.waitForFunction(() => document.querySelectorAll('#cidade .metricas-cidade dd').length === 4 || document.querySelector('#cidade .tentar-cidade'))
  await esperarEstavel(page)
}

// Os 4 números da home calculados pelo banco local (a mesma função estatisticas('30d') que o app chama).
const numerosDoBanco = () => {
  const est = JSON.parse(sqlLocal("select public.estatisticas('30d')::text"))
  const n = (x) => (x == null ? '—' : Number(x).toLocaleString('pt-BR'))
  const tempo = est.tempo_medio_dias == null ? '—' : `${Number(est.tempo_medio_dias).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} dias`
  return [n(est.publicados ?? est.relatados), n(est.consertos ?? est.consertados), n(est.abertos), tempo]
}

// Sessão de uma conta de teste (`teste:criar`) do Supabase local, para abrir a escolha do problema,
// que exige login. A senha fica em scripts/teste/.contas.json (fora do git) e nunca é impressa.
async function sessaoDeTeste() {
  const env = ambienteLocal()
  const { senha, contas } = JSON.parse(readFileSync(new URL('../teste/.contas.json', import.meta.url), 'utf8'))
  const { data, error } = await cliente(env.url, env.anon).auth.signInWithPassword({ email: contas[0].email, password: senha })
  if (error || !data.session) throw new Error('Login da conta de teste falhou: rode `npm run teste:criar`.')
  return { chave: `sb-${new URL(env.url).hostname.split('.')[0]}-auth-token`, valor: JSON.stringify(data.session) }
}

// ---- execução ----
mkdirSync(DOCS + 'antes', { recursive: true })
// O mapa saiu desta lista na etapa 2: a rota #mapa passou a ser o mapa da v5, comparado com as
// prévias da v5 por comparar-mapa.mjs (docs/v5/etapa2.md).
// 'numeros' saiu daqui: #/numeros agora abre a home com os detalhes (C6), sem tela antiga.
const telasAntigas = ['eu', 'entrar', 'detalhe']
// telas antigas, direto pelo capturas.mjs (carga fria de cada rota; sobe o próprio preview)
mkdirSync(DOCS + 'depois', { recursive: true })
// O detalhe de docs/v5/antes é o da luz apagada aberta com conserto informado (Traviú), o único
// problema aberto de iluminação de `teste:criar`: o mesmo problema dos dois lados do par.
const idDetalhe = sqlLocal("select id from problemas where status='aberto' and categoria='iluminacao' and " + SEM_FIXTURE_RODOLFO + " order by id limit 1")
if (!idDetalhe) throw new Error('Sem o problema de iluminação aberto: rode `npm run teste:criar`.')
execFileSync(process.execPath, [fileURLToPath(new URL('./capturas.mjs', import.meta.url)), '--saida', DOCS + 'depois', '--telas', telasAntigas.join(','), '--problema', idDetalhe], { stdio: 'inherit', cwd: WEB })
const { base, parar } = await subirPreview()
let browser
const axeResultados = {}
try {
  browser = await chromium.launch({ channel: 'chrome' })
  const utilitaria = await browser.newPage()

  // 2. home e projeto no desktop
  const geo = []
  const novoContexto = async (largura, altura, extra = {}) => {
    const ctx = await browser.newContext({ viewport: { width: largura, height: altura }, deviceScaleFactor: 1, permissions: [], locale: 'pt-BR', ...extra })
    await ctx.exposeFunction('__geoChamada', (m) => geo.push(m))
    await ctx.addInitScript(ESPIAO)
    return ctx
  }

  const desk = await novoContexto(1440, 900)
  const p = await desk.newPage()
  const erros = []
  p.on('pageerror', (e) => erros.push(e.message))
  await p.goto(base, { waitUntil: 'load' })
  await esperarHome(p)
  checar('Sem hash abre a home', await p.locator('#capa').isVisible())
  checar('Classe v5 no <html> na home', await p.evaluate(() => document.documentElement.classList.contains('v5')))
  // Sem os atalhos, o único link da home para o mapa é "Ver ocorrências".
  const nLinks = await p.locator('a[href^="#mapa"]').count()
  // Referência final de 18/12: "Ver ocorrências" saiu; a home leva ao mapa só pelos botões "Perto de mim" e "Relatar um problema".
  checar('Home sem link a[href^="#mapa"] e sem "Ver ocorrências" (#explorar-mapa)', nLinks === 0 && (await p.locator('#explorar-mapa').count()) === 0, `contados: ${nLinks}`)
  checar('Home sem a seção dos atalhos', (await p.locator('#atalhos, #tipos, #destinos').count()) === 0)
  const cidade = await p.evaluate(() => ({
    rotulos: [...document.querySelectorAll('#cidade .metricas-cidade dt')].map((e) => e.textContent),
    valores: [...document.querySelectorAll('#cidade .metricas-cidade dd')].map((e) => e.textContent),
    periodo: document.querySelector('#cidade .periodo-cidade')?.textContent,
    moradores: document.querySelector('#cidade .participacao')?.textContent ?? null,
    detalhes: (() => { const b = document.querySelector('#cidade button#ver-numeros'); return b && `${b.getAttribute('aria-controls')}|${b.getAttribute('aria-expanded')}|${b.disabled}` })(),
  }))
  const doBanco = numerosDoBanco()
  checar('#cidade: 4 métricas com os rótulos da prévia', JSON.stringify(cidade.rotulos) === JSON.stringify(['Problemas publicados', 'Consertos confirmados', 'Em aberto agora', 'Tempo médio do relato ao conserto']), cidade.rotulos.join(' | '))
  checar('#cidade: os 4 números são os do banco local (estatisticas 30d)', JSON.stringify(cidade.valores) === JSON.stringify(doBanco), `app: ${cidade.valores.join(' | ')}; banco: ${doBanco.join(' | ')}`)
  checar('#cidade: período "Últimos 30 dias", linha dos moradores e "Ver detalhes" (botão que expande #detalhes-cidade, fechado e habilitado depois de carregar)', cidade.periodo === 'Últimos 30 dias' && /moradores? (teve|tiveram) relatos, confirmações ou respostas validados nos últimos 30 dias/.test(cidade.moradores ?? '') && cidade.detalhes === 'detalhes-cidade|false|false', `${cidade.periodo} · ${cidade.moradores} · ${cidade.detalhes}`)
  const regiao = await p.evaluate(() => {
    const vivos = [...document.querySelectorAll('#cidade [role="status"], #cidade [aria-live]')]
    const a = document.querySelector('#aviso-cidade')
    return { n: vivos.length, id: vivos[0]?.id, caixa: a ? getComputedStyle(a).display !== 'contents' && a.getClientRects().length > 0 : false, texto: a?.textContent }
  })
  checar('#cidade: uma só região de aviso (role="status"), com caixa, fora de #resumo-cidade', regiao.n === 1 && regiao.id === 'aviso-cidade' && regiao.caixa, `${regiao.n} região(ões); "${regiao.texto}"`)
  // Referência final de 18/12: o acesso à conta é o ícone #eu-home no cabeçalho da home, e não mais um link no rodapé.
  checar('Home: ícone do perfil (#eu-home, "Eu — Meu perfil") para #/eu; rodapé sem link da conta nem de "Números"', (await p.locator('#capa .acoesHome a#eu-home[href="#/eu"][aria-label="Eu — Meu perfil"]').count()) === 1 && (await p.locator('.rodape a[href="#/eu"], .rodape a[href="#/numeros"]').count()) === 0)
  checar('Home não chama navigator.geolocation', geo.length === 0, `chamadas: ${geo.length}`)
  await p.screenshot({ path: DOCS + 'depois/inicio-abertura.png' })
  await p.screenshot({ path: DOCS + 'depois/inicio-completa.png', fullPage: true })

  // #sobre aberto por clique a partir da home
  await p.locator('#projeto').click()
  await p.waitForSelector('#pagina-projeto', { state: 'visible' })
  const foco = () => p.evaluate(() => document.activeElement && document.activeElement.id)
  checar('Clique em "Sobre o projeto" vai para #sobre', p.url().endsWith('#sobre'), p.url().replace(base, ''))
  checar('#sobre: foco no título ao abrir', (await foco()) === 'titulo-projeto')
  checar('#sobre: home escondida', !(await p.locator('#capa').count()) || !(await p.locator('#capa').isVisible()))
  await p.reload()
  await p.waitForSelector('#pagina-projeto', { state: 'visible' })
  await esperarEstavel(p)
  checar('#sobre: recarregar mantém a página do projeto', await p.locator('#pagina-projeto').isVisible())
  checar('#sobre: recarregar leva o foco ao título', (await foco()) === 'titulo-projeto')
  checar('#sobre: sem rolagem horizontal (1440)', await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await p.mouse.click(3, 3)
  await p.screenshot({ path: DOCS + 'depois/projeto-completa.png', fullPage: true })
  await p.goBack()
  await p.waitForSelector('#capa', { state: 'visible' })
  await esperarHome(p)
  checar('#sobre: voltar leva à home', await p.locator('#capa').isVisible() && !p.url().endsWith('#sobre'))
  checar('Navegação inicio/sobre não chamou geolocation', geo.length === 0, `chamadas: ${geo.length}`)
  checar('Sem erros de script na home e em #sobre', erros.length === 0, erros.join(' | '))

  // 3. isolamento de estilo: tela antiga depois da home e home depois de tela antiga
  for (const tela of ['eu', 'entrar']) {
    await p.goto(base, { waitUntil: 'load' })
    await esperarHome(p)
    // Caminho de uma pessoa: "Ver detalhes" dos números da cidade e o ícone do perfil na home;
    // "entrar" não tem link na home e abre pelo hash.
    const linkHome = p.locator(`#capa a[href="#/${tela}"]`)
    if (await linkHome.count()) await linkHome.click()
    else await p.evaluate((h) => { location.hash = h }, `#/${tela}`)
    await p.waitForFunction(() => !document.documentElement.classList.contains('v5'))
    await esperarEstavel(p)
    await p.screenshot({ path: DOCS + `depois/apos-inicio-${tela}-desktop.png` })
    await par(utilitaria, { id: `apos-inicio-${tela}-desktop`, grupo: 'Isolamento (tela antiga aberta depois da home)', tela: `${tela} depois da home (1440×900)`, ref: DOCS + `antes/${tela}-desktop.png`, app: DOCS + `depois/apos-inicio-${tela}-desktop.png` })
  }
  await p.goto(base + '#/e-agora', { waitUntil: 'load' })
  await esperarEstavel(p)
  await p.locator('a.marca').click() // marca do cabeçalho antigo: volta à home
  await p.waitForSelector('#capa', { state: 'visible' })
  await esperarHome(p)
  await p.screenshot({ path: DOCS + 'depois/inicio-apos-e-agora.png' })
  await par(utilitaria, { id: 'inicio-apos-e-agora', grupo: 'Isolamento (home aberta depois de tela antiga)', tela: 'home depois de E agora? (1440×900)', ref: REF_PREVIA + 'abertura.png', app: DOCS + 'depois/inicio-apos-e-agora.png' })
  // Barra de abas no computador: sem a aba "Eu" (o ícone da conta no cabeçalho a cobre).
  await p.goto(base + '#/e-agora', { waitUntil: 'load' })
  await esperarEstavel(p)
  const abasDesk = await p.evaluate(() => ({
    barra: getComputedStyle(document.querySelector('#app > .abas')).display,
    visiveis: [...document.querySelectorAll('#app > .abas a')].filter((a) => getComputedStyle(a).display !== 'none').map((a) => a.dataset.aba),
    conta: !!document.querySelector('#btn-conta')?.checkVisibility(),
  }))
  checar('Computador (1440): barra de abas só com Mapa e E agora (sem Números e sem Eu); ícone da conta no cabeçalho', abasDesk.barra !== 'none' && abasDesk.visiveis.join(',') === 'mapa,e-agora' && abasDesk.conta, `${abasDesk.barra}; ${abasDesk.visiveis.join(',')}`)
  await desk.close()

  // 4. celular
  const cel = await novoContexto(390, 844)
  const c = await cel.newPage()
  await c.goto(base + '#/e-agora', { waitUntil: 'load' })
  await esperarEstavel(c)
  const abasCel = await c.evaluate(() => ({
    barra: getComputedStyle(document.querySelector('#app > .abas')).display,
    altura: getComputedStyle(document.querySelector('#app')).getPropertyValue('--altura-abas').trim(),
    marca: !!document.querySelector('#app > .topo a.marca')?.checkVisibility(),
    conta: !!document.querySelector('#btn-conta')?.checkVisibility(),
  }))
  checar('Celular (390): barra de abas escondida (--altura-abas 0px); marca e ícone da conta no cabeçalho', abasCel.barra === 'none' && abasCel.altura === '0px' && abasCel.marca && abasCel.conta, `display ${abasCel.barra}; --altura-abas ${abasCel.altura}`)
  await c.goto(base, { waitUntil: 'load' })
  await esperarHome(c)
  await c.screenshot({ path: DOCS + 'depois/inicio-celular-completa.png', fullPage: true })
  await c.evaluate(() => window.scrollTo(0, 0))
  await c.locator('#projeto').scrollIntoViewIfNeeded()
  await c.waitForTimeout(200)
  await c.screenshot({ path: DOCS + 'depois/rodape.png' })
  rodapeY = Math.max(0, Math.floor((await c.locator('#capa nav.rodape').boundingBox()).y) - 16)
  await c.locator('#projeto').click()
  await c.waitForSelector('#pagina-projeto', { state: 'visible' })
  await esperarEstavel(c)
  checar('#sobre: sem rolagem horizontal (390)', await c.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await c.screenshot({ path: DOCS + 'depois/projeto-celular.png', fullPage: true })
  checar('Celular não chamou geolocation', geo.length === 0, `chamadas: ${geo.length}`)
  await cel.close()

  // 4a. números da home com falha na API: "Tentar novamente" recarrega e o foco vai para os números.
  const falha = await novoContexto(390, 844)
  let falhar = true
  await falha.route('**/rest/v1/rpc/estatisticas', (r) => (falhar ? r.abort() : r.continue()))
  const f = await falha.newPage()
  await f.goto(base, { waitUntil: 'load' })
  await f.waitForSelector('#cidade .tentar-cidade')
  const avisoErro = await f.locator('#aviso-cidade').textContent()
  falhar = false
  await f.locator('#cidade .tentar-cidade').focus()
  await f.keyboard.press('Enter')
  await f.waitForFunction(() => document.querySelectorAll('#cidade .metricas-cidade dd').length === 4)
  const depoisDoToque = await f.evaluate(() => ({ foco: document.activeElement?.className, aviso: document.querySelector('#aviso-cidade').textContent }))
  checar('#cidade: erro anunciado e "Tentar novamente" leva o foco aos números (não ao <body>)', /Não foi possível/.test(avisoErro) && depoisDoToque.foco === 'metricas-cidade' && /carregados/.test(depoisDoToque.aviso), `foco em ${depoisDoToque.foco}; aviso "${depoisDoToque.aviso}"`)
  await falha.close()

  // 4b. escolha do problema (#mapa/relatar, com login de teste e GPS no centro de Jundiaí):
  // 9 mascotes carregados, rótulos com "ou" e sem rolagem horizontal.
  const sessao = await sessaoDeTeste()
  for (const [largura, altura] of [[390, 844], [320, 568], [1280, 810]]) {
    const ctx = await browser.newContext({ viewport: { width: largura, height: altura }, deviceScaleFactor: 1, locale: 'pt-BR',
      permissions: ['geolocation'], geolocation: { latitude: -23.1857, longitude: -46.8978, accuracy: 10 } })
    await ctx.addInitScript(({ chave, valor }) => { if (!localStorage.getItem(chave)) localStorage.setItem(chave, valor) }, sessao)
    const r = await ctx.newPage()
    await r.goto(base + '#mapa/relatar', { waitUntil: 'load' })
    await r.waitForFunction(() => document.querySelectorAll('.relatar-categorias .mascote-categoria').length === 9 &&
      [...document.querySelectorAll('.mascote-categoria')].every((i) => i.complete), null, { timeout: 15000 }).catch(() => {})
    await esperarEstavel(r)
    const escolha = await r.evaluate(() => ({
      mascotes: [...document.querySelectorAll('.relatar-categorias .relatar-categoria img.mascote-categoria')].map((i) => ({ ok: i.complete && i.naturalWidth > 0, src: new URL(i.src).pathname, alt: i.getAttribute('alt') })),
      rotulos: [...document.querySelectorAll('.relatar-categorias .relatar-categoria span')].map((s) => s.textContent),
      rolagem: document.documentElement.scrollWidth > innerWidth,
      abas: getComputedStyle(document.querySelector('#app > .abas')).display,
    }))
    await r.screenshot({ path: DOCS + `depois/escolha-${largura}x${altura}.png` })
    const carregados = escolha.mascotes.filter((m) => m.ok).length
    checar(`Escolha do problema (${largura}×${altura}): 9 mascotes carregados (naturalWidth > 0), alt vazio, de /juntos/emblemas/`,
      escolha.mascotes.length === 9 && carregados === 9 && escolha.mascotes.every((m) => m.alt === '' && m.src.startsWith('/juntos/emblemas/')), `${carregados} de ${escolha.mascotes.length}`)
    checar(`Escolha do problema (${largura}×${altura}): "Lixo ou entulho" e "Vazamento ou esgoto"`,
      escolha.rotulos.includes('Lixo ou entulho') && escolha.rotulos.includes('Vazamento ou esgoto') && !escolha.rotulos.some((t) => t.includes('/')), escolha.rotulos.join(' | '))
    checar(`Escolha do problema (${largura}×${altura}): sem rolagem horizontal`, !escolha.rolagem)
    checar(`Escolha do problema (${largura}×${altura}): barra de abas ${largura < 900 ? 'escondida' : 'visível'}`, (escolha.abas === 'none') === (largura < 900), escolha.abas)
    await ctx.close()
  }

  // 5. comparação com as referências: a home com a prévia das 10:13 aprovada pelo dono, o projeto com a v5
  const refsHome = [
    ['inicio-abertura', 'abertura', 'Home, primeira dobra (1440×900)'],
    ['inicio-completa', 'home-completa', 'Home inteira (1440)'],
    ['inicio-celular-completa', 'home-celular-completa', 'Home inteira no celular (390)'],
    ['rodape', 'rodape', 'Rodapé no celular (390×844)'],
  ]
  for (const [app, ref, tela] of refsHome) {
    if (app === 'rodape') {
      await recortarAPartirDe(utilitaria, REF_PREVIA + 'rodape.png', rodapeY, DOCS + 'referencia/rodape-recorte.png')
      await recortarAPartirDe(utilitaria, DOCS + 'depois/rodape.png', rodapeY, DOCS + 'depois/rodape-recorte.png')
      await par(utilitaria, { id: app, grupo: 'Referência: prévia das 10:13 aprovada pelo dono (home)', tela: 'Rodapé no celular (390, só o rodapé)', ref: DOCS + 'referencia/rodape-recorte.png', app: DOCS + 'depois/rodape-recorte.png' })
      continue
    }
    await par(utilitaria, { id: app, grupo: 'Referência: prévia das 10:13 aprovada pelo dono (home)', tela, ref: REF_PREVIA + `${ref}.png`, app: DOCS + `depois/${app}.png` })
  }
  const refs = [
    ['projeto-completa', 'projeto', 'Página do projeto (1440)'],
    ['projeto-celular', 'projeto-celular', 'Página do projeto no celular (390)'],
  ]
  for (const [app, ref, tela] of refs) {
    await par(utilitaria, { id: app, grupo: 'Referência v5', tela, ref: DOCS + `referencia/${ref}.png`, app: DOCS + `depois/${app}.png` })
  }

  // 6. telas antigas: antes x depois
  for (const tela of telasAntigas) for (const tam of ['desktop', 'celular']) {
    const f = `${tela}-${tam}.png`
    if (!existsSync(DOCS + 'antes/' + f)) continue
    await par(utilitaria, { id: `${tela}-${tam}`, grupo: 'Telas antigas (antes × depois)', tela: `${tela} (${tam})`, ref: DOCS + 'antes/' + f, app: DOCS + 'depois/' + f })
  }

  // 7. axe na home e em #sobre (CSP contornada só aqui: o script do axe é injetado pelo teste)
  const axeCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, bypassCSP: true, locale: 'pt-BR' })
  const a = await axeCtx.newPage()
  const rodarAxe = async (nome) => {
    await a.addScriptTag({ path: WEB + 'node_modules/axe-core/axe.min.js' })
    const res = await a.evaluate(() => axe.run(document, { resultTypes: ['violations'] }))
    axeResultados[nome] = res.violations.map((v) => ({ id: v.id, impacto: v.impact, descricao: v.help, nos: v.nodes.length }))
    const graves = res.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')
    checar(`axe em ${nome}: sem violações sérias ou críticas`, graves.length === 0, `${res.violations.length} violação(ões) no total`)
  }
  await a.goto(base, { waitUntil: 'load' })
  await esperarHome(a)
  await rodarAxe('home')
  await a.locator('#projeto').click()
  await a.waitForSelector('#pagina-projeto', { state: 'visible' })
  await esperarEstavel(a)
  await rodarAxe('#sobre')
  await axeCtx.close()
} finally {
  if (browser) await browser.close()
  parar()
}

// ---- saídas ----
const fmt = (n) => n.toLocaleString('pt-BR', { minimumFractionDigits: 3, maximumFractionDigits: 3 })
const tam = (r) => (r.larguraA === r.larguraB && r.alturaA === r.alturaB ? `${r.larguraA}×${r.alturaA}` : `${r.larguraA}×${r.alturaA} → ${r.larguraB}×${r.alturaB}`)
const regiao = (r) => (r.pixels ? `linhas ${r.primeira}–${r.ultima}` : '—')


const { avaliados, falhas: falhasPares } = avaliarPares(resultados, EXPLICACOES, TETO_PADRAO)
checagens.push(...falhasPares)

const grupos = [...new Set(resultados.map((x) => x.grupo))]
let md = `# Etapa 1 · Identidade, home e página do projeto · Prova visual

Gerado por \`npm run v5:comparar\` (exige a variável de ambiente \`V5_DIR\`, com a pasta do pacote da v5; Chrome instalado, \`vite preview\` do build, DPR 1). A diferença é a fração de pixels em que algum canal difere em mais de ${TOLERANCIA} (de 255), medida na área comum das duas imagens. Quando a altura muda, a coluna Tamanho mostra referência → app e a diferença cobre só a parte comum.

Capturas do app em \`docs/v5/depois/\`, referências da página do projeto copiadas em \`docs/v5/referencia/\`, referências da home em \`docs/v5/referencia-previa-1013/\`, mapas de diferença em \`docs/v5/diferenca/\` e lado a lado em \`docs/v5/comparacao-etapa1.html\`.

A home segue, desde 17/12, a prévia das 10:13 aprovada pelo dono ("Números da cidade" no lugar dos atalhos, mascotes na escolha do problema e sem a barra de abas no celular). As referências da home foram fotografadas dessa prévia compilada por \`npm run v5:referencia-previa\`, nos mesmos tamanhos e estados, sem as peças só da prévia (menu e botão "Explorar", aviso de GPS simulado e as regras de previa.css anteriores ao trecho de desenho) e com o período "Últimos 30 dias" no lugar de "Últimos 30 dias · Dados de exemplo". As prévias originais da v5 da home ficam em \`docs/v5/referencia/\` como registro.

A base das telas antigas (\`docs/v5/antes/\`) foi recapturada com \`npm run v5:capturas\` depois do restyle das telas antigas feito pelo dono em 17/12 (commit 6655b73), que já inclui o nome "Juntos de Olho" e o detalhe sem o minimapa da etapa 2. As capturas de antes da etapa 1 ficam guardadas em \`docs/v5/antes-original/\`, como registro.

## Verificações de comportamento

| Verificação | Resultado | Detalhe |
|---|---|---|
${checagens.map((x) => `| ${x.nome} | ${x.ok ? 'ok' : '**FALHOU**'} | ${x.detalhe || ''} |`).join('\n')}

`
for (const g of grupos) {
  md += `## ${g}\n\n| Tela | Tamanho | Diferença | Onde | Explicação |\n|---|---|---|---|---|\n`
  for (const x of resultados.filter((y) => y.grupo === g)) {
    const pct = x.pct === 0 ? '0,000%' : `${fmt(x.pct)}%`
    const { exp } = avaliados.get(x.id)
    md += `| ${x.tela} | ${tam(x.r)} | ${pct} | ${regiao(x.r)} | ${exp} |\n`
  }
  md += '\n'
}
md += `## Acessibilidade (axe-core)\n\n`
for (const [nome, v] of Object.entries(axeResultados)) {
  md += `- **${nome}**: ${v.length === 0 ? 'nenhuma violação.' : v.map((x) => `${x.id} (${x.impacto}, ${x.nos} nó(s))`).join('; ')}\n`
}
md += `\n## Diferenças que restam e por quê\n\nCada linha com diferença nas tabelas acima traz o motivo e o teto. Em resumo: as telas antigas são comparadas com a base recapturada depois do restyle do dono (\`docs/v5/antes/\`; as originais, com "Estamos de olho" e o minimapa, em \`docs/v5/antes-original/\`); a home e o rodapé diferem da prévia aprovada só nos números (dados fictícios da prévia × banco local); as telas antigas perderam a barra de abas no celular e a aba "Eu" no computador, e os nomes curtos das categorias trocaram a barra por "ou"; na página do projeto só o parágrafo da prévia foi trocado pelo do serviço conectado. Desde a etapa 2, a tela do mapa saiu desta comparação: o mapa da v5 é comparado com as prévias da v5 em \`docs/v5/etapa2.md\` (\`npm run v5:comparar-mapa\`). Qualquer diferença acima do teto (padrão ${TETO_PADRAO}%) ou sem explicação reprova o script.\n\n## Limitações desta etapa\n\n- Os atalhos de lista (\`#mapa/lista-<filtro>\`), agora só na tela Eu, abrem a tela da conta (Acompanhar) sem filtro, até a etapa seguinte.
- No celular, sem a barra de abas, a página geral "E agora?" (\`#/e-agora\`) só abre pelo aviso de falha do mapa; a de cada problema (\`#/e-agora/<id>\`) continua no detalhe e no fim do relato. Mapa (home), Números ("Ver detalhes" na home) e Eu (ícone do cabeçalho e "Minha conta" no rodapé) seguem acessíveis.\n\n## Notas\n\n- O nome do fator MFA (friendlyName) passou a ser "Juntos de Olho"; fatores já cadastrados mantêm o nome antigo.\n- As regras de "Como funciona", a privacidade e a atribuição do mapa saíram da página do projeto (que segue a referência) e estão em \`web/src/v5/textos-servico.js\`, para o diálogo "Dados do mapa" da etapa 2.\n`
writeFileSync(DOCS + 'etapa1.md', md)

const celula = (titulo, src) => `<figure><figcaption>${titulo}</figcaption>${src ? `<img loading="lazy" src="${src}" alt="${titulo}">` : '<p>sem diferença</p>'}</figure>`
const rel = (f) => f.replace(DOCS, '').replaceAll('\\', '/')
let html = `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>Etapa 1 · comparação</title>
<style>body{font:14px/1.4 system-ui;margin:16px;background:#f3f3f0;color:#111}section{margin:0 0 40px}h2{margin:24px 0 4px}h3{margin:12px 0 4px}.linha{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;align-items:start}figure{margin:0}figcaption{font-weight:600}img{max-width:100%;border:1px solid #bbb;display:block}</style>
<h1>Etapa 1 · Referência da v5 × app</h1><p>Esquerda: referência (ou captura de antes). Meio: app. Direita: diferença (rosa) sobre a referência esmaecida.</p>`
for (const g of grupos) {
  html += `<h2>${g}</h2>`
  for (const x of resultados.filter((y) => y.grupo === g)) {
    html += `<section><h3>${x.tela}: ${x.pct === 0 ? '0,000%' : fmt(x.pct) + '%'} (${tam(x.r)})</h3><div class="linha">${celula('Referência', rel(x.ref))}${celula('App', rel(x.app))}${celula('Diferença', x.r.pixels ? `diferenca/${x.id}.png` : '')}</div></section>`
  }
}
writeFileSync(DOCS + 'comparacao-etapa1.html', html)

const falhas = checagens.filter((x) => !x.ok)
console.log(falhas.length ? `\n${falhas.length} verificação(ões) falharam` : '\nTodas as verificações passaram')
process.exit(falhas.length ? 1 : 0)
