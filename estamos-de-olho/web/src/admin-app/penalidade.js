// O que a ficha e a tela Penalidades sabem de uma penalidade. O tempo restante parte do `agora` do servidor mais o
// que passou desde a resposta: o relógio do aparelho pode estar errado.
import { data, hora } from './formato.js'
import { registrarCache } from './sessao.js'

const MINUTO = 60000
export const momento = (t) => `${data(t)}, ${hora(t)}`

export function noAr(agora, relogio = Date.now) {
  const chegou = relogio()
  return () => Date.parse(agora) + relogio() - chegou
}

// "5 d 16 h", "4 h 5 min", "12 min": o minuto começado conta (kit: remaining).
export function restante(ms) {
  if (ms <= 0) return 'Expirada'
  const min = Math.ceil(ms / MINUTO)
  if (min >= 1440) return `${Math.floor(min / 1440)} d ${Math.floor((min % 1440) / 60)} h`
  return min >= 60 ? `${Math.floor(min / 60)} h ${min % 60} min` : `${min} min`
}
export function proporcao({ inicio, termina_em }, agora) {
  const fim = Date.parse(termina_em)
  return Math.max(0, Math.min(1, (fim - agora) / (fim - Date.parse(inicio))))
}

// O que está escolhido na tela Penalidades. Continua ao voltar para ela, até a troca de conta.
const PADRAO = { aba: 'ativas', ordem: 'recentes', busca: '' }
export const escolhaDasPenalidades = registrarCache({ ...PADRAO, clear() { Object.assign(this, PADRAO) } })
export function verPenalidades(conta_id, aba = 'ativas') {
  Object.assign(escolhaDasPenalidades, { aba, busca: '#' + conta_id.slice(0, 8) })
  location.hash = '#penalidades'
}

// A penalidade em vigor de uma conta. As contas da fila não a trazem; a lista não registra consulta na auditoria.
export async function penalidadeAtiva(dados, conta_id) {
  const r = await dados.rpc('admin_penalidades_listar', { p_filtros: { aba: 'ativas', busca: '#' + conta_id }, p_pagina: 1 })
  return { ativa: r.itens[0] ?? null, agora: noAr(r.agora) }
}
