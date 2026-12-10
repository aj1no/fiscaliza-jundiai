import { supabase } from './supabase.js'

export const RAIO_PADRAO = 150

async function lerNumero(chave) {
  try {
    const { data } = await supabase.from('config').select('valor').eq('chave', chave).maybeSingle()
    const n = Number(data?.valor)
    return Number.isFinite(n) && n > 0 ? n : null
  } catch {
    return null
  }
}

export async function lerRaioPresenca() {
  return (await lerNumero('raio_presenca_m')) ?? RAIO_PADRAO
}

// null quando indisponível: quem chama não deve inventar um número.
export const lerRelatosParaPublicar = () => lerNumero('relatos_para_publicar')
export const lerConfirmacoesParaResolver = () => lerNumero('confirmacoes_para_resolver')
