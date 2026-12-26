// v5:estados — estados difíceis no navegador, contra o build (vite preview) e o Supabase local:
//   1. rede lenta (400 kbps, CDP Network.emulateNetworkConditions): o mapa mostra "Carregando Jundiaí…",
//      a página continua respondendo e o carregamento termina sem erro;
//   2. offline de verdade (context.setOffline): os números da home e o mapa mostram o estado de erro que o
//      app já tem e voltam quando a conexão volta;
//   3. rotas antigas: #/mapa/lista-aberto (Meus relatos, filtro "Em aberto"; visitante vai a #/entrar) e
//      #/acompanhar (não é rota: cai no mapa, como qualquer endereço desconhecido);
//   4. área segura a 390 px (CDP Emulation.setSafeAreaInsetsOverride, 47 px em cima e 34 px embaixo):
//      toda regra com env(safe-area-inset-*) que vale para um elemento visível muda o valor calculado (nas
//      telas que a declaram, ao menos uma precisa valer; nas demais, o resultado é "não se aplica"), e
//      nenhum controle fixo fica sob a área;
//   5. formatação: 1234 aparece como "1.234" nos números da home (resposta de rpc/estatisticas trocada
//      na rede da página de prova; o banco não muda);
//   6. apelido longo com acentos fora da página Eu (perfil público e descrições da ocorrência) a 320 e
//      390 px, sem rolagem lateral e sem corte (resposta trocada na rede; o banco não muda).
// Uso (em web/, depois de `npm run build`, `npm run teste:criar` e `npm run teste:rodolfo`): npm run v5:estados
// Nada é gravado no banco.
import { chromium, subirPreview, sqlLocal, SEM_FIXTURE_RODOLFO } from './comum.mjs'
import { contexto, registro } from './contas-teste.mjs'

const ARGS = ['--enable-unsafe-swiftshader']
const CENTRO = { latitude: -23.1857, longitude: -46.8978 }
const KBPS_400 = (400 * 1000) / 8 // bytes por segundo
const { falhas, checar } = registro()

// Erros da página (exceção sem tratamento e console.error), com o que cada prova aceita como esperado.
function espiarErros(p) {
  const erros = []
  p.on('pageerror', (e) => erros.push(`pageerror: ${e.message}`))
  p.on('console', (m) => { if (m.type() === 'error') erros.push(`console: ${m.text()}`) })
  return erros
}

// 1. rede lenta
async function provarRedeLenta(browser, base) {
  const ctx = await contexto(browser, { viewport: { width: 390, height: 844 } })
  const p = await ctx.newPage()
  const erros = espiarErros(p)
  const cdp = await ctx.newCDPSession(p)
  await cdp.send('Network.enable')
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true })
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 100, downloadThroughput: KBPS_400, uploadThroughput: KBPS_400 })
  const inicio = Date.now()
  await p.goto(base + '#mapa', { waitUntil: 'commit' })
  await p.waitForSelector('#aguarde', { state: 'attached', timeout: 120000 })
  // O aviso de carregamento aparece antes do mapa (e o carregamento leva vários segundos a 400 kbps).
  await p.waitForFunction(() => { const a = document.querySelector('#aguarde'); return a && !a.hidden && a.getBoundingClientRect().height > 0 }, null, { timeout: 120000 })
  const aviso = await p.evaluate(() => ({ texto: document.querySelector('#aguarde').textContent, papel: document.querySelector('#aguarde').getAttribute('role') }))
  // Durante o carregamento a página responde (a thread principal não fica presa).
  const t0 = Date.now()
  await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => r())))
  const resposta = Date.now() - t0
  const aindaCarregando = await p.evaluate(() => !document.querySelector('#aguarde').hidden)
  checar('Rede a 400 kbps: o mapa mostra "Carregando Jundiaí…" (role=status) enquanto carrega',
    aviso.texto === 'Carregando Jundiaí…' && aviso.papel === 'status' && aindaCarregando, JSON.stringify(aviso))
  checar('Rede a 400 kbps: durante o carregamento a página responde em menos de 1 s', resposta < 1000, `${resposta} ms`)
  await p.waitForFunction(() => document.querySelector('#aguarde')?.hidden && document.querySelector('canvas.maplibregl-canvas'), null, { timeout: 300000 })
  await p.waitForTimeout(1500)
  const fim = await p.evaluate(() => ({ alerta: document.querySelector('#aguarde').getAttribute('role'), mensagem: document.querySelector('#mensagem')?.hidden ? '' : document.querySelector('#mensagem')?.textContent }))
  checar('Rede a 400 kbps: o carregamento termina (aviso some, mapa desenhado), sem erro na página nem aviso de falha',
    erros.length === 0 && fim.alerta === 'status' && !/Não foi possível|Falha/.test(fim.mensagem ?? ''), `${Math.round((Date.now() - inicio) / 1000)} s; erros ${JSON.stringify(erros)}; ${JSON.stringify(fim)}`)
  await ctx.close()
}

// 2. offline
async function provarOffline(browser, base) {
  const ctx = await contexto(browser, { viewport: { width: 390, height: 844 } })
  const p = await ctx.newPage()
  const erros = espiarErros(p)
  // números da home
  await p.goto(base, { waitUntil: 'load' })
  await p.waitForSelector('#cidade .metricas-cidade')
  await p.evaluate(() => { location.hash = '#/sobre' })
  await p.waitForSelector('#pagina-projeto')
  await ctx.setOffline(true)
  await p.evaluate(() => { location.hash = '#/' })
  await p.waitForSelector('#cidade .tentar-cidade', { timeout: 20000 }).catch(() => {})
  const off = await p.evaluate(() => ({
    texto: document.querySelector('#cidade .estado-cidade')?.textContent,
    botao: document.querySelector('#cidade .tentar-cidade')?.textContent,
    aviso: document.querySelector('#aviso-cidade')?.textContent,
  }))
  checar('Offline: a home mostra "Não foi possível carregar os números." e "Tentar novamente"',
    off.texto === 'Não foi possível carregar os números.' && off.botao === 'Tentar novamente' && off.aviso === 'Não foi possível carregar os números.', JSON.stringify(off))
  await p.click('#cidade .tentar-cidade')
  await p.waitForSelector('#cidade .tentar-cidade', { timeout: 20000 })
  checar('Offline: "Tentar novamente" sem conexão volta ao mesmo aviso, sem travar', (await p.locator('#cidade .metricas-cidade').count()) === 0)
  await ctx.setOffline(false)
  await p.click('#cidade .tentar-cidade')
  await p.waitForSelector('#cidade .metricas-cidade', { timeout: 20000 }).catch(() => {})
  checar('Conexão de volta: "Tentar novamente" carrega os números', (await p.locator('#cidade .metricas-cidade dd').count()) === 4)

  // mapa: o pedaço do mapa já veio (visita online); offline, a consulta dos pinos falha e o aviso aparece
  await p.evaluate(() => { location.hash = '#mapa' })
  await p.waitForFunction(() => document.querySelector('#aguarde')?.hidden && document.querySelector('canvas.maplibregl-canvas'), null, { timeout: 60000 })
  await p.waitForTimeout(1500)
  await p.evaluate(() => { location.hash = '#/sobre' })
  await p.waitForSelector('#pagina-projeto')
  await ctx.setOffline(true)
  await p.evaluate(() => { location.hash = '#mapa' })
  // Os dois avisos que o mapa já tem: a consulta dos pinos (fica até a próxima consulta boa, com o link
  // E agora? e o fechar) e o das partes do mapa que não vieram (some sozinho). O último a chegar fica na tela.
  const AVISOS_OFF = /^(Não foi possível atualizar os problemas do mapa\.|Falha ao carregar parte do mapa\. Confira a conexão e recarregue\.)/
  let pinosFalharam = 0
  p.on('requestfailed', (r) => { if (/rpc\/problemas_na_area/.test(r.url())) pinosFalharam++ })
  await p.waitForFunction((re) => new RegExp(re).test(document.querySelector('#mensagem')?.textContent ?? ''), AVISOS_OFF.source, { timeout: 30000 }).catch(() => {})
  await p.waitForTimeout(1500)
  const msgOff = await p.evaluate(() => ({ texto: document.querySelector('#mensagem')?.textContent, visivel: !document.querySelector('#mensagem')?.hidden, mapa: !!document.querySelector('canvas.maplibregl-canvas') }))
  checar('Offline: o mapa abre (sem tela de erro) e mostra o aviso de falha de conexão que já tem; a consulta dos pinos falhou',
    msgOff.mapa && msgOff.visivel && AVISOS_OFF.test(msgOff.texto ?? '') && pinosFalharam >= 1, `${JSON.stringify(msgOff)}; ${pinosFalharam} consulta(s) de pinos sem rede`)
  const errosOffline = erros.length
  await ctx.setOffline(false)
  let ok200 = 0
  p.on('response', (r) => { if (/rpc\/problemas_na_area/.test(r.url()) && r.status() === 200) ok200++ })
  // A próxima consulta sai quando o mapa para de mexer (moveend): um zoom com a roda do mouse.
  await p.mouse.move(195, 420)
  await p.mouse.wheel(0, -300)
  for (let i = 0; i < 60 && !ok200; i++) await p.waitForTimeout(250)
  // o aviso das partes do mapa some sozinho (7,5 s); o dos pinos sai com a consulta boa
  await p.waitForFunction(() => document.querySelector('#mensagem')?.hidden, null, { timeout: 15000 }).catch(() => {})
  const msgOn = await p.evaluate(() => ({ texto: document.querySelector('#mensagem')?.textContent, visivel: !document.querySelector('#mensagem')?.hidden }))
  checar('Conexão de volta: o mapa consulta os pinos de novo (200) e o aviso de falha sai sozinho',
    ok200 >= 1 && !msgOn.visivel, `${ok200} resposta(s) 200; ${JSON.stringify(msgOn)}`)
  // Sem rede, o MapLibre registra no console cada parte que não veio (console.error do evento error); isso é
  // esperado. Exceção sem tratamento nunca; e, com a rede de volta, nenhum erro novo.
  const depois = erros.slice(errosOffline)
  checar('Offline e de volta: nenhuma exceção sem tratamento; com a rede de volta, nenhum erro novo no console',
    !erros.some((e) => e.startsWith('pageerror')) && depois.length === 0, `${errosOffline} registro(s) de rede sem conexão; depois: ${JSON.stringify(depois)}`)
  await ctx.close()
}

// 3. rotas antigas
async function provarRotasAntigas(browser, base) {
  const hash = (p) => p.evaluate(() => location.hash)
  let ctx = await contexto(browser, { viewport: { width: 390, height: 844 } }, 'ana_teste')
  let p = await ctx.newPage()
  await p.goto(base + '#/mapa/lista-aberto', { waitUntil: 'load' })
  await p.waitForSelector('.conta-v5 #situacao', { timeout: 20000 })
  const r = await p.evaluate(() => ({
    titulo: document.title, filtro: document.querySelector('#situacao').value,
    aba: document.querySelector('.abas a[aria-current="page"]')?.dataset.aba,
  }))
  checar('#/mapa/lista-aberto (com conta): abre Meus relatos com o filtro "aberto" e a aba Eu',
    r.titulo === 'Meus relatos · Juntos de Olho' && r.filtro === 'aberto' && r.aba === 'eu' && (await hash(p)).startsWith('#/mapa/lista-aberto'), `${JSON.stringify(r)} ${await hash(p)}`)
  await ctx.close()
  ctx = await contexto(browser, { viewport: { width: 390, height: 844 } })
  p = await ctx.newPage()
  await p.goto(base + '#/mapa/lista-aberto', { waitUntil: 'load' })
  await p.waitForFunction(() => location.hash === '#/entrar', null, { timeout: 15000 }).catch(() => {})
  checar('#/mapa/lista-aberto (visitante): vai para #/entrar', (await hash(p)) === '#/entrar', await hash(p))
  await p.goto(base + '#/acompanhar', { waitUntil: 'load' })
  await p.waitForSelector('canvas.maplibregl-canvas', { timeout: 30000 }).catch(() => {})
  const a = await p.evaluate(() => ({ hash: location.hash, mapa: !!document.querySelector('#atlas canvas.maplibregl-canvas'), aba: document.querySelector('.abas a[aria-current="page"]')?.dataset.aba }))
  checar('#/acompanhar (não é rota do app): cai no mapa, como qualquer endereço desconhecido', a.mapa && a.aba === 'mapa', JSON.stringify(a))
  await ctx.close()
}

// 4. área segura
async function provarAreaSegura(browser, base) {
  const TOPO = 47
  const BASE = 34
  const telas = [
    { nome: 'home', rota: '', quem: null, pronto: '#cidade .metricas-cidade' },
    { nome: 'mapa', areaSegura: true, rota: '#mapa', quem: null, pronto: 'canvas.maplibregl-canvas' },
    { nome: 'Eu', areaSegura: true, rota: '#/eu', quem: 'ana_teste', pronto: '.conta-v5 #situacao' },
    { nome: 'relatar', areaSegura: true, rota: '#mapa/relatar', quem: 'ana_teste', pronto: '.relatar-categorias .relatar-categoria', geo: true },
    { nome: 'ocorrência', areaSegura: true, rota: null, quem: 'ana_teste', pronto: '.detalhe-acoes' },
    { nome: 'Sobre', rota: '#/sobre', quem: null, pronto: '#pagina-projeto' },
  ]
  const idOcorrencia = sqlLocal("select id from problemas where status = 'aberto' and " + SEM_FIXTURE_RODOLFO + ' order by id limit 1')
  for (const t of telas) {
    const geo = t.geo ? { permissions: ['geolocation'], geolocation: { ...CENTRO, accuracy: 12 } } : {}
    const ctx = await contexto(browser, { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, ...geo }, t.quem)
    const p = await ctx.newPage()
    const cdp = await ctx.newCDPSession(p)
    const insets = (top, bottom) => cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top, bottom, left: 0, right: 0 } })
    await insets(0, 0)
    await p.goto(base + (t.rota ?? `#/p/${idOcorrencia}`), { waitUntil: 'load' })
    await p.waitForSelector(t.pronto, { timeout: 30000 })
    await p.waitForTimeout(800)
    // Regras com env(safe-area-inset-*) que valem agora (fora de @media que não casa) e os elementos visíveis delas.
    const ler = () => p.evaluate(() => {
      const regras = []
      const visitar = (lista) => {
        for (const r of lista) {
          if (r instanceof CSSMediaRule) { if (matchMedia(r.conditionText).matches) visitar(r.cssRules); continue }
          if (r instanceof CSSSupportsRule || r instanceof CSSLayerBlockRule) { visitar(r.cssRules); continue }
          if (r.cssRules?.length && !(r instanceof CSSStyleRule)) continue
          if (!(r instanceof CSSStyleRule)) continue
          for (let i = 0; i < r.style.length; i++) {
            const prop = r.style[i]
            if (/env\(safe-area-inset-/.test(r.style.getPropertyValue(prop))) regras.push([r.selectorText, prop])
          }
          if (r.cssRules?.length) visitar(r.cssRules)
        }
      }
      for (const f of document.styleSheets) { try { visitar(f.cssRules) } catch { /* folha de outra origem */ } }
      const valores = []
      for (const [sel, prop] of regras) {
        let els = []
        try { els = [...document.querySelectorAll(sel)] } catch { continue }
        for (const e of els) {
          const c = getComputedStyle(e)
          if (!e.getClientRects().length || c.visibility === 'hidden' || c.display === 'none') continue
          valores.push({ chave: `${sel} | ${prop} | ${e.tagName.toLowerCase()}${e.id ? '#' + e.id : ''}`, valor: c.getPropertyValue(prop) })
        }
      }
      // controles fixos (ou dentro de algo fixo ou grudado) e visíveis
      const fixos = []
      for (const e of document.querySelectorAll('a[href], button, input, select, textarea, summary, [role="button"]')) {
        const c = getComputedStyle(e)
        const r = e.getBoundingClientRect()
        if (!r.width || !r.height || c.visibility === 'hidden' || e.closest('[hidden], dialog:not([open])')) continue
        let x = e; let fixo = false
        while (x && x !== document.documentElement) { const pos = getComputedStyle(x).position; if (pos === 'fixed' || pos === 'sticky') { fixo = true; break } x = x.parentElement }
        if (!fixo) continue
        if (r.bottom <= 0 || r.top >= innerHeight) continue
        fixos.push({ nome: (e.getAttribute('aria-label') || e.textContent || e.id || e.tagName).trim().slice(0, 30), topo: Math.round(r.top), base: Math.round(r.bottom) })
      }
      return { regras: regras.length, valores, fixos, altura: innerHeight }
    })
    const sem = await ler()
    await insets(TOPO, BASE)
    await p.waitForTimeout(400)
    const com = await ler()
    const antes = new Map(sem.valores.map((v) => [v.chave, v.valor]))
    const aplicadas = com.valores.filter((v) => antes.has(v.chave) && antes.get(v.chave) !== v.valor)
    const paradas = com.valores.filter((v) => antes.has(v.chave) && antes.get(v.chave) === v.valor)
    // `areaSegura`: a tela declara env(safe-area-inset-*) no CSS para elementos visíveis (conferido com a
    // folha de estilos do build). Nessas, ao menos uma regra precisa valer e mudar o valor; nas outras, o
    // resultado é "não se aplica", dito às claras, e uma regra nova nelas faz a prova avisar.
    if (t.areaSegura) {
      checar(`Área segura (${t.nome}, 390 px): ao menos uma regra com env(safe-area-inset-*) vale para um elemento visível e muda o valor calculado`,
        aplicadas.length >= 1, `${com.valores.length} regra(s) visível(is), ${aplicadas.length} aplicada(s)`)
    } else {
      checar(`Área segura (${t.nome}, 390 px): não se aplica (a tela não declara env(safe-area-inset-*) para elemento visível)`,
        com.valores.length === 0, `${com.valores.length} regra(s) visível(is); se passou a haver, marque a tela com areaSegura: true`)
    }
    checar(`Área segura (${t.nome}, 390 px): toda regra com env(safe-area-inset-*) num elemento visível muda o valor calculado`,
      paradas.length === 0, `${aplicadas.length} aplicada(s): ${aplicadas.map((v) => v.chave.split(' | ').slice(1).join(' ')).join(', ') || 'nenhuma'}; sem efeito: ${paradas.map((v) => v.chave).join(', ') || 'nenhuma'}`)
    const sob = com.fixos.filter((f) => f.topo < TOPO || f.base > com.altura - BASE)
    checar(`Área segura (${t.nome}, 390 px): nenhum controle fixo sob os ${TOPO} px de cima nem os ${BASE} px de baixo`,
      sob.length === 0, `${com.fixos.length} controle(s) fixo(s) visível(is); sob a área: ${JSON.stringify(sob)}`)
    await ctx.close()
  }
}

// 5. formatação de milhar
async function provarMilhar(browser, base) {
  for (const largura of [320, 390]) {
    const ctx = await contexto(browser, { viewport: { width: largura, height: 800 } })
    const p = await ctx.newPage()
    await p.route('**/rest/v1/rpc/estatisticas*', async (r) => {
      const resp = await r.fetch()
      const corpo = await resp.json()
      const mil = { ...corpo, publicados: 1234, relatados: 1234, consertos: 1234, consertados: 1234, abertos: 1234, tempo_medio_dias: 1234, moradores: 1234 }
      await r.fulfill({ response: resp, json: mil })
    })
    await p.goto(base, { waitUntil: 'load' })
    await p.waitForSelector('#cidade .metricas-cidade')
    await p.waitForTimeout(300)
    const m = await p.evaluate(() => {
      const dds = [...document.querySelectorAll('#cidade .metricas-cidade dd')]
      return {
        valores: dds.map((d) => d.textContent),
        nota: document.querySelector('#cidade .participacao')?.textContent,
        cortados: dds.filter((d) => d.scrollWidth > d.clientWidth + 1 || d.getBoundingClientRect().right > innerWidth).length,
        lateral: document.documentElement.scrollWidth > innerWidth,
      }
    })
    checar(`1234 vira "1.234" nos números da home (${largura} px), sem corte e sem rolagem lateral`,
      JSON.stringify(m.valores) === JSON.stringify(['1.234', '1.234', '1.234', '1.234 dias']) && m.nota === '1.234 moradores tiveram relatos, confirmações ou respostas validados nos últimos 30 dias.' && m.cortados === 0 && !m.lateral, JSON.stringify(m))
    await ctx.close()
  }
}

// 6. apelido longo
async function provarApelidoLongo(browser, base) {
  const apelidos = ['Ação Comunitária São João da Conceição', 'ÁéíóúÇãõÂêÁéíóúÇãõÂêÁéíóúÇãõÂêÁéíóúÇãõÂê']
  const idRodolfo = sqlLocal("select id from auth.users where email = 'rodolfo@teste.local'")
  const comDescricao = sqlLocal("select r.problema_id from relatos r join problemas pr on pr.id = r.problema_id where r.descricao is not null and pr.status = 'aberto' and not r.oculto and " + SEM_FIXTURE_RODOLFO.replaceAll('problemas.id', 'pr.id') + ' order by r.problema_id limit 1')
  if (!idRodolfo || !comDescricao) throw new Error('Faltam dados: rode `npm run teste:criar` e `npm run teste:rodolfo`.')
  const corte = (sel) => (pg) => pg.evaluate((s) => {
    const alvo = document.querySelector(s)
    const r = alvo.getBoundingClientRect()
    const cortados = []
    for (let e = alvo; e && e !== document.body; e = e.parentElement) {
      const c = getComputedStyle(e)
      if ((c.overflowX !== 'visible') && e.scrollWidth > e.clientWidth + 1) cortados.push(e.tagName.toLowerCase() + (e.id ? '#' + e.id : ''))
    }
    return { texto: alvo.textContent, direita: Math.round(r.right), janela: innerWidth, lateral: document.documentElement.scrollWidth > innerWidth || document.querySelector('#tela').scrollWidth > document.querySelector('#tela').clientWidth, cortados }
  }, sel)
  for (const apelido of apelidos) {
    for (const largura of [320, 390]) {
      // perfil público (Rodolfo, com o apelido trocado na resposta)
      let ctx = await contexto(browser, { viewport: { width: largura, height: 800 } })
      let p = await ctx.newPage()
      await p.route('**/rest/v1/perfil_publico*', async (r) => {
        const resp = await r.fetch(); const corpo = await resp.json()
        const trocar = (o) => ({ ...o, apelido })
        await r.fulfill({ response: resp, json: Array.isArray(corpo) ? corpo.map(trocar) : trocar(corpo) })
      })
      await p.goto(base + `#/u/${idRodolfo}`, { waitUntil: 'load' })
      await p.waitForSelector('#tela #nome', { timeout: 20000 })
      await p.waitForTimeout(300)
      let m = await corte('#tela #nome')(p)
      checar(`Apelido de ${apelido.length} caracteres (${apelido.slice(0, 12)}…) no perfil público a ${largura} px: inteiro, sem corte e sem rolagem lateral`,
        m.texto === apelido && m.direita <= m.janela && !m.lateral && m.cortados.length === 0, JSON.stringify(m))
      await ctx.close()
      // ocorrência: rodapé da descrição
      ctx = await contexto(browser, { viewport: { width: largura, height: 800 } })
      p = await ctx.newPage()
      await p.route('**/rest/v1/rpc/detalhe_problema*', async (r) => {
        const resp = await r.fetch(); const corpo = await resp.json()
        await r.fulfill({ response: resp, json: { ...corpo, descricoes: (corpo.descricoes ?? []).map((d) => ({ ...d, apelido })) } })
      })
      await p.goto(base + `#/p/${comDescricao}`, { waitUntil: 'load' })
      await p.waitForSelector('.detalhe-historico summary', { timeout: 20000 })
      await p.click('.detalhe-historico summary')
      await p.waitForSelector('.detalhe-desc footer')
      await p.waitForTimeout(300)
      m = await corte('.detalhe-desc footer')(p)
      checar(`Apelido de ${apelido.length} caracteres na descrição da ocorrência a ${largura} px: inteiro, sem corte e sem rolagem lateral`,
        m.texto.startsWith(`${apelido} · `) && m.direita <= m.janela && !m.lateral && m.cortados.length === 0, JSON.stringify(m))
      await ctx.close()
    }
  }
}

async function main() {
  const { base, parar } = await subirPreview()
  let browser
  try {
    browser = await chromium.launch({ channel: 'chrome', args: ARGS })
    const so = process.argv.slice(2)
    const passo = (nome) => !so.length || so.includes(nome)
    if (passo('lenta')) await provarRedeLenta(browser, base)
    if (passo('offline')) await provarOffline(browser, base)
    if (passo('rotas')) await provarRotasAntigas(browser, base)
    if (passo('area')) await provarAreaSegura(browser, base)
    if (passo('milhar')) await provarMilhar(browser, base)
    if (passo('apelido')) await provarApelidoLongo(browser, base)
  } finally {
    await browser?.close()
    parar()
  }
  console.log(falhas.length ? `\n${falhas.length} prova(s) falharam.` : '\nTodas as provas de estados passaram.')
  if (falhas.length) process.exitCode = 1
}

main().catch((e) => { console.error(e.message); process.exitCode = 1 })
