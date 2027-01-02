// Lista de licenças da página Sobre num DOM mínimo de mentira (o ambiente dos testes é node).
import { describe, it, expect, vi, beforeEach } from 'vitest'

function elemento(tag) {
  const ouvintes = {}
  return {
    localName: tag, filhos: [], atributos: {}, className: '', textContent: '', open: false, dataset: {},
    append(...n) { this.filhos.push(...n) },
    replaceChildren(...n) { this.filhos = n },
    setAttribute(k, v) { this.atributos[k] = v },
    addEventListener(tipo, fn) { ouvintes[tipo] = fn },
    alternar(aberto) { this.open = aberto; return ouvintes.toggle?.() },
  }
}
vi.mock('./dom.js', () => ({
  no: (tag, classe, texto) => {
    const e = elemento(tag)
    if (classe) e.className = classe
    if (texto !== undefined) e.textContent = texto
    return e
  },
}))
const { ligarLicencas, TXT_CARREGANDO, TXT_ERRO } = await import('./licencas.js')

const DADOS = {
  total: 2,
  grupos: [
    { nome: 'Mapa e navegação', itens: [{ nome: 'maplibre-gl', versao: '5.0.0', licenca: 'BSD-3-Clause', avisos: ['Aviso'], texto: 'Texto longo' }] },
    { nome: 'Fontes e ícones', itens: [{ nome: 'lucide', versao: '0.5', licenca: 'ISC', avisos: [], texto: 'ISC' }] },
  ],
}
const resposta = (ok, corpo) => ({ ok, json: async () => corpo })
const tudo = (e) => [e, ...e.filhos.flatMap(tudo)]

let details, lista
beforeEach(() => { details = elemento('details'); lista = elemento('div') })

describe('ligarLicencas', () => {
  it('só busca no primeiro toggle aberto e mostra "Carregando…" enquanto espera', async () => {
    let fim
    const buscar = vi.fn(() => new Promise((ok) => { fim = ok }))
    ligarLicencas(details, lista, buscar)
    await details.alternar(false)
    expect(buscar).not.toHaveBeenCalled()
    const p = details.alternar(true)
    expect(lista.textContent).toBe(TXT_CARREGANDO)
    fim(resposta(true, DADOS)); await p
    await details.alternar(false); await details.alternar(true)
    expect(buscar).toHaveBeenCalledTimes(1)
    expect(buscar.mock.calls[0][0]).toMatch(/licencas\.json$/)
  })
  it('monta um grupo por grupo e um details por item, com texto no pre', async () => {
    ligarLicencas(details, lista, async () => resposta(true, DADOS))
    await details.alternar(true)
    const t = tudo(lista)
    expect(t.filter((e) => e.className === 'lic-grupo')).toHaveLength(2)
    expect(t.filter((e) => e.className === 'lic-item')).toHaveLength(2)
    const pre = t.filter((e) => e.localName === 'pre')
    expect(pre.map((e) => e.textContent)).toContain('Texto longo')
    expect(t.some((e) => e.localName === 'summary' && e.textContent === 'maplibre-gl 5.0.0 · BSD-3-Clause')).toBe(true)
    expect(t.some((e) => e.textContent === 'Aviso')).toBe(true)
    expect(pre[0].atributos.tabindex).toBe('0')
  })
  it('em falha mostra a mensagem e libera nova tentativa; depois carrega', async () => {
    const buscar = vi.fn()
      .mockRejectedValueOnce(new Error('rede'))
      .mockResolvedValueOnce(resposta(false, null))
      .mockResolvedValueOnce(resposta(true, DADOS))
    ligarLicencas(details, lista, buscar)
    await details.alternar(true)
    expect(lista.textContent).toBe(TXT_ERRO)
    await details.alternar(false); await details.alternar(true)
    expect(lista.textContent).toBe(TXT_ERRO)
    await details.alternar(false); await details.alternar(true)
    expect(buscar).toHaveBeenCalledTimes(3)
    expect(tudo(lista).filter((e) => e.className === 'lic-grupo')).toHaveLength(2)
  })
  it('resposta fora do formato também é falha', async () => {
    ligarLicencas(details, lista, async () => resposta(true, { oi: 1 }))
    await details.alternar(true)
    expect(lista.textContent).toBe(TXT_ERRO)
  })
})
