// Regras puras da página Eu: relatos, destaques, próxima conquista, textos de progresso e estado da rota.
// Os níveis e os totais vêm do servidor (meus_emblemas); aqui só se decide o que mostrar e como escrever.
import { SELOS, ORDEM } from './selos.js'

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

const quantia = (n, [singular, plural]) => `${n} ${n === 1 ? singular : plural}`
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

export const rotuloMais = (limite, total, mostrados) => (limite ? `Mostrar mais (${total - mostrados})` : `Ver histórico (${total})`)

export function textoTempoRelato(data, agora = new Date()) {
  const ms = agora - new Date(data)
  const min = Math.floor(ms / 60000)
  if (min < 1) return 'Agora'
  if (min < 60) return min === 1 ? 'Há 1 minuto' : `Há ${min} minutos`
  const h = Math.floor(ms / 3600000)
  if (h < 24) return h === 1 ? 'Há 1 hora' : `Há ${h} horas`
  if (h < 48) return 'Ontem'
  const dias = Math.floor(ms / 86400000)
  if (dias < 30) return `Há ${dias} dias`
  if (dias < 60) return 'Há 1 mês'
  return `Há ${Math.floor(dias / 30)} meses`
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

const unidadeSegundoCriterio = (codigo) => (SELOS[codigo]?.bairro ? ['categoria', 'categorias'] : ['semana', 'semanas'])

// Uma barra por critério da próxima meta (total e variedade nunca se somam). Sem meta (nível máximo) ou
// em emblema de conquista única, não há passos.
export function passosProgresso(e) {
  const s = SELOS[e?.codigo]
  if (!s || s.unica || !(e.prox_quantidade > 0)) return []
  const criterios = [[e.total, e.prox_quantidade, s.unidade], [e.variedade, e.prox_variedade, unidadeSegundoCriterio(e.codigo)]]
  return criterios.filter(([, alvo]) => alvo > 0).map(([n, alvo, un]) => ({
    texto: n > alvo ? `${quantia(n, un)} · meta de ${alvo}` : `${n} de ${quantia(alvo, un)}`,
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
  return `Falta${a + b === 1 ? '' : 'm'} ${falta} para ${destino}.`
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
