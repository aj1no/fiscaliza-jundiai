import { describe, it, expect } from 'vitest'
import {
  conferirPresenca, conferirLeitura, estadoAposExpirar, falhaDePresenca, erroDePresenca, textoDoErro,
  TXT_ATUALIZE, TXT_IMPRECISO, TXT_LOCALIZACAO_ATUALIZADA, avisoAposRenovar,
} from './presenca.js'
import { distanciaMetros } from './geo.js'
import { ErroApp, mensagemDe } from './erros.js'

const LIMITES = { raioM: 150, precisaoMaxM: 100, idadeMaxMs: 30000 }
const AGORA = 1_000_000
const ponto = { lat: -23.1857, lng: -46.8978 }
// Pessoa a m metros ao norte do ponto, pela mesma esfera de distanciaMetros.
const aoNorte = (m) => ({ lat: ponto.lat + (m / 6371008.8) * (180 / Math.PI), lng: ponto.lng })
const leitura = (extra = {}) => ({ ...ponto, precisao: 12, instante: AGORA, ...extra })

describe('conferirPresenca', () => {
  it('leitura de agora, precisa e no ponto passa', () => {
    expect(conferirPresenca(leitura(), ponto, LIMITES, AGORA)).toBe('')
  })

  it('idade: 30 s passa e 30,001 s expira', () => {
    expect(conferirPresenca(leitura({ instante: AGORA - 30000 }), ponto, LIMITES, AGORA)).toBe('')
    expect(conferirPresenca(leitura({ instante: AGORA - 30001 }), ponto, LIMITES, AGORA))
      .toBe('Atualize sua localização para relatar.')
  })

  it('leitura mais de 1 s no futuro expira', () => {
    expect(conferirPresenca(leitura({ instante: AGORA + 1000 }), ponto, LIMITES, AGORA)).toBe('')
    expect(conferirPresenca(leitura({ instante: AGORA + 1001 }), ponto, LIMITES, AGORA)).toBe(TXT_ATUALIZE)
  })

  it('sem leitura ou sem instante pede atualização', () => {
    expect(conferirPresenca(null, ponto, LIMITES, AGORA)).toBe(TXT_ATUALIZE)
    expect(conferirPresenca(leitura({ instante: undefined }), ponto, LIMITES, AGORA)).toBe(TXT_ATUALIZE)
    expect(conferirPresenca(leitura({ instante: NaN }), ponto, LIMITES, AGORA)).toBe(TXT_ATUALIZE)
  })

  it('precisão não finita ou não positiva', () => {
    for (const precisao of [0, -3, NaN, Infinity, undefined, null]) {
      expect(conferirPresenca(leitura({ precisao }), ponto, LIMITES, AGORA), String(precisao))
        .toBe('GPS impreciso. Tente localizar novamente.')
    }
    expect(TXT_IMPRECISO).toBe('GPS impreciso. Tente localizar novamente.')
  })

  it('precisão 100 passa e 100,4 diz a margem arredondada para cima', () => {
    expect(conferirPresenca(leitura({ precisao: 100 }), ponto, LIMITES, AGORA)).toBe('')
    expect(conferirPresenca(leitura({ precisao: 100.4 }), ponto, LIMITES, AGORA))
      .toBe('GPS impreciso. Margem de erro de 101 m. Aguarde até cair para 100 m ou menos.')
  })

  it('os números saem em pt-BR', () => {
    expect(conferirPresenca(leitura({ precisao: 1234.2 }), ponto, LIMITES, AGORA))
      .toBe('GPS impreciso. Margem de erro de 1.235 m. Aguarde até cair para 100 m ou menos.')
    expect(conferirPresenca(leitura({ ...aoNorte(1499.5) }), ponto, LIMITES, AGORA))
      .toBe('O ponto está a 1.500 m de você. O limite é de 150 m.')
  })

  it('distância: 150 m passa e acima disso dá a distância (151 m) e o limite', () => {
    expect(distanciaMetros(aoNorte(150), ponto)).toBeCloseTo(150, 6)
    expect(conferirPresenca(leitura({ ...aoNorte(149.9999) }), ponto, LIMITES, AGORA)).toBe('')
    expect(conferirPresenca(leitura({ ...aoNorte(150) }), ponto, LIMITES, AGORA)).toBe('')
    expect(conferirPresenca(leitura({ ...aoNorte(150.6) }), ponto, LIMITES, AGORA))
      .toBe('O ponto está a 151 m de você. O limite é de 150 m.')
  })

  it('usa os limites recebidos (a config do servidor)', () => {
    const outros = { raioM: 80, precisaoMaxM: 50, idadeMaxMs: 10000 }
    expect(conferirPresenca(leitura({ precisao: 60 }), ponto, outros, AGORA))
      .toBe('GPS impreciso. Margem de erro de 60 m. Aguarde até cair para 50 m ou menos.')
    expect(conferirPresenca(leitura({ instante: AGORA - 10001 }), ponto, outros, AGORA)).toBe(TXT_ATUALIZE)
    expect(conferirPresenca(leitura({ ...aoNorte(99.5) }), ponto, outros, AGORA))
      .toBe('O ponto está a 100 m de você. O limite é de 80 m.')
  })

  it('ponto ou posição sem coordenadas pede atualização', () => {
    expect(conferirPresenca(leitura(), null, LIMITES, AGORA)).toBe(TXT_ATUALIZE)
    expect(conferirPresenca(leitura({ lat: NaN }), ponto, LIMITES, AGORA)).toBe(TXT_ATUALIZE)
  })
})

describe('conferirLeitura', () => {
  it('confere só idade e precisão, sem ponto', () => {
    expect(conferirLeitura(leitura({ lat: -23.0 }), LIMITES, AGORA)).toBe('')
    expect(conferirLeitura(leitura({ instante: AGORA - 30001 }), LIMITES, AGORA)).toBe(TXT_ATUALIZE)
    expect(conferirLeitura(leitura({ precisao: 101 }), LIMITES, AGORA))
      .toBe('GPS impreciso. Margem de erro de 101 m. Aguarde até cair para 100 m ou menos.')
  })
})

describe('falhaDePresenca', () => {
  it('classifica o texto', () => {
    expect(falhaDePresenca('')).toBe(null)
    expect(falhaDePresenca(TXT_ATUALIZE)).toBe('expirou')
    expect(falhaDePresenca(TXT_IMPRECISO)).toBe('impreciso')
    expect(falhaDePresenca(conferirPresenca(leitura({ precisao: 200 }), ponto, LIMITES, AGORA))).toBe('impreciso')
    expect(falhaDePresenca(conferirPresenca(leitura({ ...aoNorte(300) }), ponto, LIMITES, AGORA))).toBe('distancia')
  })
})

describe('erroDePresenca e textoDoErro', () => {
  it('o texto da conferência chega à tela', () => {
    const e = erroDePresenca('GPS impreciso. Margem de erro de 101 m. Aguarde até cair para 100 m ou menos.')
    expect(e).toBeInstanceOf(ErroApp)
    expect(textoDoErro(e)).toBe('GPS impreciso. Margem de erro de 101 m. Aguarde até cair para 100 m ou menos.')
  })
  it('os outros erros usam a mensagem do código', () => {
    expect(textoDoErro(new ErroApp('gps_impreciso'))).toBe(mensagemDe('gps_impreciso'))
    expect(textoDoErro(new Error('x'))).toBe(mensagemDe('desconhecido'))
  })
})

describe('estadoAposExpirar', () => {
  it('zera só a leitura e mantém o que a pessoa já fez', () => {
    const f = new Blob(['x'])
    const s = {
      pos: leitura(), erroPos: new Error('velho'), categoria: 'buraco', pino: { lat: 1, lng: 2 },
      descricao: 'x', foto: f, recusados: ['a'], problemaId: null,
    }
    const t = estadoAposExpirar(s)
    expect(t.pos).toBe(null)
    expect(t.erroPos).toBe(null)
    expect(t.descricao).toBe('x')
    expect(t.foto).toBe(f)
    expect(t.pino).toEqual({ lat: 1, lng: 2 })
    expect(t.categoria).toBe('buraco')
    expect(t.recusados).toEqual(['a'])
    expect(s.pos).not.toBe(null)
  })
})

describe('aviso depois de renovar a leitura (decisão do dono, 21/12)', () => {
  it('o texto é exato e não é um dos avisos de erro', () => {
    expect(TXT_LOCALIZACAO_ATUALIZADA).toBe('Localização atualizada. Toque em enviar.')
    expect(TXT_LOCALIZACAO_ATUALIZADA).not.toBe(TXT_ATUALIZE)
  })
  it('com leitura nova, mostra a localização atualizada, como status (não como alerta)', () => {
    expect(avisoAposRenovar(leitura())).toEqual({ texto: TXT_LOCALIZACAO_ATUALIZADA, tipo: 'status' })
  })
  it('sem leitura (falha), não há aviso de sucesso: quem chama mantém o texto da falha', () => {
    expect(avisoAposRenovar(null)).toBeNull()
    expect(avisoAposRenovar(undefined)).toBeNull()
  })
})
