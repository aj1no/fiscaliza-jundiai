// v5:comparar — prova visual da etapa 1.
// Fotografa a home e a página do projeto, compara com as capturas de referência da v5 e as telas
// antigas com as de antes da etapa (docs/v5/antes), confere o comportamento (14 links para o mapa,
// nenhuma chamada a geolocation na home, #sobre com voltar/recarregar/foco, isolamento de estilo)
// e roda o axe. Grava docs/v5/depois/, docs/v5/comparacao-etapa1.html e docs/v5/etapa1.md.
// Uso: V5_DIR=<pasta do pacote da v5> npm run v5:comparar   (V5_DIR é obrigatória: aponta para a pasta
// Juntos-de-Olho-v5-Claude-Code, de onde saem as capturas de referência; exige `npm run build`; as telas antigas pedem o Supabase local com `teste:criar`)
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, subirPreview, WEB } from './comum.mjs'

const RAIZ = fileURLToPath(new URL('../../', import.meta.url))
const DOCS = join(RAIZ, 'docs/v5/')
const V5 = process.env.V5_DIR
if (!V5) throw new Error('Defina V5_DIR com a pasta do pacote da v5 (Juntos-de-Olho-v5-Claude-Code).')
const PREVIAS = join(V5, 'juntos-verde/previas/')
const TOLERANCIA = 16 // por canal
const TETO_PADRAO = 0.5 // % de pixels diferentes aceito por par

// Por que cada par difere. Chave = id do par. O valor é o texto, ou { texto, teto } com o teto de
// diferença em % daquele par. Sem teto, vale TETO_PADRAO. Diferença sem explicação reprova.
const EXPLICACOES = JSON.parse(readFileSync(new URL('./comparar-explicacoes.json', import.meta.url), 'utf8'))

for (const d of ['depois', 'referencia', 'diferenca']) mkdirSync(DOCS + d, { recursive: true })
// Todas as imagens referenciadas pelo HTML ficam dentro de docs/v5 (caminhos relativos, sem caminho local).
for (const arq of ['abertura', 'home-completa', 'home-celular-completa', 'rodape', 'projeto', 'projeto-celular']) copyFileSync(PREVIAS + arq + '.png', DOCS + `referencia/${arq}.png`)
const salvar = (arq, buf) => writeFileSync(arq, buf)

// ---- métrica de diferença (no navegador) ----
async function compararImagens(pagina, a, b) {
  const lerB64 = (f) => readFileSync(f).toString('base64')
  return pagina.evaluate(async ({ a64, b64, tol }) => {
    const carregar = (s) => new Promise((ok, falha) => { const i = new Image(); i.onload = () => ok(i); i.onerror = falha; i.src = 'data:image/png;base64,' + s })
    const [ia, ib] = await Promise.all([carregar(a64), carregar(b64)])
    const dados = (img) => { const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const x = c.getContext('2d'); x.drawImage(img, 0, 0); return x.getImageData(0, 0, img.width, img.height) }
    const A = dados(ia); const B = dados(ib)
    const w = Math.min(A.width, B.width); const h = Math.min(A.height, B.height)
    const saida = document.createElement('canvas'); saida.width = w; saida.height = h
    const sx = saida.getContext('2d'); const out = sx.createImageData(w, h)
    let n = 0; let primeira = -1; let ultima = -1
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const pa = (y * A.width + x) * 4; const pb = (y * B.width + x) * 4; const po = (y * w + x) * 4
      let dif = false
      for (let k = 0; k < 4; k++) if (Math.abs(A.data[pa + k] - B.data[pb + k]) > tol) dif = true
      if (dif) {
        n++; if (primeira < 0) primeira = y; ultima = y
        out.data[po] = 255; out.data[po + 1] = 0; out.data[po + 2] = 80; out.data[po + 3] = 255
      } else {
        out.data[po] = A.data[pa]; out.data[po + 1] = A.data[pa + 1]; out.data[po + 2] = A.data[pa + 2]; out.data[po + 3] = 90
      }
    }
    sx.putImageData(out, 0, 0)
    return { larguraA: A.width, alturaA: A.height, larguraB: B.width, alturaB: B.height, pixels: n, area: w * h, primeira, ultima, mapa: saida.toDataURL('image/png').split(',')[1] }
  }, { a64: lerB64(a), b64: lerB64(b), tol: TOLERANCIA })
}

const resultados = [] // { id, grupo, tela, ref, app, r }
async function par(pagina, { id, grupo, tela, ref, app }) {
  const r = await compararImagens(pagina, ref, app)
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

// ---- execução ----
mkdirSync(DOCS + 'antes', { recursive: true })
const telasAntigas = ['numeros', 'eu', 'entrar', 'mapa', 'detalhe']
// telas antigas, direto pelo capturas.mjs (carga fria de cada rota; sobe o próprio preview)
mkdirSync(DOCS + 'depois', { recursive: true })
execFileSync(process.execPath, [fileURLToPath(new URL('./capturas.mjs', import.meta.url)), '--saida', DOCS + 'depois', '--telas', telasAntigas.join(',')], { stdio: 'inherit', cwd: WEB })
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
  await esperarEstavel(p)
  checar('Sem hash abre a home', await p.locator('#capa').isVisible())
  checar('Classe v5 no <html> na home', await p.evaluate(() => document.documentElement.classList.contains('v5')))
  const nLinks = await p.locator('a[href^="#mapa"]').count()
  checar('14 links a[href^="#mapa"] na home montada', nLinks === 14, `contados: ${nLinks}`)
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
  checar('#sobre: voltar leva à home', await p.locator('#capa').isVisible() && !p.url().endsWith('#sobre'))
  checar('Navegação inicio/sobre não chamou geolocation', geo.length === 0, `chamadas: ${geo.length}`)
  checar('Sem erros de script na home e em #sobre', erros.length === 0, erros.join(' | '))

  // 3. isolamento de estilo: tela antiga depois da home e home depois de tela antiga
  for (const tela of ['numeros', 'eu', 'entrar']) {
    await p.goto(base, { waitUntil: 'load' })
    await esperarEstavel(p)
    // Caminho de uma pessoa: pelos links do rodapé da home (Minha conta, Números da cidade);
    // "entrar" não tem link na home e abre pelo hash.
    const linkRodape = p.locator(`.rodape a[href="#/${tela}"]`)
    if (await linkRodape.count()) await linkRodape.click()
    else await p.evaluate((h) => { location.hash = h }, `#/${tela}`)
    await p.waitForFunction(() => !document.documentElement.classList.contains('v5'))
    await esperarEstavel(p)
    await p.screenshot({ path: DOCS + `depois/apos-inicio-${tela}-desktop.png` })
    await par(utilitaria, { id: `apos-inicio-${tela}-desktop`, grupo: 'Isolamento (tela antiga aberta depois da home)', tela: `${tela} depois da home (1440×900)`, ref: DOCS + `antes/${tela}-desktop.png`, app: DOCS + `depois/apos-inicio-${tela}-desktop.png` })
  }
  await p.goto(base + '#/numeros', { waitUntil: 'load' })
  await esperarEstavel(p)
  await p.locator('a.marca').click() // marca do cabeçalho antigo: volta à home
  await p.waitForSelector('#capa', { state: 'visible' })
  await esperarEstavel(p)
  await p.screenshot({ path: DOCS + 'depois/inicio-apos-numeros.png' })
  await par(utilitaria, { id: 'inicio-apos-numeros', grupo: 'Isolamento (home aberta depois de tela antiga)', tela: 'home depois de números (1440×900)', ref: DOCS + 'referencia/abertura.png', app: DOCS + 'depois/inicio-apos-numeros.png' })
  await desk.close()

  // 4. celular
  const cel = await novoContexto(390, 844)
  const c = await cel.newPage()
  await c.goto(base, { waitUntil: 'load' })
  await esperarEstavel(c)
  await c.screenshot({ path: DOCS + 'depois/inicio-celular-completa.png', fullPage: true })
  await c.evaluate(() => window.scrollTo(0, 0))
  await c.locator('#projeto').scrollIntoViewIfNeeded()
  await c.waitForTimeout(200)
  await c.screenshot({ path: DOCS + 'depois/rodape.png' })
  await c.locator('#projeto').click()
  await c.waitForSelector('#pagina-projeto', { state: 'visible' })
  await esperarEstavel(c)
  checar('#sobre: sem rolagem horizontal (390)', await c.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await c.screenshot({ path: DOCS + 'depois/projeto-celular.png', fullPage: true })
  checar('Celular não chamou geolocation', geo.length === 0, `chamadas: ${geo.length}`)
  await cel.close()

  // 5. comparação com a referência da v5
  const refs = [
    ['inicio-abertura', 'abertura', 'Home, primeira dobra (1440×900)'],
    ['inicio-completa', 'home-completa', 'Home inteira (1440)'],
    ['inicio-celular-completa', 'home-celular-completa', 'Home inteira no celular (390)'],
    ['rodape', 'rodape', 'Rodapé no celular (390×844)'],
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
  await esperarEstavel(a)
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


const avaliados = new Map()
for (const x of resultados) {
    const info = EXPLICACOES[x.id]
    const texto = typeof info === 'string' ? info : info?.texto
    const teto = (typeof info === 'object' && info?.teto) || TETO_PADRAO
    const mudouTamanho = x.r.alturaA !== x.r.alturaB || x.r.larguraA !== x.r.larguraB
    const identica = x.pct === 0 && !mudouTamanho
    if (!identica && !texto) { checagens.push({ nome: `Diferença sem explicação: ${x.id}`, ok: false }); console.log(`FALHA diferença sem explicação em ${x.id}`) }
    if (x.pct > teto) { checagens.push({ nome: `Teto de diferença excedido: ${x.id}`, ok: false, detalhe: `${fmt(x.pct)}% > ${teto}%` }); console.log(`FALHA ${x.id}: ${fmt(x.pct)}% > teto ${teto}%`) }
    const exp = identica ? 'Idêntica.' : `${texto || '**sem explicação**'} (teto ${String(teto).replace('.', ',')}%)`
  avaliados.set(x.id, { exp })
}

const grupos = [...new Set(resultados.map((x) => x.grupo))]
let md = `# Etapa 1 · Identidade, home e página do projeto · Prova visual

Gerado por \`npm run v5:comparar\` (exige a variável de ambiente \`V5_DIR\`, com a pasta do pacote da v5; Chrome instalado, \`vite preview\` do build, DPR 1). A diferença é a fração de pixels em que algum canal difere em mais de ${TOLERANCIA} (de 255), medida na área comum das duas imagens. Quando a altura muda, a coluna Tamanho mostra referência → app e a diferença cobre só a parte comum.

Capturas do app em \`docs/v5/depois/\`, referências copiadas em \`docs/v5/referencia/\`, mapas de diferença em \`docs/v5/diferenca/\` e lado a lado em \`docs/v5/comparacao-etapa1.html\`.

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
md += `\n## Diferenças que restam e por quê\n\nCada linha com diferença nas tabelas acima traz o motivo e o teto. Em resumo: o texto "Estamos de olho" virou "Juntos de Olho" nas telas antigas (nome público); a home e o rodapé têm dois links novos (Minha conta, Números da cidade); na página do projeto só o parágrafo da prévia foi trocado pelo do serviço conectado. Qualquer diferença acima do teto (padrão ${TETO_PADRAO}%) ou sem explicação reprova o script.\n\n## Limitações desta etapa\n\n- Os atalhos de lista da home (\`#mapa/lista-<filtro>\`) abrem a tela da conta (Acompanhar) sem filtro, até a etapa seguinte.\n\n## Notas\n\n- O nome do fator MFA (friendlyName) passou a ser "Juntos de Olho"; fatores já cadastrados mantêm o nome antigo.\n- As regras de "Como funciona", a privacidade e a atribuição do mapa saíram da página do projeto (que segue a referência) e estão em \`web/src/v5/textos-servico.js\`, para o diálogo "Dados do mapa" da etapa 2.\n`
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
