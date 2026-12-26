import { describe, expect, it, vi } from 'vitest'
import { comPrazo } from './e2e/apoio.mjs'
import { comLimpeza } from './comum.mjs'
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
  it('a auditoria que já havia e o relógio também contam', () => {
    const com = { ...antes, auditoria: { ate: 9, md5: 'a' }, relogio: 'solto' }
    expect(diferencas(com, com)).toEqual([])
    expect(diferencas(com, { ...com, auditoria: { ate: 9, md5: 'b' }, relogio: '2026-12-22 15:30:00-03' })).toEqual(['auditoria anterior', 'relógio'])
  })
  it('o relógio que já estava fixado de propósito tem de continuar fixado', () => {
    const fixo = { ...antes, relogio: '2026-12-22 15:30:00-03' }
    expect(diferencas(fixo, fixo)).toEqual([])
    expect(diferencas(fixo, { ...fixo, relogio: 'solto' })).toEqual(['relógio'])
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

describe('comLimpeza', () => {
  const falha = (texto) => () => { throw new Error(texto) }
  it('sem erro: devolve o valor, depois de todas as limpezas, em ordem', async () => {
    const feitas = []
    expect(await comLimpeza(() => 7, () => { feitas.push(1) }, async () => { feitas.push(2) })).toBe(7)
    expect(feitas).toEqual([1, 2])
  })
  it('o erro original chega inteiro, e uma limpeza que falha é dita e não impede a seguinte', async () => {
    const dito = vi.spyOn(console, 'error').mockImplementation(() => {})
    const ultima = vi.fn()
    await expect(comLimpeza(falha('original'), falha('da limpeza'), ultima)).rejects.toThrow('original')
    expect(ultima).toHaveBeenCalledOnce()
    expect(dito).toHaveBeenCalledWith('A limpeza também falhou: da limpeza')
    dito.mockRestore()
  })
  it('sem erro original, o da limpeza chega', async () => {
    const ultima = vi.fn()
    await expect(comLimpeza(() => 7, falha('da limpeza'), ultima)).rejects.toThrow('da limpeza')
    expect(ultima).toHaveBeenCalledOnce()
  })
})
