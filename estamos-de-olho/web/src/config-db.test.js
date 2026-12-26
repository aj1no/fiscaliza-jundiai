import { describe, it, expect, vi, beforeEach } from 'vitest'

const linhas = new Map()
let falhar = false
vi.mock('./supabase.js', () => ({
  supabase: {
    from: () => ({
      select: () => ({
        eq: (_coluna, chave) => ({
          maybeSingle: async () => {
            if (falhar) throw new Error('rede')
            return { data: linhas.has(chave) ? { valor: linhas.get(chave) } : null }
          },
        }),
      }),
    }),
  },
}))

const { lerLimitesPresenca, lerDiasReabrir, PRECISAO_PADRAO, IDADE_PADRAO_S, RAIO_PADRAO } = await import('./config-db.js')

beforeEach(() => {
  linhas.clear()
  falhar = false
})

describe('lerLimitesPresenca', () => {
  it('lê raio, precisão e idade do servidor (idade em ms)', async () => {
    linhas.set('raio_presenca_m', '150').set('precisao_max_m', '80').set('idade_max_s', '20')
    expect(await lerLimitesPresenca()).toEqual({ raioM: 150, precisaoMaxM: 80, idadeMaxMs: 20000 })
  })

  it('usa os padrões só quando a leitura falha', async () => {
    expect(PRECISAO_PADRAO).toBe(100)
    expect(IDADE_PADRAO_S).toBe(30)
    falhar = true
    expect(await lerLimitesPresenca()).toEqual({ raioM: RAIO_PADRAO, precisaoMaxM: 100, idadeMaxMs: 30000 })
    falhar = false
    linhas.set('raio_presenca_m', '120')
    expect(await lerLimitesPresenca()).toEqual({ raioM: 120, precisaoMaxM: 100, idadeMaxMs: 30000 })
  })
})

describe('lerDiasReabrir', () => {
  it('lê dias_reabrir; sem a chave ou com a leitura falhando devolve null (não inventa prazo)', async () => {
    linhas.set('dias_reabrir', '90')
    expect(await lerDiasReabrir()).toBe(90)
    linhas.set('dias_reabrir', '45')
    expect(await lerDiasReabrir()).toBe(45)
    linhas.set('dias_reabrir', '0')
    expect(await lerDiasReabrir()).toBe(0)
    linhas.clear()
    expect(await lerDiasReabrir()).toBeNull()
    linhas.set('dias_reabrir', '90')
    falhar = true
    expect(await lerDiasReabrir()).toBeNull()
  })
})
