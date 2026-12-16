// Atalhos e destinos da home da v5 (juntos-verde/src/ciclo.js e fiscalizacao.js).
// Os ids são os de categorias.js; os rótulos são os aprovados para esta superfície.

export const ATALHOS = [
  { id: 'buraco', rotulo: 'Buraco na via' },
  { id: 'mato_alto', rotulo: 'Mato alto' },
  { id: 'iluminacao', rotulo: 'Iluminação pública' },
  { id: 'lixo_entulho', rotulo: 'Lixo ou entulho' },
  { id: 'calcada', rotulo: 'Calçada danificada' },
  { id: 'sinalizacao', rotulo: 'Sinalização' },
  { id: 'arvore', rotulo: 'Árvore em risco' },
  { id: 'vazamento_esgoto', rotulo: 'Vazamento ou esgoto' },
  { id: 'outros', rotulo: 'Outro problema' },
]

export const DESTINOS = [
  { rotulo: 'Meus relatos', filtro: 'todos' },
  { rotulo: 'Em validação', filtro: 'pendente' },
  { rotulo: 'Em aberto', filtro: 'aberto' },
  { rotulo: 'Resolvido', filtro: 'resolvido' },
]

export const hrefAtalho = (id) => '#mapa/relatar-' + id
export const hrefDestino = (filtro) => '#mapa/lista-' + filtro

// Destinos dos links da home que abrem o mapa: "Ver ocorrências", os 9 atalhos e os 4 destinos.
export const HREF_VER_OCORRENCIAS = '#mapa'
export function linksDoMapa() {
  return [HREF_VER_OCORRENCIAS, ...ATALHOS.map((a) => hrefAtalho(a.id)), ...DESTINOS.map((d) => hrefDestino(d.filtro))]
}
