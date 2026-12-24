// O que as provas E2E do painel dividem: a chamada pelo supabase-js da própria página, a exportação pela tela
// com o arquivo de verdade, e a leitura estrita do CSV.
import { existsSync, readFileSync } from 'node:fs'
import { ARQUIVO_CONTAS, ErroCurto, lit, sqlDescartavel } from '../comum.mjs'
import { CONTAS, criarContas } from '../contas.mjs'
import { abrirNavegador, armazenamentoCom, entrar, lerContas, subirPrevia } from '../previa.mjs'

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

// As capturas trocam a equipe pela do kit: sem os 7 membros de teste, as contas são refeitas.
export async function contasDeTeste() {
  const membros = contarNo(`select count(*) from app.admin_equipe where email::text in (${CONTAS.map((n) => lit(n + '@teste.local')).join(', ')})`)
  if (!existsSync(ARQUIVO_CONTAS) || membros !== CONTAS.length - 1) await criarContas()
  return lerContas()
}
const membroDe = (conta) => `(select id from app.admin_equipe where email = ${lit(conta + '@teste.local')})`
export const nomeDoMembro = (conta) => sqlDescartavel(`select nome from app.admin_equipe where email = ${lit(conta + '@teste.local')}`)
export const idDoMembro = (conta) => sqlDescartavel(`select ${membroDe(conta)}`)
// O ator gravado na auditoria é o membro ou a conta dele.
export const eDe = (conta) => `ator in (select unnest(array[id, usuario_id]) from app.admin_equipe where email = ${lit(conta + '@teste.local')})`

// Guarda o que estas provas mudam e devolve como desfazer. Só na pilha descartável: a nota é imutável, e o gatilho
// dela sai e volta na mesma transação. A auditoria das ações fica, porque é só de acréscimo.
const TABELAS = { 'public.problemas': 'id', 'public.relatos': 'id', 'public.perfis': 'id', 'app.admin_notas': 'id', 'app.admin_acompanhamentos': 'membro_id, problema_id' }
export const digitalDasFichas = () => sqlDescartavel(`select ${Object.entries(TABELAS).map(([t, k]) => `(select md5(coalesce(string_agg(x::text, ',' order by ${k}), '')) from ${t} x)`).join(` || '/' || `)}
  || '/' || (select count(*) from storage.objects where bucket_id = 'fotos')`)
export function guardarFichas() {
  const nota = contarNo('select coalesce(max(id), 0) from app.admin_notas')
  const json = (sql) => sqlDescartavel(`select coalesce(json_agg(x), '[]') from (${sql}) x`)
  const seguindo = json('select * from app.admin_acompanhamentos')
  const antes = digitalDasFichas()
  const mudadas = new Map()
  return {
    antes,
    // Antes de mudar linhas de problemas, relatos ou perfis: as colunas que a prova vai trocar.
    lembrar(tabela, colunas, onde) {
      const chave = `${tabela}|${colunas}`
      mudadas.set(chave, [...(mudadas.get(chave) ?? []), json(`select id, ${colunas} from ${tabela} where ${onde}`)])
    },
    desfazer() {
      const voltas = [...mudadas].flatMap(([chave, guardadas]) => {
        const [tabela, colunas] = chave.split('|')
        const cs = colunas.split(', ')
        // Da mais nova para a mais velha: vale o que havia no começo.
        return [...guardadas].reverse().map((j) => `update ${tabela} t set ${cs.map((c) => `${c} = v.${c}`).join(', ')} from json_populate_recordset(null::${tabela}, ${lit(j)}::json) v where t.id = v.id;`)
      })
      sqlDescartavel(`begin;
alter table app.admin_notas disable trigger user;
delete from app.admin_notas where id > ${nota};
alter table app.admin_notas enable trigger user;
delete from app.admin_acompanhamentos;
insert into app.admin_acompanhamentos select * from json_populate_recordset(null::app.admin_acompanhamentos, ${lit(seguindo)}::json);
${voltas.join('\n')}
commit;`)
    },
  }
}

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

// Prévia, navegador e contextos das contas; fecha tudo no fim. partes: {nome: função}; so: nomes para rodar só alguns.
export async function comPainel(contador, fazer) {
  const contas = await contasDeTeste()
  const previa = await subirPrevia()
  const problemas = []
  let navegador
  try {
    navegador = await abrirNavegador('chrome')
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
  } finally {
    await navegador?.close()
    previa.parar()
  }
}
