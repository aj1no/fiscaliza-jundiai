import { textoHa } from './formato.js'
import { contagem } from './plural.js'

const DIA_MS = 86400000

const MOTIVOS = {
  rajada: 'Muitas ações em poucos minutos',
  confirmacao_em_massa: 'Muitas confirmações de conserto no mesmo dia',
  grupinho: 'Agiu junto com a mesma conta em vários problemas',
  contas_em_sequencia: 'Criada junto com outras contas que agiram no mesmo lugar',
  problema_falso: 'Relatou ou confirmou um problema que era falso',
  decisao_equipe: 'Colocada em observação pela equipe',
  deslocamento: 'Deslocamento atípico',
}

const MOTIVOS_ANALISE = { publicacao: 'Para publicar', verificacao: 'Para verificar' }

export const textoMotivoAnalise = (motivo) =>
  Object.hasOwn(MOTIVOS_ANALISE, motivo) ? MOTIVOS_ANALISE[motivo] : 'Para resolver'

export const textoMotivo = (regra) => (Object.hasOwn(MOTIVOS, regra) ? MOTIVOS[regra] : 'Outro motivo')

export const textoSinal = (sinal, agora = new Date()) =>
  [textoMotivo(sinal.regra), sinal.vezes > 1 ? contagem(sinal.vezes, 'vez', 'vezes') : null, textoHa(sinal.criado_em, agora)]
    .filter(Boolean).join(' · ')

// Uma linha por regra: a mesma regra pode disparar em vários problemas (um sinal por problema).
export function agruparSinais(sinais) {
  const porRegra = new Map()
  for (const s of sinais ?? []) {
    const g = porRegra.get(s.regra)
    if (!g) porRegra.set(s.regra, { regra: s.regra, criado_em: s.criado_em, vezes: 1 })
    else {
      g.vezes += 1
      if (new Date(s.criado_em) > new Date(g.criado_em)) g.criado_em = s.criado_em
    }
  }
  return [...porRegra.values()]
}

export function textoConta(criadoEm, agora = new Date()) {
  const n = Math.max(0, Math.floor((agora - new Date(criadoEm)) / DIA_MS))
  if (n === 0) return 'conta criada hoje'
  return `conta criada há ${contagem(n, 'dia', 'dias')}`
}

const FORMATO_DATA = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric',
})

export const textoDenuncia = (item) =>
  `${contagem(item.quantidade, 'denúncia', 'denúncias')} · última em ${FORMATO_DATA.format(new Date(item.ultima))}`
