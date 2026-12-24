// admin-v1:e7 — E7 (partes Visão geral e Mapa): o arquivo que o navegador entrega, contra a pilha descartável.
// 1. CSV e JSON de cada tipo, nas duas áreas, com todas as páginas (mais de mil ocorrências).
// 2. Os mesmos filtros dão o mesmo total no indicador, no mapa, na matriz e nos arquivos. O total esperado é
//    contado direto em public.problemas, sem passar pelas funções do painel.
// 3. Fórmula e aspas em célula de texto; coordenada negativa continua número.
// 4. Consulta não exporta: nem na tela, nem no serviço, e a negativa não deixa rastro.
// 5. As fases da auditoria sob uma operação só, também quando a leitura falha no meio.
// 6. A lista muda entre duas páginas, com o mesmo total: a leitura recomeça e nenhuma linha falta ou se repete.
// As datas são fixas, dentro da semente (o relógio não precisa ser fixado). O que a prova muda no banco volta.
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { ARQUIVO_CONTAS, ehPrincipal, ErroCurto, lit, rodar, sqlDescartavel } from '../comum.mjs'
import { CONTAS, criarContas } from '../contas.mjs'
import { abrirNavegador, armazenamentoCom, entrar, lerContas, subirPrevia } from '../previa.mjs'
import { abrir, baixarPelaTela, criarConferencia, lerCSV, rpc, totalDaTela, ultimaExportacao } from './apoio.mjs'

const DE = '2026-09-24'
const ATE = '2026-12-20' // dois dias antes do fim da semente: sobra quem entre no recorte com protocolo maior
const TIPOS = ['all', 'matrix', 'd', 'c', 'b']
const AREAS = ['geral', 'mapa']
const PAGINA = 1000
const COLUNAS = {
  all: ['Protocolo', 'Registro', 'Categoria', 'Bairro', 'Situação', 'Data de resolução', 'Dias até a resolução', 'Em análise', 'Latitude', 'Longitude'],
  d: ['Data', 'Recebidos', 'Em aberto', 'Em validação', 'Resolvidos', 'Expirados', 'Consertos concluídos no período'],
  c: ['Categoria', 'Recebidos', 'Em aberto', 'Em validação', 'Resolvidos', 'Expirados', 'Taxa de resolução (%)', 'Tempo médio (dias)', 'Tempo mediano (dias)', 'Consertos concluídos no período'],
}
COLUNAS.b = ['Bairro', ...COLUNAS.c.slice(1)]

const contador = criarConferencia()
const { conferir, igual, falhas, porParte, em } = contador

// ===== o esperado, contado direto na tabela (a semente não tem recusadas) =====
const SITUACAO = { aberto: 'aberto', validacao: 'pendente', resolvido: 'resolvido' }
const onde = (f = {}) => [
  `p.criado_em >= '${DE} 00:00-03' and p.criado_em < (date '${ATE}' + 1)::timestamp at time zone 'America/Sao_Paulo'`,
  f.categoria && `p.categoria = ${lit(f.categoria)}`,
  f.bairro && `p.bairro_id = ${Number(f.bairro)}`,
  f.situacao && `p.status = ${lit(SITUACAO[f.situacao])}`,
].filter(Boolean).join(' and ')
const contar = (f) => Number(sqlDescartavel(`select count(*) from public.problemas p where ${onde(f)}`))
const protocolos = (f) => sqlDescartavel(`select app.protocolo_texto(p.protocolo) from public.problemas p where ${onde(f)} order by p.protocolo`).split(/\r?\n/)
const digital = () => sqlDescartavel(`select md5((select string_agg(p::text, ',' order by p.id) from public.problemas p) || (select string_agg(b.id || b.nome, ',' order by b.id) from public.bairros b))`)
const rastro = () => sqlDescartavel("select (select count(*) from app.admin_operacoes) || '/' || (select count(*) from app.admin_auditoria where acao = 'exportacao')")

const hashDe = (area, f = {}) => `${area}?${new URLSearchParams({ de: DE, ate: ATE, ...Object.fromEntries(Object.entries(f).map(([k, v]) => [k, String(v)])) })}`
const inteiro = (t) => Number(t)
const soma = (linhas, i) => linhas.reduce((n, l) => n + inteiro(l[i]), 0)
// O valor do JSON como o CSV o escreve.
const comoCelula = (v) => (typeof v === 'number' ? String(v).replace('.', ',') : v ?? '')

// O total que um arquivo soma, por tipo (dados sem o cabeçalho).
function totalDoArquivo(tipo, dados) {
  if (tipo === 'all') return dados.length
  if (tipo === 'matrix') return inteiro(dados.at(-1).at(-1))
  return soma(dados, 1)
}

async function exportarEConferir(page, { area, tipo, formato, total, quem, f = {}, botao }) {
  const a = await baixarPelaTela(page, { tipo: botao ? null : tipo, formato, botao })
  const nome = `${area}/${tipo}/${formato}`
  igual(`${nome}: nome do arquivo`, a.nome, `juntos-${area}-${tipo}-${DE}_${ATE}.${formato}`)
  let linhas
  if (formato === 'csv') linhas = lerCSV(a.bytes)
  else {
    const j = JSON.parse(a.bytes.toString('utf8'))
    igual(`${nome}: período e tela`, [j.de, j.ate, j.tela], [DE, ATE, area])
    igual(`${nome}: chaves`, Object.keys(j), ['de', 'ate', 'bairro', 'categoria', 'situacao', 'tela', 'dados'])
    linhas = [Object.keys(j.dados[0]), ...j.dados.map((l) => Object.values(l).map(comoCelula))]
  }
  const [cabecalho, ...dados] = linhas
  if (COLUNAS[tipo]) igual(`${nome}: colunas`, cabecalho, COLUNAS[tipo])
  conferir(`${nome}: toda linha tem as colunas do cabeçalho`, dados.every((l) => l.length === cabecalho.length))
  igual(`${nome}: total`, totalDoArquivo(tipo, dados), total)
  if (tipo === 'matrix') {
    const corpo = dados.slice(0, -1)
    igual(`${nome}: linha de totais`, dados.at(-1), ['Total', ...cabecalho.slice(1).map((_, i) => String(soma(corpo, i + 1)))])
    conferir(`${nome}: cada bairro soma as categorias dele`, corpo.every((l) => l.slice(1, -1).reduce((n, v) => n + inteiro(v), 0) === inteiro(l.at(-1))))
  }
  // Uma operação, as duas fases, quem pediu e o número de linhas do servidor.
  const o = ultimaExportacao()
  const doServidor = tipo === 'matrix' ? dados.length - 1 : dados.length
  igual(`${nome}: auditoria`, [o.fases, o.atores, o.linhas, o.area, o.tipo, o.formato], [['solicitada', 'concluida'], [quem], doServidor, area, tipo, formato])
  igual(`${nome}: filtros na auditoria`, o.filtros.map((x) => [x.de, x.ate, x.bairro ?? null, x.categoria ?? null, x.situacao ?? null]), [[DE, ATE, f.bairro ?? null, f.categoria ?? null, f.situacao ?? null]])
  igual(`${nome}: aviso`, a.aviso, `Exportação preparada · ${doServidor.toLocaleString('pt-BR')} ${doServidor === 1 ? 'linha' : 'linhas'}`)
  return { cabecalho, dados, operacao: o.operacao, bytes: a.bytes }
}

export async function e7() {
  const membros = Number(sqlDescartavel(`select count(*) from app.admin_equipe where email::text in (${CONTAS.map((n) => lit(n + '@teste.local')).join(', ')})`))
  if (!existsSync(ARQUIVO_CONTAS) || membros !== CONTAS.length - 1) await criarContas()
  const contas = lerContas()
  const nomeDe = (c) => sqlDescartavel(`select nome from app.admin_equipe where email = ${lit(c + '@teste.local')}`)
  const antes = digital()
  const total = contar()
  if (total <= 2 * PAGINA) throw new ErroCurto('Faltam ocorrências para mais de uma página: aplique a semente (admin-v1:semear -- --aplicar).')

  const previa = await subirPrevia()
  let navegador
  try {
    navegador = await abrirNavegador('chrome')
    const problemas = []
    const contexto = async (conta) => {
      const ctx = await navegador.newContext({
        locale: 'pt-BR', timezoneId: 'America/Sao_Paulo', viewport: { width: 1440, height: 1000 }, serviceWorkers: 'block', acceptDownloads: true,
        storageState: armazenamentoCom(previa.base, await entrar(contas[conta])),
      })
      const page = await ctx.newPage()
      page.setDefaultTimeout(20000)
      page.on('pageerror', (e) => problemas.push(`${contador.parte}: ${e.message}`))
      page.on('console', (m) => { if (/Content Security Policy/i.test(m.text())) problemas.push(`${contador.parte}: CSP`) })
      return { ctx, page }
    }
    const analise = await contexto('analise_teste')
    const o = { page: analise.page, base: previa.base, total, quem: nomeDe('analise_teste') }
    await todosOsTipos(o)
    await mesmosTotais(o)
    await formulas(o)
    await falhaNoMeio(o)
    await listaMuda(o)
    await analise.ctx.close()
    await negada(await contexto('consulta_teste'), previa.base)
    em('página')
    igual('sem erro de página nem violação de CSP', problemas, [])
  } finally {
    await navegador?.close()
    previa.parar()
  }
  em('banco')
  igual('ocorrências e bairros voltaram ao que eram', digital(), antes)
  return { total: contador.total, falhas, porParte }
}

async function todosOsTipos({ page, base, total, quem }) {
  em('tipos e páginas')
  const esperados = protocolos()
  const operacoes = new Set()
  let feitas = 0
  for (const area of AREAS) {
    await abrir(page, base, hashDe(area))
    igual(`${area}: total na tela`, await totalDaTela(page, area), total)
    for (const tipo of TIPOS) {
      const paginas = []
      const ouvir = (r) => { if (r.url().endsWith('/rpc/admin_exportar')) paginas.push(r.postDataJSON().p_pagina) }
      page.on('request', ouvir)
      const csv = await exportarEConferir(page, { area, tipo, formato: 'csv', total, quem })
      page.off('request', ouvir)
      igual(`${area}/${tipo}: páginas pedidas`, paginas, tipo === 'all' ? Array.from({ length: Math.ceil(total / PAGINA) }, (_, i) => i + 1) : [1])
      const json = await exportarEConferir(page, { area, tipo, formato: 'json', total, quem })
      igual(`${area}/${tipo}: CSV e JSON com as mesmas colunas`, csv.cabecalho, json.cabecalho)
      igual(`${area}/${tipo}: CSV e JSON com as mesmas linhas`, csv.dados, json.dados)
      operacoes.add(csv.operacao).add(json.operacao)
      feitas += 2
      if (tipo === 'all') {
        conferir(`${area}/all: cada ocorrência uma vez, na ordem`, JSON.stringify(csv.dados.map((l) => l[0])) === JSON.stringify(esperados))
        conferir(`${area}/all: coordenada é número com vírgula, sem apóstrofo`, csv.dados.every((l) => /^-23,\d+$/.test(l[8]) && /^-4[67],\d+$/.test(l[9])))
      }
    }
  }
  igual('cada arquivo tem a operação dele', operacoes.size, feitas)
  // O botão da matriz já vem com o conteúdo escolhido.
  await exportarEConferir(page, { area: 'mapa', tipo: 'matrix', formato: 'csv', total, quem, botao: '#export-matrix' })
  console.log(`${contador.parte}: ${porParte[contador.parte]} conferências`)
}

async function mesmosTotais({ page, base, quem }) {
  em('mesmos filtros')
  const bairro = Number(sqlDescartavel(`select p.bairro_id from public.problemas p where ${onde()} and p.bairro_id is not null group by 1 order by count(*) desc, 1 limit 1`))
  const casos = [{ categoria: 'buraco' }, { bairro }, { situacao: 'resolvido' }, { bairro, categoria: 'iluminacao' }, { bairro, categoria: 'buraco', situacao: 'aberto' }]
  for (const f of casos) {
    const n = contar(f)
    const nome = JSON.stringify(f)
    conferir(`${nome}: o caso tem ocorrências`, n > 0)
    for (const area of AREAS) {
      await abrir(page, base, hashDe(area, f))
      igual(`${nome}: ${area === 'geral' ? 'indicador' : 'mapa'}`, await totalDaTela(page, area), n)
      if (area === 'mapa') {
        igual(`${nome}: matriz na tela`, Number((await page.locator('table.matrix tr').last().locator('th').last().textContent()).replaceAll('.', '')), n)
        const p = await rpc(page, 'admin_mapa_pontos', { p_filtros: { de: DE, ate: ATE, ...f } })
        igual(`${nome}: pontos do mapa`, [p.data?.pontos.length, p.data?.total], [n, n])
      }
      for (const tipo of TIPOS) await exportarEConferir(page, { area, tipo, formato: tipo === 'c' ? 'json' : 'csv', total: n, quem, f })
    }
  }
  console.log(`${contador.parte}: ${porParte[contador.parte]} conferências`)
}

async function formulas({ page, base, total, quem }) {
  em('fórmula')
  const nomes = ['=SOMA("A1";2)', '+55 11', '-2+3', '@cmd', '\t=1+1', '\r=1+1', 'Vila "Nova"; Leste\r\nSul']
  const ids = sqlDescartavel(`select p.bairro_id from public.problemas p where ${onde()} and p.bairro_id is not null group by 1 order by count(*) desc, 1 limit ${nomes.length}`).split(/\r?\n/).map(Number)
  const originais = JSON.parse(sqlDescartavel(`select json_agg(json_build_object('id', id, 'nome', nome)) from public.bairros where id in (${ids.join(',')})`))
  const trocar = (pares) => sqlDescartavel(`update public.bairros b set nome = v.nome from json_to_recordset(${lit(JSON.stringify(pares))}) v(id int, nome text) where b.id = v.id`)
  igual('há bairros para todos os casos', ids.length, nomes.length)
  try {
    trocar(ids.map((id, i) => ({ id, nome: nomes[i] })))
    await abrir(page, base, hashDe('geral'))
    await totalDaTela(page, 'geral')
    const seguros = nomes.map((n) => (/^[=+\-@\t\r]/.test(n) ? "'" + n : n))
    for (const tipo of ['b', 'matrix', 'all']) {
      const { dados, cabecalho } = await exportarEConferir(page, { area: 'geral', tipo, formato: 'csv', total, quem })
      const textos = new Set(dados.map((l) => l[cabecalho.indexOf('Bairro')]))
      igual(`${tipo}: o texto perigoso sai com apóstrofo e o resto igual`, seguros.filter((s) => !textos.has(s)), [])
      // Fora número (as coordenadas), nenhuma célula do arquivo começa com um caractere de fórmula.
      igual(`${tipo}: nenhuma célula de fórmula`, dados.flat().filter((v) => /^[=+\-@\t\r]/.test(v) && !/^-\d+(,\d+)?$/.test(v)).slice(0, 3), [])
    }
    const { dados } = await exportarEConferir(page, { area: 'geral', tipo: 'b', formato: 'json', total, quem })
    igual('no JSON, o nome como está no cadastro', nomes.filter((n) => !dados.some((l) => l[0] === n)), [])
  } finally {
    trocar(originais)
  }
  console.log(`${contador.parte}: ${porParte[contador.parte]} conferências`)
}

async function falhaNoMeio({ page, base }) {
  em('falha no meio')
  await abrir(page, base, hashDe('geral'))
  await totalDaTela(page, 'geral')
  let arquivos = 0
  const contarArquivos = () => { arquivos++ }
  page.on('download', contarArquivos)
  await page.route('**/rpc/admin_exportar', (rota) => (rota.request().postDataJSON().p_pagina === 2 ? rota.abort() : rota.continue()))
  await page.locator('#export').click()
  await page.locator('dialog[open] #save').click()
  await page.waitForFunction(() => document.querySelector('.exp-erro')?.textContent)
  await page.unroute('**/rpc/admin_exportar')
  await page.locator('dialog[open] .close').click()
  page.off('download', contarArquivos)
  igual('nenhum arquivo', arquivos, 0)
  igual('auditoria: solicitada e falhou, na mesma operação', ultimaExportacao().fases, ['solicitada', 'falhou'])
  console.log(`${contador.parte}: ${porParte[contador.parte]} conferências`)
}

async function listaMuda({ page, base, total, quem }) {
  em('lista muda')
  // Sai a 10ª da lista (primeira página) e entra uma de protocolo maior, no fim: o total não muda, mas todas
  // sobem uma posição, e a que estava em 1001º passa para a primeira página, que já foi lida.
  const sai = sqlDescartavel(`select p.id from public.problemas p where ${onde()} order by p.protocolo offset 9 limit 1`)
  const entra = sqlDescartavel(`select p.id from public.problemas p where p.criado_em >= (date '${ATE}' + 1)::timestamp at time zone 'America/Sao_Paulo' order by p.protocolo desc limit 1`)
  const guardados = JSON.parse(sqlDescartavel(`select json_object_agg(id, criado_em) from public.problemas where id in ('${sai}', '${entra}')`))
  const daData = (id, quando) => `update public.problemas set criado_em = ${lit(quando)} where id = '${id}';`
  const velha = protocolos()
  const respostas = []
  const ouvir = async (r) => { if (r.url().endsWith('/rpc/admin_exportar')) respostas.push({ pagina: r.request().postDataJSON().p_pagina, corpo: r.json() }) }
  let mudou = false
  try {
    await abrir(page, base, hashDe('mapa'))
    await totalDaTela(page, 'mapa')
    page.on('response', ouvir)
    await page.route('**/rpc/admin_exportar', (rota) => {
      if (rota.request().postDataJSON().p_pagina === 2 && !mudou) {
        mudou = true
        sqlDescartavel(daData(sai, '2026-01-10 12:00-03') + daData(entra, `${ATE} 12:00-03`))
      }
      return rota.continue()
    })
    const { dados } = await exportarEConferir(page, { area: 'mapa', tipo: 'all', formato: 'csv', total, quem })
    page.off('response', ouvir)
    await page.unroute('**/rpc/admin_exportar')
    const nova = protocolos()
    const paginas = Math.ceil(total / PAGINA)
    igual('a mudança mantém o total', [nova.length, contar()], [velha.length, total])
    igual('a leitura recomeça da primeira página', respostas.map((r) => r.pagina), [1, 2, ...Array.from({ length: paginas }, (_, i) => i + 1)])
    // Sem recomeçar, faltaria uma linha: a página 1 velha com a página 2 nova pula a que mudou de lugar.
    const [p1, p2] = await Promise.all(respostas.slice(0, 2).map(async (r) => (await r.corpo).linhas.map((l) => l.protocolo)))
    const emendada = new Set([...p1, ...p2])
    igual('a emenda das páginas perderia uma linha', nova.slice(0, 2 * PAGINA).filter((x) => !emendada.has(x)), [velha[PAGINA]])
    const entregue = dados.map((l) => l[0])
    igual('nenhuma linha repetida', new Set(entregue).size, entregue.length)
    igual('nenhuma linha falta nem sobra', [nova.filter((x) => !entregue.includes(x)), entregue.filter((x) => !nova.includes(x))], [[], []])
    conferir('na ordem do protocolo', JSON.stringify(entregue) === JSON.stringify(nova))
  } finally {
    sqlDescartavel(Object.entries(guardados).map(([id, quando]) => daData(id, quando)).join(''))
  }
  console.log(`${contador.parte}: ${porParte[contador.parte]} conferências`)
}

async function negada({ ctx, page }, base) {
  em('Consulta')
  const antes = rastro()
  for (const area of AREAS) {
    await abrir(page, base, hashDe(area))
    conferir(`${area}: a tela abre com os números`, await totalDaTela(page, area) > 0)
    igual(`${area}: sem nenhum botão de exportar`, [await page.locator('#export').isVisible(), await page.locator('#export-matrix').count()], [false, 0])
    for (const tipo of TIPOS) {
      for (const p_fase of ['solicitada', 'concluida', 'falhou']) {
        const r = await rpc(page, 'admin_exportacao_registrar', { p_operacao: randomUUID(), p_area: area, p_tipo: tipo, p_formato: 'csv', p_filtros: { de: DE, ate: ATE }, p_fase, p_linhas: p_fase === 'concluida' ? 1 : null })
        igual(`${area}/${tipo}: registrar ${p_fase} negada`, r.erro ?? 'PASSOU', 'sem_permissao')
      }
      const r = await rpc(page, 'admin_exportar', { p_operacao: randomUUID(), p_area: area, p_tipo: tipo, p_pagina: 1, p_tamanho: PAGINA })
      igual(`${area}/${tipo}: ler negada`, r.erro ?? 'PASSOU', 'sem_permissao')
    }
  }
  igual('as negativas não deixaram operação nem auditoria', rastro(), antes)
  await ctx.close()
  console.log(`${contador.parte}: ${porParte[contador.parte]} conferências`)
}

if (ehPrincipal(import.meta.url)) {
  rodar(async () => {
    const r = await e7()
    console.log(`E7 (Visão geral e Mapa): ${r.total} conferências, ${r.falhas.length} falhas. ${JSON.stringify(r.porParte)}`)
    if (r.falhas.length) throw new ErroCurto('E7 reprovou.')
  })
}
