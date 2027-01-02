import { describe, expect, it } from 'vitest'
import { podeRodar, resumoLimpeza } from './limpar.mjs'

describe('resumoLimpeza', () => {
  it('lista vazia', () => {
    expect(resumoLimpeza([])).toEqual({ total: 0, apagaveis: 0, bytesApagaveis: 0, porMotivo: {} })
  })

  it('conta total, apagáveis e bytes só dos apagáveis, por motivo', () => {
    const r = resumoLimpeza([
      { path: 'a.jpg', bytes: 100, motivo: 'orfa', apagavel: true },
      { path: 'b.jpg', bytes: 50, motivo: 'orfa', apagavel: false },
      { path: 'c.jpg', bytes: 200, motivo: 'oculta', apagavel: true },
      { path: 'd.jpg', bytes: 300, motivo: 'expirada', apagavel: false },
    ])
    expect(r.total).toBe(4)
    expect(r.apagaveis).toBe(2)
    expect(r.bytesApagaveis).toBe(300)
    expect(r.porMotivo).toEqual({
      orfa: { total: 2, apagaveis: 1, bytesApagaveis: 100 },
      oculta: { total: 1, apagaveis: 1, bytesApagaveis: 200 },
      expirada: { total: 1, apagaveis: 0, bytesApagaveis: 0 },
    })
  })

  it('tamanho ausente ou em texto', () => {
    const r = resumoLimpeza([
      { path: 'a.jpg', bytes: null, motivo: 'conta_excluida', apagavel: true },
      { path: 'b.jpg', bytes: '40', motivo: 'conta_excluida', apagavel: true },
    ])
    expect(r.apagaveis).toBe(2)
    expect(r.bytesApagaveis).toBe(40)
  })

  it('apagavel null não conta como apagável', () => {
    const r = resumoLimpeza([{ path: 'a.jpg', bytes: 10, motivo: 'oculta', apagavel: null }])
    expect(r.apagaveis).toBe(0)
    expect(r.bytesApagaveis).toBe(0)
  })
})

describe('podeRodar', () => {
  it('local roda sem flag', () => {
    expect(podeRodar('http://127.0.0.1:54321', [])).toBe(true)
    expect(podeRodar('http://localhost:54321', ['--apagar'])).toBe(true)
  })

  it('remoto só com --permitir-remoto', () => {
    expect(podeRodar('https://abc.supabase.co', [])).toBe(false)
    expect(podeRodar('https://abc.supabase.co', ['--apagar'])).toBe(false)
    expect(podeRodar('http://127.0.0.1.evil.com', [])).toBe(false)
    expect(podeRodar('https://abc.supabase.co', ['--permitir-remoto'])).toBe(true)
  })

  it('URL inválida nunca roda', () => {
    expect(podeRodar('não é url', ['--permitir-remoto'])).toBe(false)
    expect(podeRodar(undefined, [])).toBe(false)
  })
})
