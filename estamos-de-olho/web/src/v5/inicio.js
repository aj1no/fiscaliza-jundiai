// Home da v5: o resumo "Números da cidade" (#cidade), que tomou o lugar dos atalhos de categoria na
// prévia das 10:13 de 17/12 aprovada pelo dono, e os destinos de acompanhamento usados na tela Eu
// (juntos-verde/src/fiscalizacao.js).
import { textoTempo, textoMoradores } from '../numeros.js'

export const DESTINOS = [
  { rotulo: 'Meus relatos', filtro: 'todos' },
  { rotulo: 'Em validação', filtro: 'pendente' },
  { rotulo: 'Em aberto', filtro: 'aberto' },
  { rotulo: 'Resolvido', filtro: 'resolvido' },
]

export const hrefDestino = (filtro) => '#mapa/lista-' + filtro

// Período do resumo da home (o mesmo da tela Números ao abrir).
export const PERIODO_CIDADE = '30d'

const inteiro = (x) => (x == null ? '—' : Number(x).toLocaleString('pt-BR'))

// As quatro métricas da home, [rótulo, valor], a partir de estatisticas('30d'). Aceita os nomes
// novos (publicados, consertos) e os antigos (relatados, consertados), como a tela Números.
export function metricasDaCidade(est) {
  return [
    ['Problemas publicados', inteiro(est.publicados ?? est.relatados)],
    ['Consertos confirmados', inteiro(est.consertos ?? est.consertados)],
    ['Em aberto agora', inteiro(est.abertos)],
    ['Tempo médio do relato ao conserto', textoTempo(est.tempo_medio_dias)],
  ]
}

// Linha dos moradores com relatos, confirmações ou respostas validados no período, ou null quando não há nenhum.
export function notaMoradores(est) {
  const t = textoMoradores(est.moradores)
  return t ? t + '.' : null
}
