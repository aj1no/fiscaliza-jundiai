import { describe, expect, it } from 'vitest'
import { CORES_TAXA, CORES_VOLUME, SEM_DADOS, creditoDosBairros, criarEscala, pontosParaMapa, resumoDosPontos, separarContornos, tamanhoDoGrupo } from './mapa-classes.js'

const b = (bairro_id, nome, total, resolvidos, tem_contorno = true, centro = { lat: -23, lng: -46 }) => ({ bairro_id, nome, total, resolvidos, tem_contorno, centro })

describe('crédito dos contornos', () => {
  const texto = (f) => creditoDosBairros(f).map((x) => x.texto).join(' e ')
  it('cadastro real: o mesmo texto de sempre, com o endereço da licença', () => {
    expect(creditoDosBairros(['osm'])).toEqual([{ texto: '© OpenStreetMap (ODbL)', href: 'https://www.openstreetmap.org/copyright' }])
  })
  it('contornos do GeoJundiaí não são creditados ao OpenStreetMap', () => {
    expect(texto(['geojundiai'])).toBe('GeoJundiaí')
    expect(texto(['geojundiai', 'osm'])).toBe('GeoJundiaí e © OpenStreetMap (ODbL)')
  })
  it('contorno sem fonte informada: a tela diz isso, sem dar o crédito a ninguém', () => {
    expect(texto(['nao_informada'])).toBe('fonte não informada')
  })
  it('nada desenhado ou ainda não lido: sem crédito', () => {
    expect(creditoDosBairros([])).toEqual([])
    expect(creditoDosBairros(undefined)).toEqual([])
  })
})

describe('classes de quantidade (kit: colorScale)', () => {
  it('cinco classes iguais até o maior total', () => {
    const e = criarEscala({ taxa: false, maior: 269 })
    expect(e.rotulos).toEqual(['1–54', '55–108', '109–162', '163–216', '217–269'])
    expect(e.cor(1, 0)).toBe(CORES_VOLUME[0])
    expect(e.cor(54, 0)).toBe(CORES_VOLUME[0])
    expect(e.cor(55, 0)).toBe(CORES_VOLUME[1])
    expect(e.cor(269, 0)).toBe(CORES_VOLUME[4])
  })
  it('totais pequenos: uma classe por número, sem classe vazia', () => {
    expect(criarEscala({ taxa: false, maior: 3 }).rotulos).toEqual(['1', '2', '3'])
    expect(criarEscala({ taxa: false, maior: 7 }).rotulos).toEqual(['1–2', '3–4', '5–6', '7'])
    expect(criarEscala({ taxa: false, maior: 6000 }).rotulos[4]).toBe('4.801–6.000')
  })
  it('nada registrado: só "Sem dados"', () => {
    expect(criarEscala({ taxa: false, maior: 0 }).rotulos).toEqual([])
  })
})

describe('classes de taxa', () => {
  const e = criarEscala({ taxa: true, maior: 10 })
  it('os limites 30, 40, 50 e 60 pertencem à classe de cima', () => {
    expect(e.rotulos).toEqual(['<30%', '30 a <40%', '40 a <50%', '50 a <60%', '≥60%'])
    expect([29.99, 30, 40, 50, 60, 100].map((p) => CORES_TAXA.indexOf(e.cor(10000, p * 100)))).toEqual([0, 1, 2, 3, 4, 4])
  })
  it('sem dados é cinza; taxa 0% é a primeira classe', () => {
    expect(e.cor(0, 0)).toBe(SEM_DADOS)
    expect(e.cor(5, 0)).toBe(CORES_TAXA[0])
    expect(CORES_TAXA).not.toContain(SEM_DADOS)
  })
})

describe('bairros sem contorno (D4)', () => {
  it('separa com e sem contorno, e as partes somam o total', () => {
    const lista = [b(1, 'A', 5, 1), b(2, 'B', 4, 2, false), b(3, 'C', 0, 0, false), b(null, null, 2, 0, false, null), b(4, 'D', 0, 0)]
    const s = separarContornos(lista)
    expect(s.semContorno.map((x) => x.nome)).toEqual(['B', null])
    expect(s.vazios).toBe(1)
    expect(s.comContorno).toBe(2)
    expect(s.bairros).toBe(4)
    const soma = (l) => l.reduce((n, x) => n + x.total, 0)
    expect(soma(lista.filter((x) => x.tem_contorno)) + soma(s.semContorno)).toBe(soma(lista))
  })
})

describe('pontos', () => {
  const p = (protocolo, categoria, situacao, bairro = 'A') => ({ protocolo, lat: -23.1, lng: -46.9, categoria, situacao, bairro })
  it('cada situação com o pino dela; expirada leva o emblema da categoria, nunca o pino de outra situação', () => {
    const f = pontosParaMapa([p(1, 'buraco', 'aberto'), p(2, 'arvore', 'validacao'), p(3, 'outros', 'resolvido'), p(4, 'buraco', 'expirado'), p(5, 'buraco', 'futura')]).features
    expect(f.map((x) => x.properties.img)).toEqual(['pino-aberto-buraco', 'pino-pendente-arvore', 'pino-resolvido-outros', 'emblema-buraco', 'emblema-buraco'])
    expect(f[0].geometry.coordinates).toEqual([-46.9, -23.1])
  })
  it('resumo: total, resolvidos por categoria e situações somam', () => {
    const r = resumoDosPontos([p(1, 'buraco', 'aberto'), p(2, 'buraco', 'resolvido'), p(3, 'arvore', 'expirado')])
    expect(r.total).toBe(3)
    expect(r.categorias).toEqual([{ categoria: 'buraco', total: 2, resolvidos: 1 }, { categoria: 'arvore', total: 1, resolvidos: 0 }])
    expect(r.situacoes).toEqual({ aberto: 1, resolvido: 1, expirado: 1 })
    expect(Object.values(r.situacoes).reduce((a, x) => a + x, 0)).toBe(r.total)
  })
  it('categorias empatadas saem na ordem do catálogo, seja qual for a ordem dos pontos', () => {
    const r = resumoDosPontos([p(1, 'arvore', 'aberto'), p(2, 'outros', 'aberto'), p(3, 'sinalizacao', 'aberto'), p(4, 'outros', 'aberto')])
    expect(r.categorias.map((c) => c.categoria)).toEqual(['outros', 'sinalizacao', 'arvore'])
  })
  it('tamanho do grupo tem teto', () => {
    expect(tamanhoDoGrupo(4, 1.38, 60)).toBeCloseTo(33.76)
    expect(tamanhoDoGrupo(100000, 1.38, 60)).toBe(60)
  })
})
