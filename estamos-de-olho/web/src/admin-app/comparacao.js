// Comparação de períodos das Estatísticas (kit: inteligencia.js): os indicadores, o período de referência e como cada
// variação é escrita. As regras são as de app.referencia_valida e app.estatisticas_comparar (migração 0700): aqui a tela só
// evita pedir o que o servidor recusaria. Quem compara é ele, e sem comparação o texto é esse, nunca 0%.
import { LIMITE_DIAS, erroDoPeriodo } from './filtros.js'
import { contagem, dataDoDia, dias as emDias, diasEntre, numero, somarDias } from './formato.js'

// D24: ocorrências, não relatos. As expiradas não existem no kit (D13): sem elas a soma das situações não fecha.
export const INDICADORES = [
  { chave: 'recebidos', nome: 'Ocorrências recebidas', titulo: 'Evolução das ocorrências', icone: 'files' },
  { chave: 'taxa', nome: 'Taxa de resolução', titulo: 'Taxa de resolução', icone: 'circle-check-big' },
  { chave: 'mediana_dias', nome: 'Tempo mediano', titulo: 'Mediana até o conserto', icone: 'timer' },
  { chave: 'participantes', nome: 'Participantes', titulo: 'Participantes distintos', icone: 'users-round' },
  { chave: 'media_dias', nome: 'Tempo médio', titulo: 'Média até o conserto', icone: 'clock' },
  { chave: 'abertos', nome: 'Em aberto', titulo: 'Ocorrências em aberto', icone: 'circle-alert' },
  { chave: 'validacao', nome: 'Em validação', titulo: 'Ocorrências em validação', icone: 'hourglass' },
  { chave: 'resolvidos', nome: 'Resolvidos', titulo: 'Ocorrências resolvidas', icone: 'check' },
  { chave: 'expirados', nome: 'Expiradas', titulo: 'Ocorrências expiradas', icone: 'clock-3' },
]
export const indicador = (chave) => INDICADORES.find((i) => i.chave === chave)
const TEMPOS = ['mediana_dias', 'media_dias']

export const textoDoValor = (chave, v) => (v == null ? '—' : TEMPOS.includes(chave) ? emDias(v) : numero(v) + (chave === 'taxa' ? '%' : ''))
export const SEM_COMPARACAO = 'Sem comparação'
export const textoDaVariacao = (chave, v) => (v == null ? SEM_COMPARACAO
  : (v > 0 ? '+' : '') + numero(v) + (chave === 'taxa' ? ' p.p.' : TEMPOS.includes(chave) ? ' d' : '%'))

const antesDoInicio = (modo, inicio) => (inicio == null ? 'Ainda não há registros.'
  : `${modo === 'manual' ? 'A referência' : 'O período anterior'} começa antes do primeiro registro (${dataDoDia(inicio)}).`)

// Por que a referência não vale ({modo, valida, motivo}, do servidor); vazio quando ela vale.
export function motivoDaReferencia({ modo, valida, motivo }, inicioDados) {
  if (valida) return ''
  return {
    desligada: 'Comparação desativada.',
    antes_do_inicio: antesDoInicio(modo, inicioDados),
    sobreposta: 'A referência precisa terminar antes do período principal.',
    duracao_diferente: 'A referência precisa ter a mesma duração do período principal.',
  }[motivo] ?? 'Referência indisponível no histórico de 365 dias.'
}
// Por que falta a variação de um indicador. motivos: os do servidor; r: a resposta de admin_estatisticas.
// varios: a frase fala de mais de um indicador.
export function motivoDaVariacao(chave, motivos, r, varios = false) {
  if (!r.referencia.valida) return motivoDaReferencia(r.referencia, r.inicio_dados)
  if (chave === 'taxa' && r.filtros.situacao != null) return TAXA_COM_SITUACAO
  if (varios) return motivos[chave] === 'base_zero' ? 'Estes indicadores são zero na referência.' : 'Estes indicadores não têm valor em pelo menos um dos períodos.'
  return motivos[chave] === 'base_zero' ? 'Este indicador é zero na referência.' : 'Este indicador não tem valor em pelo menos um dos períodos.'
}
// Sob uma lista de grupos, em que só alguns podem estar sem comparação: a frase diz onde, e não a lista inteira. motivo: o de um grupo.
export const motivoOndeFalta = (motivo) => `“${SEM_COMPARACAO}” aparece onde este indicador ${motivo === 'base_zero' ? 'é zero na referência' : 'não tem valor em pelo menos um dos períodos'}.`
export const TAXA_COM_SITUACAO = 'A taxa inclui todas as situações.'

export const frasePeriodos = (de, ate) => dataDoDia(de) + (de === ate ? '' : ' – ' + dataDoDia(ate))

// O pedido da referência, pelo recuo em dias: null = o período anterior, 0 = sem comparação, n = o período que começa n dias
// antes do principal. Em dias, ela acompanha o principal quando ele muda.
export const paraReferencia = (recuo, de) => (recuo == null ? { modo: 'auto' } : recuo ? { modo: 'manual', de: somarDias(de, -recuo) } : { modo: 'nenhum' })

// O diálogo de períodos. modo: auto | manual | off. inicioDados: undefined enquanto não se sabe.
// → { pronto, dias, desloca, refDe, refAte, texto }
export function conferirPeriodos({ de, ate, modo, refDe, hoje, inicioDados }) {
  if (erroDoPeriodo(de, ate, hoje)) return { pronto: false, desloca: null, refDe: '', refAte: '', texto: 'Confira as datas do período principal.' }
  const n = diasEntre(de, ate) + 1
  const quantos = contagem(n, 'dia', 'dias')
  const base = { pronto: true, dias: n, desloca: null, refDe: '', refAte: '' }
  if (modo === 'off') return { ...base, desloca: 0, texto: `${quantos} de análise.` }
  const inicio = modo === 'manual' ? refDe : somarDias(de, -n)
  const antes = inicioDados === null || (inicioDados !== undefined && inicio < inicioDados)
  if (modo === 'manual') {
    const fim = inicio && somarDias(inicio, n - 1)
    if (!inicio || fim >= de || inicio < somarDias(hoje, -LIMITE_DIAS)) {
      return { ...base, pronto: false, texto: 'A referência precisa terminar antes do período principal e caber nos 365 dias disponíveis. Reduza o período ou selecione “Sem comparação”.' }
    }
    if (antes) return { ...base, pronto: false, texto: `${antesDoInicio(modo, inicioDados)} Escolha outra data ou selecione “Sem comparação”.` }
  } else if (antes) return { ...base, texto: `${antesDoInicio(modo, inicioDados)} A análise fica sem comparação.` }
  return {
    ...base, desloca: modo === 'manual' ? diasEntre(inicio, de) : null, refDe: inicio, refAte: somarDias(inicio, n - 1),
    texto: `Dois períodos de ${quantos}, alinhados pelo primeiro dia.`,
  }
}

// Os grupos pelo indicador, do maior para o menor: sem valor no fim, empate pelo total e, depois, a ordem do servidor.
export const ordenarGrupos = (grupos, chave) =>
  [...grupos].sort((a, b) => (b.atual[chave] ?? -1) - (a.atual[chave] ?? -1) || b.atual.recebidos - a.atual.recebidos)
