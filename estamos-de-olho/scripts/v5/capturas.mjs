// v5:capturas — fotografa as telas do app (vite preview + Chrome instalado).
// Uso: npm run v5:capturas -- --saida <pasta> [--telas a,b,...] [--problema <id>]
// Exige `npm run build` feito antes e, para `detalhe`, o Supabase local com `teste:criar` rodado.
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { chromium, subirPreview, primeiroProblema } from './comum.mjs'

const TELAS = ['inicio', 'sobre', 'numeros', 'eu', 'entrar', 'mapa', 'detalhe']
const TAMANHOS = [
  { nome: 'desktop', width: 1440, height: 900, inteira: false },
  { nome: 'celular', width: 390, height: 844, inteira: true },
]
const ROTAS = { inicio: '#/', sobre: '#/sobre', numeros: '#/numeros', eu: '#/eu', entrar: '#/entrar', mapa: '#mapa' }

function args() {
  const a = process.argv.slice(2)
  const pega = (k) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : undefined }
  const saida = pega('--saida')
  if (!saida) { console.error('Uso: v5:capturas -- --saida <pasta> [--telas a,b] [--problema id]'); process.exit(2) }
  const telas = (pega('--telas') || TELAS.join(',')).split(',').map((s) => s.trim()).filter(Boolean)
  for (const t of telas) if (!TELAS.includes(t)) { console.error(`Tela desconhecida: ${t}`); process.exit(2) }
  return { saida: resolve(process.cwd(), saida), telas, problema: pega('--problema') }
}

const { saida, telas, problema } = args()
mkdirSync(saida, { recursive: true })
const { base, parar } = await subirPreview()

let browser
try {
  const idDetalhe = telas.includes('detalhe') ? (problema || primeiroProblema()) : null
  browser = await chromium.launch({ channel: 'chrome' })
  for (const tam of TAMANHOS) {
    const ctx = await browser.newContext({
      viewport: { width: tam.width, height: tam.height }, deviceScaleFactor: 1,
      permissions: [], locale: 'pt-BR',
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
  parar()
}
