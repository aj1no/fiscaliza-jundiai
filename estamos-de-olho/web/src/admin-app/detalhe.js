// Detalhe rápido de uma ocorrência (kit: detail, dash.js:368-373), aberto pela tabela da Visão geral e pelos
// pinos do mapa. Mostra só o que a resposta trouxe: os pontos do mapa não têm data nem resolução.
import { no } from '../dom.js'
import { srcMascote, categoria } from '../categorias.js'
import { abrirDialogo } from './dialogo.js'
import { icone } from './icones.js'
import { SEM_BAIRRO, data, protocoloTexto, rotuloCategoria, rotuloSituacao } from './formato.js'
import { AVISO_AREA } from './rotas.js'

const CLASSE = { aberto: 's0', validacao: 's1', resolvido: 's2', recusado: 's3' }
export const etiqueta = (situacao) => no('span', 'pill ' + (CLASSE[situacao] ?? 'expirado'), rotuloSituacao(situacao))

// Emblema da categoria, como no kit (art()).
export function arte(id) {
  const img = no('img')
  img.alt = ''
  const c = categoria(id)
  if (c) img.src = srcMascote(c)
  return img
}

export function abrirDetalhe(x, { can, navegar, avisar }) {
  if (!can('lista', 'r')) return avisar(AVISO_AREA)
  const linhas = [['Categoria', rotuloCategoria(x.categoria)]]
  if (x.criado_em) linhas.push(['Data', data(x.criado_em)])
  linhas.push(['Bairro', x.bairro ?? SEM_BAIRRO], ['Situação', etiqueta(x.situacao)])
  if (x.criado_em) linhas.push(['Resolução', x.resolvido_em ? data(x.resolvido_em) : '—'])
  if (x.em_analise != null) linhas.push(['Revisão', x.em_analise ? 'Sinalizada' : 'Sem sinalização'])
  const corpo = linhas.map(([k, v]) => {
    const l = no('div', 'row detail')
    const b = no('b')
    b.append(v)
    l.append(no('span', null, k), b)
    return l
  })
  const ficha = no('button', 'primary', 'Abrir ficha completa')
  ficha.type = 'button'
  ficha.id = 'review'
  corpo.push(ficha)
  let noMapa
  if (x.bairro_id != null && can('mapa', 'r')) {
    noMapa = no('button', 'btn')
    noMapa.type = 'button'
    noMapa.id = 'at'
    noMapa.append(icone('map-pin'), 'Ver bairro no mapa')
    corpo.push(noMapa)
  }
  const { fechar } = abrirDialogo({ titulo: protocoloTexto(x.protocolo), corpo })
  ficha.addEventListener('click', () => { fechar(); navegar('lista', { situacao: null }, { params: { protocolo: x.protocolo } }) })
  noMapa?.addEventListener('click', () => { fechar(); navegar('mapa', { bairro: x.bairro_id }) })
}
