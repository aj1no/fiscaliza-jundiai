import { describe, it, expect, vi } from 'vitest'

vi.mock('../supabase.js', () => ({ supabase: {} }))
vi.mock('leaflet', () => ({ default: {} }))

import { inicioDoRelato } from './relatar.js'
import { CATEGORIAS } from '../categorias.js'

describe('inicioDoRelato', () => {
  const id = CATEGORIAS[0].id
  it('categoria válida pula a escolha', () => {
    expect(inicioDoRelato({ categoria: id })).toEqual({ modo: 'categoria', categoria: id })
  })
  it('categoria inválida ou ausente mostra a escolha', () => {
    expect(inicioDoRelato({ categoria: 'xyz' }).modo).toBe('escolha')
    expect(inicioDoRelato({}).modo).toBe('escolha')
    expect(inicioDoRelato().modo).toBe('escolha')
  })
  it('com problema, a categoria do atalho é ignorada', () => {
    expect(inicioDoRelato({ problema: 'p1', categoria: id })).toEqual({ modo: 'problema', categoria: null })
  })
})
