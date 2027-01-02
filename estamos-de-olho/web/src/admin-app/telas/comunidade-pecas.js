// O que a tela Comunidade e o perfil (telas/perfil.js) desenham igual: avatar, nome, situação, hora e emblema.
import { no } from '../../dom.js'
import { SELOS, arteDe } from '../../selos.js'
import { data, diaDe, hora, iniciais, rotuloSituacaoConta, somarDias } from '../formato.js'
import { icone } from '../icones.js'
import { nomeDoAutor } from './ficha-linha.js'

const CLASSE = { regular: 's2', em_analise: 's1', em_observacao: 's0', suspensa: 's0', banida: 's3' }
export const pilulaDaConta = (situacao) => no('span', 'pill ' + (CLASSE[situacao] ?? ''), rotuloSituacaoConta(situacao))

// Sem apelido, a conta é só o número dela (decisão do proprietário).
export const nomeNaTela = (c) => c.apelido || nomeDoAutor(c)
export function avatarDaConta(c) {
  const a = no('span', 'member-avatar av' + (parseInt(c.conta_id.slice(0, 8), 16) % 5 || 0), c.apelido ? iniciais(c.apelido) : '')
  if (!c.apelido) a.append(icone('user-round'))
  a.setAttribute('aria-hidden', 'true')
  return a
}

// agora: a hora do servidor que veio com os dados.
export function haQuanto(t, agora) {
  const dia = diaDe(t)
  const hoje = diaDe(agora)
  return `${dia === hoje ? 'Hoje' : dia === somarDias(hoje, -1) ? 'Ontem' : data(t)} · ${hora(t)}`
}

export const nomeDoEmblema = (codigo) => SELOS[codigo]?.nome ?? codigo
// comNome: o nome não está escrito ao lado.
export function medalha({ codigo, nivel }, comNome = true) {
  const img = no('img')
  const nome = nomeDoEmblema(codigo)
  img.src = arteDe(codigo, nivel ?? 0)
  img.title = nome + (nivel && !SELOS[codigo]?.unica ? ' · Nível ' + nivel : '')
  img.alt = comNome ? img.title : ''
  return img
}
