// "Números da cidade" da home num DOM mínimo de mentira (o ambiente dos testes é node).
import { describe, it, expect, vi, beforeEach } from 'vitest'

function elemento(tag) {
  const ouvintes = {}
  return {
    localName: tag,
    filhos: [],
    atributos: {},
    className: '',
    textContent: '',
    append(...n) { this.filhos.push(...n) },
    replaceChildren(...n) { this.filhos = n },
    setAttribute(k, v) { this.atributos[k] = v },
    addEventListener(tipo, fn) { ouvintes[tipo] = fn },
    clicar() { return ouvintes.click() },
    focus() { globalThis.document.activeElement = this },
  }
}
vi.mock('../dom.js', () => ({
  no: (tag, classe, texto) => {
    const e = elemento(tag)
    if (classe) e.className = classe
    if (texto !== undefined) e.textContent = texto
    return e
  },
}))

const { ligarResumoCidade, TXT_CARREGANDO, TXT_ERRO, TXT_CARREGADO } = await import('./resumo-cidade.js')

const EST = { publicados: 7, consertos: 4, abertos: 6, tempo_medio_dias: 14.2, moradores: 6 }
const classes = (e) => e.filhos.map((f) => f.className)

let resumo, aviso
beforeEach(() => {
  vi.stubGlobal('document', { activeElement: null })
  resumo = elemento('div')
  aviso = elemento('p')
})

describe('ligarResumoCidade', () => {
  it('carregando, depois as 4 métricas e os moradores; sem mexer no foco na carga inicial', async () => {
    let soltar
    const buscar = vi.fn(() => new Promise((ok) => { soltar = ok }))
    const pronto = ligarResumoCidade({ resumo, aviso, buscar, ativa: () => true })()
    expect(buscar).toHaveBeenCalledWith('30d')
    expect(resumo.filhos[0].textContent).toBe(TXT_CARREGANDO)
    expect(aviso.textContent).toBe(TXT_CARREGANDO)
    soltar(EST)
    await pronto
    expect(classes(resumo)).toEqual(['metricas-cidade', 'participacao'])
    expect(resumo.filhos[0].filhos.map((d) => d.filhos[1].textContent)).toEqual(['7', '4', '6', '14,2 dias'])
    expect(aviso.textContent).toBe(TXT_CARREGADO)
    expect(document.activeElement).toBeNull()
  })

  it('aoCarregar recebe o mesmo objeto de estatisticas, uma vez por carga bem-sucedida', async () => {
    const aoCarregar = vi.fn()
    const buscar = vi.fn().mockRejectedValueOnce(new Error('rede')).mockResolvedValueOnce(EST)
    await ligarResumoCidade({ resumo, aviso, buscar, ativa: () => true, aoCarregar })()
    expect(aoCarregar).not.toHaveBeenCalled()
    await resumo.filhos[1].clicar()
    expect(aoCarregar).toHaveBeenCalledTimes(1)
    expect(aoCarregar.mock.calls[0][0]).toBe(EST)
  })

  it('erro mostra "Tentar novamente"; o toque recarrega e leva o foco aos números', async () => {
    const buscar = vi.fn().mockRejectedValueOnce(new Error('rede')).mockResolvedValueOnce(EST)
    await ligarResumoCidade({ resumo, aviso, buscar, ativa: () => true })()
    expect(resumo.filhos.map((f) => f.textContent)).toEqual([TXT_ERRO, 'Tentar novamente'])
    expect(aviso.textContent).toBe(TXT_ERRO)
    expect(document.activeElement).toBeNull()
    const recarga = resumo.filhos[1].clicar()
    // Enquanto carrega, o foco fica no aviso de carregando (nunca no <body>).
    expect(document.activeElement).toBe(resumo.filhos[0])
    expect(resumo.filhos[0].atributos.tabindex).toBe('-1')
    await recarga
    expect(buscar).toHaveBeenCalledTimes(2)
    expect(document.activeElement).toBe(resumo.filhos[0])
    expect(document.activeElement.className).toBe('metricas-cidade')
    expect(document.activeElement.atributos.tabindex).toBe('-1')
  })

  it('erro de novo depois do toque: foco no novo "Tentar novamente"', async () => {
    const buscar = vi.fn().mockRejectedValue(new Error('rede'))
    await ligarResumoCidade({ resumo, aviso, buscar, ativa: () => true })()
    await resumo.filhos[1].clicar()
    expect(document.activeElement).toBe(resumo.filhos[1])
    expect(document.activeElement.localName).toBe('button')
    expect(document.activeElement.atributos.tabindex).toBeUndefined()
  })

  it('resposta depois de sair da home é descartada (sucesso e erro)', async () => {
    let ativa = true
    let soltar
    const ok = ligarResumoCidade({ resumo, aviso, buscar: () => new Promise((r) => { soltar = r }), ativa: () => ativa })()
    ativa = false
    soltar(EST)
    await ok
    expect(resumo.filhos.map((f) => f.textContent)).toEqual([TXT_CARREGANDO])
    expect(aviso.textContent).toBe(TXT_CARREGANDO)

    ativa = true
    let falhar
    const erro = ligarResumoCidade({ resumo, aviso, buscar: () => new Promise((_, f) => { falhar = f }), ativa: () => ativa })()
    ativa = false
    falhar(new Error('rede'))
    await erro
    expect(resumo.filhos.map((f) => f.textContent)).toEqual([TXT_CARREGANDO])
  })
})
