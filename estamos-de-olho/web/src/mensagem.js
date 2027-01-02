import { CANAIS } from './canais.js'
import { categoria } from './categorias.js'
import { contagem } from './plural.js'

const PREFIXO = 'Assunto: '
const CAMPO_VAZIO = '[escreva aqui]'

export const TXT_NAO_CARREGA = 'Não foi possível carregar este problema. Ele pode estar esperando confirmação ou não existir mais.'
export const TXT_LINK_RESTRITO = 'Enquanto o problema não for confirmado, só quem tem conta no Juntos de Olho consegue abrir este link.'

export const temCampoVazio = (texto) => String(texto ?? '').includes(CAMPO_VAZIO)

const dias = (n) => contagem(n, 'dia', 'dias')

// DD/MM/AAAA no fuso de São Paulo, igual em qualquer máquina.
const dataBR = (iso) =>
  new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric' })
    .format(new Date(iso))

export function montarMensagem(d, { urlProblema, modo = 'primeiro' }) {
  if (d.status === 'resolvido') return null
  const cat = categoria(d.categoria)
  const lugar = d.bairro ? `no bairro ${d.bairro}` : 'em Jundiaí'
  const nomeCurto = d.categoria === 'outros' ? 'Problema' : cat.curto
  const assunto = `${nomeCurto} ${lugar}`
  const maps = `https://www.google.com/maps?q=${d.lat},${d.lng}`
  const abertura = modo === 'cobrar'
    ? `Olá. Já pedi o conserto de ${cat.comArtigo} ${lugar} e ainda não foi resolvido.`
    : `Olá. Gostaria de pedir o conserto de ${cat.comArtigo} ${lugar}.`
  const local = d.aproximado
    ? [`Localização aproximada (área de cerca de ${d.raio_m ?? 200} m): ${maps}`, 'Rua ou ponto de referência: [escreva aqui]']
    : [`Localização no mapa: ${maps}`]
  let situacao
  if (d.status === 'pendente') {
    situacao = ['O problema foi relatado no Juntos de Olho e ainda aguarda confirmação.', 'O que estou vendo: [escreva aqui]']
  } else if (d.ciclo_atual > 1 && d.reaberto_em) {
    situacao = [`O problema voltou a ser relatado em ${dataBR(d.reaberto_em)} no Juntos de Olho.`, `Ver detalhes: ${urlProblema}`]
  } else {
    const t = d.dias_aberto === 0
      ? 'O problema foi relatado há menos de 1 dia e já foi confirmado pela comunidade no Juntos de Olho.'
      : d.dias_aberto != null
      ? `O problema foi relatado há ${dias(d.dias_aberto)} e confirmado pela comunidade no Juntos de Olho.`
      : 'O problema foi confirmado pela comunidade no Juntos de Olho.'
    situacao = [t, `Ver detalhes: ${urlProblema}`]
  }
  const corpo = [
    abertura,
    ...local,
    '',
    ...situacao,
    ...(modo === 'cobrar' ? ['', 'Protocolo do 156: [escreva aqui]'] : []),
    '',
    'Obrigado(a).',
  ].join('\n')
  return { assunto, corpo }
}

// Trocar o modo só reescreve o texto se a pessoa não mexeu nele.
export const deveTrocarTexto = (atual, ultimoGerado) => atual === ultimoGerado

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
