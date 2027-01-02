// Números e datas do painel: 1.234, vírgula decimal, datas e horas em America/Sao_Paulo.
import { contagem, numero } from '../plural.js'
import { categoria } from '../categorias.js'
import { ESTADOS } from '../v5/pinos.js'
import { ROTULOS_STATUS } from '../formato.js'
export { numero, contagem, plural } from '../plural.js'

const FUSO = 'America/Sao_Paulo'
const fmtData = new Intl.DateTimeFormat('pt-BR', { timeZone: FUSO, day: '2-digit', month: '2-digit', year: 'numeric' })
const fmtHora = new Intl.DateTimeFormat('pt-BR', { timeZone: FUSO, hour: '2-digit', minute: '2-digit' })
const fmtDataHora = new Intl.DateTimeFormat('pt-BR', { timeZone: FUSO, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' })
const fmtDia = new Intl.DateTimeFormat('sv-SE', { timeZone: FUSO })
const fmtCurto = new Intl.DateTimeFormat('pt-BR', { timeZone: 'UTC', day: '2-digit', month: 'short' })

export const data = (t) => fmtData.format(new Date(t))
export const hora = (t) => fmtHora.format(new Date(t))
export const dataHora = (t) => fmtDataHora.format(new Date(t))
// Dia 'AAAA-MM-DD' no fuso de São Paulo.
export const diaDe = (t) => fmtDia.format(new Date(t))

// 'AAAA-MM-DD HH:MM' em Jundiaí, para as exportações (ordena como texto e abre como data nas planilhas).
export const dataHoraCurta = (t) => `${diaDe(t)} ${hora(t)}`

// 'AAAA-MM-DD' ± n dias (aritmética de calendário, sem fuso).
export function somarDias(dia, n) {
  const d = new Date(dia + 'T12:00:00Z')
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
export const dataDoDia = (dia) => dia.split('-').reverse().join('/')
export const diasEntre = (de, ate) => Math.round((Date.parse(ate + 'T12:00:00Z') - Date.parse(de + 'T12:00:00Z')) / 86400000)
// '22 dez' (dash.js:41, sem o ' de ' e o ponto).
export const diaCurto = (dia) => fmtCurto.format(new Date(dia + 'T12:00:00Z')).replace(' de ', ' ').replace('.', '')

// Cabeçalho do dia na lista do histórico: "Hoje · 22/12/2026", "Ontem · 21/12/2026" ou a data.
export function rotuloDia(dia, hoje) {
  const d = dataDoDia(dia)
  if (dia === hoje) return 'Hoje · ' + d
  if (dia === somarDias(hoje, -1)) return 'Ontem · ' + d
  return d
}

export const iniciais = (nome) => String(nome ?? '').trim().split(/\s+/).slice(0, 2).map((s) => s[0] ?? '').join('').toUpperCase()

// Busca sem acento nem caixa.
export const semAcento = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

// Tempo em dias: "1 dia", "3,3 dias"; sem conserto, travessão.
export const dias = (n) => (n == null ? '—' : contagem(n, 'dia', 'dias'))
// Parte do todo com uma casa: "20,1%"; sem total não há taxa, e travessão não é 0% (kit: pct).
export const parte = (v, total) => (total ? numero(Math.round((1000 * v) / total) / 10) + '%' : '—')

// Tempo decorrido na lista (kit: duration): minutos, horas e depois dias inteiros.
export function duracao(min, situacao) {
  if (min >= 1440) return contagem(Math.floor(min / 1440), 'dia', 'dias')
  if (situacao === 'recusado') return '< 1 dia'
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h`
}

// Rótulos do catálogo do app cidadão, pelos códigos do servidor (validacao é o "pendente" do banco).
// Um código novo aparece como veio, nunca como outra coisa.
const SITUACAO = { aberto: ESTADOS.aberto, validacao: ESTADOS.pendente, resolvido: ESTADOS.resolvido, expirado: ROTULOS_STATUS.expirado, recusado: 'Recusado' }
export const rotuloSituacao = (s) => (Object.hasOwn(SITUACAO, s) ? SITUACAO[s] : String(s))
const SITUACAO_CONTA = { regular: 'Regular', em_analise: 'Em análise', em_observacao: 'Em observação', suspensa: 'Suspensa', banida: 'Banida' }
export const rotuloSituacaoConta = (s) => SITUACAO_CONTA[s] ?? String(s)
export const rotuloCategoria = (id) => categoria(id)?.rotulo ?? String(id)
export const SEM_BAIRRO = 'Sem bairro'
// O mesmo texto de app.protocolo_texto, para as respostas que trazem só o número.
export const protocoloTexto = (n) => 'JO-' + String(n).padStart(5, '0')
