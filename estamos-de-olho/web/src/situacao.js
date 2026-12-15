const DIA_MS = 86400000

export const AVISO_VERIFICACAO = 'Moradores disseram que talvez não esteja mais aqui'

const n0 = (v) => v ?? 0

const pessoas = (n) => (n === 1 ? '1 pessoa' : `${n} pessoas`)

export function pessoasViram(d) {
  return n0(d.relatores_ciclo) + n0(d.vistos_total)
}

export function textoLugar(d) {
  return d.bairro ?? 'Jundiaí'
}

function tituloAberto(diasAberto) {
  const n = n0(diasAberto)
  if (n === 0) return 'Aberto desde hoje'
  return n === 1 ? 'Aberto há 1 dia' : `Aberto há ${n} dias`
}

function blocoResolvido(d) {
  const publicado = new Date(d.publicado_em).getTime()
  const resolvido = new Date(d.resolvido_em).getTime()
  if (!d.publicado_em || !d.resolvido_em || Number.isNaN(publicado) || Number.isNaN(resolvido)) {
    return { cor: 'resolvido', titulo: '✓ Resolvido', detalhe: 'Consertado' }
  }
  const dias = Math.max(1, Math.ceil((resolvido - publicado) / DIA_MS))
  const data = new Date(resolvido).toLocaleDateString('pt-BR', { day: 'numeric', month: 'short' })
  const tempo = dias === 1 ? '1 dia' : `${dias} dias`
  return { cor: 'resolvido', titulo: '✓ Resolvido', detalhe: `Ficou ${tempo} aberto · consertado em ${data}` }
}

export function blocoSituacao(d) {
  if (d.status === 'pendente') {
    // limiar_sorteado só vem com a validação por sorteio ligada
    if (d.limiar_sorteado != null) {
      return {
        cor: 'aguardando',
        titulo: 'Esperando confirmação de quem passa pelo local',
        detalhe: `${n0(d.sorteadas_sim)} de ${d.limiar_sorteado}`,
      }
    }
    return {
      cor: 'aguardando',
      titulo: 'Esperando mais pessoas confirmarem',
      detalhe: `${n0(d.relatores_ciclo)} de ${n0(d.limiar_publicacao)}`,
    }
  }
  if (d.status === 'expirado') {
    return { cor: 'aguardando', titulo: 'Expirado', detalhe: 'Não teve confirmações suficientes' }
  }
  if (d.status === 'resolvido') {
    return blocoResolvido(d)
  }
  const aviso = d.em_verificacao ? { aviso: AVISO_VERIFICACAO } : {}
  if (n0(d.confirmacoes_pendentes) >= 1) {
    return {
      cor: 'aguardando',
      titulo: 'Alguém disse que foi consertado',
      detalhe: `${n0(d.confirmacoes_pendentes)} de ${n0(d.limiar_resolucao)} confirmações`,
      ...aviso,
    }
  }
  return {
    cor: 'aberto',
    titulo: tituloAberto(d.dias_aberto),
    detalhe: `${pessoas(pessoasViram(d))} já ${pessoasViram(d) === 1 ? 'viu' : 'viram'} este problema`,
    ...aviso,
  }
}

// Situação por extenso na lista "Meus relatos": meus_relatos devolve só o status do problema,
// sem as contagens que blocoSituacao precisa.
const TEXTO_SITUACAO_RELATO = {
  aberto: 'Aberto',
  pendente: 'Esperando mais pessoas confirmarem',
  resolvido: '✓ Resolvido',
  expirado: 'Expirado',
}

export function textoSituacaoRelato(status) {
  return TEXTO_SITUACAO_RELATO[status] ?? 'Aberto'
}
