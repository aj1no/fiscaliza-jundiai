// Peças das telas de monitoramento, com o desenho do kit: caixa com título (box), botão-link com seta,
// linha de informação e a barra de proporção dos rankings.
import { no } from '../dom.js'
import { montarEstado } from './estados.js'
import { icone } from './icones.js'

export function botao(classe, ...filhos) {
  const b = no('button', classe || null)
  b.type = 'button'
  b.append(...filhos)
  return b
}

export function caixa(titulo, extra, classe = '') {
  const s = no('section', ('box ' + classe).trim())
  const topo = no('div', 'row')
  topo.append(no('h2', null, titulo), ...[extra].flat().filter(Boolean))
  s.append(topo)
  return s
}

export const botaoLink = (texto, aoClicar) => {
  const b = botao('', texto, icone('arrow-up-right'))
  b.addEventListener('click', aoClicar)
  return b
}

export function linhaInfo(texto) {
  const d = no('div', 'info')
  d.append(icone('info'), no('span', null, texto))
  return d
}

// A página pedida por uma seta: um segundo clique chega antes da resposta e não pode sair de 1 à última.
export const paginaCerta = (n, paginas) => Math.max(1, Math.min(n, paginas))

export const vazio = (texto = 'Nenhum registro neste recorte.') => no('div', 'empty', texto)
export const carregando = () => { const d = vazio('Carregando…'); d.setAttribute('role', 'status'); return d }

export function trilho(largura, cor) {
  const t = no('div', 'track')
  const b = no('div')
  b.style.width = largura + '%'
  if (cor) b.style.background = cor
  t.append(b)
  return t
}

// Item de ranking: figura (emblema ou número), nome, valor com o detalhe pequeno e a barra.
export function itemDeRanking({ classe = '', figura, nome, valor, detalhe, barra, cor }) {
  const b = botao(classe, figura)
  const corpo = no('div')
  const linha = no('div', 'row')
  const v = no('b', null, valor + ' ')
  v.append(no('small', null, detalhe))
  linha.append(no('span', null, nome), v)
  corpo.append(linha, trilho(barra, cor))
  b.append(corpo)
  return b
}
export const posicao = (i) => no('span', 'num', String(i + 1).padStart(2, '0'))

// Aviso sobre um mapa (.loading-geo): à espera dele, ou, com `aoTentar`, que ele não abriu.
export function pintarAvisoDoMapa(el, aoTentar) {
  el.setAttribute('role', aoTentar ? 'alert' : 'status')
  if (!aoTentar) return el.replaceChildren(no('span', null, 'Carregando mapa…'))
  const outra = no('button', 'btn', 'Tentar novamente')
  outra.type = 'button'
  outra.addEventListener('click', aoTentar)
  el.replaceChildren(no('span', null, 'Não foi possível abrir o mapa. Confira a conexão e tente de novo ou recarregue a página.'), outra)
}

// Erro de uma leitura no lugar dela, com a nova tentativa.
export function estadoDoErro(erro, aoTentar) {
  if (erro.codigo === 'rede') return montarEstado('offline', { aoTentar })
  const texto = erro.codigo === 'parametros_invalidos' ? 'Algum filtro não vale mais. Limpe os filtros e tente de novo.' : erro.message
  return montarEstado('erro', { texto, aoTentar })
}
