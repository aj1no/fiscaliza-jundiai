import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { criarDocumentoFalso } from '../teste/dom-falso.js'
import { montarMini } from './mapa-mini.js'

const mapa = { remove: vi.fn(), jumpTo() {} }
const base = { criarMapaDoPainel: vi.fn(() => ({ mapa })), marcador: vi.fn(() => ({ remove() {} })) }
const lista = [{ bairro_id: 1, nome: 'Centro', total: 3, centro: { lat: 0, lng: 0 } }]
beforeEach(() => { vi.stubGlobal('document', criarDocumentoFalso()); vi.spyOn(console, 'error').mockImplementation(() => {}); vi.clearAllMocks() })
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('minimapa que não abre', () => {
  it('tentar de novo baixa o módulo outra vez e abre com os mesmos números', async () => {
    const importar = vi.fn(async () => base).mockRejectedValueOnce(new TypeError('Failed to fetch dynamically imported module'))
    const aoFalhar = vi.fn()
    const mini = montarMini(document.createElement('div'), { aoEscolher() {}, aoFalhar, importar })
    await mini.mostrar(lista, null)
    expect(aoFalhar).toHaveBeenCalledTimes(1)
    expect(base.criarMapaDoPainel).not.toHaveBeenCalled()
    await aoFalhar.mock.calls[0][0]()
    expect(importar).toHaveBeenCalledTimes(2)
    expect(base.criarMapaDoPainel).toHaveBeenCalledTimes(1)
    expect(base.marcador).toHaveBeenCalledTimes(1)
    expect(aoFalhar).toHaveBeenCalledTimes(1)
  })
  it('se criar o mapa falhou no meio, a nova tentativa não mexe no mapa que já saiu', async () => {
    const aoFalhar = vi.fn()
    const mini = montarMini(document.createElement('div'), { aoEscolher() {}, aoFalhar, importar: async () => base })
    await mini.mostrar(lista, null)
    base.criarMapaDoPainel.mockImplementationOnce(() => { throw new Error('WebGL') })
    mini.recriar()
    expect(aoFalhar).toHaveBeenCalledTimes(1)
    await aoFalhar.mock.calls[0][0]()
    expect(mapa.remove).toHaveBeenCalledTimes(1)
    expect(base.criarMapaDoPainel).toHaveBeenCalledTimes(3)
  })
})
