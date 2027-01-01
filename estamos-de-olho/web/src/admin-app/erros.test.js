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
    await expect(d.rpc('admin_recorrencias')).rejects.toMatchObject({ codigo: 'tempo_esgotado', message: 'O servidor demorou demais para responder. Tente de novo.' })
  })
})

describe('códigos das Configurações', () => {
  it.each([
    ['chave_invalida', 'Uma destas regras não pode ser mudada pelo painel. Recarregue a página.'],
    ['valor_invalido', 'Um dos valores está fora do limite. Confira os campos e tente de novo.'],
    ['meta_invalida', 'As metas de um dos emblemas não valem. Confira os níveis e tente de novo.'],
    ['motivo_longo', 'Escreva o motivo com até 180 caracteres.'],
    ['nada_mudou', 'Estes valores já estão em vigor. Nada foi salvo.'],
  ])('%s tem texto próprio', async (codigo, texto) => {
    const d = criarDados({ cliente: { rpc: () => Promise.resolve({ error: { message: codigo } }) } })
    await expect(d.rpc('admin_config_salvar')).rejects.toMatchObject({ codigo, message: texto })
  })
  it('o conflito da Equipe continua com o texto dela', async () => {
    const d = criarDados({ cliente: { rpc: () => Promise.resolve({ error: { message: 'versao_conflito' } }) } })
    await expect(d.rpc('admin_equipe_salvar')).rejects.toMatchObject({ message: 'A equipe mudou em outra aba. Recarregue para continuar.' })
  })
})
