// v5:icones — gera os ícones da PWA a partir de web/public/juntos/olho.svg (sem redesenhar o olho).
// Uso: npm run v5:icones   (Playwright + Chrome instalado)
// O ícone "any" é o olho sobre fundo transparente; o "maskable" põe o olho dentro da zona segura
// (80% do lado) sobre --papel (#f9f8f4), a cor de página da v5.
import { readFileSync, mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const WEB = fileURLToPath(new URL('../../web/', import.meta.url))
const { chromium } = createRequire(WEB + 'x.js')('playwright')
const svg = readFileSync(WEB + 'public/juntos/olho.svg', 'utf8')
const dataUrl = 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64')
const PAPEL = '#f9f8f4'

// fracao = parte do lado ocupada pelo olho; fundo = cor atrás (ou null, transparente).
const ICONES = [
  { arquivo: 'icon-192.png', lado: 192, fracao: 0.84, fundo: null },
  { arquivo: 'icon-512.png', lado: 512, fracao: 0.84, fundo: null },
  { arquivo: 'icon-maskable-512.png', lado: 512, fracao: 0.6, fundo: PAPEL },
]

mkdirSync(WEB + 'public/icons', { recursive: true })
const browser = await chromium.launch({ channel: 'chrome' })
try {
  for (const { arquivo, lado, fracao, fundo } of ICONES) {
    const page = await browser.newPage({ viewport: { width: lado, height: lado }, deviceScaleFactor: 1 })
    const w = Math.round(lado * fracao)
    await page.setContent(`<!doctype html><html><body style="margin:0;width:${lado}px;height:${lado}px;display:grid;place-items:center;background:${fundo || 'transparent'}">
      <img src="${dataUrl}" style="width:${w}px;height:auto;display:block"></body></html>`)
    await page.evaluate(() => document.querySelector('img').decode())
    await page.screenshot({ path: WEB + 'public/icons/' + arquivo, omitBackground: !fundo })
    await page.close()
    console.log(arquivo, `${lado}x${lado}`)
  }
} finally {
  await browser.close()
}
