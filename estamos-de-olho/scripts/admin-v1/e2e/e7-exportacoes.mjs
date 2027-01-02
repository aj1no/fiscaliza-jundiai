// admin-v1:e7 — E7 (todas as áreas que exportam): o arquivo que o navegador entrega, contra a pilha descartável.
// 1. CSV e JSON de cada tipo, nas três áreas, com todas as páginas (mais de mil ocorrências).
// 2. Os mesmos filtros dão o mesmo total no indicador, no mapa, na matriz e nos arquivos. O total esperado é
//    contado direto em public.problemas, sem passar pelas funções do painel.
// 3. Fórmula e aspas em célula de texto; coordenada negativa continua número.
// 4. Consulta não exporta nada, e Análise não exporta Ocorrências: nem na tela, nem no serviço, e a negativa não deixa rastro.
// 5. As fases da auditoria sob uma operação só, também quando a leitura falha no meio.
// 6. A lista muda entre duas páginas, com o mesmo total: a leitura recomeça e nenhuma linha falta ou se repete.
// 7. Ocorrências: o arquivo leva a busca, a aba e as páginas que não estão na tela, e o protocolo de fora do período.
// 8. Comunidade: o diretório inteiro e o filtrado, sem e-mail nem bairro; quem não tem a letra não exporta.
// 9. Estatísticas: cada tipo contra o que o serviço responde à tela com os mesmos filtros e a mesma referência; quem só vê não exporta.
// 10. Relatórios: o PDF e o Excel contra as tabelas, as fases, a falha, o mapa que não vem, a troca de filtro no meio e dois cliques.
// 11. Moderação e Penalidades, com o cenário da Moderação: o arquivo tem as linhas que a tela mostra em todas as páginas, na ordem dela; o
//     texto que parece fórmula é neutralizado; as três fases, a falha no meio, dois cliques, quem não tem a letra, e a letra retirada com o
//     diálogo aberto ou no meio da leitura.
// 12. O mapa que não veio volta na abertura seguinte, sem recarregar a página, também quando se sai no meio da carga. No painel e no app
//     dos moradores (o Mapa e o de relatar), onde o mapa que já veio não é lido de novo.
// As datas são fixas, dentro da semente. O relógio só é fixado entre o CSV e o JSON de "Ocorrências detalhadas" da lista: a
// "Duração em dias" das que estão em aberto corre até agora. O que a prova muda no banco volta.
import { randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { CENARIO } from '../casos-moderacao.mjs'
import { ehPrincipal, ErroCurto, lit, rodar, sqlDescartavel, WEB } from '../comum.mjs'
import { abrirNavegador, armazenamentoCom, entrar, subirPrevia } from '../previa.mjs'
import { AGORA_FIXA, porRelogio, relogioFixado } from '../relogio.mjs'
import { abrir, baixarPelaTela, baixarRelatorio, contasDeTeste, criarConferencia, dadosDe, lerCSV, lerXLSX, nomeDoMembro, previaPronta, rodarPartes, rpc, totalDaTela, ultimaExportacao } from './apoio.mjs'
import { comTrava } from './falhas.mjs'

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
// A lista tem as recusadas e o que a tela mostra de cada linha; não tem os consertos do período.
const daLista = (c) => [...c.slice(0, 5), 'Recusados', ...c.slice(5, -1)]
const COLUNAS_DA_LISTA = {
  all: [...COLUNAS.all.slice(0, 8), 'Duração em dias', 'Apoios', 'Foto', 'Acompanhando', 'Latitude', 'Longitude'],
  d: daLista(COLUNAS.d), c: daLista(COLUNAS.c), b: daLista(COLUNAS.b),
}
const colunasDe = (area, tipo) => (area === 'lista' ? COLUNAS_DA_LISTA : COLUNAS)[tipo]

const contador = criarConferencia()
const { conferir, igual, falhas, porParte, em } = contador

// ===== o esperado, contado direto na tabela (a semente não tem recusadas) =====
const SITUACAO = { aberto: 'aberto', validacao: 'pendente', resolvido: 'resolvido' }
const onde = (f = {}) => [
  `p.criado_em >= '${DE} 00:00-03' and p.criado_em < (date '${ATE}' + 1)::timestamp at time zone 'America/Sao_Paulo'`,
  f.categoria && `p.categoria = ${lit(f.categoria)}`,
  f.bairro && `p.bairro_id = ${Number(f.bairro)}`,
  f.situacao && `p.status = ${lit(SITUACAO[f.situacao])}`,
  f.termo && `exists (select 1 from public.relatos r where r.problema_id = p.id and r.descricao ilike ${lit(`%${f.termo}%`)})`,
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
    igual(`${nome}: chaves`, Object.keys(j), ['de', 'ate', 'bairro', 'categoria', 'situacao', ...(area === 'lista' ? ['busca', 'dias_sem_resolucao', 'exibir'] : []), 'tela', 'dados'])
    linhas = [Object.keys(j.dados[0]), ...j.dados.map((l) => Object.values(l).map(comoCelula))]
  }
  const [cabecalho, ...dados] = linhas
  if (colunasDe(area, tipo)) igual(`${nome}: colunas`, cabecalho, colunasDe(area, tipo))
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
  // Na lista, a situação é a aba.
  const doPedido = (x) => [x.de, x.ate, x.bairro ?? null, x.categoria ?? null, x.situacao ?? null, x.aba ?? null, x.busca ?? null]
  const esperados = { de: DE, ate: ATE, ...f, ...(area === 'lista' ? { situacao: null, aba: f.situacao ?? 'todas', busca: f.termo } : {}) }
  igual(`${nome}: filtros na auditoria`, o.filtros.map(doPedido), [doPedido(esperados)])
  igual(`${nome}: aviso`, a.aviso, `Exportação preparada · ${doServidor.toLocaleString('pt-BR')} ${doServidor === 1 ? 'linha' : 'linhas'}`)
  return { cabecalho, dados, operacao: o.operacao, bytes: a.bytes }
}

// so: nomes das partes, para rodar só algumas; sem nada, todas.
export async function e7(so = []) {
  const comCenario = Object.keys(COM_CENARIO).filter((p) => !so.length || so.includes(p))
  if (!so.length || so.some((p) => !COM_CENARIO[p])) await comTrava(() => exportacoes(so))
  if (comCenario.length) await rodarPartes(contador, COM_CENARIO, comCenario, CENARIO)
  return { total: contador.total, falhas, porParte }
}
const COM_CENARIO = { moderacao, penalidades, moderacaoNegada, exportarRetirado }
const PARTES = [...Object.keys(COM_CENARIO), 'mapaVolta', 'mapaDoApp', 'tipos', 'totais', 'formulas', 'falha', 'muda', 'estatisticas', 'relatorios', 'filtrado', 'semMapa', 'lista', 'diretorio', 'negadas']
async function exportacoes(so) {
  const quer = (nome) => !so.length || so.includes(nome)
  const contas = await contasDeTeste()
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
      await page.addInitScript(() => document.addEventListener('securitypolicyviolation', (e) => console.error(`Content Security Policy: ${e.violatedDirective} ${e.blockedURI}`)))
      page.on('pageerror', (e) => problemas.push(`${contador.parte}: ${e.message}`))
      page.on('console', (m) => { if (/Content Security Policy/i.test(m.text())) problemas.push(`${contador.parte}: CSP`) })
      return { ctx, page }
    }
    const analise = await contexto('analise_teste')
    const o = { page: analise.page, base: previa.base, total, quem: nomeDe('analise_teste') }
    for (const [nome, parte] of [['tipos', () => todosOsTipos(o, AREAS)], ['totais', () => mesmosTotais(o)], ['formulas', () => formulas(o)], ['falha', () => falhaNoMeio(o)], ['muda', () => listaMuda(o)],
      ['estatisticas', () => estatisticas(o)], ['relatorios', () => relatorios(o)], ['filtrado', () => relatorioFiltrado(o)], ['semMapa', async () => relatorioSemMapa(await contexto('analise_teste'), previa.base)], ['mapaVolta', async () => mapaVolta(await contexto('analise_teste'), previa.base)],
      ['mapaDoApp', async () => mapaDoApp(await contexto('analise_teste'), previa.base)]]) if (quer(nome)) await parte()
    // Análise lê Ocorrências, mas só exporta as outras duas.
    if (quer('negadas')) await negada(analise, previa.base, 'Análise', ['lista'])
    const gestao = await contexto('gestao_teste')
    const g = { page: gestao.page, base: previa.base, total, quem: nomeDe('gestao_teste') }
    if (quer('lista')) { await todosOsTipos(g, ['lista']); await daBusca(g) }
    if (quer('diretorio')) await diretorio(g)
    await gestao.ctx.close()
    if (quer('negadas')) {
      await negada(await contexto('consulta_teste'), previa.base, 'Consulta', [...AREAS, 'lista'])
      for (const [conta, perfil] of [['moderacao_teste', 'Moderação'], ['consulta_teste', 'Consulta'], ['analise_teste', 'Análise']]) await diretorioNegado(await contexto(conta), previa.base, perfil)
      await estatisticasNegadas(await contexto('consulta_teste'), previa.base)
    }
    em('página')
    igual('sem erro de página nem violação de CSP', problemas, [])
  } finally {
    await navegador?.close()
    previa.parar()
  }
  em('banco')
  igual('ocorrências e bairros voltaram ao que eram', digital(), antes)
}

async function todosOsTipos({ page, base, total, quem }, areas) {
  em(`tipos e páginas (${areas.join(' e ')})`)
  const esperados = protocolos()
  const operacoes = new Set()
  let feitas = 0
  for (const area of areas) {
    await abrir(page, base, hashDe(area))
    igual(`${area}: total na tela`, await totalDaTela(page, area), total)
    for (const tipo of TIPOS) {
      const paginas = []
      const ouvir = (r) => { if (r.url().endsWith('/rpc/admin_exportar')) paginas.push(r.postDataJSON().p_pagina) }
      page.on('request', ouvir)
      const hora = area === 'lista' && tipo === 'all' ? relogioFixado() : null
      let csv
      let json
      try {
        if (hora) await porRelogio(AGORA_FIXA)
        csv = await exportarEConferir(page, { area, tipo, formato: 'csv', total, quem })
        page.off('request', ouvir)
        json = await exportarEConferir(page, { area, tipo, formato: 'json', total, quem })
      } finally { if (hora) await porRelogio(hora) }
      igual(`${area}/${tipo}: páginas pedidas`, paginas, tipo === 'all' ? Array.from({ length: Math.ceil(total / (area === 'lista' ? 10000 : PAGINA)) }, (_, i) => i + 1) : [1])
      igual(`${area}/${tipo}: CSV e JSON com as mesmas colunas`, csv.cabecalho, json.cabecalho)
      igual(`${area}/${tipo}: CSV e JSON com as mesmas linhas`, csv.dados, json.dados)
      operacoes.add(csv.operacao).add(json.operacao)
      feitas += 2
      if (tipo === 'all') {
        conferir(`${area}/all: cada ocorrência uma vez, na ordem`, JSON.stringify(csv.dados.map((l) => l[0])) === JSON.stringify(esperados))
        conferir(`${area}/all: coordenada é número com vírgula, sem apóstrofo`, csv.dados.every((l) => /^-23,\d+$/.test(l.at(-2)) && /^-4[67],\d+$/.test(l.at(-1))))
      }
    }
  }
  igual('cada arquivo tem a operação dele', operacoes.size, feitas)
  // O botão da matriz já vem com o conteúdo escolhido.
  if (areas.includes('mapa')) await exportarEConferir(page, { area: 'mapa', tipo: 'matrix', formato: 'csv', total, quem, botao: '#export-matrix' })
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

// O arquivo da lista é o que a busca, a aba e os filtros dizem, e não a página à mostra.
async function daBusca({ page, base, quem }) {
  em('busca, aba e páginas')
  const termo = JSON.parse(sqlDescartavel(`select to_json(split_part(min(r.descricao), ' ', 1)) from public.relatos r join public.problemas p on p.id = r.problema_id where ${onde({ situacao: 'aberto' })} and r.descricao ~ '^[A-Za-z]{4,} '`))
  // Na semente cada descrição é de uma categoria só: a combinação vai com o bairro.
  const bairro = Number(sqlDescartavel(`select p.bairro_id from public.problemas p where ${onde({ termo, situacao: 'resolvido' })} and p.bairro_id is not null group by 1 order by count(*) desc, 1 limit 1`))
  for (const f of [{ termo }, { termo, situacao: 'aberto' }, { termo, situacao: 'resolvido', bairro }, { situacao: 'validacao' }]) {
    const n = contar(f)
    const nome = `lista ${JSON.stringify(f)}`
    const { termo: escrito, ...doEndereco } = f
    await abrir(page, base, hashDe('lista', doEndereco))
    await totalDaTela(page, 'lista')
    if (escrito) {
      const resposta = page.waitForResponse((r) => r.url().endsWith('/rpc/admin_ocorrencias_listar') && r.request().postDataJSON().p_filtros.busca === escrito)
      await page.fill('#findcase', escrito)
      await resposta
      await totalDaTela(page, 'lista')
    }
    igual(`${nome}: a aba conta o mesmo que as tabelas`, Number((await page.locator(`[data-foco="aba-${f.situacao ?? 'todas'}"] b`).textContent()).replaceAll('.', '')), n)
    conferir(`${nome}: há mais do que a página à mostra`, n > await page.locator('tr[data-record]').count(), `${n} ocorrências`)
    for (const tipo of TIPOS) {
      const { dados } = await exportarEConferir(page, { area: 'lista', tipo, formato: tipo === 'c' ? 'json' : 'csv', total: n, quem, f: { ...f, ...(escrito ? { termo: escrito.toLowerCase() } : {}) } })
      if (tipo === 'all') conferir(`${nome}: as mesmas ocorrências das tabelas`, JSON.stringify(dados.map((l) => l[0])) === JSON.stringify(protocolos(f)))
    }
  }
  // Protocolo exato de fora do período: o arquivo leva a ocorrência e o dia dela. Exportar logo depois de digitar espera a busca.
  const [velha, dia] = sqlDescartavel("select app.protocolo_texto(protocolo) || '|' || (criado_em at time zone 'America/Sao_Paulo')::date from public.problemas where criado_em < '2026-09-01' order by protocolo limit 1").split('|')
  await abrir(page, base, hashDe('lista'))
  await totalDaTela(page, 'lista')
  await page.fill('#findcase', velha)
  const antiga = await baixarPelaTela(page, { tipo: 'all', formato: 'json' })
  const lido = JSON.parse(antiga.bytes.toString('utf8'))
  igual('protocolo de fora do período: nome, dia e a ocorrência', [antiga.nome, lido.de, lido.ate, lido.dados.map((l) => l.Protocolo)], [`juntos-lista-all-${dia}_${dia}.json`, dia, dia, [velha]])
  // Quase um ano inteiro, pela API: ela corta em 8 s o que demorar mais.
  const p_operacao = randomUUID()
  const p_filtros = { de: '2026-01-02', ate: ATE }
  const pedido = await rpc(page, 'admin_exportacao_registrar', { p_operacao, p_area: 'lista', p_tipo: 'all', p_formato: 'csv', p_filtros, p_fase: 'solicitada', p_linhas: null })
  const ano = await rpc(page, 'admin_exportar', { p_operacao, p_area: 'lista', p_tipo: 'all', p_pagina: 1, p_tamanho: PAGINA })
  igual('um ano: a API responde a tempo, com o total das tabelas', [pedido.erro ?? 'ok', ano.erro ?? ano.data.total],
    ['ok', Number(sqlDescartavel(`select count(*) from public.problemas where criado_em >= '2026-01-02 00:00-03' and criado_em < (date '${ATE}' + 1)::timestamp at time zone 'America/Sao_Paulo'`))])
  console.log(`${contador.parte}: ${porParte[contador.parte]} conferências`)
}

// O arquivo do diretório é o que os filtros dizem, com todas as páginas, da conta mais antiga para a mais nova.
const HOJE = "(now() at time zone 'America/Sao_Paulo')::date"
async function diretorio({ page, base, quem }) {
  em('comunidade')
  const colunas = ['Conta', 'Apelido', 'Cadastro', 'Última atividade', 'Relatos', 'Apoios', 'Consertos confirmados', 'Emblemas', 'Situação', 'Penalidades']
  const [de, ate] = sqlDescartavel(`select (${HOJE} - 364) || '|' || ${HOJE}`).split('|')
  const desde = `(${HOJE} - 364)::timestamp at time zone 'America/Sao_Paulo'`
  const bairro = sqlDescartavel(`select p.bairro_id || '|' || b.nome from public.relatos r join public.problemas p on p.id = r.problema_id join public.bairros b on b.id = p.bairro_id where r.criado_em >= ${desde} group by p.bairro_id, b.nome order by count(*), 1 limit 1`).split('|')
  const contas = (onde = 'true') => sqlDescartavel(`select f.id from public.perfis f where not f.excluido and ${onde} order by f.criado_em, f.id`).split(/\r?\n/).filter(Boolean)
  const casos = [
    [{}, contas()],
    [{ bairro: bairro[0] }, contas(`exists (select 1 from public.relatos r join public.problemas p on p.id = r.problema_id where r.usuario_id = f.id and p.bairro_id = ${Number(bairro[0])} and r.criado_em >= ${desde})`)],
    [{ situacao: 'banida' }, contas('f.banido')],
  ]
  await abrir(page, base, 'comunidade')
  const pronto = () => page.locator('#directory:not([aria-busy]) tr[data-member]').first().waitFor()
  await pronto()
  await page.waitForFunction(() => document.querySelector('#member-place').options.length > 1)
  for (const [f, esperadas] of casos) {
    const nome = `diretório ${JSON.stringify(f)}`
    await page.locator('#member-clear').click()
    if (f.bairro) await page.locator('#member-place').selectOption(f.bairro)
    if (f.situacao) await page.locator('#member-state').selectOption(f.situacao)
    await page.waitForFunction((n) => Number(document.querySelector('#directory .footcase > span')?.textContent.split(' de ')[1].replace(/\D/g, '')) === n, esperadas.length)
    const csv = await baixarPelaTela(page, { formato: 'csv' })
    const [cabecalho, ...dados] = lerCSV(csv.bytes)
    igual(`${nome}: nome e colunas`, [csv.nome, cabecalho], [`juntos-comunidade-diretorio-${de}_${ate}.csv`, colunas])
    igual(`${nome}: as contas das tabelas, uma vez cada`, [dados.length, dados.map((l) => l[0]).sort().join() === [...esperadas].sort().join()], [esperadas.length, true])
    conferir(`${nome}: nenhum e-mail`, !csv.bytes.toString('utf8').includes('@'))
    conferir(`${nome}: a situação com o rótulo da tela`, dados.every((l) => ['Regular', 'Em análise', 'Em observação', 'Suspensa', 'Banida'].includes(l[8])))
    conferir(`${nome}: banida sem número de emblemas, as outras com`, dados.every((l) => (l[8] === 'Banida') === (l[7] === '')))
    const o = ultimaExportacao()
    igual(`${nome}: auditoria`, [o.fases, o.atores, o.linhas, o.area, o.tipo], [['solicitada', 'concluida'], [quem], esperadas.length, 'comunidade', 'diretorio'])
    const j = JSON.parse((await baixarPelaTela(page, { formato: 'json' })).bytes.toString('utf8'))
    conferir(`${nome}: no JSON, a nota do que as contagens incluem`, /365 dias.*relatos ocultos.*desde o cadastro.*qualquer data/.test(j.nota))
    igual(`${nome}: no JSON, os filtros da tela e as mesmas linhas`, [j.tela, j.bairro, j.situacao, j.busca, j.dados.length], ['comunidade', f.bairro ? bairro[1] : null, f.situacao ? 'Banida' : null, null, esperadas.length])
    igual(`${nome}: CSV e JSON iguais`, j.dados.map((l) => Object.values(l).map((v) => String(comoCelula(v)))), dados)
  }
  console.log(`${contador.parte}: ${porParte[contador.parte]} conferências`)
}

async function diretorioNegado({ ctx, page }, base, perfil) {
  em(`comunidade, ${perfil}`)
  const antes = rastro()
  await abrir(page, base, 'comunidade')
  // Quem lê a Comunidade vê a tela inteira, sem o botão. Quem não lê nem chega a ela: vai para a primeira área permitida.
  if (perfil === 'Moderação') {
    await page.locator('#directory:not([aria-busy]) tr[data-member]').first().waitFor()
    igual('a Comunidade abre, sem botão de exportar', [new URL(page.url()).hash, await page.locator('#export').isVisible()], ['#comunidade', false])
  } else {
    await page.waitForFunction(() => location.hash !== '#comunidade' && document.querySelector('nav a.active'))
    igual('a Comunidade não abre nem está no menu', await page.locator('nav [href="#comunidade"], #directory').count(), 0)
  }
  const p_operacao = randomUUID()
  const pedido = await rpc(page, 'admin_exportacao_registrar', { p_operacao, p_area: 'comunidade', p_tipo: 'diretorio', p_formato: 'csv', p_filtros: {}, p_fase: 'solicitada', p_linhas: null })
  const lido = await rpc(page, 'admin_exportar', { p_operacao, p_area: 'comunidade', p_tipo: 'diretorio', p_pagina: 1, p_tamanho: PAGINA })
  igual('registrar e ler negados, sem rastro', [pedido.erro, lido.erro, rastro()], ['sem_permissao', 'sem_permissao', antes])
  await ctx.close()
  console.log(`${contador.parte}: ${porParte[contador.parte]} conferências`)
}

// O esperado é a resposta que a tela recebe; os números dela contra as tabelas são do E5.
const paraCelula = (v) => String(comoCelula(v ?? null))
async function estatisticas({ page, base, total, quem }) {
  em('estatísticas')
  const f = { de: DE, ate: ATE }
  const ler = async (nome, args) => { const r = await rpc(page, nome, args); if (r.erro) throw new ErroCurto(`${nome}: ${r.erro}`); return r.data }
  await abrir(page, base, hashDe('estatisticas'))
  const pronta = () => page.waitForFunction(() => document.querySelector('.stat-note')?.textContent && !document.querySelector('#insights [aria-busy=true]'))
  await pronta()
  await page.locator('#bin-size').selectOption('7')
  await pronta()
  await page.locator('#stat-indicator').selectOption('abertos')
  const s = await ler('admin_estatisticas', { p_filtros: f, p_referencia: { modo: 'auto' }, p_passo: 7 })
  const r = s.referencia
  igual('o total na tela é o das tabelas', Number((await page.locator('[data-indicator="recebidos"] strong').textContent()).replace(/\D/g, '')), total)
  const baixar = async (tipo) => {
    const csv = await baixarPelaTela(page, { tipo, formato: 'csv' })
    const [cabecalho, ...dados] = lerCSV(csv.bytes)
    const o = ultimaExportacao()
    igual(`${tipo}: nome, auditoria e aviso`, [csv.nome, o.fases, o.atores, o.linhas, o.area, o.tipo, o.filtros.map((x) => [x.de, x.ate, x.referencia?.de, x.referencia?.ate, x.passo, x.indicador]), csv.aviso],
      [`juntos-estatisticas-${tipo}-${DE}_${ATE}.csv`, ['solicitada', 'concluida'], [quem], dados.length, 'estatisticas', tipo, [[DE, ATE, r.de, r.ate, 7, 'abertos']], `Exportação preparada · ${dados.length.toLocaleString('pt-BR')} linhas`])
    const j = JSON.parse((await baixarPelaTela(page, { tipo, formato: 'json' })).bytes.toString('utf8'))
    igual(`${tipo}: no JSON, a referência e as mesmas linhas`, [j.tela, j.referencia, j.dados.map((l) => Object.values(l).map(paraCelula))], ['estatisticas', { de: r.de, ate: r.ate }, dados.map((l) => l.map((v) => v.replace(/^'(?=[=+@-])/, '')))])
    return { cabecalho, dados }
  }
  const NOMES = { recebidos: 'Ocorrências recebidas', taxa: 'Taxa de resolução', mediana_dias: 'Tempo mediano', participantes: 'Participantes', media_dias: 'Tempo médio', abertos: 'Em aberto', validacao: 'Em validação', resolvidos: 'Resolvidos', expirados: 'Expiradas' }
  const chaves = Object.keys(NOMES)
  const DATAS = ['Indicador', 'De', 'Até', 'Valor', 'Referência de', 'Referência até', 'Valor de referência', 'Variação']
  const semVariacao = (l) => l.slice(0, -1)

  const insight = await baixar('insight')
  igual('insight: colunas', insight.cabecalho, DATAS)
  igual('insight: os nove indicadores da tela', insight.dados.map(semVariacao), chaves.map((k) => [NOMES[k], DE, ATE, paraCelula(s.atual[k]), r.de, r.ate, paraCelula(s.anterior[k])]))
  const naTela = await page.locator('.stat-table tbody tr').evaluateAll((l) => l.map((t) => [t.children[0].textContent.replace(' ↗', ''), t.children[3].textContent]))
  igual('insight: a variação como a tela a escreve', naTela, insight.dados.map((l) => [l[0], l.at(-1)]).filter(([n]) => naTela.some(([x]) => x === n)))
  conferir('insight: há variação com sinal, sem apóstrofo', insight.dados.some((l) => /^[+-]\d/.test(l.at(-1))))

  const grupos = await baixar('insight-groups')
  igual('insight-groups: colunas e nove linhas por grupo', [grupos.cabecalho, grupos.dados.length], [['Grupo', 'Nome', ...DATAS], 9 * (s.por_bairro.length + s.por_categoria.length)])
  const chaveDe = (l) => l.join('|')
  igual('insight-groups: os recebidos de cada bairro da tela', grupos.dados.filter((l) => l[0] === 'Bairro' && l[2] === NOMES.recebidos).map((l) => chaveDe([l[1], l[5], l[8]])).sort(),
    s.por_bairro.map((b) => chaveDe([b.nome ?? 'Sem bairro', paraCelula(b.atual.recebidos), paraCelula(b.anterior.recebidos)])).sort())

  const dias = await baixar('insight-days')
  igual('insight-days: o indicador e o intervalo da tela', dias.dados.map(semVariacao), s.serie.map((c) => [NOMES.abertos, c.de, c.ate, paraCelula(c.atual.abertos), c.anterior_de, c.anterior_ate, paraCelula(c.anterior.abertos)]))

  const horas = await baixar('insight-hours')
  const h = await ler('admin_estatisticas_horarios', { p_filtros: f, p_referencia: { modo: 'auto' } })
  igual('insight-hours: colunas e as 56 casas da grade', [horas.cabecalho, horas.dados.map((l) => l.slice(2))], [['Dia', 'Faixa', 'Ocorrências recebidas', 'Referência'], h.celulas.map((c) => [String(c.atual), String(c.anterior)])])
  igual('fora das Recorrências, "Pares e prazos" não é oferecido', await tiposOferecidos(page), ['insight', 'insight-groups', 'insight-days', 'insight-hours', 'all'])

  const todas = await baixarPelaTela(page, { tipo: 'all', formato: 'csv' })
  igual('all: as ocorrências das tabelas', lerCSV(todas.bytes).slice(1).map((l) => l[0]).join(), protocolos().join())

  await page.locator('[data-stat-tab="3"]').click()
  await page.locator('[data-pair]').first().waitFor()
  await page.locator('#repeat-radius').selectOption('50')
  await pronta()
  await page.locator('#repeat-order').selectOption('perto')
  await pronta()
  const pontos = lerCSV((await baixarPelaTela(page, { tipo: 'insight-points', formato: 'csv' })).bytes)
  const pares = []
  for (let p = 1; ; p++) {
    const x = await ler('admin_recorrencias', { p_filtros: f, p_raio: 50, p_escopo: 'dentro', p_ordem: 'perto', p_pagina: p, p_tamanho: 40, p_referencia: { modo: 'auto' } })
    pares.push(...x.pares)
    if (pares.length >= x.total) { igual('insight-points: os totais dos dois períodos', [pontos.length - 1, pontos.slice(1).filter((l) => l[0] === 'Referência').length], [x.total + x.referencia.contagens.dentro, x.referencia.contagens.dentro]); break }
  }
  igual('insight-points: colunas, sem rua nem coordenada', pontos[0], ['Período', 'Categoria', 'Protocolo anterior', 'Conserto', 'Bairro anterior', 'Novo protocolo', 'Data do relato', 'Novo bairro', 'Distância (m)', 'Raio (m)', 'Dias depois', 'Dentro do raio'])
  igual('insight-points: os pares da tela, na ordem', pontos.slice(1).filter((l) => l[0] === 'Atual').map((l) => [l[2], l[5], l[8], l[9], l[10], l[11]].join()).join(';'),
    pares.map((x) => [x.conserto.protocolo_texto, x.novo.protocolo_texto, paraCelula(x.metros), '50', String(x.dias), 'Sim'].join()).join(';'))
  console.log(`${contador.parte}: ${porParte[contador.parte]} conferências`)
}
async function tiposOferecidos(page) {
  await page.locator('#export').click()
  const l = await page.locator('dialog[open] #kind option').evaluateAll((o) => o.map((x) => x.value))
  await page.locator('dialog[open] .close').click()
  return l
}
async function estatisticasNegadas({ ctx, page }, base) {
  em('estatísticas, Consulta')
  const antes = rastro()
  await abrir(page, base, hashDe('estatisticas'))
  await page.waitForFunction(() => document.querySelector('.stat-note')?.textContent)
  igual('a tela abre, sem botão de exportar', await page.locator('#export').isVisible(), false)
  for (const p_tipo of ['insight', 'insight-groups', 'insight-days', 'insight-hours', 'insight-points', 'all']) {
    const p_operacao = randomUUID()
    const pedido = await rpc(page, 'admin_exportacao_registrar', { p_operacao, p_area: 'estatisticas', p_tipo, p_formato: 'csv', p_filtros: {}, p_fase: 'solicitada', p_linhas: null })
    const lido = await rpc(page, 'admin_exportar', { p_operacao, p_area: 'estatisticas', p_tipo, p_pagina: 1, p_tamanho: PAGINA })
    igual(`${p_tipo}: registrar e ler negados`, [pedido.erro, lido.erro], ['sem_permissao', 'sem_permissao'])
  }
  igual('sem rastro', rastro(), antes)
  await ctx.close()
  console.log(`${contador.parte}: ${porParte[contador.parte]} conferências`)
}

// Abre os Relatórios no período da prova, com o resto do editor como ele abre.
async function abrirRelatorio(page, base) {
  await abrir(page, base, 'relatorios')
  await page.locator('#r-reset').click()
  await page.locator('#r-period').selectOption('0')
  await page.locator('#r-first').fill(DE)
  await page.locator('#r-last').fill(ATE)
  await page.locator('#r-last').blur()
}
const registrosNaTela = async (page) => Number((await page.locator('#r-hits').textContent()).replace(/\D/g, ''))
const esperarRegistros = (page, n) => page.waitForFunction((t) => Number(document.querySelector('#r-hits').textContent.replace(/\D/g, '')) === t && !document.querySelector('#r-expand').disabled, n, { timeout: 30000 })

async function relatorios({ page, base, total, quem }) {
  em('relatórios')
  const { PDFDocument } = createRequire(join(WEB, 'package.json'))('pdf-lib')
  // Três ocorrências do período ficam sem bairro enquanto a prova roda: a linha "Sem bairro" e a nota do mapa têm de aparecer.
  const semBairro = JSON.parse(sqlDescartavel(`select json_object_agg(id, bairro_id) from (select p.id, p.bairro_id from public.problemas p where ${onde()} and p.bairro_id is not null order by p.protocolo limit 3) x`))
  const ids = Object.keys(semBairro).map(lit).join(',')
  try {
    sqlDescartavel(`update public.problemas set bairro_id = null where id in (${ids})`)
    await abrirRelatorio(page, base)
    await esperarRegistros(page, total)
    igual('o total na tela é o das tabelas', await registrosNaTela(page), total)
    await page.locator('#r-part-hours').check()
    await page.locator('#r-title').fill('=1+1 título')
    await page.locator('#r-note').fill('@SOMA(A1)')
    await previaPronta(page)
    const paginas = Number((await page.locator('#r-page').textContent()).split(' de ')[1])

    const pdf = await baixarRelatorio(page, 'pdf')
    const doc = await PDFDocument.load(pdf.bytes, { updateMetadata: false })
    igual('PDF: nome, aviso, páginas da prévia, título e autor', [pdf.nome, pdf.aviso, doc.getPageCount(), doc.getTitle(), doc.getAuthor()], [`Juntos-de-Olho_${DE}_${ATE}.pdf`, 'Relatório gerado em PDF', paginas, '=1+1 título', 'Juntos de Olho'])
    const doPdf = ultimaExportacao()
    igual('PDF: auditoria', [doPdf.fases, doPdf.atores, doPdf.linhas, doPdf.area, doPdf.tipo, doPdf.formato, doPdf.filtros.map((f) => [f.de, f.ate])], [['solicitada', 'concluida'], [quem], total, 'relatorios', 'relatorio', 'pdf', [[DE, ATE]]])

    const excel = await baixarRelatorio(page, 'xlsx')
    igual('Excel: nome e aviso', [excel.nome, excel.aviso], [`Juntos-de-Olho_${DE}_${ATE}.xlsx`, 'Relatório gerado em Excel'])
    const doExcel = ultimaExportacao()
    igual('Excel: auditoria', [doExcel.fases, doExcel.linhas, doExcel.tipo, doExcel.formato], [['solicitada', 'concluida'], total, 'ocorrencias', 'xlsx'])
    const x = await lerXLSX(excel.bytes)
    igual('Excel: as planilhas do kit, na ordem', Object.keys(x), [...Array.from({ length: paginas }, (_, i) => `Página ${i + 1}`), 'Resumo', 'Indicadores', 'Bairros', 'Categorias', 'Evolução', 'Horários', 'Ocorrências'])
    conferir('Excel: cada página com a sua imagem', Array.from({ length: paginas }, (_, i) => x[`Página ${i + 1}`].imagens).every((n) => n === 1))

    // As ocorrências, uma a uma, contra a tabela.
    const ocorrencias = dadosDe(x['Ocorrências'])
    conferir('Ocorrências: as das tabelas, da mais nova para a mais antiga', JSON.stringify(ocorrencias.map((l) => l[0])) === JSON.stringify(protocolos().reverse()))
    const resumo = Object.fromEntries(dadosDe(x.Resumo))
    const [abertas, validacao, resolvidas, expiradas] = sqlDescartavel(`select count(*) filter (where status = 'aberto') || '|' || count(*) filter (where status = 'pendente') || '|' || count(*) filter (where status = 'resolvido') || '|' || count(*) filter (where status = 'expirado') from public.problemas p where ${onde()}`).split('|').map(Number)
    conferir('o período da prova tem expiradas', expiradas > 0)
    igual('Resumo: total, expiradas, e o texto que parece fórmula como foi digitado', [resumo.Registros, resumo.Expiradas, resumo['Relatório'], resumo['Observação'], resumo.Fonte], [total, expiradas, '=1+1 título', '@SOMA(A1)', 'Juntos de Olho · Sem ocorrências recusadas'])
    conferir('nenhuma célula do arquivo é fórmula', Object.values(x).flatMap((p) => p.linhas.flat()).every((v) => typeof v !== 'object' || v === null))
    const coluna = (p, nome) => x[p].linhas[0].indexOf(nome)
    const atual = dadosDe(x.Indicadores)[0]
    igual('Indicadores: as situações somam as recebidas', ['Recebidas', 'Em aberto', 'Em validação', 'Resolvidas', 'Expiradas'].map((n) => atual[coluna('Indicadores', n)]), [total, abertas, validacao, resolvidas, expiradas])
    for (const p of ['Bairros', 'Categorias', 'Evolução']) {
      for (const n of ['Recebidas', 'Em aberto', 'Em validação', 'Resolvidas', 'Expiradas']) igual(`${p}: ${n} soma o total`, dadosDe(x[p]).reduce((s, l) => s + l[coluna(p, n)], 0), atual[coluna('Indicadores', n)])
      conferir(`${p}: diz o período, a geração e as recusadas`, x[p].linhas.flat().some((v) => typeof v === 'string' && /^Período: 24\/09\/2026 a 20\/12\/2026 · Gerado em .* · Recusadas não entram\.$/.test(v)))
    }
    for (const p of ['Indicadores', 'Bairros', 'Categorias', 'Evolução', 'Horários']) conferir(`${p}: diz as expiradas`, x[p].linhas.flat().includes(`Recebidas inclui ${expiradas.toLocaleString('pt-BR')} ${expiradas === 1 ? 'expirada' : 'expiradas'} sem confirmação.`))
    igual('Horários: as 56 casas somam o total', dadosDe(x['Horários']).flatMap((l) => l.slice(1)).reduce((s, v) => s + v, 0), total)
    const dias = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom']
    const grade = sqlDescartavel(`select extract(isodow from l)::int - 1 || ':' || floor(extract(hour from l) / 3)::int || ':' || count(*) from (select p.criado_em at time zone 'America/Sao_Paulo' l from public.problemas p where ${onde()}) q group by extract(isodow from l), floor(extract(hour from l) / 3) order by 1`).split(/\r?\n/).map((l) => l.split(':').map(Number))
    igual('Horários: cada casa é a das tabelas', grade.filter(([d, f, n]) => dadosDe(x['Horários'])[d][0] !== dias[d] || dadosDe(x['Horários'])[d][f + 1] !== n), [])
    const porBairro = new Map(dadosDe(x.Bairros).map((l) => [l[0], l[1]]))
    igual('Bairros: "Sem bairro" é uma linha', porBairro.get('Sem bairro'), 3)
    const daLinha = new Map()
    for (const l of ocorrencias) daLinha.set(l[3], (daLinha.get(l[3]) ?? 0) + 1)
    igual('Bairros: cada um é a contagem das ocorrências do próprio arquivo', [...porBairro].filter(([b, n]) => daLinha.get(b) !== n), [])

    // Dois cliques, um arquivo e um pedido.
    let arquivos = 0
    const contarArquivos = () => { arquivos++ }
    page.on('download', contarArquivos)
    const pedidos = () => Number(sqlDescartavel("select count(*) from app.admin_auditoria where acao = 'exportacao' and fase = 'solicitada'"))
    const p0 = pedidos()
    await page.evaluate(() => { document.querySelector('#make-pdf').click(); document.querySelector('#make-pdf').click(); document.querySelector('#make-xlsx').click() })
    await page.waitForFunction(() => document.querySelector('.report-editor').inert === false)
    await page.waitForTimeout(300)
    igual('dois cliques: um arquivo e um pedido', [arquivos, pedidos() - p0], [1, 1])

    // A leitura cai no meio: nada sai, e a auditoria diz que falhou.
    await page.route('**/rpc/admin_exportar', (rota) => rota.abort())
    await page.locator('#make-xlsx').click()
    await page.waitForFunction(() => /conexão/i.test(document.querySelector('#toast').textContent))
    await page.unroute('**/rpc/admin_exportar')
    igual('falha no meio: nenhum arquivo, e falhou na auditoria', [arquivos, ultimaExportacao().fases], [1, ['solicitada', 'falhou']])

    // Sair da tela no meio também.
    await page.route('**/rpc/admin_exportar', async (rota) => { await new Promise((ok) => setTimeout(ok, 1500)); rota.continue().catch(() => {}) })
    await page.locator('#make-xlsx').click()
    await page.waitForTimeout(400)
    await page.evaluate(() => { location.hash = 'geral' })
    await totalDaTela(page, 'geral')
    await page.waitForTimeout(600)
    await page.unroute('**/rpc/admin_exportar')
    page.off('download', contarArquivos)
    igual('sair no meio: nenhum arquivo, e falhou na auditoria', [arquivos, ultimaExportacao().fases, await page.locator('#make-pdf').count()], [1, ['solicitada', 'falhou'], 0])

    // Datas erradas e nenhuma seção: sem folha e sem baixar.
    await abrirRelatorio(page, base)
    await esperarRegistros(page, total)
    await page.locator('#r-first').fill('2026-12-21')
    igual('data inicial depois da final', [await page.locator('#r-err').textContent(), await page.locator('#r-msg').textContent(), await page.locator('#make-pdf').isDisabled(), await page.locator('#r-paper canvas').count()], ['Confira as datas do período.', 'Selecione um período válido.', true, 0])
    await page.locator('#r-first').fill(DE)
    await esperarRegistros(page, total)
    for (const k of ['overview', 'map', 'trend', 'categories', 'districts', 'compare']) await page.locator(`#r-part-${k}`).uncheck()
    igual('nenhuma seção', [await page.locator('#r-msg').textContent(), await page.locator('#make-xlsx').isDisabled()], ['Selecione pelo menos uma seção.', true])
  } finally {
    sqlDescartavel(Object.entries(semBairro).map(([id, b]) => `update public.problemas set bairro_id = ${Number(b)} where id = ${lit(id)};`).join(''))
  }

  // Troca de filtro com o mapa a caminho: a folha final é a mesma de quem abre direto no filtro novo.
  await abrirRelatorio(page, base)
  await esperarRegistros(page, total)
  // Sem o rodapé, que diz o minuto em que os números foram lidos.
  const imagem = () => page.evaluate(() => {
    const folha = document.querySelector('#r-paper canvas')
    const corpo = Object.assign(document.createElement('canvas'), { width: folha.width, height: 2100 })
    corpo.getContext('2d').drawImage(folha, 0, 0)
    return corpo.toDataURL()
  })
  const resolvidas = contar({ situacao: 'resolvido' })
  const abertasSo = contar({ situacao: 'aberto' })
  await page.locator('#r-status').selectOption('aberto')
  await page.waitForFunction(() => document.querySelector('.r-hidden-map'))
  await page.locator('#r-status').selectOption('resolvido')
  await esperarRegistros(page, resolvidas)
  const depoisDaTroca = await imagem()
  igual('troca no meio da captura: nenhum mapa escondido sobra', await page.locator('.r-hidden-map').count(), 0)
  await page.locator('#r-status').selectOption('aberto')
  await esperarRegistros(page, abertasSo)
  const outra = await imagem()
  await page.locator('#r-status').selectOption('resolvido')
  await esperarRegistros(page, resolvidas)
  const direta = await imagem()
  conferir('troca no meio da captura: a folha é a do filtro novo', depoisDaTroca === direta && direta !== outra)
  await page.locator('#r-reset').click()
  await previaPronta(page)
  console.log(`${contador.parte}: ${porParte[contador.parte]} conferências`)
}

// O Excel com situação, bairros e categoria escolhidos, contra as tabelas; e os quatro mapas, desenhados de verdade.
async function relatorioFiltrado({ page, base, total }) {
  em('relatórios, filtros e mapas')
  const [b1, b2] = sqlDescartavel(`select p.bairro_id || '|' || b.nome from public.problemas p join public.bairros b on b.id = p.bairro_id where ${onde()} group by 1, p.bairro_id, b.nome order by count(*) desc, p.bairro_id limit 2`).split(/\r?\n/).map((l) => l.split('|'))
  const filtro = `${onde({ situacao: 'resolvido', categoria: 'buraco' })} and p.bairro_id in (${b1[0]}, ${b2[0]})`
  const esperadas = sqlDescartavel(`select app.protocolo_texto(p.protocolo) from public.problemas p where ${filtro} order by p.protocolo desc`).split(/\r?\n/).filter(Boolean)
  await abrirRelatorio(page, base)
  await esperarRegistros(page, total)
  await page.locator('.r-choose').nth(0).locator('summary').click()
  for (const [id] of [b1, b2]) await page.locator(`#sel-bairros-${id}`).check()
  await page.keyboard.press('Escape') // aberta, ela cobre a de baixo
  await page.locator('.r-choose').nth(1).locator('summary').click()
  await page.locator('#sel-categorias-buraco').check()
  await page.locator('#r-status').selectOption('resolvido')
  await esperarRegistros(page, esperadas.length)
  const x = await lerXLSX((await baixarRelatorio(page, 'xlsx')).bytes)
  const resumo = Object.fromEntries(dadosDe(x.Resumo))
  conferir('há ocorrências nos dois bairros', esperadas.length > 1)
  igual('filtrado: as ocorrências são as das tabelas', dadosDe(x['Ocorrências']).map((l) => l[0]), esperadas)
  igual('filtrado: o Resumo diz os filtros e o total', [resumo.Bairros.split(', ').sort(), resumo.Categorias, resumo['Situação'], resumo.Registros], [[b1[1], b2[1]].sort(), 'Buraco na via', 'Resolvido', esperadas.length])
  igual('filtrado: só os bairros e a categoria escolhidos, somando o total', [dadosDe(x.Bairros).map((l) => l[0]).sort(), dadosDe(x.Bairros).reduce((n, l) => n + l[1], 0), dadosDe(x.Categorias).map((l) => [l[0], l[1]])], [[b1[1], b2[1]].sort(), esperadas.length, [['Buraco na via', esperadas.length]]])
  const taxa = x.Indicadores.linhas[0].indexOf('Taxa de resolução')
  conferir('filtrado: sem taxa, e a planilha diz por quê', dadosDe(x.Indicadores)[0][taxa] === null && x.Indicadores.linhas.flat().some((v) => typeof v === 'string' && v.includes('A taxa inclui todas as situações.')))

  // Cada mapa tem as cores dele, sobre um fundo desenhado. Os pontos da folha: metade da largura, sem o rodapé.
  await abrirRelatorio(page, base)
  await esperarRegistros(page, total)
  const cores = () => page.evaluate(() => {
    const c = document.querySelector('#r-paper canvas')
    const { data } = c.getContext('2d').getImageData(88, 896, 1424, 560) // onde o mapa fica na primeira folha, com a nota das expiradas
    const perto = (r, g, b) => (i) => Math.abs(data[i] - r) + Math.abs(data[i + 1] - g) + Math.abs(data[i + 2] - b) < 40
    const quer = { verde: perto(3, 98, 86), laranja: (i) => data[i] > 220 && data[i] - data[i + 1] > 60, contorno: perto(22, 96, 76) }
    const n = { tons: new Set() }
    for (const k of Object.keys(quer)) n[k] = 0
    for (let i = 0; i < data.length; i += 4) { n.tons.add((data[i] << 16) | (data[i + 1] << 8) | data[i + 2]); for (const [k, f] of Object.entries(quer)) if (f(i)) n[k]++ }
    return { ...n, tons: n.tons.size }
  })
  const vistas = {}
  for (const modo of ['districts', 'resolution', 'points', 'heat']) {
    await page.locator('#r-map').selectOption(modo)
    await previaPronta(page)
    vistas[modo] = { ...await cores(), folha: await page.evaluate(() => document.querySelector('#r-paper canvas').toDataURL()) }
  }
  igual('os quatro mapas saem diferentes', new Set(Object.values(vistas).map((v) => v.folha)).size, 4)
  conferir('todos têm a cidade desenhada', Object.values(vistas).every((v) => v.tons > 500), JSON.stringify(Object.values(vistas).map((v) => v.tons)))
  conferir('bairros: contornos nos dois mapas de área', vistas.districts.contorno > 500 && vistas.resolution.contorno > 500, `${vistas.districts.contorno}, ${vistas.resolution.contorno}`)
  conferir('pontos: os círculos verdes, que o mapa de calor não tem', vistas.points.verde > 1000 && vistas.points.verde > 5 * vistas.heat.verde, `${vistas.points.verde}, ${vistas.heat.verde}`)
  conferir('calor: o laranja do mais concentrado, que os outros não têm', vistas.heat.laranja > 200 && vistas.points.laranja < 50, `${vistas.heat.laranja}, ${vistas.points.laranja}`)

  // O mapa muda depois da prévia e os pedaços não vêm: nada é baixado, e o motivo é dito.
  const um = JSON.parse(sqlDescartavel(`select json_build_object('id', p.id, 'b', p.bairro_id) from public.problemas p where ${onde()} and p.bairro_id is not null order by p.protocolo limit 1`))
  let arquivos = 0
  const contarArquivos = () => { arquivos++ }
  page.on('download', contarArquivos)
  try {
    await page.locator('#r-map').selectOption('districts')
    await previaPronta(page)
    sqlDescartavel(`update public.problemas set bairro_id = null where id = ${lit(um.id)}`)
    await page.route('**/*.pmtiles*', (rota) => rota.abort())
    await page.locator('#make-pdf').click()
    await page.waitForFunction(() => document.querySelector('#toast').textContent.startsWith('O mapa não pôde ser desenhado. Nada foi baixado.'), null, { timeout: 30000 })
    igual('mapa que falha ao gerar: nenhum arquivo, e falhou na auditoria', [arquivos, ultimaExportacao().fases], [0, ['solicitada', 'falhou']])
  } finally {
    await page.unroute('**/*.pmtiles*')
    page.off('download', contarArquivos)
    sqlDescartavel(`update public.problemas set bairro_id = ${Number(um.b)} where id = ${lit(um.id)}`)
  }
  await page.locator('#r-reset').click()
  await previaPronta(page)
  console.log(`${contador.parte}: ${porParte[contador.parte]} conferências`)
}

// A rede que não responde nem falha: as leituras do mapa pedidas até soltar() ficam presas, e as seguintes passam. Sem tirar a rota:
// tirá-la faz o Playwright responder as que estavam presas.
async function prenderMapa(ctx) {
  const presas = []
  let prender = true
  const rota = (r) => { if (!prender) return r.continue(); presas.push(r) }
  await ctx.route('**/*.pmtiles*', rota)
  return { presas, soltar: () => { prender = false }, falhar: async () => { prender = false; for (const r of presas.splice(0)) await r.abort() } }
}

// Sem os pedaços do mapa: a tela diz, não deixa baixar, não pede nada ao serviço, e a nova tentativa resolve.
async function relatorioSemMapa({ ctx, page }, base) {
  em('relatórios, mapa indisponível')
  const antes = rastro()
  await ctx.route('**/*.pmtiles*', (rota) => rota.abort())
  await abrir(page, base, 'relatorios')
  await page.getByText('Mapa indisponível.').waitFor({ timeout: 30000 })
  igual('sem o mapa não se baixa nem se amplia', [await page.locator('#make-pdf').isDisabled(), await page.locator('#make-xlsx').isDisabled(), await page.locator('#r-expand').isDisabled()], [true, true, true])
  igual('nada pedido', rastro(), antes)
  await ctx.unroute('**/*.pmtiles*')
  await page.locator('#r-msg button').click()
  await previaPronta(page)
  igual('a nova tentativa resolve', [await page.locator('#make-pdf').isDisabled(), await page.locator('#r-msg').textContent()], [false, ''])
  // A rede não responde nem falha: vence o prazo da captura, e a nova tentativa não pode esperar pela mesma leitura.
  const rede = await prenderMapa(ctx)
  await page.reload()
  await page.getByText('Mapa indisponível.').waitFor({ timeout: 40000 })
  rede.soltar()
  igual('a leitura presa foi uma só', rede.presas.length, 1)
  await page.locator('#r-msg button').click()
  const veio = await previaPronta(page).then(() => true, () => false)
  igual('leitura presa: vencido o prazo, a nova tentativa resolve', [veio, await page.getByText('Mapa indisponível.').count()], [true, 0])
  await ctx.close()
  console.log(`${contador.parte}: ${porParte[contador.parte]} conferências`)
}

// O mapa de fundo que não veio (dos Mapas do painel, que não têm botão para isso): ao voltar à tela ele é lido de novo.
async function mapaVolta({ ctx, page }, base) {
  em('mapa de fundo')
  const vieram = []
  page.on('response', (r) => { if (r.url().includes('.pmtiles')) vieram.push(r.status()) })
  for (const area of ['mapa', 'geral']) {
    await ctx.route('**/*.pmtiles*', (rota) => rota.abort())
    const tentou = page.waitForRequest((r) => r.url().includes('.pmtiles'))
    await abrir(page, base, hashDe(area))
    await tentou
    await totalDaTela(page, area)
    await page.waitForTimeout(500)
    await ctx.unroute('**/*.pmtiles*')
    vieram.length = 0
    await page.evaluate(() => { location.hash = '#lista' })
    await totalDaTela(page, 'lista')
    await page.evaluate((h) => { location.hash = h }, hashDe(area))
    await totalDaTela(page, area)
    for (let i = 0; i < 100 && vieram.length < 2; i++) await page.waitForTimeout(100)
    conferir(`${area}: na volta, o mapa de fundo é lido outra vez`, vieram.length > 1 && vieram.every((s) => s === 206 || s === 200), JSON.stringify(vieram))
  }
  // Sair no meio da carga: a leitura só falha depois, quando já não há mapa para avisar, ou nunca responde.
  for (const [area, fim] of ['mapa', 'geral', 'relatorios'].flatMap((a) => [[a, 'falha depois'], [a, 'presa']])) {
    const quando = `${area}, sair no meio, ${fim}`
    await abrir(page, base, 'lista')
    await page.reload() // esquece o que as voltas de cima leram
    await totalDaTela(page, 'lista')
    const rede = await prenderMapa(ctx)
    const ir = (h) => page.evaluate((x) => { location.hash = x }, h)
    await ir(hashDe(area))
    for (let i = 0; i < 200 && !rede.presas.length; i++) await page.waitForTimeout(100)
    conferir(`${quando}: a leitura do mapa estava pendente`, rede.presas.length > 0)
    await ir('lista')
    await totalDaTela(page, 'lista')
    if (fim === 'presa') rede.soltar()
    else await rede.falhar()
    await page.waitForTimeout(300)
    vieram.length = 0
    await ir(hashDe(area))
    for (let i = 0; i < 150 && vieram.length < 2; i++) await page.waitForTimeout(100)
    conferir(`${quando}: na volta, o mapa de fundo é lido outra vez`, vieram.length > 1 && vieram.every((s) => s === 206 || s === 200), JSON.stringify(vieram))
    if (area !== 'relatorios' || vieram.length < 2) continue
    await previaPronta(page)
    igual(`${quando}: a prévia sai com o mapa`, await page.getByText('Mapa indisponível.').count(), 0)
  }
  await ctx.close()
  console.log(`${contador.parte}: ${porParte[contador.parte]} conferências`)
}

// O mesmo no app dos moradores, nas duas telas com mapa: falha com ele aberto, saída no meio da carga (com falha depois ou sem resposta) e, com a rede boa, nenhuma releitura do
// começo do arquivo.
async function mapaDoApp({ ctx, page }, base) {
  em('mapa do app dos moradores')
  await ctx.grantPermissions(['geolocation'], { origin: new URL(base).origin })
  await ctx.setGeolocation({ latitude: -23.189, longitude: -46.8858, accuracy: 10 })
  const lidos = []
  page.on('response', (r) => { if (r.url().includes('.pmtiles')) lidos.push([r.status(), r.request().headers().range ?? '']) })
  const ir = (h) => page.evaluate((x) => { location.hash = x }, h)
  const sair = async (mapa) => { await ir('#/sobre'); await page.locator(mapa).waitFor({ state: 'detached' }) }
  const ate = async (vale, vezes = 200) => { for (let i = 0; i < vezes && !vale(); i++) await page.waitForTimeout(100) }
  const DO_COMECO = (x) => x[1].startsWith('bytes=0-')
  for (const [nome, hash, mapa] of [['Mapa', '#/mapa', '#mapa canvas'], ['relatar', '#/mapa/relatar', '.relatar-mapa canvas']]) {
    const voltaInteiro = async (quando) => {
      lidos.length = 0
      await ir(hash)
      await page.locator(mapa).waitFor()
      await ate(() => lidos.length > 2)
      conferir(`${nome}, ${quando}: na volta, o mapa de fundo é lido, do começo e os pedaços`, lidos.length > 2 && lidos.some(DO_COMECO) && lidos.every(([s]) => s === 206), JSON.stringify(lidos))
      await page.waitForTimeout(1000)
    }
    const abrirApp = async () => { await page.goto('about:blank'); await page.goto(base + '#/sobre'); await page.locator('#sobre, main, #app').first().waitFor() }

    await abrirApp()
    let recusadas = 0
    await ctx.route('**/*.pmtiles*', (rota) => { recusadas++; return rota.abort() })
    await ir(hash)
    await page.locator(mapa).waitFor()
    await ate(() => recusadas)
    await page.waitForTimeout(1000)
    const tentativas = recusadas
    await page.waitForTimeout(2000)
    igual(`${nome}: com a falha, nada tenta sozinho`, [tentativas > 0, recusadas - tentativas], [true, 0])
    await sair(mapa)
    await ctx.unroute('**/*.pmtiles*')
    await voltaInteiro('depois da falha')

    // Já carregado: ir e voltar não lê o começo do arquivo outra vez.
    await sair(mapa)
    lidos.length = 0
    await ir(hash)
    await page.locator(mapa).waitFor()
    await page.waitForTimeout(2500)
    igual(`${nome}: já carregado, ir e voltar não relê o começo do arquivo`, lidos.filter(DO_COMECO), [])

    for (const fim of ['falha depois', 'presa']) {
      await abrirApp()
      const rede = await prenderMapa(ctx)
      await ir(hash)
      await ate(() => rede.presas.length)
      conferir(`${nome}, sair no meio, ${fim}: a leitura estava pendente`, rede.presas.length > 0)
      await page.locator(mapa).waitFor()
      await sair(mapa)
      if (fim === 'presa') rede.soltar()
      else await rede.falhar()
      await page.waitForTimeout(300)
      await voltaInteiro(`sair no meio, ${fim}`)
    }
  }
  await ctx.close()
  console.log(`${contador.parte}: ${porParte[contador.parte]} conferências`)
}

// ===== Moderação e Penalidades =====
// O texto de cada linha da tela, célula por célula, em todas as páginas da lista.
async function linhasDaTela(page) {
  const todas = []
  for (let p = 1; ; p++) {
    await page.waitForFunction((n) => document.querySelector('.central:not([aria-busy]) .footcase .tools')?.textContent.startsWith(n + ' / '), p)
    todas.push(...await page.locator('.central .qtable tbody tr').evaluateAll((l) => l.map((tr) => [...tr.children].slice(0, 4).map((td) => {
      const pequeno = (e) => [...e.querySelectorAll('small')].map((x) => x.textContent)
      const copia = td.cloneNode(true)
      for (const x of copia.querySelectorAll('small')) x.remove()
      return [copia.textContent.trim(), ...pequeno(td)]
    }))))
    if (await page.locator('[data-foco="proxima"]').isDisabled()) return todas
    await page.locator('[data-foco="proxima"]').click()
  }
}
const diaDaTela = (t) => t.slice(0, 10).split('-').reverse().join('/')
const momentoDaTela = (t) => `${diaDaTela(t)}, ${t.slice(11)}`
const semApostrofo = (t) => t.replace(/^'(?=[=+\-@\t\r])/, '')
// Cada linha do arquivo, escrita como a tela a mostra.
const DA_TELA = {
  pendentes: ([ocorrencia, motivo, situacao, registro]) => [ocorrencia, motivo[0], motivo.slice(1).find((x) => x.startsWith('Conta #')) ?? null, situacao, registro[0]],
  historico: ([ocorrencia, motivo, decisao, quando]) => [ocorrencia, motivo[0], null, decisao, quando[0]],
}
const DO_ARQUIVO = {
  pendentes: (l) => [principal(l), l['Motivo do alerta'], l.Conta ? `Conta #${l.Conta.slice(0, 8)}` : null, [l['Situação'] || '—'], diaDaTela(l['Data do alerta ou do registro'])],
  historico: (l) => [principal(l), l['Motivo do alerta'], null, [l['Decisão']], diaDaTela(l['Data da decisão'])],
}
const principal = (l) => (l.Protocolo ? [l.Categoria, `${l.Protocolo} · ${l.Bairro}`] : [l.Conta === 'Conta excluída' ? l.Conta : `Conta #${l.Conta.slice(0, 8)}`, l.Apelido || 'Sem ocorrência ligada'])
const comoObjetos = ([cabecalho, ...dados]) => dados.map((l) => Object.fromEntries(cabecalho.map((c, i) => [c, l[i]])))

const emOrdem = (o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1)))

// Baixa o CSV e o JSON do que está à vista e confere nome, colunas, linhas, aviso e rastro. → as linhas do CSV, como objetos.
async function osDoisArquivos(page, { nome, area, tipo, colunas, total, quem, arquivo, cabecalho, filtros }) {
  const csv = await baixarPelaTela(page, { formato: 'csv' })
  const linhas = lerCSV(csv.bytes)
  igual(`${nome}: nome, colunas e total`, [csv.nome, linhas[0], linhas.length - 1], [`${arquivo}.csv`, colunas, total])
  igual(`${nome}: aviso`, csv.aviso, `Exportação preparada · ${total} ${total === 1 ? 'linha' : 'linhas'}`)
  const o = ultimaExportacao()
  igual(`${nome}: as fases, quem e o quê`, [o.fases, o.atores, o.linhas, o.area, o.tipo, o.formato], [['solicitada', 'concluida'], [quem], total, area, tipo, 'csv'])
  igual(`${nome}: a auditoria guarda a escolha, e da busca só que houve`, o.filtros.map(emOrdem), [emOrdem(filtros)])
  const json = await baixarPelaTela(page, { formato: 'json' })
  const j = JSON.parse(json.bytes.toString('utf8'))
  igual(`${nome}: no JSON, só o que se escolheu`, [json.nome, Object.fromEntries(Object.entries(j).filter(([k]) => k !== 'dados'))], [`${arquivo}.json`, cabecalho])
  igual(`${nome}: CSV e JSON iguais, fora o apóstrofo`, linhas.slice(1).map((l) => l.map(semApostrofo)), j.dados.map((l) => Object.values(l).map((v) => String(comoCelula(v)))))
  conferir(`${nome}: nenhum e-mail`, !csv.bytes.toString('utf8').includes('@teste.local'))
  igual(`${nome}: nenhuma célula de fórmula`, linhas.slice(1).flat().filter((v) => /^[=+\-@\t\r]/.test(v)), [])
  return comoObjetos(linhas)
}
const trocaNoAr = async (page, rpcDela, fazer) => { const r = page.waitForResponse((x) => x.url().endsWith('/rpc/' + rpcDela)); await fazer(); await r; await page.locator('.central:not([aria-busy])').waitFor() }

// Dois cliques em "Baixar arquivo" dão um arquivo; a leitura que cai no meio não dá nenhum.
async function cliquesEFalha(page) {
  let arquivos = 0
  const contarArquivos = () => { arquivos++ }
  page.on('download', contarArquivos)
  const pedidos = () => Number(sqlDescartavel("select count(*) from app.admin_auditoria where acao = 'exportacao' and fase = 'solicitada'"))
  const antes = pedidos()
  await page.locator('#export').click()
  await page.evaluate(() => { const b = document.querySelector('dialog[open] #save'); b.click(); b.click() })
  await page.locator('dialog[open]').waitFor({ state: 'detached' })
  await page.waitForTimeout(300)
  igual('dois cliques: um arquivo e um pedido', [arquivos, pedidos() - antes], [1, 1])
  await page.route('**/rpc/admin_exportar', (rota) => rota.abort())
  await page.locator('#export').click()
  await page.locator('dialog[open] #save').click()
  await page.waitForFunction(() => document.querySelector('.exp-erro')?.textContent)
  await page.unroute('**/rpc/admin_exportar')
  await page.locator('dialog[open] .close').click()
  page.off('download', contarArquivos)
  igual('falha no meio: nenhum arquivo, e falhou na auditoria', [arquivos, ultimaExportacao().fases], [1, ['solicitada', 'falhou']])
}

async function moderacao({ base, contexto }) {
  const { ctx, page } = await contexto('gestao_teste')
  const quem = nomeDoMembro('gestao_teste')
  const COLUNAS_DA_FILA = ['Protocolo', 'Conta', 'Apelido', 'Data do alerta ou do registro', 'Categoria', 'Bairro', 'Situação', 'Motivo do alerta', 'Decisão', 'Data da decisão']
  const listou = (fazer) => trocaNoAr(page, 'admin_fila_listar', fazer)
  const SEM = { aba: 'pendentes', tipo: null, ordem: 'recentes', bairro: null, categoria: null, busca: null }
  const bairro = sqlDescartavel('select p.bairro_id from app.fila_itens() f join public.problemas p on p.id = f.problema_id where p.bairro_id is not null group by 1 order by count(*) desc, 1 limit 1')
  const doBairro = { aba: 'historico' } // o bairro é o de uma decisão que está na tela
  const casos = [
    ['a fila', {}, async () => { await abrir(page, base, 'moderacao') }],
    ['denúncias, as mais antigas', { tipo: 'denuncia', ordem: 'antigas' }, async () => { await listou(() => page.locator('.qcard[data-tipo=denuncia]').click()); await listou(() => page.locator('#qsort').click()) }],
    ['contas', { tipo: 'conta' }, async () => { await listou(() => page.locator('#qsort').click()); await listou(() => page.locator('.qcard[data-tipo=conta]').click()) }],
    ['busca por apelido', { tipo: 'conta', busca: 'vira_noite' }, async () => { await listou(() => page.locator('#qfind').fill('vira_noite')) }],
    ['um bairro', { bairro: Number(bairro) }, async () => { await listou(() => page.locator('#qfind').fill('')); await listou(() => page.locator('.qreset').click()); await listou(() => page.locator('[data-filter=b]').selectOption(bairro)) }],
    ['o histórico', { aba: 'historico' }, async () => { await listou(() => page.locator('[data-filter=b]').selectOption('')); await listou(() => page.locator('[data-aba=historico]').click()) }],
    ['o histórico de um bairro', doBairro, async () => {
      const ligadas = (await page.locator('.central .qtable tbody tr td:first-child small').allTextContents()).filter((t) => /^JO-\d+ · /.test(t) && !t.endsWith('Sem bairro'))
      doBairro.bairro = Number(sqlDescartavel(`select bairro_id from public.problemas where app.protocolo_texto(protocolo) = ${lit(ligadas[0].split(' ')[0])}`))
      await listou(() => page.locator('[data-filter=b]').selectOption(String(doBairro.bairro)))
    }],
  ]
  for (const [nome, escolha, fazer] of casos) {
    await fazer()
    const f = { ...SEM, ...escolha }
    const tela = await linhasDaTela(page)
    conferir(`${nome}: há o que exportar`, tela.length > 0)
    const historico = f.aba === 'historico'
    const [de, ate] = ['2026-11-23', '2026-12-22'] // os últimos 30 dias, com o relógio do cenário
    const periodo = historico ? { de, ate } : {}
    await page.locator('#export').click()
    const frase = await page.locator('dialog[open] p', { hasText: /\S/ }).first().textContent()
    igual(`${nome}: o diálogo diz o que vai`, frase, `${tela.length} ${historico ? (tela.length === 1 ? 'decisão' : 'decisões') + ' de 23/11/2026 a 22/12/2026' : (tela.length === 1 ? 'pendência' : 'pendências') + ' de qualquer data'}. Todos os filtros ativos serão aplicados, incluindo os registros das outras páginas.`)
    await page.locator('dialog[open] .close').click()
    const { busca, ...resto } = f
    const arquivo = await osDoisArquivos(page, {
      nome, area: 'moderacao', tipo: 'fila', quem, total: tela.length, colunas: historico ? COLUNAS_DA_FILA.filter((c) => c !== 'Data do alerta ou do registro') : COLUNAS_DA_FILA,
      arquivo: `juntos-moderacao-fila${historico ? `-${de}_${ate}` : ''}`,
      cabecalho: { ...periodo, aba: f.aba, tipo: f.tipo, bairro: f.bairro ? sqlDescartavel(`select nome from public.bairros where id = ${f.bairro}`) : null, categoria: null, busca, tela: 'moderacao' },
      filtros: { ...resto, ...periodo, protocolo: null, conta: null, com_busca: busca != null },
    })
    const qual = historico ? 'historico' : 'pendentes'
    igual(`${nome}: as linhas da tela, na ordem dela`, arquivo.map((l) => DO_ARQUIVO[qual](l)), tela.map((c) => DA_TELA[qual](c)))
    igual(`${nome}: a decisão só no histórico`, arquivo.every((l) => (historico ? l['Data da decisão'] !== '' : l['Decisão'] === 'Pendente' && l['Data da decisão'] === '')), true)
  }
  // As contas em observação já revisadas não têm arquivo: a tela diz, e nada é pedido.
  await listou(() => page.locator('[data-aba=pendentes]').click())
  await listou(() => page.locator('.qcard[data-tipo=conta]').click())
  await listou(() => page.locator('[data-foco=observadas]').click())
  const antes = rastro()
  await page.locator('#export').click()
  await page.waitForFunction(() => document.querySelector('#toast').textContent === 'Esta lista não tem exportação. Volte às pendências para exportar.')
  igual('em observação sem pendência: sem diálogo e sem pedido', [await page.locator('dialog').count(), rastro()], [0, antes])
  await listou(() => page.locator('[data-foco=observadas]').click())
  await cliquesEFalha(page)
  await ctx.close()
}

async function penalidades({ base, contexto }) {
  const { ctx, page } = await contexto('gestao_teste')
  const quem = nomeDoMembro('gestao_teste')
  const listou = (fazer) => trocaNoAr(page, 'admin_penalidades_listar', fazer)
  // Motivos do cenário que uma planilha leria como fórmula; um deles parece uma variação das Estatísticas.
  const ids = sqlDescartavel("select x.id from app.penalidades x join auth.users u on u.id = x.usuario_id join public.perfis f on f.id = u.id and not f.excluido where u.email::text like 'caso\\_%@teste.local' order by x.encerrada_em is not null, x.id limit 2").split(/\r?\n/)
  const perigosos = ['=HYPERLINK("http://x";"y")', '+30%']
  igual('há penalidade do cenário para cada motivo', ids.length, perigosos.length)
  const motivos = []
  ids.forEach((id, i) => sqlDescartavel(`update app.penalidades set motivo = ${lit(perigosos[i])} where id = ${Number(id)}`))
  const casos = [
    ['as ativas', {}, async () => { await abrir(page, base, 'penalidades') }],
    ['por vencimento', { ordem: 'vencimento' }, async () => { await listou(() => page.locator('#pen-order').selectOption('vencimento')) }],
    ['encerradas', { aba: 'encerradas', ordem: 'vencimento' }, async () => { await listou(() => page.locator('.case-tabs [data-aba=encerradas]').click()) }],
    ['revertidas', { aba: 'revertidas' }, async () => { await listou(() => page.locator('.pen-metrics button', { hasText: 'Revertidas' }).click()); await listou(() => page.locator('#pen-order').selectOption('recentes')) }],
    ['busca no motivo', { busca: 'hyperlink' }, async () => { await listou(() => page.locator('.case-tabs [data-aba=ativas]').click()); await listou(() => page.locator('#pen-search').fill('hyperlink')) }],
  ]
  for (const [nome, escolha, fazer] of casos) {
    await fazer()
    const f = { aba: 'ativas', ordem: 'recentes', busca: null, ...escolha }
    const tela = await linhasDaTela(page)
    conferir(`${nome}: há o que exportar`, tela.length > 0)
    await page.locator('#export').click()
    igual(`${nome}: o diálogo diz o que vai`, await page.locator('dialog[open] p', { hasText: /\S/ }).first().textContent(), `${tela.length} ${tela.length === 1 ? 'penalidade' : 'penalidades'} do filtro atual, em todas as páginas. Inclui motivos e reversões.`)
    await page.locator('dialog[open] .close').click()
    const arquivo = await osDoisArquivos(page, {
      nome, area: 'penalidades', tipo: 'penalidades', quem, total: tela.length, arquivo: 'juntos-penalidades-penalidades',
      colunas: ['Conta', 'Apelido', 'Penalidade', 'Motivo', 'Aplicada em', 'Fim previsto', 'Situação', 'Revertida em', 'Motivo da reversão'],
      cabecalho: { aba: f.aba, busca: f.busca, tela: 'penalidades' }, filtros: { aba: f.aba, ordem: f.ordem, conta: null, com_busca: f.busca != null },
    })
    igual(`${nome}: as linhas da tela, na ordem dela`, arquivo.map((l) => [`Conta #${l.Conta.slice(0, 8)}`, momentoDaTela(l['Aplicada em']), l.Penalidade, semApostrofo(l.Motivo)]), tela.map(([conta, pena, motivo]) => [conta[0], conta[1], pena[0], motivo[0]]))
    igual(`${nome}: banimento sem prazo, suspensão com ele; reversão só nas revertidas`, arquivo.filter((l) => (l.Penalidade === 'Banimento') !== (l['Fim previsto'] === 'Sem prazo') || (l['Situação'] === 'Revertida') !== (l['Revertida em'] !== '')), [])
    if (f.aba === 'ativas') igual(`${nome}: o vencimento é o da tela`, arquivo.map((l) => (l['Fim previsto'] === 'Sem prazo' ? 'Sem vencimento' : momentoDaTela(l['Fim previsto']))), tela.map((c) => c[3][1]))
    motivos.push(...arquivo.map((l) => l.Motivo))
  }
  igual('motivo que parece fórmula, ou variação: com apóstrofo', perigosos.filter((m) => !motivos.includes("'" + m) || motivos.includes(m)), [])
  await cliquesEFalha(page)
  await ctx.close()
}

// A letra de Exportar é de cada área: a conta da Moderação lê as duas telas e não exporta nenhuma.
async function moderacaoNegada({ base, contexto }) {
  const { ctx, page } = await contexto('moderacao_teste')
  const antes = rastro()
  for (const [area, tipo] of [['moderacao', 'fila'], ['penalidades', 'penalidades']]) {
    await abrir(page, base, area)
    await page.locator('.central .qtable tbody tr').first().waitFor()
    igual(`${area}: a tela abre, sem o botão`, await page.locator('#export').isVisible(), false)
    const p_operacao = randomUUID()
    const pedido = await rpc(page, 'admin_exportacao_registrar', { p_operacao, p_area: area, p_tipo: tipo, p_formato: 'csv', p_filtros: {}, p_fase: 'solicitada', p_linhas: null })
    const lido = await rpc(page, 'admin_exportar', { p_operacao, p_area: area, p_tipo: tipo, p_pagina: 1, p_tamanho: PAGINA })
    igual(`${area}: registrar e ler negados, sem rastro`, [pedido.erro, lido.erro, rastro()], ['sem_permissao', 'sem_permissao', antes])
  }
  await ctx.close()
}

// O acesso retirado com o diálogo aberto, antes do clique ou no meio da leitura: o servidor recusa, nada é entregue, o painel se atualiza, e a
// auditoria só tem o que foi registrado enquanto a conta podia ("falhou" também pede a letra).
async function exportarRetirado({ base, contexto }) {
  const { ctx, page } = await contexto('gestao_teste')
  const dele = "membro_id = (select id from app.admin_equipe where email = 'gestao_teste@teste.local')"
  const permissoes = () => sqlDescartavel(`select json_agg(p order by area) from app.admin_permissoes p where ${dele}`)
  const antes = permissoes()
  const devolver = () => sqlDescartavel(`begin; delete from app.admin_permissoes where ${dele}; insert into app.admin_permissoes select * from json_populate_recordset(null::app.admin_permissoes, ${lit(antes)}); commit;`)
  let arquivos = 0
  page.on('download', () => { arquivos++ })
  const semExportar = (area) => `update app.admin_permissoes set exportar = false where ${dele} and area = '${area}'`
  const casos = [
    ['moderacao', 'a letra Exportar', semExportar('moderacao')],
    ['moderacao', 'a leitura de Ocorrências', `delete from app.admin_permissoes where ${dele} and area = 'lista'`],
    ['penalidades', 'a letra Exportar', semExportar('penalidades')],
  ]
  try {
    for (const [area, oQue, tirar] of casos) {
      for (const noMeio of [false, true]) {
        const nome = `${area}, sem ${oQue} ${noMeio ? 'no meio da leitura' : 'com o diálogo aberto'}`
        await abrir(page, base, area)
        await page.locator('.central .qtable tbody tr').first().waitFor()
        await page.locator('#export').click()
        await page.locator('dialog[open] #save').waitFor()
        const rastroAntes = rastro()
        if (noMeio) await page.route('**/rpc/admin_exportar', (rota) => { sqlDescartavel(tirar); return rota.continue() })
        else sqlDescartavel(tirar)
        const recusa = page.waitForResponse((r) => r.url().endsWith(noMeio ? '/rpc/admin_exportar' : '/rpc/admin_exportacao_registrar'))
        await page.locator('dialog[open] #save').click()
        const r = await recusa
        igual(`${nome}: o servidor recusa`, [r.ok(), (await r.json()).message], [false, 'sem_permissao'])
        await page.waitForFunction(() => !document.querySelector('dialog') && document.querySelector('aside nav a.active') && document.querySelector('#export')?.hidden)
        await page.waitForTimeout(500)
        // Sem Ocorrências, a Moderação redesenhada pede os nomes dos bairros, é recusada também, e o aviso dela fica por último.
        igual(`${nome}: o diálogo fecha, o botão some e a tela diz`, await page.locator('#toast').textContent(), oQue.includes('Ocorrências') ? 'Seu acesso mudou. O painel foi atualizado.' : 'Você não tem permissão para fazer isso.')
        igual(`${nome}: nenhum arquivo`, arquivos, 0)
        if (noMeio) igual(`${nome}: a auditoria só tem o pedido, de quando podia`, ultimaExportacao().fases, ['solicitada'])
        else igual(`${nome}: nenhuma operação nem auditoria`, rastro(), rastroAntes)
        await page.unroute('**/rpc/admin_exportar')
        devolver()
      }
    }
  } finally { devolver() }
  igual('as permissões voltaram', permissoes(), antes)
  await ctx.close()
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

async function negada({ ctx, page }, base, perfil, areas) {
  em(perfil)
  const antes = rastro()
  for (const area of areas) {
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
    const so = process.argv.slice(2)
    if (so.some((p) => !PARTES.includes(p))) throw new ErroCurto(`Partes: ${PARTES.join(', ')}`)
    const r = await e7(so)
    console.log(`E7: ${r.total} conferências, ${r.falhas.length} falhas. ${JSON.stringify(r.porParte)}`)
    if (r.falhas.length) throw new ErroCurto('E7 reprovou.')
  })
}
