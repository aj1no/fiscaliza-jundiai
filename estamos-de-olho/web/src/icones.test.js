import { describe, it, expect } from 'vitest'
import { urlPino, urlIcone, estiloPino, ROTULO_SITUACAO } from './icones.js'

const base = { categoria: 'buraco', aproximado: false, raio_m: null }

describe('urlPino / urlIcone', () => {
  it('monta o caminho do pino', () => {
    expect(urlPino('buraco')).toBe('/icones/96/pino-buraco.png')
  })
  it('categoria desconhecida usa outros', () => {
    expect(urlIcone('inexistente')).toBe('/icones/96/icone-outros.png')
    expect(urlPino('inexistente')).toBe('/icones/96/pino-outros.png')
  })
})

describe('estiloPino', () => {
  it('pendente aproximado vira area aguardando com o raio', () => {
    expect(estiloPino({ ...base, status: 'pendente', aproximado: true, raio_m: 300 }))
      .toEqual({ tipo: 'area', situacao: 'aguardando', categoria: 'buraco', raio_m: 300 })
  })
  it('pendente exato vira pino aguardando', () => {
    expect(estiloPino({ ...base, status: 'pendente' })).toMatchObject({ tipo: 'pino', situacao: 'aguardando' })
  })
  it('aberto', () => {
    expect(estiloPino({ ...base, status: 'aberto' })).toMatchObject({ tipo: 'pino', situacao: 'aberto' })
  })
  it('resolvido', () => {
    expect(estiloPino({ ...base, status: 'resolvido' })).toMatchObject({ tipo: 'pino', situacao: 'resolvido' })
  })
  it('rotulos das situacoes', () => {
    expect(ROTULO_SITUACAO).toEqual({ aguardando: 'Aguardando', aberto: 'Aberto', resolvido: 'Resolvido' })
  })
})
