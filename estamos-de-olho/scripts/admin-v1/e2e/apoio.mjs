// O que as provas E2E do painel dividem: a chamada pelo supabase-js da própria página, a exportação pela tela
// com o arquivo de verdade, e a leitura estrita do CSV.
import { readFileSync } from 'node:fs'
import { ErroCurto, sqlDescartavel } from '../comum.mjs'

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
