import { describe, it, expect } from 'vitest'
import { problemasMostrados, fraseAjuda, problemasConsertados, fraseConsertados } from './progresso.js'

const r = (problema_id, status) => ({ problema_id, status })

describe('progresso', () => {
  it('problemasMostrados conta problemas distintos', () => {
    expect(problemasMostrados([r('a', 'aberto'), r('a', 'aberto'), r('b', 'aberto')])).toBe(2)
  })
  it('problemasConsertados conta problemas distintos resolvidos', () => {
    expect(problemasConsertados([r('a', 'resolvido'), r('a', 'resolvido'), r('b', 'aberto'), r('c', 'pendente')])).toBe(1)
    expect(problemasConsertados([])).toBe(0)
  })
  it('fraseConsertados', () => {
    expect(fraseConsertados(0, 3)).toBeNull()
    expect(fraseConsertados(2, 3)).toBe('2 deles já foram consertados')
    expect(fraseConsertados(1, 3)).toBe('1 deles já foi consertado')
    expect(fraseConsertados(1, 1)).toBe('Ele já foi consertado')
  })
  it('fraseAjuda mantém o texto', () => {
    expect(fraseAjuda(0)).toBe('Você ainda não relatou nenhum problema.')
    expect(fraseAjuda(1)).toBe('Você ajudou a mostrar 1 problema da cidade')
    expect(fraseAjuda(3)).toBe('Você ajudou a mostrar 3 problemas da cidade')
  })
})
