// Cada texto com número passa pelo mesmo plural()/contagem() (plural.js): singular, plural e
// milhar no formato brasileiro ("1.234") em todos os caminhos.
import { describe, it, expect } from 'vitest'
import { numero } from './plural.js'
import { textoDiasAberto, textoHa, textoVistos } from './formato.js'
import { montarMensagem } from './mensagem.js'
import { textoSinal, textoConta, textoDenuncia } from './admin.js'
import { fraseAjuda, fraseConsertados } from './progresso.js'
import { textoTempoRelato, textoFalta } from './eu-regras.js'
import { textoBarraTipo, textoBarraBairro, textoResolvidos } from './numeros-detalhes.js'
import { textoMoradores } from './numeros.js'
import { paragrafosComoFunciona } from './como-funciona.js'

const agora = new Date('2026-12-21T15:00:00-03:00')
const antes = (ms) => new Date(agora.getTime() - ms)
const DIA = 86400000

describe('numero', () => {
  it('formata com separador de milhar', () => {
    expect(numero(1234)).toBe('1.234')
    expect(numero(7)).toBe('7')
  })
})

describe('formato.js', () => {
  it('dias aberto e "há N dias"', () => {
    expect(textoDiasAberto(1)).toBe('1 dia sem conserto')
    expect(textoDiasAberto(3)).toBe('3 dias sem conserto')
    expect(textoDiasAberto(1234)).toBe('1.234 dias sem conserto')
    expect(textoHa(antes(DIA), agora)).toBe('há 1 dia')
    expect(textoHa(antes(1234 * DIA), agora)).toBe('há 1.234 dias')
  })
  it('vistos por N pessoas', () => {
    expect(textoVistos(1, agora, agora)).toBe('visto por 1 pessoa · última vez hoje')
    expect(textoVistos(2, agora, agora)).toBe('visto por 2 pessoas · última vez hoje')
    expect(textoVistos(1234, agora, agora)).toBe('visto por 1.234 pessoas · última vez hoje')
  })
})

describe('mensagem.js', () => {
  const base = { categoria: 'buraco', bairro: 'Centro', lat: -23.18, lng: -46.88, relatores_ciclo: 3, vistos_total: 2, status: 'aberto' }
  const corpo = (dias) => montarMensagem({ ...base, dias_aberto: dias }, { urlProblema: 'https://x.test/p' }).corpo
  it('relatado há N dias', () => {
    expect(corpo(1)).toContain('relatado há 1 dia e')
    expect(corpo(12)).toContain('relatado há 12 dias e')
    expect(corpo(1234)).toContain('relatado há 1.234 dias e')
  })
})

describe('admin.js', () => {
  it('sinal: 1 vez não aparece; N vezes', () => {
    const s = (vezes) => textoSinal({ regra: 'rajada', vezes, criado_em: agora }, agora)
    expect(s(1)).toBe('Muitas ações em poucos minutos · hoje')
    expect(s(2)).toBe('Muitas ações em poucos minutos · 2 vezes · hoje')
    expect(s(1234)).toBe('Muitas ações em poucos minutos · 1.234 vezes · hoje')
  })
  it('conta criada há N dias', () => {
    expect(textoConta(antes(DIA), agora)).toBe('conta criada há 1 dia')
    expect(textoConta(antes(5 * DIA), agora)).toBe('conta criada há 5 dias')
    expect(textoConta(antes(1234 * DIA), agora)).toBe('conta criada há 1.234 dias')
  })
  it('N denúncias', () => {
    const d = (quantidade) => textoDenuncia({ quantidade, ultima: '2026-12-20T12:00:00Z' })
    expect(d(1)).toBe('1 denúncia · última em 20/12/2026')
    expect(d(3)).toBe('3 denúncias · última em 20/12/2026')
    expect(d(1234)).toBe('1.234 denúncias · última em 20/12/2026')
  })
})

describe('progresso.js', () => {
  it('ajudou a mostrar N problemas', () => {
    expect(fraseAjuda(1)).toBe('Você ajudou a mostrar 1 problema da cidade')
    expect(fraseAjuda(4)).toBe('Você ajudou a mostrar 4 problemas da cidade')
    expect(fraseAjuda(1234)).toBe('Você ajudou a mostrar 1.234 problemas da cidade')
  })
  it('M deles já foram consertados', () => {
    expect(fraseConsertados(1, 1)).toBe('Ele já foi consertado')
    expect(fraseConsertados(1, 3)).toBe('1 deles já foi consertado')
    expect(fraseConsertados(2, 3)).toBe('2 deles já foram consertados')
    expect(fraseConsertados(1234, 2000)).toBe('1.234 deles já foram consertados')
  })
})

describe('eu-regras.js', () => {
  it('tempo do relato', () => {
    expect(textoTempoRelato(antes(60000), agora)).toBe('Há 1 minuto')
    expect(textoTempoRelato(antes(5 * 60000), agora)).toBe('Há 5 minutos')
    expect(textoTempoRelato(antes(3600000), agora)).toBe('Há 1 hora')
    expect(textoTempoRelato(antes(5 * 3600000), agora)).toBe('Há 5 horas')
    expect(textoTempoRelato(antes(3 * DIA), agora)).toBe('Há 3 dias')
    expect(textoTempoRelato(antes(45 * DIA), agora)).toBe('Há 1 mês')
    expect(textoTempoRelato(antes(90 * DIA), agora)).toBe('Há 3 meses')
    expect(textoTempoRelato(antes(1234 * 30 * DIA), agora)).toBe('Há 1.234 meses')
  })
  it('Falta / Faltam', () => {
    const e = (total, variedade) => ({ codigo: 'cacador_buracos', nivel: 2, total, variedade, prox_quantidade: total + 0, prox_variedade: variedade })
    expect(textoFalta({ ...e(9, 2), prox_quantidade: 10 })).toBe('Falta 1 buraco para chegar ao ouro.')
    expect(textoFalta({ ...e(8, 2), prox_quantidade: 10 })).toBe('Faltam 2 buracos para chegar ao ouro.')
    expect(textoFalta({ ...e(0, 2), prox_quantidade: 1234 })).toBe('Faltam 1.234 buracos para chegar ao ouro.')
  })
})

describe('numeros-detalhes.js', () => {
  it('barras por tipo e por bairro', () => {
    expect(textoBarraTipo(1)).toBe('1 problema publicado')
    expect(textoBarraTipo(2)).toBe('2 problemas publicados')
    expect(textoBarraTipo(1234)).toBe('1.234 problemas publicados')
    expect(textoBarraBairro(1)).toBe('1 problema aberto')
    expect(textoBarraBairro(2)).toBe('2 problemas abertos')
    expect(textoBarraBairro(1234)).toBe('1.234 problemas abertos')
  })
  it('resolvidos de publicados', () => {
    expect(textoResolvidos(1, 1)).toEqual(['1 de 1', ' problema publicado no período já foi resolvido.'])
    expect(textoResolvidos(1, 2)).toEqual(['1 de 2', ' problemas publicados no período já foram resolvidos.'])
    expect(textoResolvidos(1234, 2000)).toEqual(['1.234 de 2.000', ' problemas publicados no período já foram resolvidos.'])
  })
})

describe('numeros.js', () => {
  it('moradores com relatos, confirmações ou respostas validados', () => {
    expect(textoMoradores(1)).toBe('1 morador teve relatos, confirmações ou respostas validados nos últimos 30 dias')
    expect(textoMoradores(2)).toBe('2 moradores tiveram relatos, confirmações ou respostas validados nos últimos 30 dias')
    expect(textoMoradores(1234)).toBe('1.234 moradores tiveram relatos, confirmações ou respostas validados nos últimos 30 dias')
  })
})

describe('como-funciona.js', () => {
  it('1 pessoa diferente, N pessoas diferentes', () => {
    const [p1] = paragrafosComoFunciona({ sorteio: false, publicar: 1, resolver: 1 })
    expect(p1).toContain('quando 1 pessoa diferente o relata.')
    expect(p1).toContain('Um problema vira resolvido quando 1 pessoa diferente confirma, no local,')
    const [p3] = paragrafosComoFunciona({ sorteio: false, publicar: 3, resolver: 4 })
    expect(p3).toContain('quando 3 pessoas diferentes o relatam.')
    expect(p3).toContain('Um problema vira resolvido quando 4 pessoas diferentes confirmam, no local,')
    const [pm] = paragrafosComoFunciona({ sorteio: true, publicar: 3, resolver: 1234 })
    expect(pm).toContain('Um problema vira resolvido quando 1.234 pessoas diferentes confirmam, no local,')
  })
  it('sem número: várias pessoas diferentes confirmam', () => {
    const [p] = paragrafosComoFunciona({ sorteio: null, publicar: null, resolver: null })
    expect(p).toContain('Um problema vira resolvido quando várias pessoas diferentes confirmam, no local,')
  })
})
