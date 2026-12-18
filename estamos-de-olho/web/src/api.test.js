import { describe, it, expect, vi, beforeEach } from 'vitest'

const chamadas = []
const filtro = { eq: () => filtro, maybeSingle: async () => ({ data: { id: 'u1', emblemas: [] }, error: null }) }
vi.mock('./supabase.js', () => ({
  supabase: {
    rpc: async (nome, args) => {
      chamadas.push([nome, args])
      return { data: { nome }, error: null }
    },
    from: (tabela) => ({ select: (cols) => { chamadas.push(['from', tabela, cols]); return filtro } }),
  },
}))

const api = await import('./api.js')

describe('api dos emblemas', () => {
  beforeEach(() => { chamadas.length = 0 })

  it('meusEmblemas chama a RPC meus_emblemas sem argumentos', async () => {
    expect(await api.meusEmblemas()).toEqual({ nome: 'meus_emblemas' })
    expect(chamadas).toEqual([['meus_emblemas', undefined]])
  })

  it('adminDistribuicaoEmblemas chama a RPC admin_distribuicao_emblemas', async () => {
    expect(await api.adminDistribuicaoEmblemas()).toEqual({ nome: 'admin_distribuicao_emblemas' })
    expect(chamadas).toEqual([['admin_distribuicao_emblemas', undefined]])
  })

  it('perfilPublico lê todas as colunas de perfil_publico, emblemas inclusive', async () => {
    expect(await api.perfilPublico('u1')).toEqual({ id: 'u1', emblemas: [] })
    expect(chamadas).toEqual([['from', 'perfil_publico', '*']])
  })
})
