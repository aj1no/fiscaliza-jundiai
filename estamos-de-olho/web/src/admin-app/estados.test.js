import { afterEach, describe, expect, it, vi } from 'vitest'
import { criarDocumentoFalso } from '../teste/dom-falso.js'
import { descreverEstado, montarEstado, valorOuIndisponivel, TIPOS_ESTADO } from './estados.js'

afterEach(() => { vi.unstubAllGlobals() })

describe('estados da tela', () => {
  it('cobre carregando, vazio, erro, sem acesso, sessão expirada e offline', () => {
    for (const t of ['carregando', 'vazio', 'erro', 'sem_acesso', 'sessao_expirada', 'offline']) {
      expect(TIPOS_ESTADO, t).toContain(t)
      const d = descreverEstado(t)
      expect(d.titulo, t).toBeTruthy()
    }
  })
  it('erro e offline oferecem "Tentar novamente"; carregando e vazio não', () => {
    expect(descreverEstado('erro').acao).toBe('Tentar novamente')
    expect(descreverEstado('offline').acao).toBe('Tentar novamente')
    expect(descreverEstado('carregando').acao).toBeNull()
    expect(descreverEstado('vazio').acao).toBeNull()
  })
  it('sessão expirada leva a entrar de novo; o texto pode ser trocado', () => {
    expect(descreverEstado('sessao_expirada').link).toEqual({ rotulo: 'Entrar', href: './#/entrar' })
    expect(descreverEstado('vazio', { texto: 'Nenhuma pessoa encontrada.' }).texto).toBe('Nenhuma pessoa encontrada.')
  })
  it('monta o bloco com textContent; o botão chama aoTentar', () => {
    vi.stubGlobal('document', criarDocumentoFalso())
    const aoTentar = vi.fn()
    const el = montarEstado('erro', { aoTentar, texto: 'Falhou <b>aqui</b>' })
    expect(el.className).toBe('estado estado-erro')
    expect(el.getAttribute('role')).toBe('alert')
    expect(el.textContent).toContain('Falhou <b>aqui</b>')
    const botao = el.querySelectorAll('button')[0]
    expect(botao.textContent).toBe('Tentar novamente')
    botao.click()
    expect(aoTentar).toHaveBeenCalledTimes(1)
    expect(montarEstado('carregando').getAttribute('role')).toBe('status')
  })
  it('distingue zero de indisponível', () => {
    expect(valorOuIndisponivel(0)).toEqual({ texto: '0', indisponivel: false })
    expect(valorOuIndisponivel(1234)).toEqual({ texto: '1.234', indisponivel: false })
    expect(valorOuIndisponivel(null)).toEqual({ texto: '—', indisponivel: true, rotulo: 'Indisponível' })
    expect(valorOuIndisponivel(undefined)).toEqual({ texto: '—', indisponivel: true, rotulo: 'Indisponível' })
    expect(valorOuIndisponivel(Number.NaN)).toEqual({ texto: '—', indisponivel: true, rotulo: 'Indisponível' })
  })
})
