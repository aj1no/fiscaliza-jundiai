import { supabase } from './supabase.js'

export const RAIO_PADRAO = 150
export const PRECISAO_PADRAO = 100
export const IDADE_PADRAO_S = 30

// Valor numérico da chave, ou null quando ausente ou indisponível.
async function lerValor(chave) {
  try {
    const { data } = await supabase.from('config').select('valor').eq('chave', chave).maybeSingle()
    if (data?.valor == null) return null
    const n = Number(data.valor)
    return Number.isFinite(n) ? n : null
  } catch {
    return null
  }
}

async function lerNumero(chave) {
  const n = await lerValor(chave)
  return n != null && n > 0 ? n : null
}

export async function lerRaioPresenca() {
  return (await lerNumero('raio_presenca_m')) ?? RAIO_PADRAO
}

// Limites da presença em public.config: raio (m), precisão máxima do GPS (m) e idade máxima da
// leitura (ms). Os padrões valem só quando a leitura de uma chave falha.
export async function lerLimitesPresenca() {
  const [raio, precisao, idade] = await Promise.all([
    lerNumero('raio_presenca_m'), lerNumero('precisao_max_m'), lerNumero('idade_max_s'),
  ])
  return {
    raioM: raio ?? RAIO_PADRAO,
    precisaoMaxM: precisao ?? PRECISAO_PADRAO,
    idadeMaxMs: (idade ?? IDADE_PADRAO_S) * 1000,
  }
}

// null quando indisponível: quem chama não deve inventar um número.
export const lerRelatosParaPublicar = () => lerNumero('relatos_para_publicar')
export const lerConfirmacoesParaResolver = () => lerNumero('confirmacoes_para_resolver')

// Prazo (dias) em que um problema resolvido ainda aceita relato e reabre (app.agrupavel); null quando indisponível.
// 0 é um valor válido (nenhum resolvido reabre), por isso lerValor e não lerNumero, que trata 0 como ausente.
export const lerDiasReabrir = () => lerValor('dias_reabrir')

// Validação por sorteio ligada? null quando indisponível.
export async function lerValidacaoSorteio() {
  const n = await lerValor('validacao_sorteio')
  return n == null ? null : n !== 0
}
