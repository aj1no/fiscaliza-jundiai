// O conteúdo do relatório (kit: sections, templates, cfg e data() em relatorios.js): o que a pessoa escolheu no editor, o pedido ao
// servidor e os textos de cada bloco. Nada é contado aqui: todo número é de admin_relatorio_dados. Sem DOM e sem canvas.
import { SEM_COMPARACAO, TAXA_COM_SITUACAO, motivoDaReferencia } from '../comparacao.js'
import { SITUACOES } from '../filtros.js'
import { SEM_BAIRRO, contagem, data, dataDoDia, diasEntre, hora, numero, plural, rotuloCategoria, rotuloSituacao, somarDias } from '../formato.js'
import { creditoDosBairros } from '../mapa-classes.js'

export const LIMITE_DO_TITULO = 80
export const LIMITE_DA_NOTA = 240
export const PERIODOS = [7, 30, 90, 180, 365]
// D24: "ocorrências" no lugar de "relatos".
export const SECOES = [
  ['overview', 'chart-no-axes-column', 'Indicadores gerais'],
  ['map', 'map', 'Mapa da cidade'],
  ['trend', 'chart-line', 'Evolução das ocorrências'],
  ['categories', 'shapes', 'Tipos de problema'],
  ['districts', 'map-pin', 'Análise por bairro'],
  ['compare', 'columns-2', 'Comparação de períodos'],
  ['hours', 'calendar-clock', 'Dias e horários'],
]
export const MAPAS = [['districts', 'Bairros · volume'], ['resolution', 'Bairros · resolução'], ['points', 'Pontos de ocorrência'], ['heat', 'Mapa de calor']]
export const MODELOS = [
  { nome: 'Panorama geral', titulo: 'Panorama de Jundiaí', mapa: 'districts', secoes: ['overview', 'map', 'trend', 'categories', 'districts', 'compare'] },
  { nome: 'Fiscalização por bairro', titulo: 'Fiscalização por bairro', mapa: 'points', secoes: ['overview', 'map', 'categories', 'districts'] },
  { nome: 'Acompanhamento de consertos', titulo: 'Acompanhamento de consertos', mapa: 'resolution', secoes: ['overview', 'trend', 'compare', 'map', 'categories'] },
  { nome: 'Participação da comunidade', titulo: 'Participação da comunidade', mapa: 'heat', secoes: ['overview', 'trend', 'hours', 'districts'] },
]
// As quatro primeiras são os indicadores do topo.
const MEDIDAS = [['recebidos', 'Recebidas'], ['resolvidos', 'Resolvidas'], ['taxa', 'Taxa de resolução'], ['media_dias', 'Tempo médio'], ['abertos', 'Em aberto'], ['validacao', 'Em validação']]
export const DIAS_DA_SEMANA = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom']
export const TONS = ['#c1f7d4', '#78dfa2', '#3fb77e', '#14876a', '#025546']

// ===== o que a pessoa escolheu =====
export function usarModelo(cfg, i) {
  const m = MODELOS[i]
  return Object.assign(cfg, { modelo: i, titulo: m.titulo, secoes: [...m.secoes], mapa: m.mapa })
}
// recorte: o período e os filtros das outras telas (filtros.js); vazio: os últimos 30 dias, sem filtro. dias: 0 = datas escolhidas.
export function configInicial({ de, ate, bairro, categoria, situacao }, hoje) {
  const n = de ? diasEntre(de, ate) + 1 : 30
  const dias = (!ate || ate === hoje) && PERIODOS.includes(n) ? n : 0
  return usarModelo({
    nota: '', bairros: bairro == null ? [] : [bairro], categorias: categoria == null ? [] : [categoria],
    situacao: SITUACOES.includes(situacao) ? situacao : null, dias, de: de ?? somarDias(hoje, 1 - n), ate: ate ?? hoje,
  }, 0)
}
export const periodoDe = ({ dias, de, ate }, hoje) => (dias ? { de: somarDias(hoje, 1 - dias), ate: hoje } : { de, ate })
export const filtrosDe = (cfg, hoje) => ({ ...periodoDe(cfg, hoje), bairros: [...cfg.bairros], categorias: [...cfg.categorias], situacao: cfg.situacao })
// A taxa não existe com filtro de situação: o mapa dela vira o de volume enquanto ele durar.
export const modoDoMapa = ({ mapa, situacao }) => (mapa === 'resolution' && situacao != null ? 'districts' : mapa)
// R103: sem o Mapa, a tabela de bairros fica no lugar dele, uma vez só.
const trocarMapa = (secoes, podeMapa) => (podeMapa || !secoes.includes('map') ? [...secoes] : secoes.filter((k) => k !== 'districts').map((k) => (k === 'map' ? 'districts' : k)))
// Com o mapa vão sempre os bairros, à vista ou não: se o acesso ao Mapa cair com a tela aberta, a resposta já traz a tabela do lugar dele.
export const secoesDoPedido = ({ secoes }, podeMapa) => trocarMapa(SECOES.map(([k]) => k).filter((k) => secoes.includes(k) || (k === 'districts' && secoes.includes('map'))), podeMapa)

// ===== o que o relatório diz =====
const ateODia = (de, ate) => dataDoDia(de) + (de === ate ? '' : ' a ' + dataDoDia(ate))
const incluiExpiradas = (n) => `inclui ${contagem(n, 'expirada', 'expiradas')} sem confirmação.`

function comparacaoDe(r) {
  const ref = r.referencia
  const periodo = ref.valida ? ateODia(ref.de, ref.ate) : null
  if (r.comparavel) return { vale: true, periodo, texto: '' }
  const motivo = ref.valida ? 'Nenhuma ocorrência no período anterior.' : motivoDaReferencia(ref, r.inicio_dados)
  return { vale: false, periodo, texto: `${SEM_COMPARACAO}. ${motivo}` }
}

// resposta: a de admin_relatorio_dados. nomes: Map do id do bairro para o nome.
export function montarModelo({ cfg, resposta: r, nomes, podeMapa }) {
  const { de, ate, bairros, categorias, situacao } = r.filtros
  const lista = (ids, nome, todos) => (ids?.length ? ids.map(nome).join(', ') : todos)
  const noRelatorio = (id) => r.por_bairro?.find((b) => b.bairro_id === id)?.nome
  const comMapa = podeMapa && r.mapa?.com_pontos !== false
  const comparacao = r.referencia ? comparacaoDe(r) : null
  const antes = comparacao?.vale ? r.anterior : null
  const comExpiradas = Boolean(r.atual.expirados || antes?.expirados)
  const semTaxa = situacao != null ? TAXA_COM_SITUACAO : ''
  const dizExpiradas = r.atual.expirados ? `Recebidas ${incluiExpiradas(r.atual.expirados)}` : ''
  const dizDeAntes = !comExpiradas ? '' : dizExpiradas ? `No período anterior, ${numero(antes?.expirados ?? 0)}.` : `No período anterior, recebidas ${incluiExpiradas(antes.expirados)}`
  const primeiro = r.tendencia?.[0]
  const grade = DIAS_DA_SEMANA.map((dia) => ({ dia, valores: Array(8).fill(0) }))
  for (const h of r.horarios ?? []) grade[h.dia].valores[h.faixa] = h.atual
  return {
    titulo: cfg.titulo.trim() || MODELOS[cfg.modelo].titulo,
    nota: cfg.nota.trim(),
    de, ate,
    periodo: ateODia(de, ate),
    escopo: [
      lista(bairros, (id) => nomes.get(id) ?? noRelatorio(id) ?? `Bairro nº ${id}`, 'Todos os bairros'),
      lista(categorias, rotuloCategoria, 'Todas as categorias'),
      situacao == null ? 'Todas as situações' : rotuloSituacao(situacao),
    ],
    geradoEm: `${data(r.gerado_em)} às ${hora(r.gerado_em)}`,
    secoes: [...cfg.secoes],
    indicadores: cfg.secoes.includes('overview'),
    blocos: trocarMapa(SECOES.map(([k]) => k).filter((k) => k !== 'overview' && cfg.secoes.includes(k)), comMapa),
    medidas: comExpiradas ? [...MEDIDAS, ['expirados', 'Expiradas']] : MEDIDAS,
    total: r.total,
    atual: r.atual,
    anterior: antes,
    comparacao,
    notaDasExpiradas: dizExpiradas, // no pé das folhas que não têm os indicadores
    notaDosIndicadores: [dizExpiradas, semTaxa].filter(Boolean).join(' '),
    notaDaComparacao: comparacao?.vale ? [dizExpiradas, dizDeAntes, semTaxa].filter(Boolean).join(' ') : '',
    bairros: (r.por_bairro ?? []).map((b) => ({ nome: b.nome ?? SEM_BAIRRO, atual: b.atual })),
    categorias: (r.por_categoria ?? []).map((c) => ({ nome: rotuloCategoria(c.categoria), atual: c.atual })),
    passo: r.passo,
    tendencia: r.tendencia ?? [],
    notaDaTendencia: primeiro?.parcial ? `O primeiro intervalo tem ${diasEntre(primeiro.de, primeiro.ate) + 1} de ${r.passo} dias.` : '',
    horarios: grade,
    modo: modoDoMapa(cfg),
    semMapa: !comMapa,
  }
}

// O mapa: as áreas com a cor, os pontos e o que não pôde ser desenhado. contornos: os de admin_bairros_contornos.
export function mapaDoModelo({ modo, mapa, contornos }) {
  const areas = modo === 'districts' || modo === 'resolution'
  if (!areas) return { modo, areas: [], maior: 0, pontos: mapa.pontos ?? [], fora: '', credito: '' }
  const geometrias = new Map(contornos.features.map((f) => [f.properties.bairro_id, f.geometry]))
  const desenhados = mapa.bairros.filter((b) => geometrias.has(b.bairro_id))
  const maior = Math.max(0, ...desenhados.map((b) => b.recebidos))
  const parte = (b) => (modo === 'resolution' ? (b.taxa ?? 0) / 100 : b.recebidos / maior)
  const somar = (l) => l.reduce((n, b) => n + b.recebidos, 0)
  const semBairro = somar(mapa.bairros.filter((b) => b.bairro_id == null))
  const semContorno = somar(mapa.bairros.filter((b) => b.bairro_id != null && !geometrias.has(b.bairro_id)))
  const fora = semBairro + semContorno
  const quais = [semBairro && 'sem bairro', semContorno && 'de bairro sem contorno'].filter(Boolean).join(' ou ')
  return {
    modo,
    areas: desenhados.map((b) => ({ geometria: geometrias.get(b.bairro_id), cor: TONS[Math.min(4, Math.floor(parte(b) * 5))] })),
    maior,
    pontos: mapa.pontos ?? [],
    fora: fora ? `${contagem(fora, 'ocorrência', 'ocorrências')} ${quais} ${plural(fora, 'ficou', 'ficaram')} fora do mapa.` : '',
    credito: 'Bairros: ' + creditoDosBairros(contornos.fontes).map((f) => f.texto).join(' e '),
  }
}
