// O trecho entre duas atividades de uma conta (kit: intervalStats e analyzeIntervals, dash.js:1035-1050), com a regra de
// app.deslocamento_atipico (20261222000530): metros × 0,06 ÷ (minutos + 1), acima de 120. Funções puras, para a exibição:
// quem põe a conta na fila é o servidor, e o número dele vale mais do que o daqui.
import { numero } from './formato.js'

export const LIMITE_KMH = 120
const TIPOS = new Set(['relato', 'confirmacao']) // só o que teve a presença conferida

export const kmhComMargem = (metros, minutos) => (metros * 0.06) / (minutos + 1)
export const atipico = (metros, minutos) => kmhComMargem(metros, minutos) > LIMITE_KMH

// Linha reta no elipsoide WGS84, como ST_Distance: dentro da cidade, a diferença é menor que um metro.
function metrosEntre(a, b) {
  const rad = Math.PI / 180
  const e2 = 0.00669437999014
  const meio = ((a.lat + b.lat) / 2) * rad
  const w = 1 - e2 * Math.sin(meio) ** 2
  const n = 6378137 / Math.sqrt(w)
  return Math.hypot(((n * (1 - e2)) / w) * (b.lat - a.lat) * rad, n * Math.cos(meio) * (b.lng - a.lng) * rad)
}
const minutoDe = (e) => Math.floor(Date.parse(e.criado_em) / 60000)

// a e b: { criado_em, lat, lng }, em qualquer ordem. kmh: a média teórica, nula no mesmo minuto.
export function intervalo(a, b) {
  const metros = metrosEntre(a, b)
  const minutos = Math.abs(minutoDe(b) - minutoDe(a))
  return { metros, minutos, kmh: minutos ? (metros * 0.06) / minutos : null, kmh_margem: kmhComMargem(metros, minutos), alerta: atipico(metros, minutos) }
}

// Cada evento, na ordem da hora, com o trecho que chega nele ({ de, metros, … }) e se é ponta de um trecho em alerta.
// doServidor: os trechos de admin_conta_trechos.
export function marcarAlertas(eventos, doServidor = []) {
  const lista = eventos.filter((e) => TIPOS.has(e.tipo)).sort((a, b) => Date.parse(a.criado_em) - Date.parse(b.criado_em)).map((e) => ({ ...e, trecho: null, alerta: false }))
  lista.forEach((e, i) => {
    if (!i) return
    const antes = lista[i - 1]
    e.trecho = { ...(doServidor.find((t) => t.de_evento === antes.evento && t.ate_evento === e.evento) ?? intervalo(antes, e)), de: antes.evento }
    if (e.trecho.alerta) e.alerta = antes.alerta = true
  })
  return lista
}

// ===== textos =====
const casa = (n) => numero(Math.round(n * 10) / 10)
// Uma casa, como no kit. O que passa do limite e seria arredondado para ele ganha as casas que faltam para se ver.
export function textoDaVelocidade(kmh) {
  if (kmh == null) return 'Indefinida'
  for (let casas = 1; casas <= 6; casas++) {
    const n = Number(kmh.toFixed(casas))
    if (kmh <= LIMITE_KMH || n > LIMITE_KMH) return n.toLocaleString('pt-BR', { maximumFractionDigits: casas }) + ' km/h'
  }
  return `Mais de ${LIMITE_KMH} km/h`
}
export const textoDaDistancia = (m) => (m < 1000 ? numero(Math.round(m)) + ' m' : casa(m / 1000) + ' km')
export const textoDaDuracao = (min) => [[Math.floor(min / 1440), 'd'], [Math.floor((min % 1440) / 60), 'h'], [min % 60, 'min']].filter(([n]) => n).map((p) => p.join(' ')).join(' ') || 'Mesmo minuto'
export const textoDoTrecho = ({ metros, minutos }) => `${textoDaDistancia(metros)} ${minutos ? `em ${numero(minutos)} min` : 'no mesmo minuto'}`
