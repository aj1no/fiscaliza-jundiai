// v5:final — prova visual do app contra as capturas da referência final (18/12): $KIT/capturas/.
// Cada par abre uma rota do app, fotografa, tira da imagem o que é dinâmico ou só da prévia
// (máscaras) e compara com a captura do kit. Grava em docs/v5/final/{app,lado,diff}/.
// Viewports fixos: 390x844 com colorScheme escuro e 1440x960 com colorScheme claro.
// Uso (em web/, depois de `npm run build`): KIT=<pasta do kit> npm run v5:final -- --pares 01,05,14
// O kit é só leitura. Sem --pares, roda todos os pares definidos.
// As tarefas seguintes acrescentam seus pares a PARES.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { chromium, subirPreview, compararImagens } from './comum.mjs'

const RAIZ = fileURLToPath(new URL('../../', import.meta.url))
const SAIDA = join(RAIZ, 'docs/v5/final/')
const TOLERANCIA = 16 // por canal, como nas outras provas da v5
const ARGS = ['--enable-unsafe-swiftshader']

export const VIEWPORTS = [
  { largura: 390, altura: 844, tema: 'dark' },
  { largura: 1440, altura: 960, tema: 'light' },
]

// Pedaços da captura do kit que só existem na prévia (menu Explorar e aviso de GPS simulado), por
// largura, em px da captura. Saem das duas imagens.
const SO_DA_PREVIA = {
  mapa: { 390: [[10, 88, 160, 32]], 1440: [[632, 16, 176, 32]] },
  menu: { 390: [[266, 8, 110, 54]], 1440: [[1156, 14, 120, 56]] },
}

const esperarEstavel = async (pagina) => {
  await pagina.evaluate(() => document.fonts.ready)
  await pagina.waitForLoadState('networkidle').catch(() => {})
  await pagina.waitForTimeout(500)
}

// id: prefixo numérico da captura; captura: nome do arquivo em $KIT/capturas/ sem a largura;
// rota: hash (ou '' para a home); mascaras: seletores cujo retângulo sai das duas imagens;
// desvios: o que o teste faz de diferente da captura do kit de propósito (impresso na saída);
// inteira: fotografa a página inteira mesmo sem corte; somente: se houver, só o que está dentro desses seletores é comparado; corte: seletor cujo topo
// limita a altura comparada; fixas: retângulos [x,y,l,a] por largura que saem das duas imagens;
// preparar(pagina): espera a tela ficar pronta.
export const PARES = [
  {
    id: '01', captura: '01-home', rota: '', corte: '#cidade', mascaras: ['#cidade'], fixas: {},
    nota: 'Cabeçalho e chamada. Os Números da cidade ficam de fora (dados do banco, texto e botão diferentes).',
    preparar: async (p) => { await p.waitForSelector('#capa #eu-home'); await esperarEstavel(p) },
  },
  {
    id: '05', captura: '05-mapa', rota: '#mapa', fixas: SO_DA_PREVIA.mapa,
    somente: ['#painel', '#topo', '#baixo', '#barra-fiscal'], mascaras: [],
    desvios: ['#gps recebe a classe ativo (a captura do kit foi feita com GPS ativo)', 'o foco do teclado é tirado do elemento ativo (contorno de foco)'],
    nota: 'Só os controles (painel, ferramentas, GPS, barra de relatar). O mapa e os pinos são dados vivos. A captura do kit foi feita com o GPS ativo: o botão ganha a classe ativo, que é o estado dele com GPS concedido.',
    preparar: async (p) => { await p.waitForSelector('#atlas #painel'); await p.waitForSelector('canvas.maplibregl-canvas'); await esperarEstavel(p); await p.waitForTimeout(1500); await p.evaluate(() => { document.activeElement?.blur(); document.querySelector('#gps')?.classList.add('ativo') }) },
  },
  {
    id: '14', captura: '14-e-agora', rota: '#/e-agora', fixas: SO_DA_PREVIA.menu, mascaras: [],
    desvios: ['faixa do ícone da conta + menu Explorar mascarada nas duas imagens: o kit põe o menu (só da prévia) ao lado do ícone da conta e o app não tem esse menu, então o ícone muda de lugar e não existe par equivalente para compará-lo no mesmo ponto'],
    nota: 'A prévia tem o botão do menu Explorar ao lado do ícone da conta; o app não tem esse menu e o ícone da conta fica no canto. A faixa dos dois sai das imagens.',
    preparar: async (p) => { await p.waitForSelector('#tela h1'); await esperarEstavel(p) },
  },
  {
    id: '02', captura: '02-detalhes', rota: '', inteira: true,
    mascaras: ['#cidade dd', '#cidade .periodo-cidade', '#cidade .participacao', '#detalhes-cidade .numeros-trilho', '#detalhes-cidade .numeros-item.sem-icone .numeros-linha', '#detalhes-cidade .numeros-resolvidos'],
    desvios: ['os nomes e a ordem dos tipos, os bairros e as barras vêm do banco local (dados do teste:criar), então a altura e o conteúdo das listas diferem da captura do kit (dados de exemplo)'],
    nota: 'Home com os detalhes abertos. Valores dos números, período, moradores, barras, resolvidos e nomes dos bairros saem das duas imagens (dados do banco local). Como as listas têm dados diferentes, o par mede o desenho (cores, ondas, tipografia, mascotes) e não o texto.',
    preparar: async (p) => {
      await p.waitForSelector('#capa #eu-home')
      await p.waitForSelector('#ver-numeros:not([disabled])')
      await p.click('#ver-numeros')
      await p.waitForSelector('#detalhes-cidade:not([hidden]) .numeros-corpo')
      await esperarEstavel(p)
      await p.evaluate(() => { document.activeElement?.blur(); window.scrollTo(0, 0) })
    },
  },
]

const nomeArq = (par, vp) => `${vp.largura}-${par.id}`

// Retângulos [x,y,l,a] (px da página) dos seletores. Elementos ocultos não entram.
async function retangulos(pagina, seletores) {
  return pagina.evaluate((sels) => {
    const r = []
    for (const s of sels) for (const e of document.querySelectorAll(s)) {
      const b = e.getBoundingClientRect()
      if (b.width > 0 && b.height > 0) r.push([b.left + scrollX, b.top + scrollY, b.width, b.height])
    }
    return r
  }, seletores)
}

// Corta a imagem em `altura` px (se houver), pinta `cobrir` (retângulos) e, se houver `somente`,
// tudo fora deles, de uma cor lisa. Usa um canvas de uma página qualquer.
async function mascarar(pagina, png, { altura, cobrir, somente }) {
  const b64 = await pagina.evaluate(async ({ b64, altura, cobrir, somente }) => {
    const img = await new Promise((ok, falha) => { const i = new Image(); i.onload = () => ok(i); i.onerror = falha; i.src = 'data:image/png;base64,' + b64 })
    const h = altura ? Math.min(altura, img.height) : img.height
    const c = document.createElement('canvas'); c.width = img.width; c.height = h
    const x = c.getContext('2d')
    x.drawImage(img, 0, 0)
    x.fillStyle = '#ff00ff'
    if (somente) {
      const m = document.createElement('canvas'); m.width = img.width; m.height = h
      const mx = m.getContext('2d'); mx.fillStyle = '#000'
      for (const [rx, ry, rw, rh] of somente) mx.fillRect(Math.floor(rx), Math.floor(ry), Math.ceil(rw), Math.ceil(rh))
      x.globalCompositeOperation = 'destination-in'; x.drawImage(m, 0, 0)
      x.globalCompositeOperation = 'destination-over'; x.fillRect(0, 0, img.width, h)
      x.globalCompositeOperation = 'source-over'
    }
    for (const [rx, ry, rw, rh] of cobrir) x.fillRect(Math.floor(rx), Math.floor(ry), Math.ceil(rw), Math.ceil(rh))
    return c.toDataURL('image/png').split(',')[1]
  }, { b64: png.toString('base64'), altura, cobrir, somente })
  return Buffer.from(b64, 'base64')
}

// Fotografa a página aberta na rota do par. Grava docs/v5/final/app/<largura>-<id>.png já com as
// máscaras e um .json com o que a comparação precisa (altura e retângulos). Devolve o caminho.
export async function capturar(pagina, par, vp) {
  mkdirSync(SAIDA + 'app', { recursive: true })
  const nome = nomeArq(par, vp)
  const corte = par.corte ? (await retangulos(pagina, [par.corte]))[0] : null
  const altura = corte ? Math.round(corte[1]) : null
  const cobrir = [...(await retangulos(pagina, par.mascaras)), ...(par.fixas?.[vp.largura] ?? [])]
  const somente = par.somente ? await retangulos(pagina, par.somente) : null
  const bruto = await pagina.screenshot({ fullPage: !!(par.corte || par.inteira), type: 'png' })
  const png = await mascarar(pagina, bruto, { altura, cobrir, somente })
  const arquivo = SAIDA + `app/${nome}.png`
  writeFileSync(arquivo, png)
  writeFileSync(SAIDA + `app/${nome}.json`, JSON.stringify({ altura, cobrir, somente }))
  return arquivo
}

// Compara a captura do app com a do kit (mesmas máscaras e corte nas duas). Grava lado/<nome>.png
// (kit à esquerda, app à direita) e diff/<nome>.png. `pagina` é uma página qualquer, só para o canvas.
export async function compararComKit(par, vp, pagina) {
  const kit = process.env.KIT
  if (!kit) throw new Error('Defina KIT com a pasta do kit da referência final (Juntos-de-Olho-Claude-Final).')
  mkdirSync(SAIDA + 'lado', { recursive: true }); mkdirSync(SAIDA + 'diff', { recursive: true })
  const nome = nomeArq(par, vp)
  const extra = JSON.parse(readFileSync(SAIDA + `app/${nome}.json`, 'utf8'))
  const arquivoKit = join(kit, 'capturas', `${vp.largura}-${par.captura}.png`)
  const mascaradoKit = await mascarar(pagina, readFileSync(arquivoKit), extra)
  const tmp = join(tmpdir(), `v5final-kit-${nome}.png`)
  writeFileSync(tmp, mascaradoKit)
  const app = SAIDA + `app/${nome}.png`
  const r = await compararImagens(pagina, tmp, app, TOLERANCIA)
  writeFileSync(SAIDA + `diff/${nome}.png`, Buffer.from(r.mapa, 'base64'))
  const lado = await pagina.evaluate(async ({ a, b }) => {
    const carregar = (s) => new Promise((ok, falha) => { const i = new Image(); i.onload = () => ok(i); i.onerror = falha; i.src = 'data:image/png;base64,' + s })
    const [ia, ib] = await Promise.all([carregar(a), carregar(b)])
    const c = document.createElement('canvas'); c.width = ia.width + ib.width + 12; c.height = Math.max(ia.height, ib.height)
    const x = c.getContext('2d'); x.fillStyle = '#888'; x.fillRect(0, 0, c.width, c.height)
    x.drawImage(ia, 0, 0); x.drawImage(ib, ia.width + 12, 0)
    return c.toDataURL('image/png').split(',')[1]
  }, { a: mascaradoKit.toString('base64'), b: readFileSync(app).toString('base64') })
  writeFileSync(SAIDA + `lado/${nome}.png`, Buffer.from(lado, 'base64'))
  return { diferenca: (r.pixels / r.area) * 100, lado: SAIDA + `lado/${nome}.png`, diff: SAIDA + `diff/${nome}.png`, medidas: r }
}

function escolher() {
  const i = process.argv.indexOf('--pares')
  if (i < 0) return PARES
  const ids = process.argv[i + 1].split(',').map((s) => s.trim())
  const faltam = ids.filter((id) => !PARES.some((p) => p.id === id))
  if (faltam.length) throw new Error(`Par desconhecido: ${faltam.join(', ')}`)
  return PARES.filter((p) => ids.includes(p.id))
}

// Comportamento dos detalhes dos números (par 02): roda no navegador, conta chamadas de rede.
async function provarDetalhes(browser, base) {
  const falhas = []
  const checar = (nome, ok, detalhe = '') => { console.log(`${ok ? 'OK   ' : 'FALHA'} ${nome}${detalhe ? ' — ' + detalhe : ''}`); if (!ok) falhas.push(nome) }
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'pt-BR' })
  const p = await ctx.newPage()
  let chamadas = 0
  p.on('request', (r) => { if (r.url().includes('rpc/estatisticas')) chamadas++ })
  await p.goto(base, { waitUntil: 'load' })
  await p.waitForSelector('#ver-numeros:not([disabled])')
  const exp = () => p.getAttribute('#ver-numeros', 'aria-expanded')
  const hash = () => p.evaluate(() => location.hash)
  const antes = await hash()
  checar('Fechado ao carregar: aria-expanded=false e área escondida', (await exp()) === 'false' && (await p.locator('#detalhes-cidade').isHidden()))
  await p.click('#ver-numeros')
  await p.waitForSelector('#detalhes-cidade:not([hidden]) .numeros-corpo')
  checar('"Ver detalhes" abre: aria-expanded=true, rótulo "Recolher detalhes"', (await exp()) === 'true' && /Recolher detalhes/.test(await p.textContent('#ver-numeros')))
  checar('Clique não muda location.hash', (await hash()) === antes, `${antes} -> ${await hash()}`)
  checar('Exatamente uma chamada rpc/estatisticas (a da home)', chamadas === 1, `${chamadas}`)
  const tipos = await p.locator('#detalhes-cidade section').first().locator('li').count()
  const temMais = await p.locator('#detalhes-cidade .btn-texto').count()
  if (temMais) {
    await p.click('#detalhes-cidade .btn-texto')
    checar('"Ver todos os tipos" alterna aria-expanded e mostra mais de 3', (await p.getAttribute('#detalhes-cidade .btn-texto', 'aria-expanded')) === 'true' && (await p.locator('#detalhes-cidade section').first().locator('li').count()) > tipos)
  }
  await p.click('#ver-numeros')
  checar('Clicar de novo fecha', (await exp()) === 'false' && (await p.locator('#detalhes-cidade').isHidden()))
  await p.click('#ver-numeros')
  await p.focus('#fim-detalhes')
  await p.keyboard.press('Escape')
  checar('Escape dentro da área fecha e o foco volta a #ver-numeros', (await exp()) === 'false' && (await p.evaluate(() => document.activeElement?.id)) === 'ver-numeros')
  await p.click('#ver-numeros')
  await p.click('#fim-detalhes')
  checar('"Recolher detalhes" do fim fecha', (await exp()) === 'false')
  checar('Ainda uma só chamada rpc/estatisticas depois de abrir e fechar várias vezes', chamadas === 1, `${chamadas}`)
  await p.close()

  // Rede bloqueada: "Tentar novamente" aparece e o clique recarrega.
  const q = await ctx.newPage()
  let bloquear = true
  await q.route('**/rpc/estatisticas*', (r) => (bloquear ? r.abort() : r.continue()))
  await q.goto(base, { waitUntil: 'load' })
  await q.waitForSelector('#cidade .tentar-cidade')
  checar('Rede bloqueada: aparece "Tentar novamente" e o botão fica desabilitado', /Tentar novamente/.test(await q.textContent('#cidade .tentar-cidade')) && (await q.isDisabled('#ver-numeros')))
  bloquear = false
  await q.click('#cidade .tentar-cidade')
  await q.waitForSelector('#cidade .metricas-cidade')
  await q.waitForSelector('#ver-numeros:not([disabled])')
  await q.click('#ver-numeros')
  await q.waitForSelector('#detalhes-cidade:not([hidden]) .numeros-corpo')
  checar('O clique em "Tentar novamente" recarrega e os detalhes abrem', true)
  await q.close()

  // #/numeros e #/ranking abrem a home com os detalhes abertos (C6).
  for (const rota of ['#/numeros', '#/ranking']) {
    const r = await ctx.newPage()
    await r.goto(base + rota, { waitUntil: 'load' })
    await r.waitForSelector('#capa #eu-home')
    await r.waitForSelector('#detalhes-cidade:not([hidden]) .numeros-corpo')
    checar(`${rota} abre a home com os detalhes abertos`, (await r.getAttribute('#ver-numeros', 'aria-expanded')) === 'true')
    await r.close()
  }
  await ctx.close()

  // 320 px: sem rolagem horizontal, com os detalhes abertos.
  const cel = await browser.newContext({ viewport: { width: 320, height: 700 }, locale: 'pt-BR' })
  const c = await cel.newPage()
  await c.goto(base + '#/numeros', { waitUntil: 'load' })
  await c.waitForSelector('#detalhes-cidade:not([hidden]) .numeros-corpo')
  await esperarEstavel(c)
  const larg = await c.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: innerWidth }))
  checar('A 320 px não há rolagem horizontal', larg.sw <= larg.iw, `${larg.sw} <= ${larg.iw}`)
  await cel.close()
  if (falhas.length) throw new Error(`${falhas.length} prova(s) de comportamento falharam`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!process.env.KIT) { console.error('Defina KIT com a pasta do kit da referência final (Juntos-de-Olho-Claude-Final).'); process.exit(1) }
  const pares = escolher()
  const { base, parar } = await subirPreview()
  let browser
  try {
    browser = await chromium.launch({ channel: 'chrome', args: ARGS })
    const utilitaria = await browser.newPage()
    if (pares.some((x) => x.id === '02')) await provarDetalhes(browser, base)
    for (const vp of VIEWPORTS) {
      const ctx = await browser.newContext({ viewport: { width: vp.largura, height: vp.altura }, deviceScaleFactor: 1, colorScheme: vp.tema, locale: 'pt-BR' })
      for (const par of pares) {
        const pagina = await ctx.newPage()
        await pagina.goto(base + (par.rota || ''), { waitUntil: 'load' })
        await par.preparar?.(pagina)
        await capturar(pagina, par, vp)
        await pagina.close()
        const r = await compararComKit(par, vp, utilitaria)
        for (const d of par.desvios ?? []) console.log(`   DESVIO DELIBERADO (${par.id}): ${d}`)
        console.log(`${par.id} ${par.captura} ${vp.largura}x${vp.altura} ${vp.tema}: ${r.diferenca.toFixed(3)}%  (${r.medidas.larguraA}x${r.medidas.alturaA} kit, ${r.medidas.larguraB}x${r.medidas.alturaB} app)`)
      }
      await ctx.close()
    }
  } finally {
    await browser?.close()
    parar()
  }
}
