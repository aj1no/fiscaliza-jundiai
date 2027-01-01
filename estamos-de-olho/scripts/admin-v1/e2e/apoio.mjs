// O que as provas E2E do painel dividem: a chamada pelo supabase-js da própria página, a exportação pela tela
// com o arquivo de verdade, e a leitura estrita do CSV.
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { CENARIO, cenarioLigado } from '../casos-moderacao.mjs'
import { comLimpeza, ErroCurto, lit, sqlDescartavel, WEB } from '../comum.mjs'
import { contasCertas, criarContas } from '../contas.mjs'
import { abrirNavegador, armazenamentoCom, entrar, lerContas, subirPrevia } from '../previa.mjs'
import { porRelogio, relogioFixado } from '../relogio.mjs'
import { voltarConfig } from './config-de-volta.mjs'
import { comTrava, recuperarFalhas, recuperarRelogio } from './falhas.mjs'
import { guardarFichas, recuperarFichas } from './guarda.mjs'

// O supabase-js da página: o mesmo módulo que o painel importou (o import() da mesma URL devolve a mesma
// instância), achado entre os pedaços que a página já carregou.
export async function rpc(page, nome, args = {}) {
  return page.evaluate(async ({ nome, args }) => {
    if (!window.__clienteDaPagina) {
      const urls = [...document.querySelectorAll('script[type=module][src], link[rel=modulepreload]')].map((e) => e.src || e.href)
      for (const u of urls) {
        const achado = Object.values(await import(u)).find((v) => typeof v?.rpc === 'function' && v?.auth?.getSession)
        if (achado) { window.__clienteDaPagina = achado; break }
      }
      if (!window.__clienteDaPagina) throw new Error('supabase-js da página não encontrado')
    }
    const { data, error } = await window.__clienteDaPagina.rpc(nome, args)
    return error ? { erro: error.message, codigo: error.code ?? null } : { data }
  }, { nome, args })
}

// Espera a página decidir: menu do membro pronto ou um dos estados sem acesso.
export const assentar = (page) => page.waitForFunction(() => document.querySelector('aside nav a.active')
  || (document.querySelector('#work > .estado') && !document.querySelector('#work > .estado-carregando'))
  || document.querySelector('#work #mfa-codigo'), null, { timeout: 15000 })

export async function abrir(page, base, hash) {
  await page.goto('about:blank')
  await page.goto(`${base}admin.html#${hash}`)
  await assentar(page)
}

// O total à mostra na tela (Visão geral: o cartão; Mapa: a contagem da lateral; Ocorrências: a aba Todas), depois de os dados chegarem.
export async function totalDaTela(page, area) {
  const alvo = { geral: '.metric[data-status=""] strong', mapa: '#sidegeo .sidecount strong', lista: '.case-tabs [data-foco="aba-todas"] b' }[area]
  await page.waitForFunction((s) => /^[\d.]+$/.test(document.querySelector(s)?.textContent ?? '') && !document.querySelector('#work [aria-busy=true]'), alvo)
  return Number((await page.locator(alvo).textContent()).replaceAll('.', ''))
}

// Pede o arquivo pela tela e devolve os bytes entregues ao navegador.
export async function baixarPelaTela(page, { tipo, formato, botao = '#export' }) {
  await page.locator(botao).click()
  const conteudo = page.locator('dialog[open] #kind')
  if (tipo) await conteudo.selectOption(tipo)
  await page.locator('dialog[open] #format').selectOption(formato)
  const chegada = page.waitForEvent('download', { timeout: 60000 })
  await page.locator('dialog[open] #save').click()
  const d = await chegada
  await page.locator('dialog[open]').waitFor({ state: 'detached' })
  return { nome: d.suggestedFilename(), bytes: readFileSync(await d.path()), aviso: await page.locator('#toast').textContent() }
}

// CSV do contrato: BOM UTF-8, toda célula entre aspas, ";" entre células e CRLF entre linhas. Qualquer outra
// coisa é erro, com a posição.
export function lerCSV(bytes) {
  if (bytes[0] !== 0xef || bytes[1] !== 0xbb || bytes[2] !== 0xbf) throw new ErroCurto('CSV sem BOM UTF-8')
  const t = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes).slice(1)
  const linhas = [[]]
  let i = 0
  for (;;) {
    if (t[i] !== '"') throw new ErroCurto(`CSV: célula sem aspas na posição ${i}`)
    let v = ''
    for (i++; ; i++) {
      if (i >= t.length) throw new ErroCurto('CSV: aspas sem fim')
      if (t[i] !== '"') v += t[i]
      else if (t[i + 1] === '"') { v += '"'; i++ } else break
    }
    linhas.at(-1).push(v)
    i++
    if (i === t.length) return linhas
    if (t[i] === ';') i++
    else if (t.startsWith('\r\n', i)) { linhas.push([]); i += 2 } else throw new ErroCurto(`CSV: separador inesperado na posição ${i}`)
  }
}

// As planilhas de um XLSX, lidas pelo mesmo ExcelJS do kit: { nome: { linhas, filtro, imagens } }. Data vira 'AAAA-MM-DD'.
export async function lerXLSX(bytes) {
  const modulo = { exports: {} }
  new Function('module', 'exports', 'require', readFileSync(join(WEB, 'src/admin-app/vendor/exceljs.min.js'), 'utf8'))(modulo, modulo.exports, createRequire(join(WEB, 'package.json')))
  const livro = new modulo.exports.Workbook()
  await livro.xlsx.load(bytes)
  const celula = (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : v ?? null)
  return Object.fromEntries(livro.worksheets.map((a) => [a.name, {
    linhas: Array.from({ length: a.rowCount }, (_, i) => Array.from({ length: a.columnCount }, (_, j) => celula(a.getRow(i + 1).getCell(j + 1).value))),
    filtro: a.autoFilter ?? null,
    imagens: a.getImages().length,
  }]))
}
// As linhas de dados de uma planilha de totais: as de dentro do filtro, sem o cabeçalho; o que vem depois são as notas.
export const dadosDe = ({ linhas, filtro }) => linhas.slice(1, Number(/\d+$/.exec(filtro)[0]))

// ===== a tela dos Relatórios =====
export const previaPronta = (page) => page.waitForFunction(() => /\d/.test(document.querySelector('#r-hits')?.textContent ?? '') && document.querySelector('#r-expand')?.disabled === false, null, { timeout: 30000 })
// Clica em Excel ou Baixar PDF e devolve o arquivo entregue ao navegador.
export async function baixarRelatorio(page, formato) {
  const chegada = page.waitForEvent('download', { timeout: 60000 })
  await page.locator(`#make-${formato}`).click()
  const d = await chegada
  await page.waitForFunction(() => document.querySelector('.report-editor').inert === false)
  return { nome: d.suggestedFilename(), bytes: readFileSync(await d.path()), aviso: await page.locator('#toast').textContent() }
}

// A última exportação registrada: {operacao, fases, atores, linhas, contexto da solicitação}.
export const ultimaExportacao = () => JSON.parse(sqlDescartavel(`select json_build_object('operacao', a.operacao_id,
    'fases', json_agg(a.fase order by a.id), 'atores', json_agg(distinct a.ator_nome),
    'linhas', max((a.contexto->>'linhas')::int), 'area', min(a.area), 'tipo', min(a.contexto->>'tipo'),
    'formato', min(a.contexto->>'formato'), 'filtros', json_agg(distinct a.contexto->'filtros'))
  from app.admin_auditoria a
 where a.operacao_id = (select operacao_id from app.admin_auditoria where acao = 'exportacao' order by id desc limit 1)
 group by a.operacao_id`) || 'null')

// Contador de conferências, com as falhas ditas na hora.
export function criarConferencia() {
  const falhas = []
  const porParte = {}
  let total = 0
  let parte = ''
  const conferir = (nome, ok, detalhe = '') => {
    total++
    porParte[parte] = (porParte[parte] ?? 0) + 1
    if (ok) return
    const f = `${parte}: ${nome}${detalhe ? ' — ' + detalhe : ''}`
    falhas.push(f)
    console.log(`FALHA ${f}`)
  }
  const igual = (nome, veio, esperado) => conferir(nome, JSON.stringify(veio) === JSON.stringify(esperado), `veio ${JSON.stringify(veio)?.slice(0, 400)}, esperado ${JSON.stringify(esperado)?.slice(0, 400)}`)
  return { conferir, igual, falhas, porParte, em(p) { parte = p }, get parte() { return parte }, get total() { return total } }
}

// ===== o que as provas das fichas (E4) e dos estados (E8) dividem =====
export const linhas = (sql) => sqlDescartavel(sql).split(/\r?\n/).filter(Boolean)
export const contarNo = (sql) => Number(sqlDescartavel(sql))
export const numeroDe = (t) => Number(String(t).replaceAll('.', ''))

// As capturas trocam a equipe pela do kit, e uma prova morta no meio pode deixar uma letra a menos: as contas são refeitas.
export async function contasDeTeste() {
  if (!contasCertas()) await criarContas()
  return lerContas()
}
const membroDe = (conta) => `(select id from app.admin_equipe where email = ${lit(conta + '@teste.local')})`
export const nomeDoMembro = (conta) => sqlDescartavel(`select nome from app.admin_equipe where email = ${lit(conta + '@teste.local')}`)
export const idDoMembro = (conta) => sqlDescartavel(`select ${membroDe(conta)}`)
// O ator gravado na auditoria é o membro ou a conta dele.
export const eDe = (conta) => `ator in (select unnest(array[id, usuario_id]) from app.admin_equipe where email = ${lit(conta + '@teste.local')})`

// O recorte das provas, fixo e dentro da semente. A situação sai das colunas, sem app.situacao_painel.
export const DE = '2026-09-24'
export const ATE = '2026-12-20'
export const noPeriodo = `p.criado_em >= '${DE} 00:00-03' and p.criado_em < (date '${ATE}' + 1)::timestamp at time zone 'America/Sao_Paulo'`
export const SITUACAO = `case when p.status = 'aberto' then 'aberto' when p.status = 'resolvido' then 'resolvido'
  when p.analise_recusada_em is not null or (p.status = 'expirado' and p.publicado_em is not null) then 'recusado'
  when p.status = 'pendente' then 'validacao' else 'expirado' end`
export const hashDaLista = (f = {}) => `lista?${new URLSearchParams({ de: DE, ate: ATE, ...f })}`

// ===== a ficha na tela =====
export const linhaDe = (page, jo) => page.locator(`tr[data-record="${jo}"] .opencase`)
// Espera a ficha deste protocolo, com o lugar já respondido.
export async function esperarFicha(page, jo) {
  await page.waitForFunction((t) => document.querySelector('#sheet .protocol')?.textContent === t
    && !document.querySelector('#sheet .casebody').hasAttribute('aria-busy') && document.querySelector('#sheet .lugar span').textContent !== '…', jo)
}
// Na Moderação, já aberta: acha o item da fila ('problema:…', 'relato:…', 'fraude:…', 'conta:…') pela busca (protocolo ou
// apelido), abre a ficha pelo botão da linha e espera o bloco da revisão.
export async function abrirDaFila(page, item, busca) {
  await page.locator('#qfind').fill(String(busca))
  const linha = page.locator(`.qtable tr[data-review="${item}"]`)
  await linha.locator(`[data-foco="acao-${item}"]`).click()
  await page.locator('#sheet .casebody:not([aria-busy]) #review-box .signal').first().waitFor()
}
// Os botões de uma conta na ficha: numa fraude há um bloco por conta, e os sinais de uma citam as outras.
export const blocoDaConta = (page, conta) => page.locator(`#review-box > .signal:has(> b .account-link:text("#${conta.slice(0, 8)}"))`).first()
  .locator('xpath=following-sibling::div[contains(@class,"decide")][1]')
// O botão de enviar da decisão, da sanção ou da reversão, já fora da espera entre as etapas.
export const enviarDe = (page, rotulo, form = '#decision') => page.locator(`${form} [type=submit]:not([aria-disabled]):enabled`, { hasText: rotulo })
export const lugarNaFicha = (page) => page.locator('#sheet .lugar span').textContent()
export async function abrirDaLista(page, jo) {
  await linhaDe(page, jo).click()
  await esperarFicha(page, jo)
}
export async function fecharFicha(page) {
  await page.locator('#dismiss').click()
  await page.locator('#sheet').waitFor({ state: 'detached' })
}
export const abaDaFicha = (page, nome) => page.locator(`#sheet [data-pane="${nome}"]`).click()
// Tab até o foco chegar ao elemento (o `qual`-ésimo que casa com o seletor).
export async function ateOFoco(page, seletor, qual = 0) {
  for (let i = 0; i < 80; i++) {
    if (await page.locator(seletor).evaluateAll((l, n) => l[n] !== undefined && l[n] === document.activeElement, qual)) return
    await page.keyboard.press('Tab')
  }
  throw new ErroCurto(`o teclado não chegou a ${seletor}: parou em ${await focoAtual(page)}`)
}
export const focoAtual = (page) => page.evaluate(() => document.activeElement?.dataset.foco ?? document.activeElement?.className ?? '')
// A lista deste endereço, com os dados na tela.
export async function abrirLista(page, base, f) {
  await abrir(page, base, hashDaLista(f))
  return totalDaTela(page, 'lista')
}
// Digita na busca e espera a resposta dela.
export async function buscarNaLista(page, texto) {
  const resposta = page.waitForResponse((r) => r.url().endsWith('/rpc/admin_ocorrencias_listar') && r.request().postDataJSON().p_filtros.busca === (texto || null))
  await page.fill('#findcase', texto)
  await resposta
  await totalDaTela(page, 'lista')
}
// Outra conta entra nesta mesma página (o supabase-js dela avisa o painel, como num login).
export async function trocarConta(page, sessao, { esperar = true } = {}) {
  const entrou = page.evaluate(({ access_token, refresh_token }) => window.__clienteDaPagina.auth.setSession({ access_token, refresh_token }).then(() => {}), sessao)
  if (esperar) await entrou
  return entrou
}

// Onde cada segredo aparece: a página (textos, atributos, campos e fotos), o endereço, history.state, os dois
// armazenamentos e o console. {segredo: [lugares]}, só com os achados.
export async function procurar(page, segredos, falado) {
  const lugares = await page.evaluate(() => ({
    pagina: [document.documentElement.outerHTML, ...[...document.querySelectorAll('input, textarea, select')].map((e) => e.value), ...[...document.images].map((i) => i.currentSrc + ' ' + i.src)].join('\n'),
    endereco: decodeURIComponent(location.href),
    estado: JSON.stringify(history.state) ?? '',
    sessionStorage: JSON.stringify({ ...sessionStorage }),
    localStorage: JSON.stringify({ ...localStorage }),
  }))
  lugares.console = falado.join('\n')
  return Object.fromEntries(Object.entries(segredos).map(([nome, s]) => [nome, Object.keys(lugares).filter((l) => lugares[l].includes(s))]).filter(([, l]) => l.length))
}

// Espera com limite: o que nunca chega vira falha, e não uma prova parada.
export function comPrazo(promessa, ms, oque) {
  let relogio
  const limite = new Promise((_, falhar) => { relogio = setTimeout(() => falhar(new ErroCurto(`${oque}: nada em ${ms / 1000} s`)), ms) })
  return Promise.race([promessa, limite]).finally(() => clearTimeout(relogio))
}

// Prévia, navegador e contextos das contas; fecha tudo no fim. aoAbrir(navegador): quem trata o Ctrl+C é rodarPartes.
async function comPainel(contador, contas, fazer, aoAbrir) {
  const previa = await subirPrevia()
  const problemas = []
  let navegador
  await comLimpeza(async () => {
    navegador = await abrirNavegador('chrome', [], { handleSIGINT: false })
    aoAbrir(navegador)
    const contexto = async (conta, { sessao } = {}) => {
      const ctx = await navegador.newContext({
        locale: 'pt-BR', timezoneId: 'America/Sao_Paulo', viewport: { width: 1440, height: 1000 }, serviceWorkers: 'block',
        storageState: armazenamentoCom(previa.base, sessao ?? await entrar(contas[conta])),
      })
      const falado = []
      const nova = async () => {
        const page = await ctx.newPage()
        page.setDefaultTimeout(20000)
        page.on('pageerror', (e) => { falado.push(e.message); problemas.push(`${contador.parte}: ${e.message}`) })
        page.on('console', (m) => { falado.push(m.text()); if (/Content Security Policy/i.test(m.text())) problemas.push(`${contador.parte}: CSP`) })
        return page
      }
      return { ctx, page: await nova(), nova, falado }
    }
    await fazer({ base: previa.base, contas, contexto })
    contador.em('página')
    contador.igual('sem erro de página nem violação de CSP', problemas, [])
  }, () => navegador?.close(), () => previa.parar())
}

// O que toda prova que muda o banco usa: devolve o banco como estava, também com erro ou Ctrl+C.
// A ordem importa: primeiro volta o que uma execução interrompida deixou; depois as contas, que as capturas apagam e
// aqui são refeitas; então se guarda o original, e só depois o cenário é tirado e posto, para um dano do próprio
// `apagar` aparecer na conferência do fim.
// cenario: { criar, apagar } (casos-moderacao.mjs). fazer({ contas, guarda, aoAbrir }): aoAbrir(navegador), para o Ctrl+C fechá-lo.
// refazerContas: para quem troca a equipe de teste de propósito (as capturas), as contas voltam antes da conferência.
const PRAZO_DO_FIM = 15000
// O que uma execução interrompida deixou, nesta ordem: o que impediria de apagar; o banco; o relógio que a prova da limpeza fixou.
export async function recuperar() {
  recuperarFalhas()
  voltarConfig()
  await recuperarFichas(async (antes) => {
    await CENARIO.apagar()
    await porRelogio(antes.relogio)
    // Morta com um membro desativado ou sem uma letra: a equipe volta à fixture antes de se comparar.
    await contasDeTeste()
  })
  await recuperarRelogio()
}
export const comBancoDeVolta = (...a) => comTrava(() => devolvendo(...a))
// As provas partem da hora real. O relógio que alguém fixou de propósito sai antes e volta no fim. Com o cenário ligado à mão,
// nenhuma roda: umas o apagariam, e nas outras o cron, na hora real, encerraria as suspensões dele.
async function devolvendo(contador, cenario, fazer, { refazerContas = false } = {}) {
  await recuperar()
  if (cenarioLigado()) throw new ErroCurto('O cenário da Moderação está ligado: rode admin-v1:casos-moderacao -- apagar antes.')
  const contas = await contasDeTeste()
  const hora = relogioFixado()
  const guarda = guardarFichas()
  let navegador
  let interrompida = false
  let falta
  let erroAoDesfazer
  // Cada passo roda mesmo se o anterior falhar. Uma vez só: depois de um Ctrl+C, a parte e o prazo pedem a mesma volta.
  let volta
  const desfazer = () => volta ??= comLimpeza(() => cenario?.apagar(), () => refazerContas && criarContas(), () => porRelogio(hora), async () => { falta = await guarda.desfazer() }).catch((e) => { erroAoDesfazer = e; throw e })
  // Numa interrupção o processo sai com 130 e ninguém mais diria o que falhou.
  const dizerOFim = () => {
    if (interrompida && erroAoDesfazer) console.error(`A limpeza falhou: ${erroAoDesfazer.message}. A próxima execução tenta de novo.`)
    if (falta?.length) console.log(`Não voltou: ${falta.join(', ')}. A próxima execução tenta de novo.`)
    const certas = contasCertas()
    if (!certas) console.log('A equipe de teste ficou diferente da fixture: a próxima execução refaz as contas.')
    if (interrompida && certas && !erroAoDesfazer && falta && !falta.length) console.log('Banco de volta ao original.')
  }
  // Ctrl+C: sem navegador, a parte em curso falha e passa pela limpeza, que desfaz. Se ela não cair, desfaz daqui.
  const aoInterromper = () => {
    interrompida = true
    console.log('Interrompida: desfazendo o que a prova mudou…')
    navegador?.close().catch(() => {})
    setTimeout(() => desfazer().catch(() => {}).then(dizerOFim).catch((e) => console.error(`A conferência do fim falhou: ${e.message}`)).finally(() => process.exit(130)), PRAZO_DO_FIM)
  }
  process.once('SIGINT', aoInterromper)
  // Uma espera que ninguém mais aguarda (a página fechou no meio) derrubaria o processo antes da limpeza. Ela reprova a
  // prova depois de limpar; numa interrupção, é só efeito dela.
  const soltas = []
  const aoSoltar = (e) => soltas.push(e instanceof Error ? e : new ErroCurto(String(e)))
  process.on('unhandledRejection', aoSoltar)
  await comLimpeza(async () => {
    if (hora !== 'solto') console.log(`O relógio estava fixado em ${hora}: fica solto durante a prova, e volta no fim.`)
    await porRelogio()
    await cenario?.apagar()
    await cenario?.criar()
    if (interrompida) throw new ErroCurto('Interrompida.')
    await fazer({ contas, guarda, aoAbrir: (n) => { navegador = n; if (interrompida) throw new ErroCurto('Interrompida.') } })
  }, desfazer, () => {
    process.off('SIGINT', aoInterromper)
    process.off('unhandledRejection', aoSoltar)
    dizerOFim()
    if (interrompida) process.exit(130)
    if (soltas.length) throw soltas[0]
  })
  contador.em('banco')
  contador.igual('ocorrências, relatos, contas, pontos, sinais, penalidades, configuração, auditoria, protocolo, notas, acompanhamentos, fotos e relógio estão como antes', falta, [])
  contador.conferir('as contas de teste têm as permissões da fixture', contasCertas())
}

// Roda as partes de uma prova ({nome: função}; so: nomes, para rodar só alguns).
export async function rodarPartes(contador, partes, so = Object.keys(partes), cenario = null) {
  await comBancoDeVolta(contador, cenario, ({ contas, guarda, aoAbrir }) => comPainel(contador, contas, async (o) => {
    for (const p of so) {
      contador.em(p)
      await partes[p]({ ...o, guarda })
      console.log(`${p}: ${contador.porParte[p] ?? 0} conferências`)
    }
  }, aoAbrir))
  return { total: contador.total, falhas: contador.falhas, porParte: contador.porParte }
}
