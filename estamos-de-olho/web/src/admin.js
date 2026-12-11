import { textoHa } from './formato.js'

const MOTIVOS = {
  rajada: 'Muitas ações em poucos minutos',
  confirmacao_em_massa: 'Muitas confirmações de conserto no mesmo dia',
  grupinho: 'Sempre age junto com a mesma conta',
  contas_em_sequencia: 'Criada junto com outras contas que agiram no mesmo lugar',
}

export const textoMotivo = (regra) => (Object.hasOwn(MOTIVOS, regra) ? MOTIVOS[regra] : 'Outro motivo')

export const textoSinal = (sinal, agora = new Date()) =>
  `${textoMotivo(sinal.regra)} · ${textoHa(sinal.criado_em, agora)}`
