import { contagem, numero } from './plural.js'

const DIA_MS = 86400000

const dias = (n) => contagem(n, 'dia', 'dias')

export function textoDiasAberto(n) {
  return n === 0 ? 'menos de 1 dia sem conserto' : `${dias(n)} sem conserto`
}

export function textoHa(data, agora = new Date()) {
  const n = Math.max(0, Math.floor((agora - new Date(data)) / DIA_MS))
  return n === 0 ? 'hoje' : `há ${dias(n)}`
}

export function textoVistos(total, ultimo, agora = new Date()) {
  const pessoas = contagem(total, 'pessoa', 'pessoas')
  return `visto por ${pessoas} · última vez ${textoHa(ultimo, agora)}`
}

export function textoAguardando(relatores, limiar) {
  return `aguardando confirmação (${numero(relatores)}/${numero(limiar)})`
}

export const ROTULOS_STATUS = { pendente: 'Aguardando confirmação', aberto: 'Aberto', resolvido: 'Resolvido', expirado: 'Expirado' }
