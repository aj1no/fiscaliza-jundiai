// A aba Histórico da ficha: relatos, eventos do app e decisões da equipe, em ordem.
import { no } from '../../dom.js'
import { data, hora, rotuloSituacao } from '../formato.js'
import { nomeDoTipo } from './decisao.js'

export const quando = (t) => `${data(t)} · ${hora(t)}`
export const nomeDoAutor = (a) => (a.excluida ? 'conta excluída' : `Conta #${a.conta_id.slice(0, 8)}`)
export const autorCompleto = (a) => (a.excluida || !a.apelido ? nomeDoAutor(a) : `${a.apelido} · ${nomeDoAutor(a)}`)

const EVENTOS = {
  publicado: ['Publicado no mapa', 'Ocorrência validada e disponível para acompanhamento.'],
  resolvido: ['Resolução confirmada', 'Conserto confirmado.'],
  reaberto: ['Reaberta', 'O problema voltou a ser relatado.'],
  contestado: ['Conserto contestado', 'A comunidade informou que o problema continua.'],
  expirado: ['Expirada', 'Encerrada sem conserto confirmado.'],
}
const DECISOES = { aprovacao: 'Relato aprovado', recusa: 'Relato recusado', decisao: 'Status alterado' }
export const rotuloDaDecisao = (d) => d.rotulo || DECISOES[d.acao] || 'Decisão da equipe'
const doStatus = (s) => rotuloSituacao(s === 'pendente' ? 'validacao' : s)

// O servidor grava 'relatado' só quando a ocorrência nasce, na mesma hora do relato original. Os relatos
// seguintes vêm da própria lista de relatos.
export function linhaDoTempo(f) {
  const { eventos, decisoes } = f.linha_do_tempo
  const criacao = eventos.find((e) => e.tipo === 'relatado')
  const original = criacao ? f.relatos.find((r) => r.criado_em === criacao.criado_em) : null
  const itens = eventos.map((e) => {
    if (e === criacao) {
      const texto = 'Registro criado e enviado para validação.'
      return { em: e.criado_em, titulo: 'Relato recebido', sub: data(e.criado_em), texto: original ? `${texto} Enviado por ${autorCompleto(original.autor)}.` : texto }
    }
    const [titulo, texto] = EVENTOS[e.tipo] ?? [e.tipo, '']
    return { em: e.criado_em, titulo, sub: data(e.criado_em), texto }
  })
  for (const r of f.relatos) {
    if (r === original) continue
    itens.push({ em: r.criado_em, titulo: 'Novo relato', sub: quando(r.criado_em), texto: `Mais um relato da mesma ocorrência. Enviado por ${autorCompleto(r.autor)}.` })
  }
  for (const d of decisoes) {
    const mudou = d.de && d.para && d.de !== d.para ? `${doStatus(d.de)} → ${doStatus(d.para)}` : ''
    itens.push({ em: d.criado_em, titulo: rotuloDaDecisao(d), sub: `${d.ator_nome ?? 'Sistema'} · ${quando(d.criado_em)}`, texto: [mudou, d.motivo].filter(Boolean).join('\n') })
  }
  // Os sinais que esperam revisão (só vêm para quem vê a moderação). A análise pendente já é o último item.
  for (const i of f.moderacao?.itens ?? []) {
    if (i.tipo !== 'validacao') itens.push({ em: i.data_fila, titulo: 'Sinalizado para revisão', sub: quando(i.data_fila), texto: (i.causa_rotulo ?? nomeDoTipo(i.tipo)) + '.' })
  }
  itens.sort((a, b) => Date.parse(a.em) - Date.parse(b.em))
  if (f.em_analise) itens.push({ titulo: 'Em análise', sub: 'Agora', texto: 'Aguardando análise da equipe.' })
  else if (f.situacao === 'validacao') itens.push({ titulo: 'Em validação', sub: 'Agora', texto: 'Aguardando verificação da ocorrência.' })
  return itens
}

export function pintarLinhaDoTempo(ficha) {
  const linha = no('div', 'timeline')
  for (const e of linhaDoTempo(ficha)) {
    const d = no('div', 'event')
    d.append(no('b', null, e.titulo), no('small', null, e.sub), no('p', null, e.texto))
    linha.append(d)
  }
  return [no('h3', null, 'Histórico da ocorrência'), linha]
}
