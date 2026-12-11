import { describe, it, expect } from 'vitest'
import { montarMensagem, linkEmail, linkWhatsApp, textoCompleto, separarTexto } from './mensagem.js'

const base = { categoria: 'buraco', bairro: 'Centro', lat: -23.18, lng: -46.88, dias_aberto: 12, relatores_ciclo: 3, vistos_total: 2, status: 'aberto' }
const url = 'https://app.test/#/p/abc'

describe('montarMensagem', () => {
  it('monta a mensagem exata de um buraco aberto', () => {
    const { assunto, corpo } = montarMensagem(base, { urlProblema: url })
    expect(assunto).toBe('Buraco no bairro Centro')
    expect(corpo).toBe(
`Olá. Gostaria de pedir o conserto de um buraco no bairro Centro.
Localização no mapa: https://www.google.com/maps?q=-23.18,-46.88

O problema está aberto há 12 dias e foi confirmado por 5 moradores no
Estamos de olho. Fotos e detalhes: https://app.test/#/p/abc

Protocolo do 156: [escreva aqui]

Obrigado(a).`)
  })
  it('sem bairro usa "em Jundiaí"', () => {
    const { assunto, corpo } = montarMensagem({ ...base, bairro: null }, { urlProblema: url })
    expect(assunto).toBe('Buraco em Jundiaí')
    expect(corpo).toContain('de um buraco em Jundiaí.')
  })
  it('singular: 1 dia e 1 morador', () => {
    const { corpo } = montarMensagem({ ...base, dias_aberto: 1, relatores_ciclo: 1, vistos_total: 0 }, { urlProblema: url })
    expect(corpo).toContain('aberto há 1 dia e foi confirmado por 1 morador no')
  })
  it('resolvido não diz que está aberto', () => {
    const { corpo } = montarMensagem({ ...base, status: 'resolvido' }, { urlProblema: url })
    expect(corpo).not.toContain('está aberto')
    expect(corpo).toContain('O problema foi confirmado por 5 moradores no\nEstamos de olho. Fotos e detalhes:')
    expect(corpo).toContain('Protocolo do 156')
  })
  it('pendente diz só que foi relatado', () => {
    const { corpo } = montarMensagem({ ...base, status: 'pendente' }, { urlProblema: url })
    expect(corpo).toContain('O problema foi relatado no\nEstamos de olho. Fotos e detalhes:')
    expect(corpo).not.toContain('confirmado')
    expect(corpo).not.toContain('está aberto')
  })
  it('M = 0 aberto: aberto há N dias e foi relatado', () => {
    const { corpo } = montarMensagem({ ...base, relatores_ciclo: 0, vistos_total: null }, { urlProblema: url })
    expect(corpo).toContain('O problema está aberto há 12 dias e foi relatado no\nEstamos de olho.')
    expect(corpo).not.toContain('confirmado')
  })
  it('dias_aberto nulo omite o trecho de dias', () => {
    const { corpo } = montarMensagem({ ...base, dias_aberto: null }, { urlProblema: url })
    expect(corpo).toContain('O problema foi confirmado por 5 moradores no\nEstamos de olho.')
    expect(corpo).not.toContain('aberto há')
  })
  it('local aproximado não é apresentado como exato', () => {
    const { corpo } = montarMensagem({ ...base, status: 'pendente', aproximado: true }, { urlProblema: url })
    expect(corpo).toContain('Localização aproximada (área de cerca de 200 m): https://www.google.com/maps?q=-23.18,-46.88')
    expect(corpo).not.toContain('Localização no mapa')
  })
  it('local exato continua como Localização no mapa', () => {
    const { corpo } = montarMensagem({ ...base, aproximado: false }, { urlProblema: url })
    expect(corpo).toContain('Localização no mapa: https://www.google.com/maps?q=-23.18,-46.88')
    expect(corpo).not.toContain('aproximada')
  })
  it('separarTexto desfaz textoCompleto', () => {
    const m = montarMensagem(base, { urlProblema: url })
    expect(separarTexto(textoCompleto(m))).toEqual(m)
  })
})

describe('links', () => {
  it('linkEmail codifica acentos e quebras de linha', () => {
    const l = linkEmail({ assunto: 'Calçada em Jundiaí', corpo: 'Olá\nobrigado' })
    expect(l.startsWith('mailto:ouvidoria@jundiai.sp.gov.br?subject=')).toBe(true)
    expect(l).toContain('Cal%C3%A7ada')
    expect(l).toContain('Ol%C3%A1%0Aobrigado')
    expect(l).not.toContain('\n')
  })
  it('linkWhatsApp usa o número da prefeitura', () => {
    expect(linkWhatsApp('Olá')).toBe('https://wa.me/551145898900?text=Ol%C3%A1')
  })
})
