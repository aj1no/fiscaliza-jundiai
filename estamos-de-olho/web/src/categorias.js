// `mascote`: o emblema da categoria (public/juntos/emblemas/<mascote>.svg, original do dono, sem
// estrelas), mostrado na escolha do problema.
import { numero } from './plural.js'

export const CATEGORIAS = [
  { id: 'buraco', curto: 'Buraco', comArtigo: 'um buraco', rotulo: 'Buraco na via', genero: 'm', mascote: 'cacador_buracos' },
  { id: 'mato_alto', curto: 'Mato alto', comArtigo: 'mato alto', rotulo: 'Mato alto', genero: 'm', mascote: 'olho_no_mato' },
  { id: 'iluminacao', curto: 'Luz apagada', comArtigo: 'uma luz apagada', rotulo: 'Iluminação pública', genero: 'f', mascote: 'luz_na_rua' },
  { id: 'lixo_entulho', curto: 'Lixo ou entulho', comArtigo: 'lixo ou entulho', rotulo: 'Lixo/entulho', genero: 'm', mascote: 'rua_limpa' },
  { id: 'calcada', curto: 'Calçada', comArtigo: 'uma calçada danificada', rotulo: 'Calçada danificada', genero: 'f', mascote: 'passo_seguro' },
  { id: 'sinalizacao', curto: 'Sinalização', comArtigo: 'um problema de sinalização', rotulo: 'Sinalização', genero: 'm', mascote: 'direcao_certa' },
  { id: 'arvore', curto: 'Árvore', comArtigo: 'uma árvore com risco', rotulo: 'Árvore (queda/risco/poda)', genero: 'f', mascote: 'guardiao_das_arvores' },
  { id: 'vazamento_esgoto', curto: 'Vazamento ou esgoto', comArtigo: 'um vazamento ou esgoto', rotulo: 'Vazamento/esgoto', genero: 'm', mascote: 'olho_na_agua' },
  { id: 'outros', curto: 'Outro', comArtigo: 'um problema', rotulo: 'Outros', genero: 'm', mascote: 'olhar_atento' },
]

// Endereço do desenho do mascote, relativo à base do app.
export const srcMascote = (c, base = import.meta.env?.BASE_URL ?? '/') => `${base}juntos/emblemas/${c.mascote}.svg`

export function categoria(id) {
  return CATEGORIAS.find((c) => c.id === id)
}

export function textoParecido(cat, distanciaM) {
  const c = categoria(cat)
  return `Já tem ${c.comArtigo} ${c.genero === 'f' ? 'relatada' : 'relatado'} a ${numero(Math.round(distanciaM))} m. É o mesmo?`
}

export function passoOnde({ pos }) {
  if (!pos) return { podeSeguir: false, aviso: 'Ative a localização para relatar ou confirmar' }
  return { podeSeguir: true, aviso: null }
}
