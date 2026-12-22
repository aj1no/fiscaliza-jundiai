// Regras puras da página Eu: relatos, destaques, próxima conquista, textos de progresso e estado da rota.
// Os níveis e os totais vêm do servidor (meus_emblemas); aqui só se decide o que mostrar e como escrever.
import { SELOS, ORDEM } from './selos.js'
import { plural, contagem, numero } from './plural.js'

const SITUACOES = ['todos', 'pendente', 'aberto', 'resolvido']
const VER = ['todos', 'conquistados', 'a_conquistar']

// Rótulos dos relatos, como na referência (conta/colecao.js): diferem dos de categorias.js, que são do mapa.
const ROTULOS_RELATO = {
  buraco: 'Buraco na via', mato_alto: 'Mato alto', iluminacao: 'Iluminação pública', lixo_entulho: 'Lixo ou entulho',
  calcada: 'Calçada danificada', sinalizacao: 'Sinalização', arvore: 'Árvore em risco', vazamento_esgoto: 'Vazamento ou esgoto',
  outros: 'Outro problema',
}
export const rotuloRelato = (categoria) => ROTULOS_RELATO[categoria] ?? ROTULOS_RELATO.outros

// Estado de um relato: `visual` escolhe o pino e a cor (pendente, aberto ou resolvido); um problema
// expirado nunca foi publicado e aparece como pendente, com o texto "Expirado".
export function estadoRelato(status) {
  if (status === 'resolvido') return { visual: 'resolvido', rotulo: 'Resolvido' }
  if (status === 'aberto') return { visual: 'aberto', rotulo: 'Em aberto' }
  if (status === 'expirado') return { visual: 'pendente', rotulo: 'Expirado' }
  return { visual: 'pendente', rotulo: 'Em validação' }
}

export const quantia = (n, [singular, plurais]) => contagem(n, singular, plurais)

// Textos aprovados pelo dono (21/12).
export const TXT_TUDO_COMPLETO = 'Parabéns! Você alcançou o nível máximo em todos os emblemas!'
export const TXT_COLECAO_VAZIA = 'Nenhum emblema nesta situação.'
export const TXT_PERFIL_VAZIO = 'Nenhum emblema conquistado ainda.'

// Os dois números do cabeçalho da página Eu, com a palavra concordando com cada um.
export const rotulosImpacto = (enviados, resolvidos) => [
  `${plural(enviados, 'relato', 'relatos')} ${plural(enviados, 'enviado', 'enviados')}`,
  plural(resolvidos, 'resolvido', 'resolvidos'),
]

// Só para leitor de tela: "4 de 12 relatos" (concorda com o total) e "13 emblemas. Todos".
export const textoInfoRelatos = (mostrados, total) => `${mostrados} de ${contagem(total, 'relato', 'relatos')}`
export const textoAvisoColecao = (n, situacao) => `${contagem(n, 'emblema', 'emblemas')}. ${situacao}`
const maisRecente = (a, b) => new Date(b.relatado_em) - new Date(a.relatado_em)

// Um relato por problema, o mais recente primeiro.
function distintos(relatos) {
  const vistos = new Map()
  for (const r of [...(relatos ?? [])].sort(maisRecente)) if (!vistos.has(r.problema_id)) vistos.set(r.problema_id, r)
  return [...vistos.values()]
}

export function resumoRelatos(relatos) {
  const lista = distintos(relatos)
  return { enviados: lista.length, resolvidos: lista.filter((r) => r.status === 'resolvido').length }
}

export function filtrarRelatos(relatos, filtro) {
  const lista = distintos(relatos)
  return SITUACOES.includes(filtro) && filtro !== 'todos' ? lista.filter((r) => r.status === filtro) : lista
}

export const quantosMostrar = ({ compacto, limite }) => limite || (compacto ? 3 : 4)

export const proximoLimite = (mostrados) => mostrados + 8

export const rotuloMais = (limite, total, mostrados) => (limite ? `Mostrar mais (${numero(total - mostrados)})` : `Ver histórico (${numero(total)})`)

export function textoTempoRelato(data, agora = new Date()) {
  const ms = agora - new Date(data)
  const min = Math.floor(ms / 60000)
  if (min < 1) return 'Agora'
  if (min < 60) return `Há ${contagem(min, 'minuto', 'minutos')}`
  const h = Math.floor(ms / 3600000)
  if (h < 24) return `Há ${contagem(h, 'hora', 'horas')}`
  if (h < 48) return 'Ontem'
  const dias = Math.floor(ms / 86400000)
  if (dias < 30) return `Há ${contagem(dias, 'dia', 'dias')}`
  if (dias < 60) return 'Há 1 mês'
  return `Há ${contagem(Math.floor(dias / 30), 'mês', 'meses')}`
}

const posicao = (codigo) => ORDEM.indexOf(codigo)
const quando = (e) => (e.conquistado_em ? new Date(e.conquistado_em).getTime() : 0)

// Até 3 emblemas com nível >= 1, o mais recentemente conquistado primeiro (empate: ordem do catálogo).
export function destaques(emblemas) {
  return (emblemas ?? [])
    .filter((e) => e.nivel >= 1)
    .sort((a, b) => quando(b) - quando(a) || posicao(a.codigo) - posicao(b.codigo))
    .slice(0, 3)
}

const faltaRelativa = (e) => Math.max(0, e.prox_quantidade - e.total) / e.prox_quantidade

// O emblema de nível 0 mais perto da primeira meta; sem nenhum, o próximo nível mais perto. null: tudo no máximo.
export function proximaConquista(emblemas) {
  const lista = (emblemas ?? []).filter((e) => e.prox_quantidade > 0)
  const zerados = lista.filter((e) => e.nivel === 0)
  const base = zerados.length ? zerados : lista
  return [...base].sort((a, b) => faltaRelativa(a) - faltaRelativa(b) || posicao(a.codigo) - posicao(b.codigo))[0] ?? null
}

// Todos os 13 emblemas no nível máximo (nenhuma próxima meta). Lista vazia ou incompleta nunca é "tudo completo".
export const tudoCompleto = (emblemas) => Array.isArray(emblemas) && emblemas.length === ORDEM.length && emblemas.every((e) => e.prox_quantidade == null)

export const unidadeSegundoCriterio = (codigo) => (SELOS[codigo]?.bairro ? ['categoria', 'categorias'] : ['semana', 'semanas'])

// Uma barra por critério da próxima meta (total e variedade nunca se somam). Sem meta (nível máximo) ou
// em emblema de conquista única, não há passos.
export function passosProgresso(e) {
  const s = SELOS[e?.codigo]
  if (!s || s.unica || !(e.prox_quantidade > 0)) return []
  const criterios = [[e.total, e.prox_quantidade, s.unidade], [e.variedade, e.prox_variedade, unidadeSegundoCriterio(e.codigo)]]
  return criterios.filter(([, alvo]) => alvo > 0).map(([n, alvo, un]) => ({
    texto: n > alvo ? `${quantia(n, un)} · meta de ${numero(alvo)}` : `${numero(n)} de ${quantia(alvo, un)}`,
    pct: Math.min(100, (n / alvo) * 100),
    cumprido: n >= alvo,
  }))
}

// "Faltam 7 buracos e 2 semanas para chegar ao ouro." (o texto do kit, com os números do servidor).
export function textoFalta(e) {
  if (e.nivel >= 3) return 'Você chegou ao ouro!'
  if (!(e.prox_quantidade > 0)) return null
  const s = SELOS[e.codigo]
  const a = Math.max(0, e.prox_quantidade - e.total)
  const b = Math.max(0, (e.prox_variedade ?? 0) - e.variedade)
  if (a + b === 0) return null
  const falta = [a && quantia(a, s.unidade), b && quantia(b, unidadeSegundoCriterio(e.codigo))].filter(Boolean).join(' e ')
  const alvo = e.nivel + 1
  const destino = alvo === 1 ? 'ganhar o emblema' : `chegar ${alvo === 2 ? 'à prata' : 'ao ouro'}`
  return `${plural(a + b, 'Falta', 'Faltam')} ${falta} para ${destino}.`
}

// ----- coleção e ficha -----

const NOMES_NIVEL = ['', 'Menta', 'Prata', 'Ouro']
export const ROMANOS = ['', 'I', 'II', 'III']

// Os 13 emblemas na ordem do catálogo, só os do filtro: todos, conquistados (nível >= 1) ou a_conquistar.
export function filtrarColecao(emblemas, ver) {
  const ordenados = [...(emblemas ?? [])].sort((a, b) => posicao(a.codigo) - posicao(b.codigo))
  if (ver === 'conquistados') return ordenados.filter((e) => e.nivel >= 1)
  if (ver === 'a_conquistar') return ordenados.filter((e) => !(e.nivel >= 1))
  return ordenados
}

export function contagemFiltros(emblemas) {
  const lista = emblemas ?? []
  const conquistados = lista.filter((e) => e.nivel >= 1).length
  return { todos: lista.length, conquistados, a_conquistar: lista.length - conquistados }
}

// Os degraus da ficha: um por nível, com o que cada um pede e em que pé a pessoa está. As metas vêm do
// servidor (e.metas, de meus_emblemas: [[quantidade, variedade], ...]), a mesma fonte que calcula o nível.
export function degraus(e) {
  const s = SELOS[e?.codigo]
  if (!s || !Array.isArray(e.metas)) return []
  const uVariedade = unidadeSegundoCriterio(e.codigo)
  return e.metas.map(([q, v], k) => {
    const nivel = k + 1
    const requisitos = [quantia(q, s.unidade), ...(v ? [`+ ${quantia(v, uVariedade)}`] : [])]
    const estado = nivel === e.nivel ? 'Seu nível' : nivel < e.nivel ? 'Conquistado' : nivel === e.nivel + 1 ? 'Próxima meta' : 'Bloqueado'
    return { nivel, rotulo: s.unica ? 'Conquista única' : `${ROMANOS[nivel]} · ${NOMES_NIVEL[nivel]}`, requisitos, estado }
  })
}

// Aviso da ficha: só onde há semanas a alternar (fora do fiscal) e ainda falta ouro.
export const notaSemanas = (e) => {
  const s = SELOS[e?.codigo]
  return s && !s.unica && !s.bairro && e.nivel < 3 ? 'Cada problema conta uma vez. As semanas com atividade podem ser alternadas.' : null
}

// O que a ficha pública diz de cada emblema (conta/perfil.js, ajudaPublica); sem texto próprio, a categoria.
const AJUDA_PUBLICA = {
  cacador_buracos: 'Buracos na via',
  olho_no_mato: 'Mato alto',
  fiscal_do_bairro: 'Problemas publicados no mesmo bairro',
  confirmador: 'Confirmações de resolução',
  pioneiro: 'Primeira pessoa a identificar um problema',
}
export function textoPublico(codigo) {
  const s = SELOS[codigo]
  if (s?.unica) return 'Primeiro relato publicado na cidade.'
  return AJUDA_PUBLICA[codigo] ?? (s?.categoria ? rotuloRelato(s.categoria) : null)
}

// Rota: #/eu?f=aberto&n=12 (filtro e quantos relatos aparecem) e #/eu?emblemas&ver=conquistados (coleção).
export function estadoEu(hash) {
  const q = new URLSearchParams(String(hash ?? '').split('?', 2)[1] ?? '')
  const n = Number(q.get('n'))
  const f = q.get('f')
  const ver = q.get('ver')
  return {
    colecao: q.has('emblemas'),
    filtro: SITUACOES.includes(f) ? f : 'todos',
    limite: Number.isInteger(n) && n > 0 ? n : 0,
    ver: VER.includes(ver) ? ver : 'todos',
  }
}

export function hashEu({ colecao, filtro, limite, ver }) {
  const partes = []
  if (colecao) partes.push('emblemas')
  if (filtro && filtro !== 'todos') partes.push(`f=${filtro}`)
  if (limite > 0) partes.push(`n=${limite}`)
  if (ver && ver !== 'todos') partes.push(`ver=${ver}`)
  return partes.length ? `#/eu?${partes.join('&')}` : '#/eu'
}
