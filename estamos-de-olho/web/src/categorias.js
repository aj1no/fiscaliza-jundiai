const ic = (d) => `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`

export const CATEGORIAS = [
  { id: 'buraco', curto: 'Buraco', comArtigo: 'um buraco', rotulo: 'Buraco na via', cor: '#FFCC00', icone: ic('<ellipse cx="12" cy="14" rx="8" ry="4"/><path d="M4 14v-3M20 14v-3"/>') },
  { id: 'mato_alto', curto: 'Mato alto', comArtigo: 'mato alto', rotulo: 'Mato alto', cor: '#7CCB4A', icone: ic('<path d="M12 21V9M12 13c-3 0-5-2-5-5 3 0 5 2 5 5zM12 15c3 0 5-2 5-5-3 0-5 2-5 5z"/>') },
  { id: 'iluminacao', curto: 'Luz apagada', comArtigo: 'uma luz apagada', rotulo: 'Iluminação pública', cor: '#FFE98A', icone: ic('<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10c1 1 1 2 1 3h6c0-1 0-2 1-3a6 6 0 0 0-4-10z"/>') },
  { id: 'lixo_entulho', curto: 'Lixo / entulho', comArtigo: 'lixo ou entulho', rotulo: 'Lixo/entulho', cor: '#B07A4F', icone: ic('<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>') },
  { id: 'calcada', curto: 'Calçada', comArtigo: 'uma calçada danificada', rotulo: 'Calçada danificada', cor: '#C9C9C9', icone: ic('<path d="M3 18l4-12h10l4 12zM7 12h10"/>') },
  { id: 'sinalizacao', curto: 'Sinalização', comArtigo: 'um problema de sinalização', rotulo: 'Sinalização', cor: '#FF6B3D', icone: ic('<path d="M12 3l9 16H3zM12 10v4M12 17v.01"/>') },
  { id: 'arvore', curto: 'Árvore', comArtigo: 'uma árvore com risco', rotulo: 'Árvore (queda/risco/poda)', cor: '#2FA36B', icone: ic('<path d="M12 22v-6M12 3a6 6 0 0 0-5 9h10a6 6 0 0 0-5-9zM8 16h8"/>') },
  { id: 'vazamento_esgoto', curto: 'Vazamento / esgoto', comArtigo: 'um vazamento ou esgoto', rotulo: 'Vazamento/esgoto', cor: '#4AA8FF', icone: ic('<path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z"/>') },
  { id: 'outros', curto: 'Outro', comArtigo: 'um problema', rotulo: 'Outros', cor: '#B58CFF', icone: ic('<circle cx="6" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="18" cy="12" r="1.5"/>') },
]

export function categoria(id) {
  return CATEGORIAS.find((c) => c.id === id)
}

export function textoParecido(cat, distanciaM) {
  return `Já tem ${categoria(cat).comArtigo} relatado a ${Math.round(distanciaM)} m. É o mesmo?`
}

export function passoOnde({ pos }) {
  if (!pos) return { podeSeguir: false, aviso: 'Ative a localização para relatar ou confirmar' }
  return { podeSeguir: true, aviso: null }
}
