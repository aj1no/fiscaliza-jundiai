import { describe, it, expect, vi } from 'vitest'

vi.mock('./supabase.js', () => ({ supabase: {} }))

import { limitarAoRaio, pinoInicialDoOnde, desfazerUltimaRecusa } from './telas/relatar.js'
import { distanciaMetros } from './geo.js'

const centro = { lat: -23.1857, lng: -46.8978 }
const aoNorte = (m) => ({ lat: centro.lat + m / 111195, lng: centro.lng })
const aoLeste = (m) => ({ lat: centro.lat, lng: centro.lng + m / (111195 * Math.cos((centro.lat * Math.PI) / 180)) })

describe('limitarAoRaio', () => {
  it('ponto dentro do raio não muda', () => {
    const p = aoNorte(100)
    expect(limitarAoRaio(centro, p, 150)).toEqual(p)
  })
  it('ponto a 300 m volta para a borda (150 m) na mesma direção', () => {
    for (const p of [aoNorte(300), aoLeste(300)]) {
      const r = limitarAoRaio(centro, p, 150)
      expect(Math.abs(distanciaMetros(centro, r) - 150)).toBeLessThan(1)
      // mesma direção: o ponto limitado fica sobre o segmento centro->p
      const dCentroP = distanciaMetros(centro, p)
      expect(Math.abs(distanciaMetros(centro, r) + distanciaMetros(r, p) - dCentroP)).toBeLessThan(1)
    }
  })
  it('ponto exatamente no centro não muda', () => {
    expect(limitarAoRaio(centro, { ...centro }, 150)).toEqual(centro)
  })
})

import { mensagemDeSucesso } from './telas/relatar.js'

describe('mensagemDeSucesso', () => {
  const SORTEIO = 'Relato recebido. Quem passar pelo local poderá ser convidado a confirmar.'
  const CLASSICO = 'Relato recebido. Ele precisa ser relatado por outras pessoas para ser publicado no mapa.'
  it('relato novo pendente com sorteio', () => {
    expect(mensagemDeSucesso({ status: 'pendente', limiar_sorteado: 2 })).toBe(SORTEIO)
  })
  it('relato novo pendente no clássico', () => {
    expect(mensagemDeSucesso({ status: 'pendente', limiar_publicacao: 3 })).toBe(CLASSICO)
  })
  it('somou a um problema existente, mesmo pendente', () => {
    expect(mensagemDeSucesso({ status: 'pendente', limiar_publicacao: 3 }, true)).toBe('Obrigado! Seu relato foi somado a este problema.')
    expect(mensagemDeSucesso({ status: 'aberto' }, true)).toBe('Obrigado! Seu relato foi somado a este problema.')
  })
  it('sem dados', () => {
    expect(mensagemDeSucesso(null)).toBe('Relato recebido.')
    expect(mensagemDeSucesso(null, true)).toBe('Obrigado! Seu relato foi somado a este problema.')
    expect(mensagemDeSucesso({ status: 'aberto' })).toBe('Relato recebido.')
    expect(mensagemDeSucesso({ status: 'pendente' })).toBe('Relato recebido.')
  })
})

import { escolhaDoOnde, primeiroNaoRecusado, pinoDaReabertura, aposErroDeEnvio } from './telas/relatar.js'

describe('escolhaDoOnde', () => {
  it('sim: usa o problema e zera os recusados', () => {
    expect(escolhaDoOnde('sim', { id: 'A' }, ['X'])).toEqual({ problemaId: 'A', recusados: [] })
  })
  it('nao: recusa o parecido', () => {
    expect(escolhaDoOnde('nao', { id: 'B' }, ['A'])).toEqual({ problemaId: null, recusados: ['A', 'B'] })
  })
  it('aqui: mantém os recusados', () => {
    expect(escolhaDoOnde('aqui', null, ['A'])).toEqual({ problemaId: null, recusados: ['A'] })
  })
})

describe('primeiroNaoRecusado', () => {
  it('pula os recusados', () => {
    expect(primeiroNaoRecusado([{ id: 'A' }, { id: 'B' }], ['A'])).toEqual({ id: 'B' })
  })
  it('sem sobra, devolve null', () => {
    expect(primeiroNaoRecusado([{ id: 'A' }], ['A'])).toBeNull()
  })
})

describe('pinoDaReabertura', () => {
  it('usa o ponto do problema quando exato', () => {
    expect(pinoDaReabertura({ aproximado: false, lat: 1, lng: 2 }, { lat: 3, lng: 4 })).toEqual({ lat: 1, lng: 2 })
  })
  it('usa a posição da pessoa quando aproximado', () => {
    expect(pinoDaReabertura({ aproximado: true, lat: 1, lng: 2 }, { lat: 3, lng: 4 })).toEqual({ lat: 3, lng: 4 })
  })
})

describe('aposErroDeEnvio', () => {
  it('outro_parecido volta ao Onde', () => expect(aposErroDeEnvio('outro_parecido')).toBe('voltar_onde'))
  it('outros erros mostram a mensagem', () => expect(aposErroDeEnvio('limite_diario')).toBe('mostrar_erro'))
})

describe('pinoInicialDoOnde', () => {
  it('sem pino anterior devolve a posição', () => {
    expect(pinoInicialDoOnde(centro, null, 150)).toEqual(centro)
  })
  it('mantém o pino anterior dentro do raio', () => {
    const p = aoNorte(80)
    const r = pinoInicialDoOnde(centro, p, 150)
    expect(r.lat).toBeCloseTo(p.lat, 8)
    expect(r.lng).toBeCloseTo(p.lng, 8)
  })
  it('limita o pino anterior fora do raio à borda', () => {
    const r = pinoInicialDoOnde(centro, aoNorte(400), 150)
    expect(distanciaMetros(centro, r)).toBeCloseTo(150, 0)
  })
})

describe('desfazerUltimaRecusa', () => {
  it('remove só a última e não altera a entrada', () => {
    const a = ['x', 'y']
    expect(desfazerUltimaRecusa(a)).toEqual(['x'])
    expect(a).toEqual(['x', 'y'])
  })
  it('lista vazia ou nula dá vazio', () => {
    expect(desfazerUltimaRecusa([])).toEqual([])
    expect(desfazerUltimaRecusa(null)).toEqual([])
  })
})

import { estadoEnvio, caminhoParaEnvio, retentarComFotoNova } from './telas/relatar.js'

describe('estadoEnvio', () => {
  it('Enviar relato some sem foto e sem preparo; aparece desabilitado enquanto prepara', () => {
    expect(estadoEnvio({ preparando: false, temFoto: false })).toMatchObject({ enviarVisivel: false, enviarHabilitado: false })
    expect(estadoEnvio({ preparando: true, temFoto: false })).toMatchObject({ enviarVisivel: true, enviarHabilitado: false })
    expect(estadoEnvio({ preparando: true, temFoto: true })).toMatchObject({ enviarVisivel: true, enviarHabilitado: false })
    expect(estadoEnvio({ preparando: false, temFoto: true })).toMatchObject({ enviarVisivel: true, enviarHabilitado: true })
  })
  it('fora do envio, sem foto e foto ficam liberados', () => {
    expect(estadoEnvio({ preparando: false, temFoto: true })).toMatchObject({ semFotoHabilitado: true, fotoHabilitada: true })
    expect(estadoEnvio({ preparando: true, temFoto: false })).toMatchObject({ semFotoHabilitado: true, fotoHabilitada: true })
  })
  it('enquanto envia, trava tudo, inclusive tirar e remover a foto', () => {
    expect(estadoEnvio({ preparando: false, temFoto: true, enviando: true })).toEqual({
      enviarVisivel: true, enviarHabilitado: false, semFotoHabilitado: false, fotoHabilitada: false,
    })
  })
})

describe('retentarComFotoNova', () => {
  it('só foto_invalida com caminho reaproveitado sobe outra foto', () => {
    expect(retentarComFotoNova('foto_invalida', 'reaproveitar')).toBe(true)
    expect(retentarComFotoNova('foto_invalida', 'subir')).toBe(false)
    expect(retentarComFotoNova('foto_invalida', 'nenhum')).toBe(false)
    expect(retentarComFotoNova('limite_diario', 'reaproveitar')).toBe(false)
    expect(retentarComFotoNova('ja_relatou', 'reaproveitar')).toBe(false)
  })
})

describe('caminhoParaEnvio', () => {
  const f1 = {}; const f2 = {}
  it('reaproveitar, subir ou nenhum', () => {
    expect(caminhoParaEnvio({ path: 'a.jpg', foto: f1 }, f1)).toBe('reaproveitar')
    expect(caminhoParaEnvio({ path: 'a.jpg', foto: f1 }, f2)).toBe('subir')
    expect(caminhoParaEnvio(null, f1)).toBe('subir')
    expect(caminhoParaEnvio(null, null)).toBe('nenhum')
    expect(caminhoParaEnvio({ path: 'a.jpg', foto: f1 }, null)).toBe('nenhum')
  })
})

describe('mensagemDeSucesso não diz que o relato pendente "só aparece no mapa" (auditoria F-02)', () => {
  it('quem tem conta já o vê como "Em validação": o texto fala de publicar', () => {
    const t = mensagemDeSucesso({ status: 'pendente', limiar_publicacao: 3 })
    expect(t).toBe('Relato recebido. Ele precisa ser relatado por outras pessoas para ser publicado no mapa.')
    expect(t).not.toContain('aparecer no mapa')
  })
})
