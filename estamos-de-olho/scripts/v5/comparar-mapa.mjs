// v5:comparar-mapa — prova visual e de comportamento do mapa da etapa 2.
// Fotografa o mapa (#mapa) nas condições das prévias da v5 (scripts/navegador.mjs, previa.mjs e
// revisao-mapa.mjs do pacote), compara com elas e confere: zoom das camadas de lugares (também
// depois de trocar o tema), PMTiles por Range no `vite preview`, 10 entradas e saídas do mapa
// (canvas, contextos WebGL, watchPosition/clearWatch, ouvintes globais, erros), GPS negado e fora
// do recorte, pinos e cartão com os dados de `teste:criar`, axe no mapa e `npm run teste:mapa`.
// Grava docs/v5/etapa2/ (capturas, referências, diferenças e comparacao.html) e docs/v5/etapa2.md.
// Uso: V5_DIR=<pasta do pacote da v5> npm run v5:comparar-mapa
// Exige `npm run build`, o Supabase local rodando e `npm run teste:criar` feito.
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, subirPreview, WEB, sqlLocal, compararImagens, avaliarPares, SEM_FIXTURE_RODOLFO } from './comum.mjs'
import { NOMES_PINOS } from '../../web/src/v5/pinos.js'

const RAIZ = fileURLToPath(new URL('../../', import.meta.url))
const DOCS = join(RAIZ, 'docs/v5/')
const SAIDA = join(DOCS, 'etapa2/')
const V5 = process.env.V5_DIR
if (!V5) throw new Error('Defina V5_DIR com a pasta do pacote da v5 (Juntos-de-Olho-v5-Claude-Code).')
const PREVIAS = join(V5, 'juntos-verde/previas/')
if (!existsSync(join(WEB, 'dist/index.html'))) throw new Error('Rode `npm run build` antes.')
const TOLERANCIA = 16 // por canal, como na etapa 1
const TETO_PADRAO = 0.5 // % de pixels diferentes aceito por par, como na etapa 1
const EXPLICACOES = JSON.parse(readFileSync(new URL('./comparar-mapa-explicacoes.json', import.meta.url), 'utf8'))

// GPS de teste das prévias: perto do Teatro Polytheama (navegador.mjs) e o da previa.mjs.
const POLYTHEAMA = { longitude: -46.880893, latitude: -23.192376, accuracy: 12 }
const GPS_PREVIA = { latitude: -23.19, longitude: -46.89, accuracy: 10 }
const FORA = { latitude: -22.9, longitude: -47.05, accuracy: 12 }
// As prévias da v5 foram geradas com este argumento (WebGL por software, igual em qualquer máquina).
const ARGS = ['--enable-unsafe-swiftshader']

for (const d of ['app', 'referencia', 'diferenca']) mkdirSync(SAIDA + d, { recursive: true })

const checagens = []
const checar = (nome, ok, detalhe = '') => {
  checagens.push({ nome, ok: !!ok, detalhe })
  console.log(`${ok ? 'OK ' : 'FALHA'} ${nome}${detalhe ? ' — ' + detalhe : ''}`)
}
// Uma verificação que lança exceção reprova com a mensagem, e o script segue para as outras.
async function etapa(nome, fn) {
  try {
    await fn()
  } catch (e) {
    checar(`${nome}: concluiu sem exceção`, false, String(e.message || e).split('\n')[0].slice(0, 220))
  }
}

// Só no teste: guarda a instância do MapLibre em window.__mapa, por uma armadilha no
// Object.prototype na primeira atribuição de `_canvasContainer` (feita no construtor do Map).
// Nenhum código do app expõe o mapa.
const ARMADILHA = () => {
  Object.defineProperty(Object.prototype, '_canvasContainer', {
    configurable: true,
    set(v) {
      Object.defineProperty(this, '_canvasContainer', { value: v, writable: true, configurable: true, enumerable: true })
      window.__mapa = this
    },
  })
}
// Espiões do ciclo de vida: getCurrentPosition, watchPosition/clearWatch, contextos WebGL criados e ouvintes em
// window e document (adicionados menos removidos, por tipo e função).
const ESPIOES = () => {
  const e = (window.__espiao = { leituras: 0, watch: 0, clear: 0, contextos: [], ouvintes: new Map() })
  const g = navigator.geolocation
  if (g) {
    const w = g.watchPosition.bind(g)
    const c = g.clearWatch.bind(g)
    const l = g.getCurrentPosition.bind(g)
    g.getCurrentPosition = (...a) => { e.leituras++; return l(...a) }
    g.watchPosition = (...a) => { e.watch++; return w(...a) }
    g.clearWatch = (...a) => { e.clear++; return c(...a) }
  }
  const getContext = HTMLCanvasElement.prototype.getContext
  HTMLCanvasElement.prototype.getContext = function (tipo, ...r) {
    const ctx = getContext.call(this, tipo, ...r)
    if (ctx && /webgl/.test(tipo) && !e.contextos.includes(ctx)) e.contextos.push(ctx)
    return ctx
  }
  const add = EventTarget.prototype.addEventListener
  const rem = EventTarget.prototype.removeEventListener
  const chave = (alvo, tipo, fn, op) => `${alvo === window ? 'w' : 'd'}:${tipo}:${typeof op === 'boolean' ? op : !!op?.capture}`
  EventTarget.prototype.addEventListener = function (tipo, fn, op) {
    if ((this === window || this === document) && fn) {
      const k = chave(this, tipo, fn, op)
      if (!e.ouvintes.has(k)) e.ouvintes.set(k, new Set())
      e.ouvintes.get(k).add(fn)
    }
    return add.call(this, tipo, fn, op)
  }
  EventTarget.prototype.removeEventListener = function (tipo, fn, op) {
    if ((this === window || this === document) && fn) e.ouvintes.get(chave(this, tipo, fn, op))?.delete(fn)
    return rem.call(this, tipo, fn, op)
  }
  window.__estado = () => ({
    leituras: e.leituras,
    watch: e.watch,
    clear: e.clear,
    contextos: e.contextos.length,
    vivos: e.contextos.filter((c) => !c.isContextLost()).length,
    canvas: document.querySelectorAll('canvas.maplibregl-canvas').length,
    ouvintes: [...e.ouvintes.values()].reduce((n, s) => n + s.size, 0),
  })
}

// Espera o mapa parar e terminar de desenhar (evento idle), mais `extra` ms para o fade dos rótulos.
async function esperarMapa(page, extra = 1250) {
  await page.waitForFunction(() => window.__mapa?.getLayer?.('destaque') != null, null, { timeout: 20000 })
  await page.evaluate(() => new Promise((ok, falha) => {
    const m = window.__mapa
    const t = setTimeout(() => falha(new Error('mapa sem idle')), 15000)
    const fim = () => { clearTimeout(t); ok() }
    if (m.loaded() && !m.isMoving() && m.areTilesLoaded()) { m.once('idle', fim); m.triggerRepaint() } else m.once('idle', fim)
  }))
  await page.waitForTimeout(extra)
}

const erros = []
function vigiar(page, rotulo) {
  page.on('pageerror', (e) => erros.push(`[${rotulo}] ${e.message}`))
  page.on('console', (m) => { if (m.type() === 'error') erros.push(`[${rotulo}] ${m.text().slice(0, 200)}`) })
  page.on('request', (r) => { if (r.url().startsWith('https:')) erros.push(`[${rotulo}] recurso externo: ${r.url()}`) })
}

// ---- execução ----
let n = 0
try { n = Number(sqlLocal("select count(*) from problemas where status in ('aberto','pendente','resolvido')")) } catch (e) { throw new Error('Supabase local fora do ar: ' + e.message) }
if (!n) throw new Error('Nenhum problema no banco local: rode `npm run teste:criar`.')

const { base, parar } = await subirPreview()
let browser
const resultados = []
const axeResultados = {}
let resumoTesteMapa = ''
try {
  browser = await chromium.launch({ channel: 'chrome', args: ARGS })
  const utilitaria = await browser.newPage()
  // esquema: o tema do aparelho (prefers-color-scheme), que o mapa segue; 'dark' como navegador.mjs.
  const novoContexto = async ({ largura, altura, gps = POLYTHEAMA, esquema = 'dark', semPinos = true, extra = {} }) => {
    const ctx = await browser.newContext({
      viewport: { width: largura, height: altura }, deviceScaleFactor: 1, locale: 'pt-BR', colorScheme: esquema,
      ...(gps ? { geolocation: gps, permissions: ['geolocation'] } : { permissions: [] }),
      ...extra,
    })
    await ctx.addInitScript(ARMADILHA)
    await ctx.addInitScript(ESPIOES)
    // As prévias da v5 não têm pinos de ocorrências: nas capturas, a consulta da área volta vazia.
    if (semPinos) await ctx.route('**/rest/v1/rpc/problemas_na_area', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '[]' }))
    return ctx
  }
  const par = async ({ id, tela, ref, app }) => {
    copyFileSync(PREVIAS + ref, SAIDA + `referencia/${ref.replace('/', '-')}`)
    const r = await compararImagens(utilitaria, PREVIAS + ref, SAIDA + `app/${app}.png`, TOLERANCIA)
    const pct = (r.pixels / r.area) * 100
    if (r.pixels > 0) writeFileSync(SAIDA + `diferenca/${id}.png`, Buffer.from(r.mapa, 'base64'))
    delete r.mapa
    resultados.push({ id, tela, ref: `referencia/${ref.replace('/', '-')}`, app: `app/${app}.png`, r, pct })
    console.log(`${id}: ${pct.toFixed(3)}%  (${r.larguraA}x${r.alturaA} vs ${r.larguraB}x${r.alturaB})`)
  }
  const tema = async (page) => page.evaluate(() => ({
    noite: document.documentElement.classList.contains('noite'),
    botoes: document.querySelectorAll('#tema').length,
    barras: [...document.querySelectorAll('meta[name="theme-color"]')].map((m) => m.content),
    chave: localStorage.getItem('jdo-verde-tema'),
  }))
  const conferirTema = async (page, nome, noite) => {
    const t = await tema(page)
    checar(`${nome}: tema ${noite ? 'noturno' : 'claro'} (classe, cor da barra, sem botão de tema nem chave local)`,
      t.noite === noite && t.botoes === 0 && t.chave === null && t.barras.length > 0 && t.barras.every((c) => c === (noite ? '#092f2a' : '#f9f8f4')),
      JSON.stringify(t))
  }
  const abrirMapa = async (page, url = '#mapa') => {
    await page.goto(base + url, { waitUntil: 'load' })
    // O #aguarde só existe depois que o módulo do mapa monta o #atlas: primeiro o canvas.
    await page.waitForSelector('#mapa canvas', { timeout: 20000 })
    await page.waitForSelector('#aguarde', { state: 'hidden', timeout: 20000 })
    await page.evaluate(() => document.fonts.ready)
  }
  const vista = (page) => page.evaluate(() => { const m = window.__mapa; const c = m.getCenter(); return { lng: c.lng, lat: c.lat, zoom: m.getZoom() } })
  const mesmaVista = (a, b) => Math.abs(a.lng - b.lng) < 1e-9 && Math.abs(a.lat - b.lat) < 1e-9 && Math.abs(a.zoom - b.zoom) < 1e-9
  // Troca o tema do aparelho com o mapa aberto e espera o estilo novo desenhar.
  const trocarEsquema = async (page, esquema) => {
    await page.emulateMedia({ colorScheme: esquema })
    await page.waitForFunction((noite) => document.documentElement.classList.contains('noite') === noite, esquema === 'dark')
    await page.waitForFunction(() => window.__mapa?.getLayer('destaque') != null && window.__mapa.isStyleLoaded(), null, { timeout: 20000 })
  }
  const locais = JSON.parse(readFileSync(join(WEB, 'public/juntos/locais.json'), 'utf8'))
  // Como abrirLocal() de navegador.mjs: link ?local= (o mapa é a primeira tela da página).
  const abrirLocal = async (page, termo) => {
    const l = locais.find((x) => x.nome.includes(termo))
    const u = new URL(page.url())
    u.searchParams.set('local', [l.cat, l.nome, l.pt.join(',')].join('|'))
    await page.goto(u.href)
    await page.waitForSelector('#ficha h2')
  }

  // 1. Capturas nas condições das prévias (navegador.mjs: 1400×840 e 390×844, GPS no Polytheama,
  // tema do aparelho escuro; dia.png com o aparelho trocado para claro com o mapa aberto).
  await etapa('noite.png, dia.png e municipio.png', async () => {
    const ctx = await novoContexto({ largura: 1400, altura: 840 })
    const p = await ctx.newPage(); vigiar(p, 'noite')
    // Escolha manual de antes do tema automático: o mapa apaga a chave ao abrir.
    await p.goto(base, { waitUntil: 'load' })
    await p.evaluate(() => localStorage.setItem('jdo-verde-tema', 'false'))
    await abrirMapa(p)
    await p.waitForSelector('.me')
    await esperarMapa(p)
    await conferirTema(p, 'Aparelho escuro', true)
    await p.screenshot({ path: SAIDA + 'app/noite.png' })
    const v0 = await vista(p)
    await trocarEsquema(p, 'light')
    await p.mouse.move(700, 600)
    await esperarMapa(p)
    const v1 = await vista(p)
    await conferirTema(p, 'Aparelho trocado para claro com o mapa aberto', false)
    checar('Tema trocado com o mapa aberto mantém posição e zoom', mesmaVista(v0, v1), `${JSON.stringify(v0)} → ${JSON.stringify(v1)}`)
    await p.screenshot({ path: SAIDA + 'app/dia.png' })
    await p.reload(); await p.waitForSelector('.me')
    await conferirTema(p, 'Aparelho claro, depois de recarregar', false)
    // Fora da vista das prévias: outro centro e outro zoom, mantidos na troca de tema.
    await p.evaluate(() => window.__mapa.jumpTo({ center: [-46.8712, -23.2031], zoom: 15.3 }))
    await esperarMapa(p, 0)
    const v2 = await vista(p)
    await trocarEsquema(p, 'dark')
    await esperarMapa(p, 0)
    const v3 = await vista(p)
    await conferirTema(p, 'Aparelho de volta ao escuro', true)
    checar('Tema trocado em outro centro e zoom (15,3) mantém os dois', mesmaVista(v2, v3) && Math.abs(v3.zoom - 15.3) < 1e-9, `${JSON.stringify(v2)} → ${JSON.stringify(v3)}`)
    // municipio.png: o mesmo caminho de navegador.mjs depois do dia.png.
    await p.click('#voltar')
    await p.waitForSelector('#capa', { state: 'visible' })
    const naHome = await tema(p)
    checar('Home com o aparelho escuro: sem a classe noite e todas as barras (theme-color) no papel #f9f8f4', !naHome.noite && naHome.barras.length === 2 && naHome.barras.every((c) => c === '#f9f8f4'), JSON.stringify(naHome))
    // O ouvinte do tema saiu com o mapa: trocar o tema do aparelho na home não mexe em nada.
    const errosAntes = erros.length
    await p.emulateMedia({ colorScheme: 'light' })
    await p.waitForTimeout(300)
    await p.emulateMedia({ colorScheme: 'dark' })
    await p.waitForTimeout(300)
    const depois = await tema(p)
    checar('Depois de sair do mapa, trocar o tema do aparelho na home não põe html.noite nem dá erro', !depois.noite && erros.length === errosAntes && depois.barras.every((c) => c === '#f9f8f4'), JSON.stringify(depois))
    await p.click('#perto')
    await p.waitForSelector('.me')
    await conferirTema(p, 'Mapa reaberto pela home', true)
    await p.click('#camadas'); await p.check('#divisas'); await p.click('#sairCamadas')
    await abrirLocal(p, 'Japy')
    // Troca de tema com a ficha de um lugar aberta: a ficha fica.
    const fichaAntes = (await p.locator('#ficha h2').innerText()).trim()
    await trocarEsquema(p, 'light')
    await esperarMapa(p, 0)
    const fichaDepois = (await p.locator('#ficha:not([hidden]) h2').innerText().catch(() => '')).trim()
    checar('Tema trocado com a ficha de um lugar aberta: a ficha continua aberta', fichaDepois !== '' && fichaDepois === fichaAntes, `"${fichaAntes}" → "${fichaDepois}"`)
    await trocarEsquema(p, 'dark')
    await esperarMapa(p, 0)
    await p.click('#ficha .icone')
    await p.click('#inicio')
    await p.click('#salvos')
    await p.click('#inicio')
    await abrirLocal(p, 'Terminal Central')
    await p.click('#inicio')
    await p.click('#ver-cidade')
    await esperarMapa(p)
    await p.screenshot({ path: SAIDA + 'app/municipio.png' })
    await ctx.close()
  })
  await etapa('telefone.png', async () => {
    const ctx = await novoContexto({ largura: 390, altura: 844 })
    const p = await ctx.newPage(); vigiar(p, 'telefone')
    await abrirMapa(p)
    await p.waitForSelector('.me')
    await esperarMapa(p)
    await conferirTema(p, 'Celular, aparelho escuro', true)
    checar('Celular: sem aba Lugares nem alternador (#aba-lugares, #alternar)', (await p.locator('#aba-lugares, #alternar').count()) === 0)
    await p.screenshot({ path: SAIDA + 'app/telefone.png' })
    await ctx.close()
  })
  await etapa('cel-mapa.png', async () => {
    // previa.mjs: celular 390×844, GPS (-23,19; -46,89), mapa aberto pelo "Explorar o mapa" da home,
    // página nova do Playwright (tema do aparelho claro).
    const ctx = await novoContexto({ largura: 390, altura: 844, gps: GPS_PREVIA, esquema: 'light' })
    const p = await ctx.newPage(); vigiar(p, 'cel-mapa')
    await p.goto(base, { waitUntil: 'load' })
    await p.waitForSelector('#capa', { state: 'visible' })
    await p.click('#perto')
    await p.waitForSelector('#gps')
    await p.waitForSelector('.me')
    await esperarMapa(p, 1150)
    await p.screenshot({ path: SAIDA + 'app/cel-mapa.png' })
    await ctx.close()
  })
  await etapa('revisão da Ponte Paulino Nivoloni', async () => {
    // revisao-mapa.mjs: 1360×820, sem GPS, tema claro, zoom 18,2 no ponto da ponte, recorte
    // 560×460 em (400, 180); a noturna é a mesma vista no zoom 19, depois de trocar o tema.
    const ctx = await novoContexto({ largura: 1360, altura: 820, gps: null, esquema: 'light' })
    const p = await ctx.newPage(); vigiar(p, 'paulino')
    await abrirMapa(p)
    const ir = async (zoom) => {
      await p.evaluate((z) => window.__mapa.jumpTo({ center: [-46.881691, -23.1990545], zoom: z }), zoom)
      await esperarMapa(p)
    }
    // Sem GPS aparece o aviso "Permita a localização" (fora do recorte da imagem); espera ele sumir.
    await p.waitForSelector('#mensagem', { state: 'hidden', timeout: 12000 }).catch(() => {})
    await esperarMapa(p, 0)
    await ir(18.2)
    const recorte = { x: 400, y: 180, width: 560, height: 460 }
    await p.screenshot({ path: SAIDA + 'app/paulino-depois.png', clip: recorte })
    await trocarEsquema(p, 'dark')
    await ir(19)
    await p.screenshot({ path: SAIDA + 'app/paulino-noite.png', clip: recorte })
    await ctx.close()
  })
  const pares = [
    ['noite', 'Mapa no tema escuro do aparelho (1400×840)', 'noite.png', 'noite'],
    ['dia', 'Mapa depois de o aparelho passar a claro (1400×840)', 'dia.png', 'dia'],
    ['municipio', 'Município inteiro, com divisas (1400×840)', 'municipio.png', 'municipio'],
    ['telefone', 'Mapa no celular, escuro (390×844)', 'telefone.png', 'telefone'],
    ['cel-mapa', 'Mapa no celular aberto pela home, claro (390×844)', 'cel-mapa.png', 'cel-mapa'],
    ['paulino-depois', 'Ponte Paulino Nivoloni, claro, zoom 18,2 (recorte 560×460)', 'revisao/paulino-depois.png', 'paulino-depois'],
    ['paulino-noite', 'Ponte Paulino Nivoloni, escuro, zoom 19 (recorte 560×460)', 'revisao/paulino-noite.png', 'paulino-noite'],
  ]
  for (const [id, tela, ref, app] of pares) {
    if (existsSync(SAIDA + `app/${app}.png`)) await par({ id, tela, ref, app })
    else checar(`Captura ${app}.png feita`, false)
  }

  // Entorno reproduzível: mapa sem rolagem horizontal nos tamanhos da matriz de aceite.
  await etapa('tamanhos', async () => {
    for (const [nome, largura, altura] of [['1400×840', 1400, 840], ['390×844', 390, 844], ['320×720', 320, 720], ['tablet 768×1024', 768, 1024], ['paisagem 844×390', 844, 390]]) {
      const ctx = await novoContexto({ largura, altura })
      const p = await ctx.newPage(); vigiar(p, 'tamanho ' + nome)
      await abrirMapa(p)
      await p.waitForSelector('.me')
      await esperarMapa(p, 200)
      const r = await p.evaluate(() => ({ sw: document.documentElement.scrollWidth, w: innerWidth }))
      checar(`Mapa em ${nome}: sem rolagem horizontal`, r.sw <= r.w, `scrollWidth ${r.sw}, largura ${r.w}`)
      await ctx.close()
    }
  })

  // 2. Zoom: as quatro camadas de lugares aparecem e somem nos limites de regras (lugares.js),
  // aproximando e afastando, nos dois temas.
  await etapa('zoom', async () => {
    const LIMITES = { destaque: 12.5, publicos: 13.6, outros: 14.6, paradas: 15.6 }
    const ctx = await novoContexto({ largura: 1280, altura: 800 })
    const p = await ctx.newPage(); vigiar(p, 'zoom')
    await abrirMapa(p)
    await esperarMapa(p, 0)
    const percorrer = async (nomeTema) => {
      const linhas = []
      let ok = true
      for (const zoom of [11.9, 12.9, 14.1, 15, 16, 15, 14.1, 12.9, 11.9]) {
        const c = await p.evaluate(({ zoom, ids }) => new Promise((ok, falha) => {
          const m = window.__mapa
          const t = setTimeout(() => falha(new Error('mapa não estabilizou')), 12000)
          m.once('idle', () => { clearTimeout(t); ok(Object.fromEntries(ids.map((id) => [id, m.queryRenderedFeatures({ layers: [id] }).length]))) })
          m.jumpTo({ center: [-46.880893, -23.192376], zoom })
        }), { zoom, ids: Object.keys(LIMITES) })
        const certos = Object.entries(LIMITES).every(([id, min]) => (c[id] > 0) === (zoom >= min))
        if (!certos) ok = false
        linhas.push(`${String(zoom).replace('.', ',')}: ${Object.entries(c).map(([k, v]) => `${k} ${v}`).join(', ')}${certos ? '' : ' (FORA DA REGRA)'}`)
      }
      checar(`Zoom 11,9 → 16 → 11,9 no tema ${nomeTema}: camadas nos limites 12,5 / 13,6 / 14,6 / 15,6`, ok, linhas.join('; '))
    }
    const regras = await p.evaluate(() => Object.fromEntries(['destaque', 'publicos', 'outros', 'paradas'].map((id) => [id, window.__mapa.getLayer(id)?.minzoom])))
    checar('minzoom das camadas igual à tabela do GUIA-VERDE', JSON.stringify(regras) === JSON.stringify(LIMITES), JSON.stringify(regras))
    await percorrer((await tema(p)).noite ? 'escuro' : 'claro')
    await trocarEsquema(p, 'light')
    await esperarMapa(p, 0)
    await percorrer((await tema(p)).noite ? 'escuro' : 'claro')
    await ctx.close()
  })

  // 3. PMTiles: pedido Range ao vite preview responde 206 com os bytes do arquivo.
  await etapa('PMTiles', async () => {
    const arquivo = readFileSync(join(WEB, 'public/juntos/jundiai.pmtiles')).subarray(0, 16)
    for (const caminho of ['juntos/jundiai.pmtiles', 'juntos/jundiai.pmtiles?v=teste']) {
      const r = await fetch(base + caminho, { headers: { Range: 'bytes=0-15' } })
      const corpo = Buffer.from(await r.arrayBuffer())
      checar(`Range bytes=0-15 em ${caminho}: 206, 16 bytes iguais ao arquivo, começando por "PMTiles"`,
        r.status === 206 && corpo.length === 16 && corpo.equals(arquivo) && corpo.subarray(0, 7).toString('latin1') === 'PMTiles',
        `status ${r.status}, ${corpo.length} bytes, content-range ${r.headers.get('content-range')}, início "${corpo.subarray(0, 7).toString('latin1')}"`)
    }
  })

  // 4. Ciclo de vida: 10 entradas e saídas do mapa pela home (Explorar o mapa / Voltar).
  await etapa('ciclo de vida', async () => {
    const ctx = await novoContexto({ largura: 1280, altura: 800 })
    const p = await ctx.newPage(); vigiar(p, 'ciclo')
    const errosCiclo = []
    p.on('pageerror', (e) => errosCiclo.push(e.message))
    p.on('console', (m) => { if (m.type() === 'error') errosCiclo.push(m.text().slice(0, 200)) })
    await p.goto(base, { waitUntil: 'load' })
    await p.waitForSelector('#capa', { state: 'visible' })
    const estado = () => p.evaluate(() => window.__estado())
    await p.waitForTimeout(500)
    const home = await estado()
    checar('Home antes do mapa: nenhum watchPosition nem getCurrentPosition', home.watch === 0 && home.leituras === 0, `watch ${home.watch}, getCurrentPosition ${home.leituras}`)
    const noMapa = []
    const naHome = []
    for (let i = 0; i < 10; i++) {
      await p.click('#perto')
      await p.waitForSelector('.me', { timeout: 20000 })
      await esperarMapa(p, 0)
      noMapa.push(await estado())
      await p.click('#voltar')
      await p.waitForSelector('#capa', { state: 'visible' })
      await p.waitForTimeout(150)
      naHome.push(await estado())
    }
    const maxCanvas = Math.max(...noMapa.map((e) => e.canvas))
    const maxVivos = Math.max(...noMapa.map((e) => e.vivos))
    const fim = naHome.at(-1)
    checar('10 entradas: no máximo 1 canvas maplibregl-canvas com o mapa aberto', maxCanvas <= 1, `máximo ${maxCanvas}`)
    checar('10 entradas: no máximo 1 contexto WebGL vivo com o mapa aberto', maxVivos <= 1, `máximo ${maxVivos}; criados ${fim.contextos}`)
    checar('Depois de sair: nenhum canvas do mapa e nenhum contexto WebGL vivo', fim.canvas === 0 && fim.vivos === 0, `canvas ${fim.canvas}, vivos ${fim.vivos}`)
    checar('watchPosition e clearWatch balanceados (fora do mapa, nenhum watch ativo)', fim.watch === fim.clear && fim.watch >= 10 && naHome.every((e) => e.watch === e.clear), `watch ${fim.watch}, clearWatch ${fim.clear}`)
    checar('Ouvintes em window/document não acumulam (1ª saída = 10ª saída)', naHome[0].ouvintes === fim.ouvintes, `depois da 1ª: ${naHome[0].ouvintes}; da 10ª: ${fim.ouvintes}`)
    checar('10 entradas e saídas sem erro de script', errosCiclo.length === 0, errosCiclo.slice(0, 3).join(' | '))
    // Tela antiga depois da home: as cores originais da barra voltam (a clara e a do media escuro).
    await p.evaluate(() => { location.hash = '#/e-agora' })
    await p.waitForFunction(() => !document.documentElement.classList.contains('v5'))
    const antigas = await p.evaluate(() => [...document.querySelectorAll('meta[name="theme-color"]')].map((m) => m.content))
    // As cores originais são as do index.html servido, lidas antes de a home trocá-las (o dono
    // pode mudá-las, como fez com a escura, de #141414 para #092f2a).
    const originais = await p.evaluate(async () => {
      const html = await (await fetch(location.pathname, { cache: 'no-store' })).text()
      const doc = new DOMParser().parseFromString(html, 'text/html')
      return [...doc.querySelectorAll('meta[name="theme-color"]')].map((m) => m.content)
    })
    checar('Tela antiga depois da home: theme-color de volta às cores originais do index.html', originais.length === 2 && JSON.stringify(antigas) === JSON.stringify(originais), `${JSON.stringify(antigas)}; originais ${JSON.stringify(originais)}`)
    await ctx.close()
  })

  // 5. GPS negado e fora do recorte.
  await etapa('GPS negado', async () => {
    const ctx = await novoContexto({ largura: 390, altura: 844, gps: null })
    const p = await ctx.newPage(); vigiar(p, 'gps-negado')
    await abrirMapa(p)
    await p.getByText(/Permita a localização/).waitFor({ timeout: 10000 })
    const msg = (await p.locator('#mensagem').innerText()).trim()
    checar('GPS negado: mostra a mensagem da v5', msg === 'Permita a localização no navegador para relatar.', `"${msg}"`)
    await esperarMapa(p, 0)
    const z0 = await p.evaluate(() => window.__mapa.getZoom())
    await p.click('#mais')
    await p.waitForTimeout(700)
    const z1 = await p.evaluate(() => window.__mapa.getZoom())
    const bloqueio = await p.locator('#aguarde:visible, [role="alertdialog"], dialog[open]').count()
    checar('GPS negado: o mapa continua consultável (zoom pelo botão, sem tela de erro)', z1 > z0 && bloqueio === 0 && (await p.locator('.me').count()) === 0, `zoom ${z0.toFixed(2)} → ${z1.toFixed(2)}`)
    await p.screenshot({ path: SAIDA + 'app/gps-negado.png' })
    await ctx.close()
  })
  await etapa('GPS fora do recorte', async () => {
    const ctx = await novoContexto({ largura: 390, altura: 844, gps: FORA })
    const p = await ctx.newPage(); vigiar(p, 'gps-fora')
    await abrirMapa(p)
    await p.getByText(/fora da área/).waitFor({ timeout: 10000 })
    const msg = (await p.locator('#mensagem').innerText()).trim()
    const e = await p.evaluate(() => window.__estado())
    const ativo = await p.locator('#gps.ativo').count()
    checar('GPS fora do recorte: mostra a mensagem e para o GPS', msg === 'Você está fora da área deste mapa de Jundiaí.' && e.watch === e.clear && ativo === 0 && (await p.locator('.me').count()) === 0,
      `"${msg}"; watch ${e.watch}, clearWatch ${e.clear}`)
    await ctx.close()
  })

  // 6. Pinos reais (teste:criar): aparecem na área e o toque abre o cartão.
  await etapa('pinos', async () => {
    const [lat, lng, id] = sqlLocal("select ST_Y(ponto::geometry), ST_X(ponto::geometry), id from problemas where status='aberto' and categoria='buraco' and " + SEM_FIXTURE_RODOLFO + " order by id limit 1").split('|')
    const ctx = await novoContexto({ largura: 1280, altura: 800, semPinos: false })
    const p = await ctx.newPage(); vigiar(p, 'pinos')
    const respostas = []
    p.on('response', async (r) => { if (r.url().includes('/rpc/problemas_na_area') && r.ok()) respostas.push(await r.json().catch(() => [])) })
    // Desenhos do dono (juntos/pinos/*.svg): quais chegaram com 200 e se algum caiu no desenho antigo.
    const desenhos = new Set()
    const reservas = []
    p.on('response', (r) => {
      const m = r.url().match(/\/juntos\/pinos\/(pino-[a-z_-]+)\.svg/)
      if (m && r.status() === 200) desenhos.add(m[1])
    })
    p.on('console', (m) => { if (m.type() === 'warning' && m.text().includes('sem o desenho novo')) reservas.push(m.text()) })
    const imagensNoMapa = () => p.evaluate((nomes) => nomes.filter((n) => !window.__mapa.hasImage(n)), NOMES_PINOS)
    await abrirMapa(p)
    await p.waitForSelector('.me')
    await esperarMapa(p, 0)
    await p.evaluate(([x, y]) => window.__mapa.jumpTo({ center: [x, y], zoom: 15.5 }), [Number(lng), Number(lat)])
    await p.waitForTimeout(1200) // consulta da área 300 ms depois do moveend
    await esperarMapa(p, 300)
    const linhas = respostas.at(-1) || []
    const noMapa = await p.evaluate(() => window.__mapa.queryRenderedFeatures({ layers: ['ocorrencias'] }).map((f) => f.properties.id))
    checar('Pinos: problemas_na_area devolve o problema e o pino aparece na camada ocorrencias', linhas.some((l) => l.id === id) && noMapa.includes(id),
      `${respostas.length} consulta(s), última com ${linhas.length} linha(s); ${noMapa.length} pino(s) desenhado(s)`)
    const faltam = await imagensNoMapa()
    const semArquivo = NOMES_PINOS.filter((n) => !desenhos.has(n))
    checar(`Pinos: as ${NOMES_PINOS.length} imagens (estado × categoria) estão no mapa, vindas dos desenhos do dono em juntos/pinos/`,
      NOMES_PINOS.length === 27 && faltam.length === 0 && semArquivo.length === 0 && reservas.length === 0,
      `faltam no mapa: ${faltam.length ? faltam.join(', ') : 'nenhuma'}; arquivos sem 200: ${semArquivo.length ? semArquivo.join(', ') : 'nenhum'}; desenho antigo usado: ${reservas.length}`)
    await p.screenshot({ path: SAIDA + 'app/pinos.png' })
    const xy = await p.evaluate(([x, y]) => window.__mapa.project([x, y]), [Number(lng), Number(lat)])
    const caixa = await p.locator('#mapa canvas').boundingBox()
    await p.mouse.click(caixa.x + xy.x, caixa.y + xy.y - 20)
    await p.waitForSelector('#ficha:not([hidden]) .situacao', { timeout: 10000 })
    const h2 = (await p.locator('#ficha h2').innerText()).trim()
    checar('Pinos: tocar no pino abre o cartão do problema', h2 === 'Buraco na via' && (await p.locator('.maplibregl-marker .escolha').count()) === 0, `h2 "${h2}"`)
    await p.screenshot({ path: SAIDA + 'app/cartao.png' })
    // Troca de tema com os pinos reais na tela: a camada volta com o estilo novo.
    await p.keyboard.press('Escape')
    await trocarEsquema(p, 'light')
    await esperarMapa(p, 300)
    const depoisDoTema = await p.evaluate(() => ({ camada: !!window.__mapa.getLayer('ocorrencias'), ids: window.__mapa.queryRenderedFeatures({ layers: ['ocorrencias'] }).map((f) => f.properties.id) }))
    checar('Tema trocado com pinos reais: a camada ocorrencias continua e desenha o pino', depoisDoTema.camada && depoisDoTema.ids.includes(id), `${depoisDoTema.ids.length} pino(s) depois da troca`)
    const faltamDepois = await imagensNoMapa()
    checar(`Tema trocado: as ${NOMES_PINOS.length} imagens dos pinos voltam ao estilo novo`, faltamDepois.length === 0, faltamDepois.length ? 'faltam ' + faltamDepois.join(', ') : 'todas')
    await ctx.close()
  })

  // 7. axe no mapa (CSP contornada só aqui: o script do axe é injetado pelo teste).
  await etapa('axe', async () => {
    for (const [nome, largura, altura] of [['mapa (1280×800)', 1280, 800], ['mapa no celular (390×844)', 390, 844]]) {
      const ctx = await novoContexto({ largura, altura, extra: { bypassCSP: true } })
      const p = await ctx.newPage(); vigiar(p, 'axe ' + nome)
      await abrirMapa(p)
      await p.waitForSelector('.me')
      await esperarMapa(p, 300)
      await p.addScriptTag({ path: WEB + 'node_modules/axe-core/axe.min.js' })
      const res = await p.evaluate(() => axe.run(document, { resultTypes: ['violations'] }))
      axeResultados[nome] = res.violations.map((v) => ({ id: v.id, impacto: v.impact, descricao: v.help, nos: v.nodes.length }))
      const graves = res.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')
      checar(`axe em ${nome}: sem violações sérias ou críticas`, graves.length === 0, `${res.violations.length} violação(ões) no total${graves.length ? ': ' + graves.map((v) => v.id).join(', ') : ''}`)
      await ctx.close()
    }
  })

  checar('Capturas e verificações sem erro de script nem recurso externo', erros.length === 0, erros.slice(0, 4).join(' | '))
} finally {
  if (browser) await browser.close()
  parar()
}

// 8. teste:mapa (prova por HTTP do corte de problemas_no_mapa e da cobertura de problemas_na_area).
try {
  const saida = execFileSync(process.execPath, [join(RAIZ, 'scripts/teste/mapa-http.mjs')], { cwd: WEB, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  resumoTesteMapa = saida.trim()
  checar('npm run teste:mapa', true, resumoTesteMapa.split('\n').at(-1))
} catch (e) {
  resumoTesteMapa = `${e.stdout || ''}${e.stderr || ''}`.trim()
  checar('npm run teste:mapa', false, resumoTesteMapa.split('\n').at(-1))
}

// ---- saídas ----
const { avaliados, falhas: falhasPares } = avaliarPares(resultados, EXPLICACOES, TETO_PADRAO)
checagens.push(...falhasPares)
const fmt = (x) => x.toLocaleString('pt-BR', { minimumFractionDigits: 3, maximumFractionDigits: 3 })
const tam = (r) => (r.larguraA === r.larguraB && r.alturaA === r.alturaB ? `${r.larguraA}×${r.alturaA}` : `${r.larguraA}×${r.alturaA} → ${r.larguraB}×${r.alturaB}`)
const regiao = (r) => (r.pixels ? `linhas ${r.primeira}–${r.ultima}` : '—')
const pctTxt = (x) => (x.pct === 0 ? '0,000%' : `${fmt(x.pct)}%`)

let md = `# Etapa 2 · Mapa da v5 · Prova visual e de comportamento

Gerado por \`npm run v5:comparar-mapa\` (exige a variável de ambiente \`V5_DIR\`, com a pasta do pacote da v5; \`npm run build\`; Supabase local com \`npm run teste:criar\`; Chrome instalado, \`vite preview\` do build, DPR 1, WebGL por software como nas prévias). A diferença é a fração de pixels em que algum canal difere em mais de ${TOLERANCIA} (de 255), com o mesmo teto por par e a mesma regra da etapa 1: diferença sem explicação ou acima do teto (padrão ${String(TETO_PADRAO).replace('.', ',')}%) reprova o script.

As capturas do app ficam em \`docs/v5/etapa2/app/\`, as prévias da v5 copiadas em \`docs/v5/etapa2/referencia/\`, os mapas de diferença em \`docs/v5/etapa2/diferenca/\` e o lado a lado em \`docs/v5/etapa2/comparacao.html\`.

## Como as capturas foram feitas

Cada captura reproduz as condições do script da v5 que gerou a prévia:

- \`noite.png\`, \`dia.png\`, \`municipio.png\` e \`telefone.png\` (\`scripts/navegador.mjs\`): GPS de teste perto do Teatro Polytheama (longitude −46,880893, latitude −23,192376, precisão de 12 m), 1400×840 ou 390×844, aparelho no tema escuro (\`colorScheme: 'dark'\`). O mapa segue o tema do aparelho, sem botão próprio: \`dia.png\` é a mesma página depois de o aparelho passar a claro (\`emulateMedia\`), como na v5. O município inteiro vem pelo mesmo caminho de \`navegador.mjs\` (voltar à home, reabrir o mapa, divisas em Camadas, fichas da Japy e do Terminal Central, Início e Município inteiro).
- \`cel-mapa.png\` (\`scripts/previa.mjs\`): 390×844, GPS (−23,19; −46,89; 10 m), mapa aberto pelo "Explorar o mapa" da home, aparelho no tema claro (o padrão da página nova do Playwright).
- \`revisao/paulino-depois.png\` e \`revisao/paulino-noite.png\` (\`scripts/revisao-mapa.mjs\`): 1360×820, sem GPS, ponto da ponte, zoom 18,2 no claro e 19 no escuro (o zoom em que o script da v5 termina antes de fotografar; o tema passa a escuro pelo aparelho), recorte 560×460 em (400, 180).
- Pinos de ocorrências não aparecem nas prévias da v5. Nas capturas, a consulta \`problemas_na_area\` responde vazia (interceptada pelo teste), e nenhum pino aparece no quadro. Os pinos são provados à parte, com os dados reais de \`teste:criar\`.
- A instância do MapLibre é lida por uma armadilha no \`addInitScript\` do teste; o app não expõe o mapa.
- O contorno de foco na marca (\`#inicio\`) aparece porque o app mantém o foco que a v5 também põe nela ao abrir o mapa. Na página da v5 esse foco se perde logo depois, por causa não identificada (um focusout sem pilha de script), e as prévias saem sem o contorno. É a única diferença nos pares que não são idênticos.
- Não há par para \`sem-gps.png\`: ela mostra o formulário de relato da v5, que entra na etapa 3.

## Verificações de comportamento

| Verificação | Resultado | Detalhe |
|---|---|---|
${checagens.map((x) => `| ${x.nome} | ${x.ok ? 'ok' : '**FALHOU**'} | ${String(x.detalhe || '').replaceAll('|', '/')} |`).join('\n')}

## Prévias da v5 × app

| Tela | Tamanho | Diferença | Onde | Explicação |
|---|---|---|---|---|
${resultados.map((x) => `| ${x.tela} | ${tam(x.r)} | ${pctTxt(x)} | ${regiao(x.r)} | ${avaliados.get(x.id).exp} |`).join('\n')}

## Acessibilidade (axe-core)

${Object.entries(axeResultados).map(([nome, v]) => `- **${nome}**: ${v.length === 0 ? 'nenhuma violação.' : v.map((x) => `${x.id} (${x.impacto}, ${x.nos} nó(s))`).join('; ')}`).join('\n')}

## \`npm run teste:mapa\`

\`\`\`
${resumoTesteMapa}
\`\`\`

## Limitações desta etapa

- A tela de relatar ainda é a antiga (\`#mapa/relatar\`), com o Leaflet; o formulário da v5 entra na etapa 3. O Leaflet só fica no relatar: saiu do mapa e do detalhe (o detalhe tem "Ver ponto no mapa").
- Os atalhos de lista (\`#mapa/lista-<filtro>\`), que saíram da home (prévia das 10:13 de 17/12) e ficam na tela Eu, continuam abrindo a tela da conta (Acompanhar), sem filtro.
- Os pinos são uma camada de símbolos do MapLibre, não botões: pelo teclado, Enter com um pino no centro do mapa abre o problema.
- O tema do app é o do aparelho (\`prefers-color-scheme\`): o app não tem escolha própria de tema, então o caso "escolha do app diferente da do sistema" da matriz de aceite não se aplica. A chave \`jdo-verde-tema\`, da escolha manual de antes, é apagada ao abrir o mapa.
- Linhas da matriz de aceite do pacote, no escopo da etapa 2, ainda sem prova no navegador (só revisão de código ou testes unitários): Tab, Shift+Tab, Escape e setas no mapa; retorno do foco ao fechar fichas e diálogos; avisos anunciados (\`#mensagem\` com \`role="status"\`); a mira recentrando na pessoa; desligar \`compartilhar-gps\` em Camadas; aba escondida interrompendo o \`watchPosition\` (coberto só por testes unitários de \`v5/gps.js\`); texto a 200%.
- Conferidos uma vez à mão na tarefa 3, mas fora da prova de navegador gravada: o ciclo da pergunta sorteada (guardada quando outra coisa ocupa a ficha, retomada depois, sem \`dispensar\` ao sair do mapa, \`marcar\` ao exibir) e o "Ver ponto no mapa" do detalhe com Voltar e Avançar do navegador.
- A comparação de pixels vale para o WebGL por software (\`--enable-unsafe-swiftshader\`) das prévias; com a GPU da máquina, o antisserrilhado das vias muda alguns pixels.
`
writeFileSync(DOCS + 'etapa2.md', md)

const celula = (titulo, src) => `<figure><figcaption>${titulo}</figcaption>${src ? `<img loading="lazy" src="${src}" alt="${titulo}">` : '<p>sem diferença</p>'}</figure>`
let html = `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>Etapa 2 · comparação do mapa</title>
<style>body{font:14px/1.4 system-ui;margin:16px;background:#f3f3f0;color:#111}section{margin:0 0 40px}h2{margin:24px 0 4px}.linha{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;align-items:start}figure{margin:0}figcaption{font-weight:600}img{max-width:100%;border:1px solid #bbb;display:block}</style>
<h1>Etapa 2 · Prévias da v5 × mapa do app</h1><p>Esquerda: prévia da v5. Meio: app. Direita: diferença (rosa) sobre a prévia esmaecida.</p>`
for (const x of resultados) {
  html += `<section><h2>${x.tela}: ${pctTxt(x)} (${tam(x.r)})</h2><div class="linha">${celula('Prévia da v5', x.ref)}${celula('App', x.app)}${celula('Diferença', x.r.pixels ? `diferenca/${x.id}.png` : '')}</div></section>`
}
writeFileSync(SAIDA + 'comparacao.html', html)

const falhas = checagens.filter((x) => !x.ok)
console.log(falhas.length ? `\n${falhas.length} verificação(ões) falharam` : '\nTodas as verificações passaram')
process.exit(falhas.length ? 1 : 0)
