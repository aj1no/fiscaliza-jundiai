// v5:referencia-previa — fotografa a home da prévia das 10:13 de 17/12 (aprovada pelo dono) para a
// prova da etapa 1 (comparar.mjs). A home mudou de propósito nessa prévia (os "Números da cidade"
// no lugar dos atalhos), então os pares da home passam a ser comparados com ela, e não mais com as
// prévias originais da v5. Grava docs/v5/referencia-previa-1013/.
//
// A prévia compilada é servida só para leitura (`vite preview --outDir`, servidor estático com
// suporte a Range) numa porta livre. Antes de cada foto saem as peças que só existem na prévia:
// o botão e o menu "Explorar" (.abrePrevia, .menuPrevia, e o invólucro .acoesHome que os junta ao
// "Perto de mim"), o aviso de GPS simulado (.modoPreviaMapa) e as regras de previa.css anteriores
// ao trecho "Início e escolha de categoria" (só desenho da prévia); o trecho de desenho de verdade
// continua aplicado. O texto do período ("Últimos 30 dias · Dados de exemplo") vira "Últimos 30
// dias", o texto do app. Os números das métricas são os dados fictícios da prévia e ficam como
// estão (a diferença para o banco local é explicada em comparar-explicacoes.json).
//
// Uso: PREVIA_DIR=<pasta Juntos-de-Olho-Completo> npm run v5:referencia-previa
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { createServer } from 'node:net'
import { fileURLToPath } from 'node:url'
import { chromium, WEB } from './comum.mjs'

const RAIZ = fileURLToPath(new URL('../../', import.meta.url))
const PASTA_REFERENCIA = join(RAIZ, 'docs/v5/referencia-previa-1013/')
const PREVIA = process.env.PREVIA_DIR
if (!PREVIA) throw new Error('Defina PREVIA_DIR com a pasta da prévia compilada (Juntos-de-Olho-Completo).')
if (!existsSync(join(PREVIA, 'index.html')) || !existsSync(join(PREVIA, 'previa.css'))) throw new Error('PREVIA_DIR sem index.html e previa.css.')

const MARCA_DESENHO = '/* Início e escolha de categoria */'

const portaLivre = () => new Promise((ok, falha) => {
  const s = createServer()
  s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)) })
  s.on('error', falha)
})

async function servirPrevia() {
  const porta = await portaLivre()
  const vite = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--outDir', PREVIA, '--host', '127.0.0.1', '--port', String(porta), '--strictPort'],
    { cwd: WEB, stdio: ['ignore', 'pipe', 'pipe'] })
  let pronto = false
  vite.stdout.on('data', (d) => { if (String(d).includes(String(porta))) pronto = true })
  for (let i = 0; i < 100 && !pronto; i++) await new Promise((r) => setTimeout(r, 100))
  if (!pronto) { vite.kill(); throw new Error('servidor da prévia não subiu') }
  return { base: `http://127.0.0.1:${porta}/`, parar: () => vite.kill() }
}

// Tira da página as peças só da prévia (ver o topo do arquivo).
async function semPecasDaPrevia(page) {
  await page.evaluate(async (marca) => {
    for (const e of document.querySelectorAll('.abrePrevia, .menuPrevia, .modoPreviaMapa')) e.remove()
    for (const acoes of document.querySelectorAll('.acoesHome')) acoes.replaceWith(...acoes.childNodes)
    const link = document.querySelector('link[href="/previa.css"]')
    const css = await (await fetch('/previa.css')).text()
    const i = css.indexOf(marca)
    if (!link || i < 0) throw new Error('previa.css sem o trecho de desenho')
    const estilo = document.createElement('style')
    estilo.textContent = css.slice(i)
    link.replaceWith(estilo)
    const periodo = document.querySelector('#cidade .periodo-cidade')
    if (!periodo) throw new Error('prévia sem #cidade')
    periodo.textContent = 'Últimos 30 dias'
  }, MARCA_DESENHO)
}

const esperarEstavel = async (page) => {
  await page.evaluate(() => document.fonts.ready)
  await page.waitForLoadState('networkidle').catch(() => {})
  await page.waitForFunction(() => document.querySelectorAll('#cidade .metricas-cidade dd').length === 4)
  await page.waitForTimeout(400)
}

mkdirSync(PASTA_REFERENCIA, { recursive: true })
const { base, parar } = await servirPrevia()
let browser
try {
  browser = await chromium.launch({ channel: 'chrome' })
  const abrir = async (largura, altura) => {
    const ctx = await browser.newContext({ viewport: { width: largura, height: altura }, deviceScaleFactor: 1, permissions: [], locale: 'pt-BR' })
    const page = await ctx.newPage()
    await page.goto(base, { waitUntil: 'load' })
    await esperarEstavel(page)
    await semPecasDaPrevia(page)
    await page.waitForTimeout(200)
    return { ctx, page }
  }
  // Mesmos tamanhos e estados de comparar.mjs.
  const desk = await abrir(1440, 900)
  await desk.page.screenshot({ path: PASTA_REFERENCIA + 'abertura.png' })
  await desk.page.screenshot({ path: PASTA_REFERENCIA + 'home-completa.png', fullPage: true })
  await desk.ctx.close()
  const cel = await abrir(390, 844)
  await cel.page.screenshot({ path: PASTA_REFERENCIA + 'home-celular-completa.png', fullPage: true })
  await cel.page.evaluate(() => window.scrollTo(0, 0))
  await cel.page.locator('#projeto').scrollIntoViewIfNeeded()
  await cel.page.waitForTimeout(200)
  await cel.page.screenshot({ path: PASTA_REFERENCIA + 'rodape.png' })
  await cel.ctx.close()
  console.log('Referências gravadas em docs/v5/referencia-previa-1013/')
} finally {
  if (browser) await browser.close()
  parar()
}
