// Rodar a partir de web. Nenhuma conexão com o Supabase ou com contas reais.
import { createServer } from 'vite'
import { chromium } from 'playwright'
import fs from 'node:fs'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const destino = resolve(process.argv[2] || 'capturas')
fs.mkdirSync(destino, { recursive: true })
const mock = fs.readFileSync(new URL('./cliente-ficticio.mjs', import.meta.url), 'utf8')
const srv = await createServer({
  configFile: false,
  envFile: false,
  logLevel: 'error',
  server: { host: '127.0.0.1', port: 4588 },
  plugins: [
    {
      name: 'cliente-ficticio',
      enforce: 'pre',
      load(id) {
        if (id.endsWith('/src/supabase.js')) return mock
      },
    },
  ],
})
await srv.listen()
const base = srv.resolvedUrls.local[0]
const b = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
let p
const problemas = []
const provas = []
async function iniciar(largura, altura, tema) {
  p = await b.newPage({
    viewport: { width: largura, height: altura },
    colorScheme: tema,
    geolocation: { latitude: -23.192376, longitude: -46.880893, accuracy: 10 },
    permissions: ['geolocation'],
    reducedMotion: 'reduce',
  })
  await p.route('**/*', (r) =>
    r.request().url().startsWith(base) || r.request().url().startsWith('blob:') ? r.continue() : r.abort(),
  )
  p.setDefaultTimeout(6500)
  p.on('pageerror', (e) => {
    console.log('ERRO', e.message)
    problemas.push(e.message)
  })
}
async function ir(caso, rota, seletor) {
  await p.goto(base + '?caso=' + caso + '#' + rota)
  await p.waitForSelector(seletor)
  await p.evaluate(() => document.fonts.ready)
}
async function foto(nome, axe = true) {
  await p.waitForTimeout(120)
  const dimensoes = await p.evaluate(() =>
    [
      document.documentElement,
      document.querySelector('#tela'),
      ...document.querySelectorAll('.relatar-folha'),
    ].map((e) => [e.scrollWidth, e.clientWidth]),
  )
  if (dimensoes.some(([w, c]) => w > c + 2)) problemas.push([nome, 'overflow', dimensoes])
  await p.screenshot({ path: resolve(destino, nome + '.png') })
  if (axe) {
    if (!(await p.evaluate(() => !!window.axe)))
      await p.addScriptTag({ path: require.resolve('axe-core/axe.min.js') })
    const falhas = await p.evaluate(async () =>
      (
        await window.axe.run({
          runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] },
        })
      ).violations.map((x) => [x.id, x.nodes.slice(0, 2).map((n) => n.target)]),
    )
    if (falhas.length) problemas.push([nome, ...falhas])
  }
  provas.push(nome)
}
try {
  for (const [w, h, t, prefixo] of [
    [1360, 900, 'light', 'pc'],
    [390, 844, 'dark', 'cel'],
    [320, 650, 'light', 'mini'],
  ]) {
    await iniciar(w, h, t)
    const snap = (n) => foto(prefixo + '-' + n)
    await ir('visitante', '/eu', '.eu-entrada')
    await snap('acesso')
    await p.click('.eu-entrada a.btn')
    await p.waitForSelector('#email')
    await snap('login')
    await p.click('#aba-criar')
    await snap('cadastro')
    await p.keyboard.press('ArrowLeft')
    await p.click('#esqueci')
    await snap('recuperar')
    await ir('senha', 'type=recovery', '#senha')
    await snap('senha')
    await ir('visitante', '/numeros', '.numeros-grande')
    await snap('numeros')
    await p.click('.btn-texto')
    assert.equal(await p.locator('.numeros-lista').first().locator('li').count(), 5)
    await ir('visitante', '/e-agora', '.eagora-passo')
    await snap('canais')
    await ir('local', '/eu', '.eu-relato')
    await snap('conta')
    for (const filtro of ['pendente', 'aberto', 'resolvido', 'todos']) {
      await p.click('.eu-filtros a[href$="-' + filtro + '"]')
      await p.waitForSelector('.eu-filtros a[aria-current][href$="-' + filtro + '"]')
      assert.equal(await p.locator('.eu-relato').count(), filtro === 'todos' ? 3 : 1)
      if (filtro !== 'todos')
        assert.equal(await p.locator('.eu-relato').getAttribute('href'), '#/p/' + filtro)
      if (filtro === 'aberto' || filtro === 'todos') await snap('lista-' + filtro)
    }
    await p.locator('.eu-relato').first().click()
    await p.waitForSelector('.detalhe-situacao')
    await snap('detalhe')
    await p.click('.detalhe-historico summary')
    await snap('historico')
    await p.locator('.denunciar').first().click()
    await p.waitForSelector('.detalhe-denuncia')
    await snap('denuncia')
    await p.keyboard.press('Escape')
    await ir('local', '/eu', '.eu-relato')
    await p.getByText('Mudar meu apelido').click()
    await snap('editar')
    await p.getByText('Cancelar').click()
    await p.getByText('Excluir minha conta').click()
    await snap('excluir')
    await p.getByText('Cancelar').click()
    await ir('local', '/e-agora/aberto', '.eagora-texto')
    await snap('mensagem')
    for (const estado of ['pendente', 'resolvido']) {
      await ir('local', '/p/' + estado, '.detalhe-situacao')
      await snap(estado)
    }
    await ir('novo', '/apelido', '.cartao-form')
    await snap('apelido')
    await ir('local', '/u/local', '.selo')
    await snap('perfil')
    await ir('admin', '/admin', '.admin-item')
    await snap('admin')
    await p.getByText('Ocultar', { exact: true }).click()
    await snap('moderacao')
    await p.getByText('Cancelar', { exact: true }).click()
    await ir('mfa', '/admin', '.mfa-form')
    await snap('verificacao')
    await ir('vazio', 'mapa/lista-aberto', '.eu-filtros')
    await snap('vazio')
    await ir('local', 'mapa/relatar', '.relatar-categoria')
    await p.waitForTimeout(1250)
    await snap('categoria')
    await p.locator('.relatar-categoria').first().click()
    await p.waitForSelector('.relatar-gps')
    await p.waitForTimeout(950)
    await snap('ponto')
    await p.emulateMedia({ colorScheme: t === 'dark' ? 'light' : 'dark' })
    await p.waitForTimeout(900)
    await snap('alternado')
    await p.emulateMedia({ colorScheme: t })
    const caixa = await p.locator('.relatar-mapa canvas').boundingBox()
    assert.ok(caixa?.height > 120 && caixa.width > 200, 'Área útil do mapa')
    await p.locator('canvas').press('ArrowLeft')
    await p.waitForTimeout(580)
    await p.getByText('Confirmar este ponto').click()
    await p.waitForSelector('#relatar-descricao')
    await snap('foto')
    await p.fill('#relatar-descricao', 'Perto do ponto.')
    await p.getByRole('button', { name: 'Voltar', exact: true }).click()
    await p.getByText('Confirmar este ponto').click()
    assert.equal(await p.inputValue('#relatar-descricao'), 'Perto do ponto.')
    await p.getByText('Enviar sem foto').click()
    await p.waitForSelector('.relatar-ok')
    await snap('sucesso')
    await ir('duplicata', 'mapa/relatar-buraco', '.relatar-gps')
    await p.waitForTimeout(950)
    await snap('duplicata')
    await p.getByText('Trocar o tipo').click()
    await p.locator('.relatar-categoria').last().click()
    await p.getByText('Sim, é esse').click()
    await p.waitForSelector('#relatar-descricao')
    await ir('local', 'mapa', '#atlas canvas')
    await p.waitForTimeout(1400)
    await foto(prefixo + '-mapa', false)
    await p.context().setGeolocation(null)
    await ir('local', 'mapa/relatar-buraco', '.folha-aviso.erro')
    await p.waitForTimeout(950)
    await snap('gps')
    await p.close()
    console.log(prefixo, provas.length, JSON.stringify(problemas).slice(-1000))
  }
} catch (e) {
  console.log('ÚLTIMA', provas.at(-1), String(e).slice(0, 500))
  if (p) console.log((await p.locator('body').innerText()).slice(0, 500))
  process.exitCode = 1
} finally {
  fs.writeFileSync(resolve(destino, 'testes.json'), JSON.stringify({ provas, problemas }, null, 2))
  await b.close()
  await srv.close()
  if (problemas.length) process.exitCode = 1
}
