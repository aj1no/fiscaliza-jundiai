import {
  createElement,
  Construction,
  Sprout,
  Lightbulb,
  Trash2,
  Footprints,
  Signpost,
  TreeDeciduous,
  Droplets,
  MessageCircle,
} from 'lucide'

// Mesmo mapeamento da v5 (fiscalizacao.js): um ícone por categoria, na ordem dos atalhos.
const SIMBOLOS = {
  buraco: Construction,
  mato_alto: Sprout,
  iluminacao: Lightbulb,
  lixo_entulho: Trash2,
  calcada: Footprints,
  sinalizacao: Signpost,
  arvore: TreeDeciduous,
  vazamento_esgoto: Droplets,
  outros: MessageCircle,
}
export const desenho = (icone) => createElement(icone, { 'aria-hidden': 'true', 'stroke-width': 2 })

export function simboloCategoria(id, classe) {
  const svg = desenho(SIMBOLOS[id] ?? SIMBOLOS.outros)
  if (classe) svg.classList.add(classe)
  return svg
}
