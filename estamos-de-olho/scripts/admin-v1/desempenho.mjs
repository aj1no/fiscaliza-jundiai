// admin-v1:desempenho medir|respostas|planos|resumo — quanto custa cada leitura do painel na pilha descartável, com o relógio fixo
// em 22/12/2026 15h30 (o da semente) e pela API, com a sessão em aal2 de uma conta da equipe de teste, nunca como dono do banco.
//   medir <rótulo>      p50, p95, linhas e tamanho de cada chamada; grava docs/admin-v1/provas/explain/tempos-<rótulo>.json
//   respostas <arquivo> md5 da resposta de cada chamada, com mais filtros: o mesmo arquivo antes e depois de uma reescrita prova a
//                       igualdade. Com o arquivo já gravado, compara e falha na primeira diferença.
//   planos <rótulo>     EXPLAIN (ANALYZE, BUFFERS) das consultas de dentro das funções que pesam, em planos-<rótulo>.txt
//   resumo              junta os arquivos "antes" e "depois" do volume em resumo.md; não usa o banco
// "-- --so=texto" limita as chamadas às que têm o texto no nome. Volume: admin-v1:volume.
// Os arquivos gravados não levam id, credencial nem caminho.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { entrar, lerContas } from './previa.mjs'
import { comLimpeza, ehPrincipal, ErroCurto, lerAmbiente, lit, RAIZ, rodar, sqlDescartavel } from './comum.mjs'
import { AGORA_FIXA, porRelogio, relogioFixado } from './relogio.mjs'
import { comVolume, CONTA_GRANDE } from './volume.mjs'

const PASTA = join(RAIZ, 'docs', 'admin-v1', 'provas', 'explain')
const ANO = { de: '2025-12-23', ate: '2026-12-22' }
const MES = { de: '2026-11-23', ate: '2026-12-22' }
const METADE = { de: '2026-06-23', ate: '2026-12-22' }
export const percentil = (v, p) => [...v].sort((a, b) => a - b)[Math.max(0, Math.ceil(v.length * p) - 1)]

// Os Relatórios recebem listas de bairros e de categorias.
const doRelatorio = ({ bairro, categoria, ...f }) => ({ ...f, ...(bairro ? { bairros: [bairro] } : {}), ...(categoria ? { categorias: [categoria] } : {}) })

// O que as chamadas precisam saber do banco: ids escolhidos sempre do mesmo jeito.
function alvos() {
  return JSON.parse(sqlDescartavel(`select json_build_object(
    'conta', (select id from public.perfis where apelido = ${lit(comVolume() ? CONTA_GRANDE : 'conta_7')}),
    'comum', (select id from public.perfis where apelido = 'conta_7'),
    'bairro', (select bairro_id from public.problemas group by 1 order by count(*) desc, 1 limit 1),
    'problema', (select id from public.problemas where status = 'resolvido' order by protocolo desc limit 1),
    'aberto', (select id from public.problemas where status = 'aberto' and not em_analise order by protocolo desc limit 1),
    'protocolo', (select protocolo from public.problemas order by protocolo offset 500 limit 1),
    'item_problema', (select item from app.fila_itens() where tipo = 'validacao' order by item limit 1),
    'item_conta', (select item from app.fila_itens() where tipo = 'conta' order by item limit 1),
    'item_fraude', (select item from app.fila_itens() where tipo = 'fraude' order by item limit 1),
    'item_denuncia', (select item from app.fila_itens() where tipo = 'denuncia' order by item limit 1),
    'na_fila', (select problema_id from app.fila_itens() where problema_id is not null order by tipo <> 'fraude', item limit 1),
    'decisao', (select id from app.admin_auditoria where acao in ('aprovacao', 'recusa') order by id desc limit 1)
  )`))
}

// [nome, função, argumentos, conta]. A última página é pedida pelo total que a primeira devolve.
function chamadas(a, { variadas = false } = {}) {
  const c = []
  const mais = (nome, rpc, args = {}, { conta = 'dono_teste', ultima = null, extra = false } = {}) => { if (!extra || variadas) c.push({ nome, rpc, args, conta, ultima }) }
  const filtros = [['ano', ANO], ['30 dias', MES]]
  const extras = [['ano, um bairro', { ...ANO, bairro: a.bairro }], ['ano, buraco', { ...ANO, categoria: 'buraco' }], ['6 meses', METADE], ['ano, só resolvidos', { ...ANO, situacao: 'resolvido' }], ['30 dias, expirados de um bairro', { ...MES, bairro: a.bairro, situacao: 'expirado' }], ['um dia', { de: '2026-12-10', ate: '2026-12-10' }]]
  for (const [f, v] of [...filtros, ...extras]) {
    const o = { extra: extras.some(([e]) => e === f) }
    mais(`Visão geral · indicadores · ${f}`, 'admin_painel_geral', { p_filtros: v }, o)
    mais(`Visão geral · série por dia · ${f}`, 'admin_painel_serie', { p_filtros: v, p_passo: 1 }, o)
    mais(`Visão geral · série por semana · ${f}`, 'admin_painel_serie', { p_filtros: v, p_passo: 7 }, { extra: true })
    mais(`Visão geral · últimas · ${f}`, 'admin_painel_ultimas', { p_filtros: v, p_ordem: 'registro', p_dir: -1 }, o)
    mais(`Visão geral · últimas por bairro · ${f}`, 'admin_painel_ultimas', { p_filtros: v, p_ordem: 'bairro', p_dir: 1, p_limite: 20 }, { extra: true })
    mais(`Mapa · pontos · ${f}`, 'admin_mapa_pontos', { p_filtros: v }, o)
    mais(`Mapa · bairros · ${f}`, 'admin_mapa_bairros', { p_filtros: v, p_area: 'mapa' }, o)
    mais(`Mapa · matriz · ${f}`, 'admin_matriz_bairro_categoria', { p_filtros: v }, o)
    mais(`Estatísticas · painel · ${f}`, 'admin_estatisticas', { p_filtros: v, p_referencia: null, p_passo: 7 }, o)
    mais(`Estatísticas · horários · ${f}`, 'admin_estatisticas_horarios', { p_filtros: v, p_referencia: null }, o)
    for (const raio of [10, 25, 50, 100]) mais(`Recorrências · raio ${raio} m · ${f}`, 'admin_recorrencias', { p_filtros: v, p_raio: raio, p_escopo: 'dentro', p_ordem: 'recentes', p_pagina: 1, p_tamanho: 40 }, { extra: o.extra || raio !== 50 && raio !== 100 })
    mais(`Relatórios · todas as seções · ${f}`, 'admin_relatorio_dados', { p_filtros: doRelatorio(v), p_secoes: ['overview', 'map', 'trend', 'categories', 'districts', 'compare', 'hours'] }, o)
  }
  mais('Mapa · contornos', 'admin_bairros_contornos')
  mais('Recorrências · todas, perto, última página · ano', 'admin_recorrencias', { p_filtros: ANO, p_raio: 50, p_escopo: 'todos', p_ordem: 'perto', p_pagina: 1, p_tamanho: 40 }, { ultima: 40 })
  mais('Recorrências · candidatos de uma', 'admin_recorrencia_candidatos', { p_problema: a.aberto })
  mais('Relatórios · só bairros · ano', 'admin_relatorio_dados', { p_filtros: ANO, p_secoes: ['districts'] })

  // ===== ocorrências =====
  const lista = (nome, filtro, { ordem = 'registro', dir = -1, tamanho = 50, ...o } = {}) =>
    mais(`Ocorrências · ${nome}`, 'admin_ocorrencias_listar', { p_filtros: filtro, p_ordem: ordem, p_dir: dir, p_pagina: 1, p_tamanho: tamanho }, { ...o, ...(o.ultima ? { ultima: tamanho } : {}) })
  for (const [f, v] of [...filtros, ...extras]) lista(f, v, { extra: extras.some(([e]) => e === f) })
  lista('ano, última página', ANO, { ultima: true })
  for (const ordem of ['apoios', 'duracao', 'categoria', 'local', 'situacao']) lista(`ano, por ${ordem}`, ANO, { ordem, extra: !['apoios', 'duracao'].includes(ordem) })
  for (const ordem of ['apoios', 'duracao', 'local']) lista(`30 dias, por ${ordem}, crescente`, MES, { ordem, dir: 1, extra: true })
  lista('ano, busca por texto', { ...ANO, busca: 'número 12' })
  lista('ano, busca sem resultado', { ...ANO, busca: 'zzzz' })
  lista('ano, busca com acento e maiúscula', { ...ANO, busca: 'ILUMINAÇÃO' }, { extra: true })
  lista('30 dias, busca por texto', { ...MES, busca: 'número 12' })
  lista('busca por protocolo', { ...MES, busca: 'JO-' + a.protocolo })
  for (const exibir of ['acompanhadas', 'com_foto', 'sinalizadas']) lista(`ano, ${exibir}`, { ...ANO, exibir }, { extra: exibir === 'acompanhadas' })
  lista('30 dias, sinalizadas', { ...MES, exibir: 'sinalizadas' }, { extra: true })
  lista('ano, recusadas', { ...ANO, aba: 'recusado' }, { extra: true })
  lista('ano, 15 dias sem resolução', { ...ANO, dias_sem_resolucao: '15' }, { extra: true })
  lista('ano, quem não lê a Moderação', ANO, { conta: 'consulta_teste' })
  lista('ano, sinalizadas, quem não lê a Moderação', { ...ANO, exibir: 'sinalizadas' }, { conta: 'consulta_teste', extra: true })
  mais('Ocorrências · vizinhas · ano', 'admin_ocorrencia_vizinhas', { p_filtros: ANO, p_ordem: 'registro', p_dir: -1, p_problema: a.aberto })
  mais('Ocorrências · vizinhas por apoios · ano', 'admin_ocorrencia_vizinhas', { p_filtros: ANO, p_ordem: 'apoios', p_dir: -1, p_problema: a.aberto }, { extra: true })
  mais('Ficha · fora da fila', 'admin_ocorrencia_ficha', { p_problema: a.problema })
  mais('Ficha · na fila', 'admin_ocorrencia_ficha', { p_problema: a.na_fila })
  mais('Ficha · quem não lê a Moderação', 'admin_ocorrencia_ficha', { p_problema: a.na_fila }, { conta: 'consulta_teste' })

  // ===== moderação e penalidades =====
  const fila = (nome, filtro, { aba = 'pendentes', tipo = null, ordem = 'recentes', ...o } = {}) =>
    mais(`Moderação · ${nome}`, 'admin_fila_listar', { p_filtros: filtro, p_aba: aba, p_tipo: tipo, p_ordem: ordem, p_pagina: 1 }, { ...o, ...(o.ultima ? { ultima: 10 } : {}) })
  fila('fila', {})
  fila('fila, última página', {}, { ultima: true })
  for (const tipo of ['validacao', 'conta', 'denuncia', 'fraude']) for (const ordem of ['recentes', 'antigas']) fila(`fila, só ${tipo}, ${ordem}`, {}, { tipo, ordem, extra: true })
  for (const tipo of ['conta', 'fraude']) fila(`fila, só ${tipo}, última página`, {}, { tipo, ultima: true, extra: true })
  fila('fila, busca', { busca: 'atuação' })
  fila('fila, busca por deslocamento', { busca: 'deslocamento' }, { extra: true })
  fila('fila, busca por conta', { busca: '#' + a.conta.slice(0, 2) }, { extra: true })
  fila('fila, um bairro e uma categoria', { bairro: a.bairro, categoria: 'buraco' }, { extra: true })
  fila('histórico · ano', ANO, { aba: 'historico' })
  fila('histórico · ano, última página', ANO, { aba: 'historico', ultima: true })
  fila('histórico · ano, busca', { ...ANO, busca: 'conferidas' }, { aba: 'historico' })
  mais('Moderação · contagem do menu', 'admin_fila_contagem', { p_filtros: {} })
  mais('Moderação · contas em observação', 'admin_contas_em_observacao', { p_pagina: 1 })
  for (const k of ['problema', 'conta', 'fraude', 'denuncia']) if (a['item_' + k]) mais(`Moderação · detalhe · ${k}`, 'admin_sinal_detalhe', { p_item: a['item_' + k] })
  mais('Moderação · atividade da conta grande', 'admin_conta_atividade', { p_usuario: a.conta, p_grupo: 'tudo', p_dias: 365 })
  mais('Moderação · trechos de um dia', 'admin_conta_trechos', { p_usuario: a.conta, p_dia: '2026-12-10' })
  for (const aba of ['ativas', 'encerradas', 'revertidas']) mais(`Penalidades · ${aba}`, 'admin_penalidades_listar', { p_filtros: { aba }, p_pagina: 1 }, { extra: aba === 'revertidas' })
  mais('Penalidades · encerradas, busca', 'admin_penalidades_listar', { p_filtros: { aba: 'encerradas', busca: 'repetidos' }, p_pagina: 1 })
  mais('Ficha · devolução', 'admin_devolucao_ocorrencia', { p_problema: a.problema })

  // ===== comunidade =====
  const comunidade = (nome, filtro, { ordem = 'recente', ...o } = {}) =>
    mais(`Comunidade · ${nome}`, 'admin_comunidade_listar', { p_filtros: filtro, p_ordem: ordem, p_pagina: 1 }, { ...o, ...(o.ultima ? { ultima: 10 } : {}) })
  comunidade('lista', {})
  comunidade('lista, última página', {}, { ultima: true })
  for (const ordem of ['participativos', 'emblemas', 'penalidades']) comunidade(`lista, por ${ordem}`, {}, { ordem, extra: ordem !== 'participativos' })
  comunidade('busca', { busca: 'conta_1' })
  comunidade('um bairro', { bairro: a.bairro })
  for (const situacao of ['regular', 'em_analise', 'em_observacao', 'suspensa', 'banida']) comunidade(`só ${situacao}`, { situacao }, { extra: situacao !== 'em_analise' })
  mais('Comunidade · resumo', 'admin_comunidade_resumo')
  mais('Comunidade · bairros', 'admin_comunidade_bairros')
  mais('Comunidade · distribuição de emblemas', 'admin_distribuicao_emblemas')
  mais('Comunidade · perfil da conta grande', 'admin_perfil', { p_usuario: a.conta })
  mais('Comunidade · perfil comum', 'admin_perfil', { p_usuario: a.comum })
  mais('Comunidade · perfil, quem não lê a Moderação', 'admin_perfil', { p_usuario: a.comum }, { conta: 'consulta_teste' })
  mais('Comunidade · atividades da conta grande, última página', 'admin_perfil_atividades', { p_usuario: a.conta, p_tipo: 'tudo', p_pagina: 1 }, { ultima: 20 })
  mais('Comunidade · emblemas da conta grande', 'admin_perfil_emblemas', { p_usuario: a.conta })

  // ===== histórico =====
  const auditoria = (nome, filtro, o = {}) => mais(`Histórico · ${nome}`, 'admin_auditoria_listar', { p_filtros: filtro, p_pagina: 1, p_tamanho: 10 }, { ...o, ...(o.ultima ? { ultima: 10 } : {}) })
  auditoria('tudo', { periodo: 'tudo' })
  auditoria('tudo, última página', { periodo: 'tudo' }, { ultima: true })
  auditoria('30 dias', { periodo: '30' })
  auditoria('aprovações e recusas', { periodo: 'tudo', acao: ['aprovacao', 'recusa'] })
  auditoria('busca por texto', { periodo: 'tudo', busca: 'conferidas' })
  auditoria('busca sem resultado', { periodo: 'tudo', busca: 'zzzz' })
  auditoria('busca com acento', { periodo: '30', busca: 'AÇÕES' }, { extra: true })
  auditoria('busca por protocolo', { periodo: 'tudo', busca: 'JO-' + a.protocolo })
  auditoria('busca pelo número do protocolo', { periodo: 'tudo', busca: String(a.protocolo) }, { extra: true })
  auditoria('busca por conta', { periodo: 'tudo', busca: '#' + a.conta.slice(0, 3) })
  auditoria('busca por pedaço de id', { periodo: 'tudo', busca: a.comum.slice(4, 8) }, { extra: true })
  mais('Histórico · sequência das decisões', 'admin_auditoria_decisoes', { p_filtros: { periodo: 'tudo' } })
  mais('Histórico · sequência, com busca', 'admin_auditoria_decisoes', { p_filtros: { periodo: 'tudo', busca: 'conferidos' } })
  if (a.decisao) {
    mais('Histórico · ficha de uma decisão', 'admin_auditoria_ficha', { p_auditoria: a.decisao })
    mais('Histórico · detalhe', 'admin_auditoria_item', { p_id: a.decisao })
  }

  // ===== configurações e menu =====
  mais('Configurações · ler', 'admin_config_ler')
  mais('Configurações · metas', 'admin_metas_ler')
  mais('Configurações · histórico', 'admin_config_historico')
  mais('Configurações · métricas das perguntas', 'admin_metricas_perguntas', { p_dias: 30 })
  mais('Configurações · impacto de um emblema', 'admin_config_impacto', { p_metas: 'um' })
  mais('Configurações · impacto dos 12 emblemas', 'admin_config_impacto', { p_metas: 'todos' })
  for (const v of [2, 4]) mais(`Configurações · prévia do conserto com ${v}`, 'admin_config_previa_conserto', { p_valor: v }, { extra: v === 4 })
  mais('Equipe · listar', 'admin_equipe_listar')
  mais('Entrada · sessão', 'admin_sessao')

  // ===== exportações: uma página do meio e, em medir, o arquivo inteiro =====
  const tipos = { geral: ['all', 'matrix', 'd', 'c', 'b'], lista: ['all', 'matrix', 'd', 'c', 'b'], comunidade: ['diretorio'], moderacao: ['fila'], penalidades: ['penalidades'], estatisticas: ['insight', 'insight-groups', 'insight-days', 'insight-hours', 'insight-points', 'all'], relatorios: ['ocorrencias'] }
  for (const [area, ts] of Object.entries(tipos)) for (const tipo of ts) {
    const pesada = ['all', 'diretorio', 'fila', 'insight-points', 'ocorrencias'].includes(tipo)
    const filtro = FILTRO_EXPORTAR[area]?.(tipo) ?? ANO
    c.push({ nome: `Exportação · ${area} · ${tipo}`, rpc: 'admin_exportar', args: { p_area: area, p_tipo: tipo, p_tamanho: tipo === 'ocorrencias' ? 10000 : 1000 }, conta: 'dono_teste', exportar: filtro, extra: !pesada && !['matrix', 'b'].includes(tipo) })
  }
  return variadas ? c : c.filter((x) => !x.extra)
}
// Os filtros que a tela manda ao registrar a exportação de cada área.
const FILTRO_EXPORTAR = {
  comunidade: () => ({}), moderacao: () => ({ aba: 'pendentes' }), penalidades: () => ({ aba: 'encerradas' }),
  estatisticas: (t) => t === 'all' ? ANO : t === 'insight-points' ? { ...ANO, tema: 'prazo' } : ANO,
}

// As metas de agora com a quantidade de cada nível um pouco maior: em um emblema ou em todos.
export const metasMudadas = (metas, quais) => metas.filter((m) => !m.unica).slice(0, quais === 'um' ? 1 : undefined)
  .map((m) => ({ codigo: m.codigo, niveis: m.niveis.map((n) => ({ q: n.q + 1, v: n.v })) }))

const HORA = 50 * 60 * 1000
function criarCliente() {
  const a = lerAmbiente()
  const contas = lerContas()
  const sessoes = new Map()
  async function token(nome) {
    const s = sessoes.get(nome)
    if (s && Date.now() - s.em < HORA) return s.token
    const nova = await entrar(contas[nome])
    sessoes.set(nome, { token: nova.access_token, em: Date.now() })
    return nova.access_token
  }
  // Devolve { ms, texto, status }: o tempo vai do pedido ao último byte da resposta.
  return async function chamar(rpc, args, conta = 'dono_teste') {
    const t = await token(conta)
    const inicio = performance.now()
    const r = await fetch(`${a.api_url}/rest/v1/rpc/${rpc}`, {
      method: 'POST', headers: { apikey: a.anon_key, authorization: `Bearer ${t}`, 'content-type': 'application/json' }, body: JSON.stringify(args),
    })
    const texto = await r.text()
    return { ms: performance.now() - inicio, texto, status: r.status }
  }
}
const certa = (r, nome) => {
  if (r.status >= 300) throw new ErroCurto(`${nome}: ${r.status} ${r.texto.slice(0, 200)}`)
  return r.texto ? JSON.parse(r.texto) : null
}

// Uma linha é um item da lista que a resposta traz; em resposta sem lista, 1.
const LISTAS = ['itens', 'linhas', 'pontos', 'pares', 'features', 'candidatos', 'relatos', 'serie']
export function linhasDe(v) {
  if (Array.isArray(v)) return v.length
  for (const k of LISTAS) if (Array.isArray(v?.[k])) return v[k].length
  return v?.mapa?.pontos?.length ?? 1
}

// Os argumentos de verdade: a página do meio de uma exportação registrada, a última página de uma lista e as metas mudadas.
async function argumentos(chamar, c) {
  if (c.exportar) {
    const args = { ...c.args, p_operacao: crypto.randomUUID() }
    certa(await chamar('admin_exportacao_registrar', { p_operacao: args.p_operacao, p_area: args.p_area, p_tipo: args.p_tipo, p_formato: 'csv', p_filtros: c.exportar, p_fase: 'solicitada', p_linhas: null }, c.conta), c.nome)
    c.paginas = certa(await chamar(c.rpc, { ...args, p_pagina: 1 }, c.conta), c.nome).paginas
    return { ...args, p_pagina: Math.max(1, Math.ceil(c.paginas / 2)) }
  }
  if (typeof c.args.p_metas === 'string') return { p_metas: metasMudadas(certa(await chamar('admin_metas_ler', {}), c.nome).metas, c.args.p_metas) }
  if (c.ultima) {
    const r = certa(await chamar(c.rpc, c.args, c.conta), c.nome)
    return { ...c.args, p_pagina: Math.max(1, Math.ceil(r.total / c.ultima)) }
  }
  return c.args
}

// ===== medir =====
const VEZES = 20
const inteiro = (x) => Math.round(x)
async function medir(rotulo, filtro) {
  const chamar = criarCliente()
  const tempos = []
  for (const c of chamadas(alvos()).filter(filtro)) {
    const linha = { nome: c.nome, funcao: c.rpc }
    try {
      const args = await argumentos(chamar, c)
      const primeira = await chamar(c.rpc, args, c.conta)
      const v = certa(primeira, c.nome)
      const ms = []
      const vezes = primeira.ms > 3000 ? 5 : primeira.ms > 1000 ? 10 : VEZES
      for (let i = 0; i < vezes; i++) { const r = await chamar(c.rpc, args, c.conta); certa(r, c.nome); ms.push(r.ms) }
      Object.assign(linha, { p50: inteiro(percentil(ms, 0.5)), p95: inteiro(percentil(ms, 0.95)), vezes, linhas: linhasDe(v), kb: Math.round(Buffer.byteLength(primeira.texto) / 102.4) / 10 })
      if (c.exportar && c.paginas > 1) {
        const inicio = performance.now()
        for (let p = 1; p <= c.paginas; p++) certa(await chamar(c.rpc, { ...args, p_pagina: p }, c.conta), c.nome)
        Object.assign(linha, { paginas: c.paginas, arquivo_inteiro_s: Math.round((performance.now() - inicio) / 100) / 10 })
      }
    } catch (e) {
      if (!(e instanceof ErroCurto)) throw e
      linha.erro = e.message.includes('57014') ? 'passou do limite de tempo' : e.message.replace(c.nome + ': ', '').replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, '<id>')
    }
    tempos.push(linha)
    console.log(`${linha.nome}: ${linha.erro ?? `p50 ${linha.p50} ms, p95 ${linha.p95} ms, ${linha.linhas} linhas, ${linha.kb} KB${linha.paginas ? `, ${linha.paginas} páginas em ${linha.arquivo_inteiro_s} s` : ''}`}`)
  }
  const dados = JSON.parse(sqlDescartavel("select json_build_object('ocorrencias', (select count(*) from public.problemas), 'relatos', (select count(*) from public.relatos), 'contas', (select count(*) from public.perfis), 'pendencias', (select count(*) from app.fila_itens()), 'funcoes_novas', to_regprocedure('app.admin_lista_posicoes(jsonb,uuid,text,int)') is not null)"))
  mkdirSync(PASTA, { recursive: true })
  writeFileSync(join(PASTA, `tempos-${rotulo}.json`), JSON.stringify({ relogio: AGORA_FIXA, base: dados, tempos }, null, 1) + '\n')
  const acima = tempos.filter((t) => t.erro || t.p95 >= 500)
  console.log(`${tempos.length} chamadas; ${acima.length} com p95 de 500 ms ou mais ou com erro.`)
}

// ===== por dentro do banco (respostas e planos): a mesma função, com o papel e a sessão da conta, numa transação desfeita =====
const valor = (v) => (v === null ? 'null' : Array.isArray(v) && v.every((x) => typeof x === 'string') ? `array[${v.map(lit).join(', ')}]::text[]`
  : typeof v === 'object' ? `${lit(JSON.stringify(v))}::jsonb` : typeof v === 'number' ? String(v) : lit(v))
function emSql(c, ids, metas) {
  const sessao = `set local role authenticated; select set_config('request.jwt.claims', ${lit(JSON.stringify({ sub: ids[c.conta], role: 'authenticated', aal: 'aal2' }))}, true) \\g /dev/null\n`
  const args = { ...c.args, ...(typeof c.args.p_metas === 'string' ? { p_metas: metasMudadas(metas, c.args.p_metas) } : {}) }
  const pedido = (pagina) => `public.${c.rpc}(${Object.entries({ ...args, ...(pagina ? { p_pagina: 0 } : {}) }).map(([k, v]) => `${k} => ${k === 'p_pagina' && pagina ? pagina : k === 'p_valor' ? `'${v}'::jsonb` : valor(v)}`).join(', ')})`
  if (c.exportar) {
    args.p_operacao = '00000000-0000-4000-8000-000000000001'
    const registrar = `select public.admin_exportacao_registrar(${lit(args.p_operacao)}, ${lit(args.p_area)}, ${lit(args.p_tipo)}, 'csv', ${valor(c.exportar)}, 'solicitada', null) \\g /dev/null\n`
    const paginas = `(select (${pedido('1')}->>'paginas')::int)`
    return { antes: sessao + registrar, chamadas: [pedido('1'), pedido(`greatest(1, ${paginas} / 2)`), pedido(`greatest(1, ${paginas})`)], uma: pedido('1') }
  }
  const r = c.ultima ? pedido(`greatest(1, ceil((${pedido('1')}->>'total')::numeric / ${c.ultima}))::int`) : pedido()
  return { antes: sessao, chamadas: [r], uma: r }
}
const daEquipe = () => JSON.parse(sqlDescartavel("select json_object_agg(split_part(email::text, '@', 1), usuario_id) from app.admin_equipe where usuario_id is not null"))
const metasDeAgora = () => JSON.parse(sqlDescartavel('select app.metas_atuais()'))

function respostas(arquivo, filtro) {
  const [ids, metas] = [daEquipe(), metasDeAgora()]
  const antes = existsSync(arquivo) ? JSON.parse(readFileSync(arquivo, 'utf8')) : null
  const agora = {}
  const diferentes = []
  for (const c of chamadas(alvos(), { variadas: true }).filter(filtro)) {
    const q = emSql(c, ids, metas)
    // uma recusa também é uma resposta: conta a mensagem
    agora[c.nome] = q.chamadas.map((s) => {
      let r
      try { r = sqlDescartavel(`begin;\n${q.antes}select ${s}::text;\nrollback;`) } catch (e) { r = e.message; console.log(`recusada: ${c.nome}: ${e.message}`) }
      return createHash('md5').update(r).digest('hex')
    }).join(' ')
    const igual = !antes || antes[c.nome] === agora[c.nome]
    if (!igual) diferentes.push(c.nome)
    if (antes) console.log(`${igual ? 'igual' : 'DIFERENTE'}: ${c.nome}`)
  }
  if (!antes) writeFileSync(arquivo, JSON.stringify(agora, null, 1) + '\n')
  console.log(`${Object.keys(agora).length} chamadas ${antes ? `comparadas, ${diferentes.length} diferentes` : 'gravadas'}.`)
  if (diferentes.length) throw new ErroCurto('A resposta mudou: ' + diferentes.join('; '))
}

// Os planos mais demorados de uma chamada. Da consulta fica o começo, para achá-la na função; o resto dela está na migração.
const PLANOS = 6
export function maioresPlanos(saida) {
  return saida.split(/^(?=LOG:  duration: )/m).filter((p) => p.startsWith('LOG:')).map((p) => ({ ms: Number(p.match(/duration: ([\d.]+)/)[1]), p }))
    .sort((a, b) => b.ms - a.ms).slice(0, PLANOS)
    .map(({ p }) => p.replace(/^Query Text:([\s\S]*?)(?=^(Query Parameters:|\S.*\(cost=))/m, (_, q) => `Consulta: ${q.replace(/\s+/g, ' ').trim().slice(0, 160)}\n`)
      .split('\n').map((l) => (l.length > 240 ? l.slice(0, 240) + '…' : l)).join('\n')).join('\n')
}

// auto_explain mostra o plano de cada consulta de dentro das funções; só supabase_admin o liga.
function planos(rotulo, filtro) {
  const [ids, metas] = [daEquipe(), metasDeAgora()]
  const partes = [`EXPLAIN (ANALYZE, BUFFERS) das ${PLANOS} consultas mais demoradas de dentro de cada função, de 20 ms para cima. Relógio ${AGORA_FIXA}.\n`]
  for (const c of chamadas(alvos()).filter(filtro)) {
    const q = emSql(c, ids, metas)
    const saida = sqlDescartavel(`load 'auto_explain'; set auto_explain.log_min_duration = 20; set auto_explain.log_analyze = on; set auto_explain.log_buffers = on;
set auto_explain.log_nested_statements = on; set auto_explain.log_timing = on;
\\o /dev/null
select public.admin_sessao();
\\o
begin;
${q.antes}reset role; set local client_min_messages = log; set local role authenticated;
select ${q.uma} \\g /dev/null
rollback;`, { usuario: 'supabase_admin', comAvisos: true })
    partes.push(`\n${'='.repeat(100)}\n${c.nome} (${c.rpc})\n${'='.repeat(100)}\n${maioresPlanos(saida).replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, '<id>')}\n`)
    console.log(`plano: ${c.nome}`)
  }
  mkdirSync(PASTA, { recursive: true })
  writeFileSync(join(PASTA, `planos-${rotulo}.txt`), partes.join('').replace(/[ \t]+$/gm, ''))
}

// Uma tabela só, com o antes e o depois do volume.
function resumo() {
  const ler = (nome) => JSON.parse(readFileSync(join(PASTA, `${nome}.json`), 'utf8'))
  const [antes, depois] = ['antes', 'depois'].map((r) => ({ tempos: ler(`tempos-volume-${r}`), escritas: ler(`escritas-volume-${r}`), recalculo: ler(`recalculo-volume-${r}`).linhas }))
  const ms = (x) => x.toLocaleString('pt-BR')
  const de = (lista, nome) => lista.find((x) => x.nome === nome)
  const tempo = (t) => (!t ? 'não medido' : t.erro ? 'passou do limite' : ms(t.p95))
  const b = depois.tempos.base
  const tabela = (cabecalho, linhas) => [`| ${cabecalho.join(' | ')} |`, `|${cabecalho.map((_, i) => (i ? '---:' : '---')).join('|')}|`, ...linhas.map((l) => `| ${l.join(' | ')} |`)]
  const escrita = (e, maior) => (e ? `${ms(e[`acao_${maior}ms`])} + ${ms(e[`commit_${maior}ms`])}` : 'não medido')
  const [espera, indice] = [ler('espera-volume-depois').linhas, ler('indice-volume-depois').linhas]
  // Estas chamadas foram medidas de novo depois do último ajuste de app.recorrencia_pares.
  const outraCarga = (nome) => /^Recorrências|^Relatórios · |insight-points/.test(nome)
  const relato = (r) => (r.codigo === '00000' ? `${ms(r.ms)}, passou` : r.codigo === '57014' ? `${ms(r.ms)}, falhou (57014)` : `${ms(r.ms)}, erro ${r.codigo}`)
  const dasVezes = (vezes, k) => vezes.map((v) => relato(v[k])).join('; ')
  writeFileSync(join(PASTA, 'resumo.md'), [
    '# Desempenho do painel com volume (lote 11A)', '',
    `Gerado por \`admin-v1:desempenho -- resumo\`. Base: ${ms(b.ocorrencias)} ocorrências, ${ms(b.relatos)} relatos, ${ms(b.contas)} contas e ${ms(b.pendencias)} pendências. Tempos em ms, no computador de desenvolvimento, pela API. "Ano" é o período inteiro da base. O limite da API é de 8.000 ms; o do impacto das metas e o da prévia do conserto, de 5.000 ms.`, '',
    'Nos JSON já gravados, dois ajustes foram feitos à mão, sem tocar em nenhuma medida: o campo `migracao` dos `tempos-*.json`, que saía trocado, virou `funcoes_novas` (se as funções da 1110 estavam instaladas), e três nomes de `escritas-*.json` passaram a dizer o que de fato cai.', '',
    '## Leituras, p95', '',
    `As ${depois.tempos.tempos.filter((t) => outraCarga(t.nome)).length} chamadas com ¹ (Recorrências, Relatórios e \`insight-points\`) têm o "depois" medido em outra carga do mesmo volume, depois do último ajuste das Recorrências. As demais são da carga anterior.`, '',
    ...tabela(['Chamada', 'Antes', 'Depois', 'Linhas', 'KB'], depois.tempos.tempos.map((t) => [t.nome + (outraCarga(t.nome) ? '¹' : ''), tempo(de(antes.tempos.tempos, t.nome)), tempo(t), ms(t.linhas ?? 0), ms(t.kb ?? 0)])), '',
    '## Exportações, arquivo inteiro, em segundos', '',
    ...tabela(['Exportação', 'Antes', 'Depois', 'Páginas'], depois.tempos.tempos.filter((t) => t.paginas).map((t) => [t.nome + (outraCarga(t.nome) ? '¹' : ''), de(antes.tempos.tempos, t.nome)?.arquivo_inteiro_s?.toLocaleString('pt-BR') ?? 'não terminou', t.arquivo_inteiro_s.toLocaleString('pt-BR'), t.paginas])), '',
    `## Escritas, ação + emblemas no fim da transação`, '',
    `Cada parte tem o seu limite de 8.000 ms. As ocorrências ficam travadas pela soma. Antes, ${antes.escritas.vezes} medida; depois, a mediana e a maior de ${depois.escritas.vezes} (a maior de cada parte).`, '',
    ...tabela(['Escrita', 'Antes', 'Depois, mediana', 'Depois, maior', 'Contas refeitas', 'Travas'], depois.escritas.escritas.map((e) => [e.nome, escrita(de(antes.escritas.escritas, e.nome), ''), escrita(e, ''), escrita(e, 'maior_'), ms(e.contas), ms(e.travas)])), '',
    '## O morador que relata enquanto isso', '',
    `Papel \`${ler('espera-volume-depois').papel}\` e limite de ${espera[0].limite}, como na API. Cada medida repete a ação inteira. "Na ocorrência travada": uma das que a ação mexe. "Noutra, da mesma categoria": uma ocorrência que a ação não mexe, com o primeiro morador ainda esperando. Sem ninguém travando, de ${Math.min(...espera.map((l) => l.sem_trava_ms))} a ${Math.max(...espera.map((l) => l.sem_trava_ms))} ms.`, '',
    ...tabela(['Durante', 'Ação + emblemas', 'Na ocorrência travada', 'Noutra, da mesma categoria'], espera.map((l) => [l.nome, l.vezes.map((v) => `${ms(v.acao_ms)} + ${ms(v.commit_ms)}`).join('; '), dasVezes(l.vezes, 'travada'), dasVezes(l.vezes, 'mesma_categoria')])), '',
    '## O índice das confirmações no maior banimento', '',
    ...tabela(['Índice', 'Ação + emblemas'], indice.map((l) => [l.indice ? 'com' : 'sem', l.vezes.map((v) => `${ms(v.acao_ms)} + ${ms(v.commit_ms)}`).join('; ')])), '',
    '## O relato de um morador sem ninguém travando', '',
    ...tabela(['Relato de um morador', 'Antes, p50 e p95', 'Depois, p50 e p95'], depois.escritas.relatos.map((e) => [e.nome, ...[de(antes.escritas.relatos, e.nome), e].map((x) => `${ms(x.p50)} e ${ms(x.p95)}`)])), '',
    ...tabela(['Recálculo das metas, em lotes de até 1 s', 'Antes', 'Depois'], depois.recalculo.map((r) => [r.nome, ...[de(antes.recalculo, r.nome), r].map((x) => `${ms(x.total_ms)} em ${x.lotes} lotes`)])), '',
  ].join('\n'))
  console.log('resumo.md gravado.')
}

// Duas conferências precisam de quem lê a Comunidade e não a Moderação: a letra entra em consulta_teste e sai no fim.
const daComunidade = (ler) => sqlDescartavel(ler
  ? "insert into app.admin_permissoes (membro_id, area, ler, alterar, exportar) select id, 'comunidade', true, false, false from app.admin_equipe where email::text = 'consulta_teste@teste.local' on conflict do nothing"
  : "delete from app.admin_permissoes where area = 'comunidade' and membro_id = (select id from app.admin_equipe where email::text = 'consulta_teste@teste.local')")

if (ehPrincipal(import.meta.url)) {
  rodar(async () => {
    const [cmd, alvo] = process.argv.slice(2).filter((x) => !x.startsWith('--'))
    const so = process.argv.find((x) => x.startsWith('--so='))?.slice(5).split('|')
    const filtro = (c) => !so || so.some((s) => c.nome.includes(s))
    if (cmd === 'resumo') return resumo()
    if (!['medir', 'respostas', 'planos'].includes(cmd) || !alvo || (cmd !== 'respostas' && !/^[\w-]+$/.test(alvo))) {
      throw new ErroCurto('Uso: admin-v1:desempenho -- medir <rótulo> | respostas <arquivo> | planos <rótulo> | resumo [--so=texto|outro]')
    }
    lerAmbiente()
    const hora = relogioFixado()
    await comLimpeza(async () => {
      await porRelogio(AGORA_FIXA)
      daComunidade(true)
      await (cmd === 'medir' ? medir(alvo, filtro) : cmd === 'respostas' ? respostas(resolve(alvo), filtro) : planos(alvo, filtro))
    }, () => daComunidade(false), () => porRelogio(hora))
  })
}
