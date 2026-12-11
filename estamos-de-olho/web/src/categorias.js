export const CATEGORIAS = [
  { id: 'buraco', curto: 'Buraco', comArtigo: 'um buraco', rotulo: 'Buraco na via', genero: 'm' },
  { id: 'mato_alto', curto: 'Mato alto', comArtigo: 'mato alto', rotulo: 'Mato alto', genero: 'm' },
  { id: 'iluminacao', curto: 'Luz apagada', comArtigo: 'uma luz apagada', rotulo: 'Iluminação pública', genero: 'f' },
  { id: 'lixo_entulho', curto: 'Lixo / entulho', comArtigo: 'lixo ou entulho', rotulo: 'Lixo/entulho', genero: 'm' },
  { id: 'calcada', curto: 'Calçada', comArtigo: 'uma calçada danificada', rotulo: 'Calçada danificada', genero: 'f' },
  { id: 'sinalizacao', curto: 'Sinalização', comArtigo: 'um problema de sinalização', rotulo: 'Sinalização', genero: 'm' },
  { id: 'arvore', curto: 'Árvore', comArtigo: 'uma árvore com risco', rotulo: 'Árvore (queda/risco/poda)', genero: 'f' },
  { id: 'vazamento_esgoto', curto: 'Vazamento / esgoto', comArtigo: 'um vazamento ou esgoto', rotulo: 'Vazamento/esgoto', genero: 'm' },
  { id: 'outros', curto: 'Outro', comArtigo: 'um problema', rotulo: 'Outros', genero: 'm' },
]

export function categoria(id) {
  return CATEGORIAS.find((c) => c.id === id)
}

export function textoParecido(cat, distanciaM) {
  const c = categoria(cat)
  return `Já tem ${c.comArtigo} ${c.genero === 'f' ? 'relatada' : 'relatado'} a ${Math.round(distanciaM)} m. É o mesmo?`
}

export function passoOnde({ pos }) {
  if (!pos) return { podeSeguir: false, aviso: 'Ative a localização para relatar ou confirmar' }
  return { podeSeguir: true, aviso: null }
}
