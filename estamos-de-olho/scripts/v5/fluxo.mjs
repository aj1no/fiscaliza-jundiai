// v5:fluxo — o fluxo com várias contas pela interface, no build (vite preview) e no Supabase local, com as
// contas de `teste:criar` (só contas locais @teste.local; nenhum vizinho simulado vota):
//   1. visitante: é barrado ao relatar (vai para a entrada da conta);
//   2. bia_teste relata uma árvore num ponto sem outros problemas por perto;
//   3. caio_teste toca em "Eu também vi" e tenta de novo (o app diz que já marcou hoje); ao relatar o mesmo
//      tipo no mesmo lugar, o app oferece o problema parecido ("Sim, é esse") e nada é enviado;
//   4. edu_teste e fe_teste respondem "Sim" à pergunta sorteada no mapa: o problema é publicado (validação por
//      outras contas);
//   5. "Quero avisar a prefeitura" mostra os canais sem abrir nem enviar nada;
//   6. ana_teste, caio_teste e dani_teste confirmam o conserto no local: resolvido;
//   7. fe_teste toca em "Voltou a acontecer aqui" e relata: reaberto; o histórico mostra relatado, publicado,
//      resolvido e reaberto;
//   8. Meus relatos de bia_teste e os números da home acompanham cada passo.
// Durante a prova (e só nela) as regras de observação ficam desligadas e a chance do sorteio vai a 100%, como
// em `teste:criar`; os valores originais voltam no fim, e o problema da prova é apagado (em cascata).
// A comemoração automática é respondida com uma lista vazia na rede da página (a festa tem prova própria).
// Atenção: uma execução interrompida (queda, kill) deixa a configuração local alterada (`sorteio_chance_pct` em 100
// e as regras de observação desligadas) até a próxima `npm run v5:fluxo`, que a restaura a partir da cópia
// guardada na pasta temporária. Ctrl+C (SIGINT) já restaura sozinho.
// Uso (em web/, depois de `npm run build` e `npm run teste:criar`): npm run v5:fluxo
import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium, subirPreview } from './comum.mjs'
import { contexto, registro } from './contas-teste.mjs'
import { apagarNotasDosProblemas, lit, sql } from '../teste/comum.mjs'

const ARGS = ['--enable-unsafe-swiftshader']
const { falhas, checar } = registro()
const PRECISAO = 10

// Regras de observação desligadas e sorteio certo, só durante a prova (como em teste:criar).
const DURANTE = {
  obs_base_contas_antigas: 1000000, obs_conta_nova_dias: 0, obs_rajada_acoes: 1000000, obs_rajada_minutos: 0,
  obs_confirmacoes_dia: 1000000, obs_grupo_problemas: 1000000, obs_seq_minutos: 0, obs_seq_contas: 1000000,
  sorteio_chance_pct: 100,
}
// Cópia dos valores originais, para a próxima execução restaurar se esta for interrompida.
const COPIA = join(tmpdir(), 'juntos-de-olho-v5-fluxo-config.json')

function definirConfig(valores) {
  sql(`begin;\n${Object.entries(valores).map(([k, v]) => `update public.config set valor = ${Number(v)} where chave = ${lit(k)};`).join('\n')}\ncommit;`)
}
function lerConfig() {
  const linhas = sql(`select chave || '=' || valor from public.config where chave in (${Object.keys(DURANTE).map(lit).join(', ')})`)
  return Object.fromEntries(linhas.split(/\r?\n/).filter(Boolean).map((l) => l.split('=')))
}

// Um ponto da área atendida sem nenhum problema a menos de 400 m (a pergunta sorteada e o "parecido" só
// podem cair no problema da prova).
function pontoLivre() {
  const l = sql(`
select lat || ' ' || lng from (
  select -23.1857 + dy / 111320.0 as lat, -46.8978 + dx / (111320.0 * cos(radians(23.1857))) as lng, abs(dx) + abs(dy) as d
    from generate_series(-2400, 2400, 400) dx, generate_series(-2400, 2400, 400) dy) c
 where coalesce(app.dentro_da_area(app.ponto_de(lat, lng)), false)
   and not exists (select 1 from public.problemas p where ST_DWithin(p.ponto, app.ponto_de(lat, lng), 400))
 order by d, lat, lng limit 1`)
  if (!l) throw new Error('Nenhum ponto livre perto do Centro.')
  const [latitude, longitude] = l.split(' ').map(Number)
  return { latitude, longitude }
}

async function main() {
  if (!existsSync(new URL('../teste/.contas.json', import.meta.url))) throw new Error('Rode `npm run teste:criar` antes.')
  if (existsSync(COPIA)) { definirConfig(JSON.parse(readFileSync(COPIA, 'utf8'))); unlinkSync(COPIA) }
  const original = lerConfig()
  writeFileSync(COPIA, JSON.stringify(original))
  // Ctrl+C no meio da prova: devolve a configuração original antes de sair.
  process.once('SIGINT', () => {
    try { definirConfig(original); unlinkSync(COPIA) } catch (e) { console.error(`Não consegui restaurar a configuração: ${e.message}`) }
    process.exit(130)
  })
  const P = pontoLivre()
  let problema = null
  const { base, parar } = await subirPreview()
  let browser
  try {
    definirConfig(DURANTE)
    browser = await chromium.launch({ channel: 'chrome', args: ARGS })
    const externos = []
    // Gravações: qualquer pedido que não seja GET ou HEAD ao PostgREST, inclusive rpc, de todas as páginas.
    // Exceção: as rpc só de leitura (STABLE), que o PostgREST recebe por POST.
    const LEITURAS_POST = ['/rest/v1/rpc/detalhe_problema']
    const escritas = []
    // Página de uma conta (null: visitante), com GPS no ponto da prova e sem festa.
    const abrir = async (quem, { largura = 390, altura = 844, geo = true } = {}) => {
      const ctx = await contexto(browser, {
        viewport: { width: largura, height: altura },
        ...(geo ? { permissions: ['geolocation'], geolocation: { ...P, accuracy: PRECISAO } } : {}),
      }, quem)
      await ctx.route('**/rest/v1/rpc/minhas_conquistas_novas*', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '[]' }))
      const p = await ctx.newPage()
      p.on('request', (r) => {
        const u = new URL(r.url())
        if (u.pathname.startsWith('/rest/v1') && !['GET', 'HEAD'].includes(r.method()) && !LEITURAS_POST.includes(u.pathname)) escritas.push(`${r.method()} ${u.pathname}`)
      })
      p.on('request', (r) => { const h = new URL(r.url()).hostname; if (!['127.0.0.1', 'localhost'].includes(h) && !r.url().startsWith('data:')) externos.push(r.url()) })
      return { ctx, p }
    }
    const status = () => sql(`select status from public.problemas where id = ${lit(problema)}::uuid`)
    const numeros = async () => {
      const { ctx, p } = await abrir(null, { geo: false })
      await p.goto(base, { waitUntil: 'load' })
      await p.waitForSelector('#cidade .metricas-cidade')
      const v = await p.$$eval('#cidade .metricas-cidade dd', (dds) => dds.map((d) => Number(d.textContent.replace(/\./g, '').replace(/\D.*$/, ''))))
      await ctx.close()
      return { publicados: v[0], consertos: v[1], abertos: v[2] }
    }
    const meuRelato = async () => {
      const { ctx, p } = await abrir('bia_teste', { geo: false })
      await p.goto(base + '#/mapa/lista-todos', { waitUntil: 'load' })
      await p.waitForSelector('.conta-v5 #historico')
      await p.waitForTimeout(300)
      const r = await p.evaluate((id) => {
        const a = document.querySelector(`#historico a.relato[href="#/p/${id}"]`)
        return a ? { estado: a.querySelector('.estado').textContent, assunto: a.querySelector('.assunto strong').textContent, primeiro: a === document.querySelector('#historico a.relato') } : null
      }, problema)
      await ctx.close()
      return r
    }
    const detalhe = async (quem, opcoes) => {
      const x = await abrir(quem, opcoes)
      await x.p.goto(base + `#/p/${problema}`, { waitUntil: 'load' })
      await x.p.waitForSelector('.detalhe-situacao', { timeout: 20000 })
      return x
    }
    const n0 = await numeros()

    // 1. visitante barrado ao relatar
    {
      const { ctx, p } = await abrir(null)
      await p.goto(base + '#mapa/relatar', { waitUntil: 'load' })
      await p.waitForFunction(() => location.hash === '#/eu', null, { timeout: 15000 }).catch(() => {})
      const t = await p.evaluate(() => ({ hash: location.hash, categorias: document.querySelectorAll('.relatar-categoria').length }))
      checar('Visitante: "Relatar" leva à entrada da conta (#/eu), sem o passo das categorias', t.hash === '#/eu' && t.categorias === 0, JSON.stringify(t))
      await ctx.close()
    }

    // 2. bia_teste relata
    {
      const { ctx, p } = await abrir('bia_teste')
      await p.goto(base + '#mapa/relatar', { waitUntil: 'load' })
      await p.waitForSelector('.relatar-categorias .relatar-categoria', { timeout: 30000 })
      await p.click('.relatar-categorias .relatar-categoria:has-text("Árvore")')
      const confirmar = p.locator('.relatar-folha button:not([disabled])', { hasText: 'Confirmar este ponto' })
      await confirmar.waitFor({ timeout: 30000 })
      await confirmar.click()
      await p.waitForSelector('#relatar-descricao', { timeout: 15000 })
      await p.fill('#relatar-descricao', 'Galho grande pendurado sobre a calçada (prova v5:fluxo).')
      await p.click('button:has-text("Enviar sem foto")')
      await p.waitForSelector('.relatar-ok', { timeout: 20000 })
      const href = await p.getAttribute('a.btn.secundario:has-text("Ver o problema")', 'href')
      problema = decodeURIComponent(href.replace('#/p/', ''))
      checar('bia_teste relata pela interface: "Pronto!" e o problema fica pendente', (await p.textContent('h1')) === 'Pronto!' && status() === 'pendente', `${problema} ${status()}`)
      await ctx.close()
      const r = await meuRelato()
      checar('Meus relatos de bia_teste: o relato novo aparece primeiro, "Em validação"', r?.estado === 'Em validação' && r.primeiro && r.assunto === 'Árvore em risco', JSON.stringify(r))
    }

    // 3. caio_teste: "Eu também vi", repetido, e o parecido ao relatar
    {
      const { ctx, p } = await detalhe('caio_teste')
      const vi = p.locator('.detalhe-acoes button:has-text("Eu também vi")')
      await vi.click()
      await p.waitForFunction(() => /Obrigado! Registramos que você viu\./.test(document.querySelector('.detalhe-msg')?.textContent ?? ''), null, { timeout: 15000 }).catch(() => {})
      const primeiro = await p.textContent('.detalhe-msg')
      const vistos1 = Number(sql(`select count(*) from public.vistos where problema_id = ${lit(problema)}::uuid`))
      await p.reload({ waitUntil: 'load' })
      await p.waitForSelector('.detalhe-acoes button:has-text("Eu também vi")')
      await p.click('.detalhe-acoes button:has-text("Eu também vi")')
      await p.waitForFunction(() => /Você já marcou este problema hoje\./.test(document.querySelector('.detalhe-msg')?.textContent ?? ''), null, { timeout: 15000 }).catch(() => {})
      const segundo = await p.textContent('.detalhe-msg')
      const vistos2 = Number(sql(`select count(*) from public.vistos where problema_id = ${lit(problema)}::uuid`))
      checar('caio_teste: "Eu também vi" registra uma vez; a repetição diz "Você já marcou este problema hoje." e não grava outra',
        /Obrigado! Registramos que você viu\./.test(primeiro) && /Você já marcou este problema hoje\./.test(segundo) && vistos1 === 1 && vistos2 === 1, `${primeiro} | ${segundo} | vistos ${vistos1} -> ${vistos2}`)
      checar('"Eu também vi" não publica: o problema segue pendente', status() === 'pendente', status())
      let relatar = 0
      p.on('request', (r) => { if (/rpc\/relatar\b/.test(r.url())) relatar++ })
      await p.goto(base + '#mapa/relatar', { waitUntil: 'load' })
      await p.waitForSelector('.relatar-categorias .relatar-categoria', { timeout: 30000 })
      await p.click('.relatar-categorias .relatar-categoria:has-text("Árvore")')
      await p.waitForSelector('.relatar-folha button:has-text("Sim, é esse")', { timeout: 30000 }).catch(() => {})
      const parecido = await p.locator('.relatar-folha button', { hasText: /Sim, é esse|Não, é outro problema/ }).count()
      checar('caio_teste ao relatar o mesmo tipo no mesmo lugar: o app oferece o problema parecido ("Sim, é esse" / "Não, é outro problema"); nada é enviado',
        parecido === 2 && relatar === 0, `${parecido} botões; relatar ${relatar}x`)
      await ctx.close()
    }

    // 4. validação por outras contas: a pergunta sorteada no mapa
    for (const quem of ['edu_teste', 'fe_teste']) {
      const { ctx, p } = await abrir(quem)
      // O GPS emulado do Chrome entrega uma leitura só: com o acompanhamento do mapa ligado (watchPosition de
      // alta precisão), o getCurrentPosition da resposta (maximumAge 0) nunca recebe outra e expira. Um GPS
      // de verdade continua mandando leituras; aqui a última leitura emulada é repetida, com a hora de agora.
      await p.addInitScript(() => {
        const g = navigator.geolocation
        const watch = g.watchPosition.bind(g)
        const atual = g.getCurrentPosition.bind(g)
        let ultima = null
        g.watchPosition = (ok, erro, o) => watch((x) => { ultima = x; ok(x) }, erro, o)
        g.getCurrentPosition = (ok, erro, o) => {
          let feito = false
          const repetir = setTimeout(() => { if (!feito && ultima) { feito = true; ok({ coords: ultima.coords, timestamp: Date.now() }) } }, 1500)
          atual((x) => { if (feito) return; feito = true; clearTimeout(repetir); ultima = x; ok(x) },
            (e) => { if (feito || ultima) return; feito = true; clearTimeout(repetir); erro?.(e) }, o)
        }
      })
      await p.goto(base + '#mapa', { waitUntil: 'load' })
      await p.waitForSelector('#pergunta-titulo', { timeout: 40000 }).catch(() => {})
      const titulo = await p.locator('#pergunta-titulo').textContent().catch(() => null)
      await p.click('#ficha .actions button:has-text("Sim")')
      await p.waitForFunction(() => /Obrigado! Sua resposta ajuda a manter o mapa certo\./.test(document.querySelector('#ficha')?.textContent ?? ''), null, { timeout: 15000 }).catch(() => {})
      const resposta = sql(`select resposta from public.sorteios s join auth.users u on u.id = s.usuario_id
 where u.email = ${lit(quem + '@teste.local')} and s.problema_id = ${lit(problema)}::uuid and s.sorteada`)
      checar(`${quem}: a pergunta sorteada no mapa ("${titulo}") recebe "Sim"`, Boolean(titulo) && resposta === 'sim', `resposta ${resposta}`)
      await ctx.close()
    }
    checar('Duas respostas "Sim" de outras contas publicam o problema (aberto)', status() === 'aberto', status())
    {
      const r = await meuRelato()
      checar('Meus relatos de bia_teste: o relato passa a "Em aberto"', r?.estado === 'Em aberto', JSON.stringify(r))
      const n1 = await numeros()
      checar('Números da home: +1 publicado e +1 em aberto', n1.publicados === n0.publicados + 1 && n1.abertos === n0.abertos + 1, `${JSON.stringify(n0)} -> ${JSON.stringify(n1)}`)
      // visitante no problema publicado: consulta, mas as ações pedem a conta
      const { ctx, p } = await detalhe(null, { geo: false })
      const b = await p.evaluate(() => ({ desativado: document.querySelector('.detalhe-acoes button')?.disabled, motivo: document.querySelector('.detalhe-motivo')?.textContent }))
      checar('Visitante no problema publicado: consulta, e "Eu também vi" fica desativado com "Entre na sua conta para ajudar."', b.desativado && b.motivo === 'Entre na sua conta para ajudar.', JSON.stringify(b))
      await ctx.close()
    }

    // 5. "Quero avisar a prefeitura"
    {
      const { ctx, p } = await detalhe('caio_teste')
      const antes = externos.length
      const escritasAntes = escritas.length
      let popups = 0
      ctx.on('page', () => popups++)
      await p.click('a.detalhe-prefeitura')
      await p.waitForSelector('.eagora-passo', { timeout: 15000 })
      await p.waitForTimeout(1500)
      const t = await p.evaluate(() => document.body.innerText)
      checar('"Quero avisar a prefeitura" mostra os canais (156, WhatsApp, e-156, Ouvidoria) e o aviso de que o app não envia nada',
        ['Abra um pedido no 156', 'Ligar para o 156', 'WhatsApp da prefeitura', 'Abrir pelo site (e-156)', 'Escrever para a Ouvidoria',
          'O Juntos de Olho não envia nada à prefeitura.'].every((s) => t.includes(s))
        && (await p.evaluate(() => location.hash)) === `#/e-agora/${encodeURIComponent(problema)}`,
        await p.evaluate(() => location.hash))
      checar('"Quero avisar a prefeitura": nenhum pedido a outro servidor e nenhuma janela aberta', externos.length === antes && popups === 0, JSON.stringify(externos.slice(antes)))
      checar('"Quero avisar a prefeitura": nenhuma gravação no servidor (nenhum pedido que não seja GET a /rest/v1, rpc incluído)',
        escritas.length === escritasAntes, JSON.stringify(escritas.slice(escritasAntes)))
      await ctx.close()
    }

    // 6. conserto confirmado por três contas no local
    for (const [quem, botao] of [['ana_teste', 'Foi consertado'], ['caio_teste', 'Sim, está consertado'], ['dani_teste', 'Sim, está consertado']]) {
      const { ctx, p } = await detalhe(quem)
      const b = p.locator(`.detalhe-acoes button:has-text("${botao}"):not([disabled])`)
      await b.waitFor({ timeout: 20000 })
      await b.click()
      await p.waitForFunction(() => /Confirmação registrada\./.test(document.querySelector('.detalhe-msg')?.textContent ?? ''), null, { timeout: 15000 }).catch(() => {})
      checar(`${quem}: "${botao}" no local registra a confirmação`, /Confirmação registrada\./.test(await p.textContent('.detalhe-msg')), await p.textContent('.detalhe-msg'))
      await ctx.close()
    }
    checar('Três confirmações no local resolvem o problema', status() === 'resolvido', status())
    const n2 = await numeros()
    checar('Números da home: +1 conserto confirmado e o em aberto volta ao de antes', n2.consertos === n0.consertos + 1 && n2.abertos === n0.abertos, `${JSON.stringify(n0)} -> ${JSON.stringify(n2)}`)
    {
      const r = await meuRelato()
      checar('Meus relatos de bia_teste: o relato passa a "Resolvido"', r?.estado === 'Resolvido', JSON.stringify(r))
    }

    // 7. reabertura por fe_teste
    {
      const { ctx, p } = await detalhe('fe_teste')
      const voltou = p.locator('.detalhe-acoes a:has-text("Voltou a acontecer aqui")')
      await voltou.waitFor({ timeout: 20000 })
      await voltou.click()
      await p.waitForSelector('button:has-text("Enviar sem foto")', { timeout: 30000 })
      await p.click('button:has-text("Enviar sem foto")')
      await p.waitForSelector('.relatar-ok', { timeout: 20000 })
      checar('fe_teste: "Voltou a acontecer aqui" e o relato reabrem o problema', status() === 'aberto'
        && sql(`select ciclo_atual from public.problemas where id = ${lit(problema)}::uuid`) === '2', `${status()}`)
      await p.goto(base + `#/p/${problema}`, { waitUntil: 'load' })
      await p.waitForSelector('.detalhe-historico summary')
      await p.click('.detalhe-historico summary')
      const linha = await p.$$eval('.detalhe-tempo li', (lis) => lis.map((l) => l.textContent.split(' · ')[0]))
      checar('O histórico mostra Relatado, Publicado no mapa, Marcado como resolvido e Reaberto',
        ['Relatado', 'Publicado no mapa', 'Marcado como resolvido', 'Reaberto'].every((x) => linha.includes(x)), JSON.stringify(linha))
      await ctx.close()
    }
    {
      const r = await meuRelato()
      checar('Meus relatos de bia_teste: o relato volta a "Em aberto"', r?.estado === 'Em aberto', JSON.stringify(r))
      const n3 = await numeros()
      checar('Números da home: o reaberto volta a contar em aberto', n3.abertos === n0.abertos + 1, `${JSON.stringify(n0)} -> ${JSON.stringify(n3)}`)
    }
    checar('Os níveis guardados das contas da prova são iguais aos calculados ao vivo', sql(`
select count(*) from auth.users u where u.email like '%@teste.local'
   and (select coalesce(string_agg(codigo || ':' || nivel, ' ' order by codigo), '') from app.emblemas_nivel where usuario_id = u.id)
    <> (select coalesce(string_agg(codigo || ':' || nivel, ' ' order by codigo), '') from app.emblemas_de(u.id) where nivel >= 1)`) === '0')
  } finally {
    await browser?.close()
    parar()
    if (problema) sql(`begin;${apagarNotasDosProblemas(`${lit(problema)}::uuid`)}\ndelete from public.problemas where id = ${lit(problema)}::uuid;\ncommit;`)
    definirConfig(original)
    unlinkSync(COPIA)
  }
  const sobra = sql(`select count(*) from public.problemas where id = ${lit(problema ?? '00000000-0000-0000-0000-000000000000')}::uuid`)
  checar('Limpeza: o problema da prova foi apagado e a configuração voltou ao original', sobra === '0'
    && JSON.stringify(lerConfig()) === JSON.stringify(original), sobra)
  console.log(falhas.length ? `\n${falhas.length} prova(s) do fluxo falharam.` : '\nTodas as provas do fluxo passaram.')
  if (falhas.length) process.exitCode = 1
}

main().catch((e) => { console.error(e.message); process.exitCode = 1 })
