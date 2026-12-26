// O aviso de acesso que mudou: só fala em ação recusada quando a pessoa pediu uma.
import { describe, expect, it, vi } from 'vitest'
import { criarDados } from './dados.js'
import { avisoDeAcesso } from './erros.js'

describe('acesso que mudou', () => {
  const recusa = async (op) => {
    const aoPerderAcesso = vi.fn()
    const d = criarDados({ cliente: { rpc: () => Promise.resolve({ error: { message: 'sem_permissao' } }) }, aoPerderAcesso })
    await d.rpc('x', {}, op).catch(() => {})
    return avisoDeAcesso(...aoPerderAcesso.mock.calls[0])
  }
  it('leitura, como a atualização automática: sem falar em ação', async () => {
    expect(await recusa()).toBe('Seu acesso mudou. O painel foi atualizado.')
  })
  it('gravação: a ação foi recusada', async () => {
    expect(await recusa({ escrita: true })).toBe('Seu acesso mudou, e esta ação foi recusada. O painel foi atualizado.')
  })
  it('os outros motivos têm tela própria: sem aviso', () => { expect(avisoDeAcesso('mfa_necessario', { escrita: true })).toBe(null) })
})

describe('consulta que passou do tempo do servidor', () => {
  it('tem código e texto próprios: nunca é um resultado vazio', async () => {
    const d = criarDados({ cliente: { rpc: () => Promise.resolve({ error: { code: '57014', message: 'canceling statement due to statement timeout' } }) } })
    await expect(d.rpc('admin_recorrencias')).rejects.toMatchObject({ codigo: 'tempo_esgotado', message: 'A consulta demorou demais. Tente de novo ou escolha um período menor.' })
  })
})
