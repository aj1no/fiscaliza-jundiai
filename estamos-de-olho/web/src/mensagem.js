import { CANAIS } from './canais.js'
import { categoria } from './categorias.js'
import { pessoasViram, textoLugar } from './situacao.js'

const PREFIXO = 'Assunto: '

const dias = (n) => (n === 1 ? '1 dia' : `${n} dias`)
const moradores = (n) => (n === 1 ? '1 morador' : `${n} moradores`)

export function montarMensagem(d, { urlProblema }) {
  const cat = categoria(d.categoria)
  const lugar = d.bairro ? `no bairro ${d.bairro}` : 'em Jundiaí'
  const assunto = `${cat.curto} ${lugar}`
  const m = pessoasViram(d)
  const aberto = !d.status || d.status === 'aberto'
  const confirmado = d.status !== 'pendente' && m >= 1
  const fato = confirmado ? `foi confirmado por ${moradores(m)}` : 'foi relatado'
  const tempo = aberto && d.dias_aberto != null ? `está aberto há ${dias(d.dias_aberto)} e ` : ''
  const situacao = `O problema ${tempo}${fato} no\nEstamos de olho.`
  const corpo = [
    `Olá. Gostaria de pedir o conserto de ${cat.comArtigo} ${lugar}.`,
    `${d.aproximado ? 'Localização aproximada (área de cerca de 200 m)' : 'Localização no mapa'}: https://www.google.com/maps?q=${d.lat},${d.lng}`,
    '',
    `${situacao} Fotos e detalhes: ${urlProblema}`,
    '',
    'Protocolo do 156: [escreva aqui]',
    '',
    'Obrigado(a).',
  ].join('\n')
  return { assunto, corpo }
}

export const textoCompleto = ({ assunto, corpo }) => `${PREFIXO}${assunto}\n\n${corpo}`

// Inverso de textoCompleto, para o texto que a pessoa pode ter editado.
export function separarTexto(texto) {
  if (texto.startsWith(PREFIXO)) {
    const i = texto.indexOf('\n\n')
    if (i >= 0) return { assunto: texto.slice(PREFIXO.length, i), corpo: texto.slice(i + 2) }
  }
  return { assunto: '', corpo: texto }
}

export const linkEmail = ({ assunto, corpo }) =>
  `mailto:${CANAIS.ouvidoria.email}?subject=${encodeURIComponent(assunto)}&body=${encodeURIComponent(corpo)}`

export const linkWhatsApp = (texto) => `https://wa.me/${CANAIS.whatsapp.numero}?text=${encodeURIComponent(texto)}`
