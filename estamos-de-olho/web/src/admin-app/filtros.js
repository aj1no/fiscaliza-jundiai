// Recorte comum das telas (kit: dash.js:40-53, 423-429, 893): um estado só, {de, ate, bairro, categoria,
// situacao, agrupamento}, em memória. Quem valida de verdade é app.admin_filtros; aqui a tela evita pedir o
// que o servidor recusaria e leva o recorte no endereço quando uma tela abre outra (#lista?de=…&situacao=…).
import { CATEGORIAS } from '../categorias.js'
import { dataDoDia, diaCurto, diasEntre, somarDias } from './formato.js'

export const PADRAO = 30
export const ATALHOS = [7, 30, 90]
export const LIMITE_DIAS = 364
export const SITUACOES = ['aberto', 'validacao', 'resolvido'] // as três do filtro, na ordem do kit (dash.js:15)
// Só a lista mostra recusadas e expiradas (D13); nas outras telas o filtro volta a "todas".
const SO_DA_LISTA = ['recusado', 'expirado']

const SEM_FILTRO = { bairro: null, categoria: null, situacao: null }
const periodoPadrao = (hoje) => ({ de: somarDias(hoje, -(PADRAO - 1)), ate: hoje })

// 'AAAA-MM-DD' que existe no calendário (2026-02-31 não existe).
const ehDia = (d) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d ?? '')) return false
  const t = Date.parse(d + 'T12:00:00Z')
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === d
}

export function erroDoPeriodo(de, ate, hoje) {
  if (!de || !ate || de > ate) return 'A data inicial deve ser anterior ou igual à final.'
  const primeiro = somarDias(hoje, -LIMITE_DIAS)
  if (!ehDia(de) || !ehDia(ate) || de < primeiro || ate > hoje) return `Escolha datas de ${dataDoDia(primeiro)} a ${dataDoDia(hoje)}.`
  return null
}

export const diasDoPeriodo = ({ de, ate }) => diasEntre(de, ate) + 1
export const agrupamentoPara = (de, ate) => (diasDoPeriodo({ de, ate }) > 65 ? 'S' : 'D')

export function rotuloPeriodo({ de, ate }, hoje) {
  const n = diasDoPeriodo({ de, ate })
  if (ate === hoje && ATALHOS.includes(n)) return `Últimos ${n} dias`
  return `${diaCurto(de)} – ${diaCurto(ate)}`
}

// p_filtros das RPCs do lote 03.
export const paraServidor = ({ de, ate, bairro, categoria, situacao }) => ({ de, ate, bairro, categoria, situacao })

const CHAVES = ['de', 'ate', 'bairro', 'categoria', 'situacao']

// O hash que abre `tela` com este recorte; `extra` leva o que não é filtro (o protocolo da ficha).
export function paraLink(tela, recorte, extra = {}) {
  const p = new URLSearchParams()
  for (const k of CHAVES) if (recorte[k] != null) p.set(k, String(recorte[k]))
  for (const [k, v] of Object.entries(extra)) if (v != null) p.set(k, String(v))
  const busca = p.toString()
  return '#' + tela + (busca ? '?' + busca : '')
}

// Parâmetros do hash para o recorte. Endereço é texto de fora: o que não vale cai para o padrão. Sem nenhuma
// chave de filtro, null (fica o recorte da memória).
export function doLink(params, hoje) {
  if (!CHAVES.some((k) => params?.[k] != null)) return null
  const { de, ate, bairro, categoria, situacao } = params
  const periodo = erroDoPeriodo(de, ate, hoje) ? periodoPadrao(hoje) : { de, ate }
  return {
    ...periodo,
    bairro: /^[1-9]\d{0,8}$/.test(bairro ?? '') ? Number(bairro) : null,
    categoria: CATEGORIAS.some((c) => c.id === categoria) ? categoria : null,
    situacao: [...SITUACOES, ...SO_DA_LISTA].includes(situacao) ? situacao : null,
  }
}

export function criarRecorte({ hoje }) {
  const inicial = () => ({ ...periodoPadrao(hoje), ...SEM_FILTRO, agrupamento: 'D' })
  let r = inicial()
  let telaAtual = null
  let origem = null

  return {
    atual: () => ({ ...r }),
    hoje: () => hoje,
    padrao: () => r.ate === hoje && diasDoPeriodo(r) === PADRAO && r.bairro == null && r.categoria == null && r.situacao == null,
    mudar(mudancas) { r = { ...r, ...mudancas } },
    // Período escolhido no diálogo: o agrupamento acompanha a duração.
    mudarPeriodo(de, ate) { r = { ...r, de, ate, agrupamento: agrupamentoPara(de, ate) } },
    limpar() { r = inicial() },
    // Troca de conta ou perda de acesso (registrarCache em sessao.js).
    clear() { r = inicial(); telaAtual = null; origem = null },
    // Para isolarCaches (sessao.js). O dia pode ter virado no meio.
    fotografar() {
      const foto = { r, telaAtual, origem, hoje }
      return () => {
        const agora = hoje
        ;({ r, telaAtual, origem, hoje } = foto)
        this.definirHoje(agora)
      }
    },
    // O dia vira com o painel aberto: o período que terminava hoje anda junto; o escolhido fica, dentro do limite.
    definirHoje(novo) {
      if (novo === hoje) return
      const n = diasDoPeriodo(r)
      if (r.ate === hoje) r = { ...r, de: somarDias(novo, -(n - 1)), ate: novo }
      hoje = novo
      const primeiro = somarDias(hoje, -LIMITE_DIAS)
      if (r.de < primeiro) r.de = primeiro
      if (erroDoPeriodo(r.de, r.ate, hoje)) r = { ...r, ...periodoPadrao(hoje) }
    },
    // O recorte de agora volta quando a pessoa sair da lista de volta para `tela` (kit: statsReturn).
    guardarOrigem(tela) { origem = { tela, recorte: { ...r } } },
    origem: () => origem?.tela ?? null,
    // Chegada a uma tela: as exceções de cada central.
    entrar(tela) {
      if (origem && telaAtual === 'lista' && tela !== 'lista') {
        if (tela === origem.tela) r = { ...origem.recorte }
        origem = null
      }
      telaAtual = tela
      if (tela === 'estatisticas' || tela === 'moderacao' || (tela !== 'lista' && SO_DA_LISTA.includes(r.situacao))) r = { ...r, situacao: null }
    },
  }
}
