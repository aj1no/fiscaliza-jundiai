import { contagem } from './plural.js'

const DIA_MS = 86400000

export const AVISO_VERIFICACAO = 'Moradores disseram que talvez não esteja mais aqui'

const n0 = (v) => v ?? 0

const pessoas = (n) => contagem(n, 'pessoa', 'pessoas')

const NEUTRO = 'Esperando confirmação'
const CONFERINDO = 'As confirmações estão sendo conferidas.'

// Meta atingida (ou empate) e ainda pendente: não dá para pedir mais gente.
const atingiu = (feitos, meta) => feitos >= meta

// A regra de publicação, num lugar só: sorteio, clássico ou desconhecida.
export function regraDePublicacao(d) {
  if (d && d.limiar_sorteado != null) {
    const feitos = n0(d.sorteadas_sim)
    if (atingiu(feitos, d.limiar_sorteado)) {
      return { modo: 'sorteio', feitos, meta: d.limiar_sorteado, texto: CONFERINDO, titulo: NEUTRO }
    }
    return {
      modo: 'sorteio', feitos, meta: d.limiar_sorteado,
      texto: `${feitos} de ${contagem(d.limiar_sorteado, 'confirmação', 'confirmações')}`,
      titulo: 'Esperando confirmação de quem passa pelo local',
    }
  }
  if (d && d.sorteadas_sim == null && d.limiar_sorteado == null && n0(d.limiar_publicacao) > 0) {
    const feitos = n0(d.relatores_ciclo)
    if (atingiu(feitos, d.limiar_publicacao)) {
      return { modo: 'classico', feitos, meta: d.limiar_publicacao, texto: CONFERINDO, titulo: NEUTRO }
    }
    return {
      modo: 'classico', feitos, meta: d.limiar_publicacao,
      texto: `${feitos} de ${contagem(d.limiar_publicacao, 'relato', 'relatos')}`,
      titulo: 'Esperando mais pessoas relatarem',
    }
  }
  return { modo: null, feitos: null, meta: null, texto: NEUTRO, titulo: NEUTRO }
}

// Relatos e vistos nunca se somam; vistos_ciclo pode faltar num servidor antigo.
export function contagemAberto(d) {
  const r = n0(d.relatores_ciclo)
  const base = contagem(r, 'relato', 'relatos')
  const v = n0(d.vistos_ciclo)
  return v > 0 ? `${base} · marcado como visto por ${pessoas(v)}` : base
}

export function textoLugar(d) {
  return d.bairro ?? 'Jundiaí'
}

function tituloAberto(diasAberto) {
  const n = n0(diasAberto)
  if (n === 0) return 'Menos de 1 dia sem conserto'
  return `${contagem(n, 'dia', 'dias')} sem conserto`
}

// Arredondamento único, para baixo: 0 vira "menos de 1 dia".
export function textoDias(n) {
  const d = Math.max(0, Math.floor(n0(n)))
  if (d === 0) return 'menos de 1 dia'
  return contagem(d, 'dia', 'dias')
}

const diasEntre = (de, ate) => Math.floor((ate - de) / DIA_MS)

function blocoResolvido(d) {
  const publicado = new Date(d.publicado_em).getTime()
  const resolvido = new Date(d.resolvido_em).getTime()
  if (!d.publicado_em || !d.resolvido_em || Number.isNaN(publicado) || Number.isNaN(resolvido)) {
    return { cor: 'resolvido', titulo: '✓ Resolvido', detalhe: 'Consertado' }
  }
  const data = new Date(resolvido).toLocaleDateString('pt-BR', { day: 'numeric', month: 'short' })
  // O total vem do servidor (soma dos ciclos, sem os dias resolvidos); servidor antigo: publicação até conserto.
  const total = d.dias_aberto != null ? d.dias_aberto : diasEntre(publicado, resolvido)
  const inicio = d.ciclo_inicio ? new Date(d.ciclo_inicio).getTime() : NaN
  if (n0(d.ciclo_atual) > 1 && !Number.isNaN(inicio)) {
    return {
      cor: 'resolvido',
      titulo: '✓ Resolvido',
      detalhe: `Último ciclo: ${textoDias(diasEntre(inicio, resolvido))} · ${textoDias(total)} sem conserto ao todo · consertado em ${data}`,
    }
  }
  return { cor: 'resolvido', titulo: '✓ Resolvido', detalhe: `Ficou ${textoDias(total)} sem conserto, desde o primeiro relato · consertado em ${data}` }
}

export function blocoSituacao(d) {
  if (d.status === 'pendente') {
    const r = regraDePublicacao(d)
    return { cor: 'aguardando', titulo: r.titulo, detalhe: r.texto }
  }
  if (d.status === 'expirado') {
    return { cor: 'aguardando', titulo: 'Expirado', detalhe: '' }
  }
  if (d.status === 'resolvido') {
    return blocoResolvido(d)
  }
  const aviso = d.em_verificacao ? { aviso: AVISO_VERIFICACAO } : {}
  if (n0(d.confirmacoes_pendentes) >= 1) {
    return {
      cor: 'aguardando',
      titulo: 'Alguém disse que foi consertado',
      detalhe: `${n0(d.confirmacoes_pendentes)} de ${contagem(n0(d.limiar_resolucao), 'confirmação', 'confirmações')}`,
      ...aviso,
    }
  }
  return {
    cor: 'aberto',
    titulo: tituloAberto(d.dias_aberto),
    detalhe: contagemAberto(d),
    ...aviso,
  }
}

// Situação por extenso na lista "Meus relatos": meus_relatos devolve só o status do problema,
// sem as contagens que blocoSituacao precisa.
const TEXTO_SITUACAO_RELATO = {
  aberto: 'Aberto',
  pendente: 'Esperando confirmação',
  resolvido: '✓ Resolvido',
  expirado: 'Expirado',
}

export function textoSituacaoRelato(status) {
  return TEXTO_SITUACAO_RELATO[status] ?? 'Aberto'
}
