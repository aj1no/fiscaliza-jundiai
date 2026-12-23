// admin-v1:capturar [ids…] [--tema=inverso] [--alvo=kit] [--vezes=5] — as capturas do kit, refeitas no produto.
// Os ids, os endereços e os passos vêm de $KIT/capturas/resultados.json. As condições são as do kit
// (provas/capturar.mjs): Edge, 1440×1000, DPR 1, pt-BR, America/Sao_Paulo, relógio em 22/12/2026 15h30
// (no navegador e no banco). Sem ids, tenta as 38.
// - Uma tela que ainda não existe (área em preparação, ou um passo que não acha onde clicar) não vira
//   captura: entra em `ausentes`, com o motivo. Se o id foi pedido, o comando sai com erro.
// - --tema=inverso: aplica #theme onde a captura não tem, e tira onde tem. O kit não traz essas imagens:
//   --alvo=kit as tira do próprio kit (só leitura), para servirem de referência.
// - --vezes: a mesma tela sai com alguns pixels de curva diferentes de uma abertura do Edge para outra (no
//   kit também), por isso cada repetição abre o navegador de novo. As repetições ficam em rep/ e dizem à comparação o que é oscilação do navegador.
// - Recusa gravar se a página mostrar QR code ou segredo da segunda etapa, ou um e-mail fora de @teste.local.
// Saída: pasta temporária (%TEMP%/jdo-admin-v1/capturas/…); comparar.mjs copia para docs/ o que passar.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DIR_TRABALHO, ehPrincipal, ErroCurto, exigirKit, rodar } from './comum.mjs'
import { semearAtividadesDoKit, semearEquipeDoKit } from './equipe-kit.mjs'
import { abrirNavegador, armazenamentoCom, entrar, lerContas, subirPrevia } from './previa.mjs'
import { AGORA_FIXA_ISO, comRelogioFixo } from './relogio.mjs'
import { servirKit } from './semear.mjs'

export const pastaDe = (alvo, inverso) => join(DIR_TRABALHO, 'capturas', alvo + (inverso ? '-inverso' : ''))

export function casosDoKit(kit = exigirKit()) {
  return JSON.parse(readFileSync(join(kit, 'capturas', 'resultados.json'), 'utf8')).results
}
export const passosNoTema = (passos, inverso) => (!inverso ? passos : passos.includes('#theme') ? passos.filter((p) => p !== '#theme') : ['#theme', ...passos])

export function lerArgumentos(args, casos) {
  const ids = []
  let inverso = false
  let alvo = 'produto'
  let vezes = 5
  for (const a of args) {
    if (a === '--tema=inverso') inverso = true
    else if (a === '--alvo=kit') alvo = 'kit'
    else if (/^--vezes=[1-9]$/.test(a)) vezes = Number(a.slice(8))
    else if (a.startsWith('--')) throw new ErroCurto(`Opção desconhecida: ${a}`)
    else {
      const c = casos.find((x) => x.id === a || x.id.split('-')[0] === a)
      if (!c) throw new ErroCurto(`Captura desconhecida: ${a}`)
      ids.push(c.id)
    }
  }
  return { ids, inverso, alvo, vezes }
}

class TelaAusente extends Error {}

async function capturarCaso(page, base, caso, passos, arquivo, alvo) {
  await page.clock.setFixedTime(new Date(AGORA_FIXA_ISO))
  await page.goto(base + caso.path)
  await page.waitForSelector('nav .active', { timeout: 20000 })
  const existe = async () => {
    await page.waitForLoadState('networkidle')
    if (alvo === 'produto' && await page.locator('.estado-indisponivel').count()) throw new TelaAusente('área em preparação')
  }
  await existe()
  for (const passo of passos) {
    try {
      if (passo === 'editar') { await page.fill('[data-val=presence]', '180'); await page.click('#cfg-save') } else await page.locator(passo).first().click()
    } catch {
      if (alvo === 'produto') throw new TelaAusente(`o passo ${passo} ainda não existe`)
      throw new ErroCurto(`${caso.id}: o passo ${passo} falhou no kit`)
    }
  }
  if (/^2[45]/.test(caso.id)) await page.waitForSelector('#make-pdf:enabled', { timeout: 22000 })
  await existe()
  await page.evaluate(async () => { await document.fonts.ready; await Promise.all([...document.images].map((i) => i.decode())) })
  await page.mouse.move(1, 1)
  await page.waitForTimeout(await page.locator('.maplibregl-map').count() ? 1500 : 300)
  const info = await page.evaluate(() => ({
    title: document.querySelector('h1').textContent, overflow: document.documentElement.scrollWidth > innerWidth,
    dialog: document.querySelector('dialog[open]')?.id || null,
    segredo: Boolean(document.querySelector('.mfa-qr, .mfa-chave, #mfa-codigo')),
    emails: [document.body.innerText, ...[...document.querySelectorAll('input')].map((i) => i.value)].join('\n').match(/[^\s@]+@[^\s@]+/g) ?? [],
  }))
  if (info.title !== caso.title) throw new ErroCurto(`${caso.id}: abriu "${info.title}", esperado "${caso.title}"`)
  if (info.segredo) throw new ErroCurto(`${caso.id}: a segunda etapa está na tela; não gravo`)
  if (alvo === 'produto' && info.emails.some((e) => !e.endsWith('@teste.local'))) throw new ErroCurto(`${caso.id}: há e-mail fora de @teste.local; não gravo`)
  const fullPage = !await page.locator('dialog[open]').count()
  await page.screenshot({ path: arquivo, fullPage, animations: 'disabled' })
  return { id: caso.id, path: caso.path, steps: passos, fullPage, title: info.title, overflow: info.overflow, dialog: info.dialog }
}

export async function capturar({ ids = [], inverso = false, alvo = 'produto', vezes = 1 } = {}) {
  const kit = exigirKit()
  const casos = casosDoKit(kit).filter((c) => !ids.length || ids.includes(c.id))
  const destino = pastaDe(alvo, inverso)
  rmSync(destino, { recursive: true, force: true })
  mkdirSync(join(destino, 'rep'), { recursive: true })
  const erros = []
  const ausentes = []
  const results = []

  const tirar = async (base, sessao, antesDeCada = () => {}) => {
    let versao
    for (let vez = 0; vez < vezes; vez++) versao = await rodada(base, sessao, antesDeCada, vez)
    return versao
  }
  const rodada = async (base, sessao, antesDeCada, vez) => {
    const navegador = await abrirNavegador('msedge')
    try {
      for (const caso of casos) {
        if (ausentes.some((x) => x.id === caso.id)) continue
        antesDeCada()
        const ctx = await navegador.newContext({
          locale: 'pt-BR', timezoneId: 'America/Sao_Paulo', viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1,
          ...(alvo === 'produto' ? { serviceWorkers: 'block', storageState: armazenamentoCom(base, sessao) } : {}),
        })
        const page = await ctx.newPage()
        page.setDefaultTimeout(6000)
        const daPagina = []
        page.on('pageerror', (e) => daPagina.push([caso.id, e.message]))
        page.on('console', (m) => { if (/Content Security Policy/i.test(m.text())) daPagina.push([caso.id, 'CSP']) })
        page.on('response', (r) => { if (r.status() >= 400) daPagina.push([caso.id, r.status(), new URL(r.url()).pathname]) })
        try {
          const arquivo = vez ? join(destino, 'rep', `${caso.id}.${vez}.png`) : join(destino, caso.id + '.png')
          const r = await capturarCaso(page, base, caso, passosNoTema(caso.steps, inverso), arquivo, alvo)
          erros.push(...daPagina)
          if (!vez) { results.push(r); console.log(`${caso.id}: ${r.title}`) }
        } catch (e) {
          if (e instanceof TelaAusente) { ausentes.push({ id: caso.id, motivo: e.message }); console.log(`${caso.id}: ausente (${e.message})`) } else {
            erros.push(...daPagina, [caso.id, String(e.message).slice(0, 250)])
          }
        } finally {
          await ctx.close()
        }
      }
      return navegador.version()
    } finally {
      await navegador.close()
    }
  }

  let browser
  if (alvo === 'kit') {
    const s = await servirKit(kit)
    try { browser = await tirar(s.url) } finally { s.stop() }
  } else {
    const previa = await subirPrevia()
    try {
      const sessao = await entrar(lerContas().dono_teste)
      semearEquipeDoKit()
      browser = await comRelogioFixo(() => tirar(previa.base + 'admin.html', sessao, () => semearAtividadesDoKit()))
    } finally {
      previa.parar()
    }
  }
  writeFileSync(join(destino, 'resultados.json'), JSON.stringify({ browser, results, ausentes, errors: erros }, null, 2) + '\n')
  return { destino, browser, results, ausentes, erros }
}

if (ehPrincipal(import.meta.url)) {
  rodar(async () => {
    const o = lerArgumentos(process.argv.slice(2), casosDoKit())
    const r = await capturar(o)
    console.log(`Edge ${r.browser}: ${r.results.length} capturas, ${r.ausentes.length} ausentes, ${r.erros.length} erros, em ${r.destino}`)
    if (r.erros.length) throw new ErroCurto(JSON.stringify(r.erros.slice(0, 10)))
    if (o.ids.length && r.ausentes.length) throw new ErroCurto('Pediram capturas de telas que ainda não existem.')
  })
}
