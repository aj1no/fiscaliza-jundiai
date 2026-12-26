import { describe, it, expect } from 'vitest'
import { temCampoVazio, TXT_NAO_CARREGA, montarMensagem, linkEmail, linkWhatsApp, textoCompleto, separarTexto, deveTrocarTexto } from './mensagem.js'

const base = { categoria: 'buraco', bairro: 'Centro', lat: -23.18, lng: -46.88, dias_aberto: 12, relatores_ciclo: 3, vistos_total: 2, status: 'aberto' }
const url = 'https://app.test/#/p/abc'

const MAPS = 'https://www.google.com/maps?q=-23.18,-46.88'

describe('montarMensagem', () => {
  it('aberto: texto exato, primeiro pedido, sem protocolo', () => {
    const { assunto, corpo } = montarMensagem(base, { urlProblema: url })
    expect(assunto).toBe('Buraco no bairro Centro')
    expect(corpo).toBe(
`Olá. Gostaria de pedir o conserto de um buraco no bairro Centro.
Localização no mapa: ${MAPS}

O problema foi relatado há 12 dias e confirmado pela comunidade no Juntos de Olho.
Ver detalhes: https://app.test/#/p/abc

Obrigado(a).`)
    expect(corpo).not.toContain('Protocolo')
  })
  it('aberto sem dias_aberto', () => {
    const { corpo } = montarMensagem({ ...base, dias_aberto: null }, { urlProblema: url })
    expect(corpo).toContain('O problema foi confirmado pela comunidade no Juntos de Olho.')
    expect(corpo).not.toContain('relatado há')
  })
  it('menos de 1 dia quando dias_aberto é 0 (não diz "hoje")', () => {
    const { corpo } = montarMensagem({ ...base, dias_aberto: 0 }, { urlProblema: url })
    expect(corpo).toContain('O problema foi relatado há menos de 1 dia e já foi confirmado pela comunidade no Juntos de Olho.')
    expect(corpo).not.toContain('0 dias')
    expect(corpo).not.toContain('confirmado hoje')
  })
  it('pendente: sem link do app, sem fotos, sem protocolo, com o que estou vendo', () => {
    const { corpo } = montarMensagem({ ...base, status: 'pendente' }, { urlProblema: url })
    expect(corpo).toContain('O problema foi relatado no Juntos de Olho e ainda aguarda confirmação.')
    expect(corpo).toContain('O que estou vendo: [escreva aqui]')
    expect(corpo).not.toContain('http://')
    expect(corpo).not.toContain('app.test')
    expect(corpo).not.toContain('Ver detalhes')
    expect(corpo).not.toContain('Fotos')
    expect(corpo).not.toContain('Protocolo')
    expect(corpo).not.toContain('confirmado')
  })
  it('pendente aproximado: raio e linha da referência', () => {
    const { corpo } = montarMensagem({ ...base, status: 'pendente', aproximado: true, raio_m: 350 }, { urlProblema: url })
    expect(corpo).toContain(`Localização aproximada (área de cerca de 350 m): ${MAPS}\nRua ou ponto de referência: [escreva aqui]`)
    expect(corpo).not.toContain('Localização no mapa')
    expect(corpo).not.toContain('app.test')
  })
  it('aproximado sem raio_m usa 200 m', () => {
    const { corpo } = montarMensagem({ ...base, aproximado: true }, { urlProblema: url })
    expect(corpo).toContain('área de cerca de 200 m')
  })
  it('exato continua como Localização no mapa', () => {
    const { corpo } = montarMensagem({ ...base, aproximado: false }, { urlProblema: url })
    expect(corpo).toContain(`Localização no mapa: ${MAPS}`)
    expect(corpo).not.toContain('aproximada')
    expect(corpo).not.toContain('Rua ou ponto')
  })
  it('reaberto: texto com a data e link', () => {
    const { corpo } = montarMensagem({ ...base, ciclo_atual: 2, reaberto_em: '2026-12-10T15:00:00Z' }, { urlProblema: url })
    expect(corpo).toContain('O problema voltou a ser relatado em 10/12/2026 no Juntos de Olho.')
    expect(corpo).toContain('Ver detalhes: https://app.test/#/p/abc')
    expect(corpo).not.toContain('relatado há')
  })
  it('data usa America/Sao_Paulo: 02:00Z do dia 11 ainda é dia 10', () => {
    const { corpo } = montarMensagem({ ...base, ciclo_atual: 2, reaberto_em: '2026-12-11T02:00:00Z' }, { urlProblema: url })
    expect(corpo).toContain('em 10/12/2026 no')
  })
  it('ciclo 2 sem reaberto_em (servidor antigo) cai no aberto', () => {
    const { corpo } = montarMensagem({ ...base, ciclo_atual: 2, reaberto_em: null }, { urlProblema: url })
    expect(corpo).toContain('confirmado pela comunidade')
  })
  it('ciclo 1 com reaberto_em não é reaberto', () => {
    const { corpo } = montarMensagem({ ...base, ciclo_atual: 1, reaberto_em: '2026-12-10T15:00:00Z' }, { urlProblema: url })
    expect(corpo).toContain('confirmado pela comunidade')
  })
  it('servidor antigo sem os campos novos não quebra', () => {
    const { corpo } = montarMensagem(base, { urlProblema: url })
    expect(corpo).toContain('Ver detalhes: ')
  })
  it('cobrar: abre com Já pedi e leva o protocolo', () => {
    const { corpo } = montarMensagem(base, { urlProblema: url, modo: 'cobrar' })
    expect(corpo.startsWith('Olá. Já pedi o conserto de um buraco no bairro Centro e ainda não foi resolvido.\n')).toBe(true)
    expect(corpo).toContain('Protocolo do 156: [escreva aqui]')
  })
  it('primeiro explícito não leva protocolo', () => {
    const { corpo } = montarMensagem(base, { urlProblema: url, modo: 'primeiro' })
    expect(corpo).toContain('Olá. Gostaria de pedir o conserto de um buraco no bairro Centro.')
    expect(corpo).not.toContain('Protocolo')
  })
  it('sem bairro usa "em Jundiaí"', () => {
    const { assunto, corpo } = montarMensagem({ ...base, bairro: null }, { urlProblema: url })
    expect(assunto).toBe('Buraco em Jundiaí')
    expect(corpo).toContain('conserto de um buraco em Jundiaí.')
  })
  it('categoria Outros fica gramatical', () => {
    const { assunto, corpo } = montarMensagem({ ...base, categoria: 'outros', bairro: null }, { urlProblema: url })
    expect(assunto).toBe('Problema em Jundiaí')
    expect(corpo).toContain('Gostaria de pedir o conserto de um problema em Jundiaí.')
  })
  it('resolvido devolve null', () => {
    expect(montarMensagem({ ...base, status: 'resolvido' }, { urlProblema: url })).toBeNull()
  })
  it('nenhum corpo cita número de pessoas', () => {
    const casos = [base, { ...base, status: 'pendente' }, { ...base, ciclo_atual: 2, reaberto_em: '2026-12-10T15:00:00Z' }, { ...base, aproximado: true }]
    for (const d of casos) for (const modo of ['primeiro', 'cobrar']) {
      const { corpo } = montarMensagem({ ...d, relatores_ciclo: 7, vistos_ciclo: 4 }, { urlProblema: url, modo })
      expect(corpo).not.toMatch(/\d+ morador/)
      expect(corpo).not.toMatch(/\d+ pessoa/)
      expect(corpo).not.toMatch(/\d+ vezes/)
    }
  })
  it('separarTexto desfaz textoCompleto', () => {
    const m = montarMensagem(base, { urlProblema: url })
    expect(separarTexto(textoCompleto(m))).toEqual(m)
  })
})

describe('temCampoVazio', () => {
  it('detecta [escreva aqui]', () => {
    expect(temCampoVazio('Rua: [escreva aqui]')).toBe(true)
    expect(temCampoVazio('Rua: Av. Brasil')).toBe(false)
    expect(temCampoVazio('')).toBe(false)
  })
  it('a mensagem pronta de pendente tem campo vazio', () => {
    expect(temCampoVazio(montarMensagem({ ...base, status: 'pendente' }, { urlProblema: url }).corpo)).toBe(true)
    expect(temCampoVazio(montarMensagem(base, { urlProblema: url }).corpo)).toBe(false)
  })
  it('texto de erro compartilhado', () => {
    expect(TXT_NAO_CARREGA).toBe('Não foi possível carregar este problema. Ele pode estar esperando confirmação ou não existir mais.')
  })
})

describe('deveTrocarTexto', () => {
  it('só quando o texto não foi editado', () => {
    expect(deveTrocarTexto('abc', 'abc')).toBe(true)
    expect(deveTrocarTexto('abcd', 'abc')).toBe(false)
    expect(deveTrocarTexto('', 'abc')).toBe(false)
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
