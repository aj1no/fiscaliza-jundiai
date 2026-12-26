import { describe, expect, it, vi } from 'vitest'
import { criarDados } from './dados.js'
import { PERDA_DE_ACESSO } from './erros.js'
import { descreverEstado } from './estados.js'

const clienteCom = (mensagem) => ({ rpc: vi.fn(async () => ({ data: null, error: { message: mensagem } })) })

describe('dados.rpc: erros que tiram o acesso', () => {
  it('sessão expirada também desmonta o painel (e leva ao login)', async () => {
    expect(PERDA_DE_ACESSO.has('sessao_expirada')).toBe(true)
    const aoPerderAcesso = vi.fn()
    const d = criarDados({ cliente: clienteCom('JWT expired'), aoPerderAcesso })
    await expect(d.rpc('admin_equipe_listar', {}, { sinal: null })).rejects.toMatchObject({ codigo: 'sessao_expirada' })
    expect(aoPerderAcesso).toHaveBeenCalledWith('sessao_expirada', { escrita: false })
  })
  it('um erro de regra não mexe na sessão', async () => {
    const aoPerderAcesso = vi.fn()
    const d = criarDados({ cliente: clienteCom('versao_conflito'), aoPerderAcesso })
    await expect(d.rpc('admin_equipe_salvar', {}, { sinal: null })).rejects.toMatchObject({ codigo: 'versao_conflito' })
    expect(aoPerderAcesso).not.toHaveBeenCalled()
  })
})

describe('estados de acesso', () => {
  it('desativado diz a verdade e não oferece login', () => {
    const e = descreverEstado('desativado')
    expect(e.titulo).toBe('Acesso desativado')
    expect(e.texto).toContain('foi desativado')
    expect(e.link.href).toBe('./')
  })
  it('sessão expirada leva ao login do app', () => {
    expect(descreverEstado('sessao_expirada').link).toEqual({ rotulo: 'Entrar', href: './#/entrar' })
  })
})
