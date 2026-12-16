// v5:capturas — fotografa as telas do app (vite preview + Chrome instalado).
// Uso: npm run v5:capturas -- --saida <pasta> [--telas a,b,...] [--problema <id>]
// Exige `npm run build` feito antes e, para `detalhe`, o Supabase local com `teste:criar` rodado.
import { spawn, execFileSync } from 'node:child_process'
import { createServer } from 'node:net'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const WEB = fileURLToPath(new URL('../../web/', import.meta.url))
const { chromium } = createRequire(WEB + 'x.js')('playwright')
const TELAS = ['inicio', 'sobre', 'numeros', 'eu', 'entrar', 'mapa', 'detalhe']
const TAMANHOS = [
  { nome: 'desktop', width: 1440, height: 900, inteira: false },
  { nome: 'celular', width: 390, height: 844, inteira: true },
]
const ROTAS = { inicio: '#/', sobre: '#/sobre', numeros: '#/numeros', eu: '#/eu', entrar: '#/entrar', mapa: '' }

function args() {
  const a = process.argv.slice(2)
  const pega = (k) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : undefined }
  const saida = pega('--saida')
  if (!saida) { console.error('Uso: v5:capturas -- --saida <pasta> [--telas a,b] [--problema id]'); process.exit(2) }
  const telas = (pega('--telas') || TELAS.join(',')).split(',').map((s) => s.trim()).filter(Boolean)
  for (const t of telas) if (!TELAS.includes(t)) { console.error(`Tela desconhecida: ${t}`); process.exit(2) }
  return { saida: resolve(process.cwd(), saida), telas, problema: pega('--problema') }
}

const portaLivre = () => new Promise((ok, falha) => {
  const s = createServer()
  s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)) })
  s.on('error', falha)
})

function primeiroProblema() {
  const out = execFileSync('docker', ['exec', '-i', 'supabase_db_estamos-de-olho', 'psql', '-U', 'postgres', '-d', 'postgres',
    '-At', '-c', "select id from problemas where status='aberto' order by id limit 1"], { encoding: 'utf8' }).trim()
  if (!out) throw new Error('Nenhum problema aberto: rode `npm run teste:criar`.')
  return out
}

const { saida, telas, problema } = args()
mkdirSync(saida, { recursive: true })
const porta = await portaLivre()
const vite = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', String(porta), '--strictPort'],
  { cwd: WEB, stdio: ['ignore', 'pipe', 'pipe'] })
let pronto = false
vite.stdout.on('data', (d) => { if (String(d).includes(String(porta))) pronto = true })
for (let i = 0; i < 100 && !pronto; i++) await new Promise((r) => setTimeout(r, 100))
if (!pronto) { vite.kill(); throw new Error('vite preview não subiu') }
const base = `http://127.0.0.1:${porta}/`

let browser
try {
  const idDetalhe = telas.includes('detalhe') ? (problema || primeiroProblema()) : null
  browser = await chromium.launch({ channel: 'chrome' })
  for (const tam of TAMANHOS) {
    const ctx = await browser.newContext({
      viewport: { width: tam.width, height: tam.height }, deviceScaleFactor: 1,
      geolocation: undefined, permissions: [], locale: 'pt-BR',
    })
    for (const tela of telas) {
      const page = await ctx.newPage()
      const hash = tela === 'detalhe' ? `#/p/${idDetalhe}` : ROTAS[tela]
      await page.goto(base + hash, { waitUntil: 'load' })
      await page.evaluate(() => document.fonts.ready)
      await page.waitForLoadState('networkidle').catch(() => {})
      if (tela === 'mapa') await page.waitForTimeout(1500)
      else await page.waitForTimeout(300)
      await page.screenshot({ path: resolve(saida, `${tela}-${tam.nome}.png`), fullPage: tam.inteira })
      console.log(`${tela}-${tam.nome}.png`)
      await page.close()
    }
    await ctx.close()
  }
} finally {
  if (browser) await browser.close()
  vite.kill()
}
