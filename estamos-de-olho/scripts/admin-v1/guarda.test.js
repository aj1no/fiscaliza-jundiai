import { describe, expect, it, vi } from 'vitest'
import { comPrazo } from './e2e/apoio.mjs'
import { diferencas } from './e2e/guarda.mjs'

const antes = {
  testes: { ids: ['u'], md5: '3' }, membros: ['a', 'b'], linhas: { relatos: '1', contas: '2' }, fotos: ['x.jpg'],
  notas: [{ id: 1, membro_id: 'a', md5: 'n' }, { id: 2, membro_id: 'b', md5: 'm' }], seguindo: [{ membro_id: 'a', problema_id: 'p' }],
}
describe('o banco voltou ao original?', () => {
  it('igual: nada falta; o que mudou é dito pelo nome', () => {
    expect(diferencas(antes, antes)).toEqual([])
    expect(diferencas(antes, { ...antes, linhas: { relatos: '9', contas: '2' } })).toEqual(['relatos'])
    expect(diferencas(antes, { ...antes, notas: antes.notas.slice(1), seguindo: [], fotos: ['x.jpg', 'e8.jpg'] })).toEqual(['notas', 'acompanhamentos', 'fotos'])
  })
  it('o perfil das contas de teste conta, menos quando elas foram refeitas', () => {
    expect(diferencas(antes, { ...antes, testes: { ids: ['u'], md5: '4' } })).toEqual(['contas de teste'])
    expect(diferencas(antes, { ...antes, testes: { ids: ['v'], md5: '4' } })).toEqual([])
  })
  it('nota e acompanhamento de uma conta apagada depois não contam; os que sobraram, sim', () => {
    const semA = { ...antes, membros: ['b', 'c'], notas: [antes.notas[1]], seguindo: [] }
    expect(diferencas(antes, semA)).toEqual([])
    expect(diferencas(antes, { ...semA, notas: [] })).toEqual(['notas'])
  })
})

it('espera com limite: o que nunca chega vira falha', async () => {
  vi.useFakeTimers()
  const nunca = comPrazo(new Promise(() => {}), 20000, 'a página')
  const falha = expect(nunca).rejects.toThrow('a página: nada em 20 s')
  await vi.advanceTimersByTimeAsync(20000)
  await falha
  vi.useRealTimers()
  await expect(comPrazo(Promise.resolve(3), 20000, 'x')).resolves.toBe(3)
})
