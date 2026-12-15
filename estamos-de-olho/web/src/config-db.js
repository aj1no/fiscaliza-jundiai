import { supabase } from './supabase.js'

export const RAIO_PADRAO = 150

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

// null quando indisponível: quem chama não deve inventar um número.
export const lerRelatosParaPublicar = () => lerNumero('relatos_para_publicar')
export const lerConfirmacoesParaResolver = () => lerNumero('confirmacoes_para_resolver')

// Validação por sorteio ligada? null quando indisponível.
export async function lerValidacaoSorteio() {
  const n = await lerValor('validacao_sorteio')
  return n == null ? null : n !== 0
}
