import { describe, it, expect, vi, afterEach } from 'vitest'
import { criarDocumentoFalso } from './teste/dom-falso.js'
import { mostrarFesta } from './telas/festa.js'
import { abrirPreviaStory } from './story.js'
import { textoFesta, fecharDialogosDaConta, criarFila, podeComemorarAgora, marcarOcupado, estaOcupado, aoLiberarOcupacao, limitarIntervalo } from './comemoracao.js'

describe('textoFesta (celebrar() de conta/perfil.js)', () => {
  it('primeiro relato: conquista única', () => {
    expect(textoFesta({ codigo: 'primeiro_relato', nivel: 1, anterior: 0, quantidade: 1, variedade: 0 })).toEqual({
      titulo: 'Nova conquista!', faixa: 'Conquista única',
      motivo: 'Seu primeiro relato foi publicado! Agora seus vizinhos podem acompanhar o problema com você.',
    })
  })
  it('caçador de buracos II: prata, com as semanas', () => {
    expect(textoFesta({ codigo: 'cacador_buracos', nivel: 2, anterior: 1, quantidade: 10, variedade: 3 })).toEqual({
      titulo: 'Você chegou à prata!', faixa: 'Nível II · Prata',
      motivo: 'Você ajudou a colocar 10 buracos no mapa, com relatos em 3 semanas diferentes.',
    })
  })
  it('rua limpa III: ouro', () => {
    expect(textoFesta({ codigo: 'rua_limpa', nivel: 3, anterior: 2, quantidade: 30, variedade: 8 })).toEqual({
      titulo: 'Você chegou ao ouro!', faixa: 'Nível III · Ouro',
      motivo: 'Você registrou 30 pontos de lixo ou entulho ao longo de 8 semanas.',
    })
  })
  it('fiscal do bairro: categorias no mesmo bairro', () => {
    expect(textoFesta({ codigo: 'fiscal_do_bairro', nivel: 2, anterior: 1, quantidade: 15, variedade: 3 }).motivo)
      .toBe('Você publicou 15 relatos em 3 categorias diferentes no mesmo bairro.')
  })
  it('confirmador', () => {
    expect(textoFesta({ codigo: 'confirmador', nivel: 1, anterior: 0, quantidade: 3, variedade: 0 }).motivo)
      .toBe('Você fez 3 confirmações de consertos no mapa.')
  })
  it('sem texto próprio: a meta do nível', () => {
    expect(textoFesta({ codigo: 'luz_na_rua', nivel: 1, anterior: 0, quantidade: 3, variedade: 0 }))
      .toEqual({ titulo: 'Nova conquista!', faixa: 'Nível I · Menta', motivo: 'Você atingiu a meta de 3 casos.' })
  })
  it('menta sem semanas e mato alto', () => {
    expect(textoFesta({ codigo: 'cacador_buracos', nivel: 1, anterior: 0, quantidade: 3, variedade: 0 }).motivo)
      .toBe('Você ajudou a colocar 3 buracos no mapa.')
    expect(textoFesta({ codigo: 'olho_no_mato', nivel: 1, anterior: 0, quantidade: 3, variedade: 0 }).motivo)
      .toBe('Você identificou 3 locais com mato alto e ajudou a dar visibilidade ao problema.')
  })
  it('concordância no singular', () => {
    const motivo = (codigo, quantidade, variedade = 0) => textoFesta({ codigo, nivel: 1, anterior: 0, quantidade, variedade }).motivo
    expect(motivo('cacador_buracos', 1)).toBe('Você ajudou a colocar 1 buraco no mapa.')
    expect(motivo('cacador_buracos', 10, 1)).toBe('Você ajudou a colocar 10 buracos no mapa, com relatos em 1 semana diferente.')
    expect(motivo('rua_limpa', 1)).toBe('Você registrou 1 ponto de lixo ou entulho.')
    expect(motivo('rua_limpa', 30, 1)).toBe('Você registrou 30 pontos de lixo ou entulho ao longo de 1 semana.')
    expect(motivo('olho_no_mato', 1)).toBe('Você identificou 1 local com mato alto e ajudou a dar visibilidade ao problema.')
    expect(motivo('fiscal_do_bairro', 1, 1)).toBe('Você publicou 1 relato em 1 categoria diferente no mesmo bairro.')
    expect(motivo('confirmador', 1)).toBe('Você fez 1 confirmação de conserto no mapa.')
    expect(motivo('luz_na_rua', 1)).toBe('Você atingiu a meta de 1 caso.')
  })
  it('salto de 0 para 2: nova conquista, com a faixa da prata', () => {
    const t = textoFesta({ codigo: 'cacador_buracos', nivel: 2, anterior: 0, quantidade: 10, variedade: 3 })
    expect(t.titulo).toBe('Nova conquista!')
    expect(t.faixa).toBe('Nível II · Prata')
  })
})

describe('podeComemorarAgora', () => {
  it('só com a página visível, sem diálogo aberto e sem envio em curso', () => {
    expect(podeComemorarAgora({ oculto: false, dialogoAberto: false, ocupado: false })).toBe(true)
    expect(podeComemorarAgora({ oculto: true, dialogoAberto: false, ocupado: false })).toBe(false)
    expect(podeComemorarAgora({ oculto: false, dialogoAberto: true, ocupado: false })).toBe(false)
    expect(podeComemorarAgora({ oculto: false, dialogoAberto: false, ocupado: true })).toBe(false)
  })
})

describe('marcarOcupado', () => {
  it('ocupa até liberar; liberar duas vezes não solta outra ocupação; avisa quando fica livre', () => {
    const aviso = vi.fn()
    const parar = aoLiberarOcupacao(aviso)
    const a = marcarOcupado('relatar')
    const b = marcarOcupado('confirmar')
    expect(estaOcupado()).toBe(true)
    a()
    a()
    expect(estaOcupado()).toBe(true)
    expect(aviso).not.toHaveBeenCalled()
    b()
    expect(estaOcupado()).toBe(false)
    expect(aviso).toHaveBeenCalledTimes(1)
    parar()
  })
})

describe('marcarOcupado com limite', () => {
  it('libera sozinha depois de limiteMs; liberar antes cancela o limite', () => {
    vi.useFakeTimers()
    try {
      const aviso = vi.fn()
      const parar = aoLiberarOcupacao(aviso)
      marcarOcupado('pergunta', { limiteMs: 60000 })
      vi.advanceTimersByTime(59999)
      expect(estaOcupado()).toBe(true)
      vi.advanceTimersByTime(1)
      expect(estaOcupado()).toBe(false)
      expect(aviso).toHaveBeenCalledTimes(1)
      const liberar = marcarOcupado('pergunta', { limiteMs: 60000 })
      liberar()
      vi.advanceTimersByTime(60000)
      expect(aviso).toHaveBeenCalledTimes(2)
      parar()
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('limitarIntervalo', () => {
  it('chama no máximo uma vez a cada intervalo', () => {
    let t = 0
    const fn = vi.fn()
    const limitado = limitarIntervalo(fn, 30000, () => t)
    limitado()
    t = 10000
    limitado()
    expect(fn).toHaveBeenCalledTimes(1)
    t = 30000
    limitado()
    expect(fn).toHaveBeenCalledTimes(2)
  })
})

// Promessa controlada de fora (a festa aberta até o teste "fechar").
function aberta() {
  let fechar
  const p = new Promise((r) => { fechar = r })
  return { p, fechar }
}
const esperar = () => new Promise((r) => setTimeout(r, 0))
const item = (id, codigo = 'cacador_buracos') => ({ id, codigo, nivel: 1, anterior: 0, quantidade: 3, variedade: 0 })

function montarFila({ itens = [], pode = true, agora = () => 0 } = {}) {
  const festas = []
  const ordem = []
  const estado = { pode, itens }
  const buscar = vi.fn(async () => { const r = estado.itens; estado.itens = []; return r })
  const marcar = vi.fn(async (id) => { ordem.push(`marcar ${id}`) })
  const renovar = vi.fn(async () => {})
  const esperar = vi.fn(async () => {})
  // Relógio falso: o teste dispara o intervalo de renovação à mão.
  const relogio = {
    intervalos: new Map(), seq: 0,
    setInterval(fn, ms) { const id = ++this.seq; this.intervalos.set(id, { fn, ms }); return id },
    clearInterval(id) { this.intervalos.delete(id) },
    tique() { for (const { fn } of this.intervalos.values()) fn() },
  }
  const mostrar = vi.fn((it) => { const f = aberta(); festas.push({ item: it, ...f }); ordem.push(`mostrar ${it.id}`); return f.p })
  const fila = criarFila({ buscar, marcar, renovar, mostrar, podeAgora: () => estado.pode, agora, esperar, relogio })
  return { fila, festas, ordem, estado, buscar, marcar, renovar, esperar, relogio, mostrar }
}

describe('criarFila', () => {
  it('com 3 itens, mostra um por vez e marca cada um só depois do fechamento', async () => {
    const t = montarFila({ itens: [item(1), item(2, 'rua_limpa'), item(3, 'primeiro_relato')] })
    t.fila.aoTrocarConta('A')
    await t.fila.verificar()
    expect(t.mostrar).toHaveBeenCalledTimes(1)
    expect(t.marcar).not.toHaveBeenCalled()
    for (let k = 0; k < 3; k++) {
      t.festas[k].fechar()
      await esperar()
    }
    expect(t.ordem).toEqual(['mostrar 1', 'marcar 1', 'mostrar 2', 'marcar 2', 'mostrar 3', 'marcar 3'])
  })

  it('com podeAgora falso, nada aparece; ao liberar, aparece', async () => {
    const t = montarFila({ itens: [item(1)], pode: false })
    t.fila.aoTrocarConta('A')
    await t.fila.verificar()
    expect(t.mostrar).not.toHaveBeenCalled()
    t.estado.pode = true
    await t.fila.liberar()
    expect(t.mostrar).toHaveBeenCalledTimes(1)
    // liberar também repete a checagem no servidor
    expect(t.buscar).toHaveBeenCalledTimes(2)
  })

  it('filaReiniciaAoTrocarDeConta: os itens de A não chegam a mostrar depois de aoTrocarConta(B)', async () => {
    const t = montarFila({ itens: [item(1), item(2, 'rua_limpa')], pode: false })
    t.fila.aoTrocarConta('A')
    await t.fila.verificar()
    t.fila.aoTrocarConta('B')
    t.estado.pode = true
    await t.fila.liberar()
    expect(t.mostrar).not.toHaveBeenCalled()
  })

  it('filaReiniciaAoTrocarDeConta: a resposta de A que chega depois da troca é descartada', async () => {
    const t = montarFila()
    let responder
    t.buscar.mockImplementationOnce(() => new Promise((r) => { responder = r }))
    t.fila.aoTrocarConta('A')
    const busca = t.fila.verificar()
    t.fila.aoTrocarConta('B')
    responder([item(1)])
    await busca
    await esperar()
    expect(t.mostrar).not.toHaveBeenCalled()
  })

  it('a festa de A aberta durante a troca não é marcada como de B', async () => {
    const t = montarFila({ itens: [item(1)] })
    t.fila.aoTrocarConta('A')
    await t.fila.verificar()
    t.fila.aoTrocarConta('B')
    t.festas[0].fechar()
    await esperar()
    expect(t.marcar).not.toHaveBeenCalled()
  })

  it('sem conta, não busca', async () => {
    const t = montarFila({ itens: [item(1)] })
    await t.fila.verificar()
    t.fila.aoTrocarConta(null)
    await t.fila.verificar()
    expect(t.buscar).not.toHaveBeenCalled()
  })

  it('fechar por Escape também marca (mostrar resolve do mesmo jeito)', async () => {
    const t = montarFila({ itens: [item(7)] })
    t.fila.aoTrocarConta('A')
    await t.fila.verificar()
    t.festas[0].fechar('escape')
    await esperar()
    expect(t.marcar).toHaveBeenCalledWith(7)
  })

  it('enquanto a festa está aberta, verificar e liberar não marcam nem abrem outra', async () => {
    const t = montarFila({ itens: [item(8)] })
    t.fila.aoTrocarConta('A')
    await t.fila.verificar()
    t.estado.itens = [item(9, 'rua_limpa')]
    await t.fila.verificar()
    await t.fila.liberar()
    await esperar()
    expect(t.marcar).not.toHaveBeenCalled()
    expect(t.mostrar).toHaveBeenCalledTimes(1)
    t.festas[0].fechar()
    await esperar()
    expect(t.marcar).toHaveBeenCalledWith(8)
    expect(t.mostrar).toHaveBeenCalledTimes(2)
  })

  it('busca da conta anterior em curso: a nova conta espera por ela e faz a própria busca', async () => {
    const t = montarFila()
    let responderA
    t.buscar.mockImplementationOnce(() => new Promise((r) => { responderA = r }))
    t.fila.aoTrocarConta('A')
    const buscaA = t.fila.verificar()
    t.fila.aoTrocarConta('B')
    t.estado.itens = [item(5, 'rua_limpa')]
    const buscaB = t.fila.verificar()
    await esperar()
    expect(t.buscar).toHaveBeenCalledTimes(1)
    responderA([item(1)])
    await Promise.all([buscaA, buscaB])
    await esperar()
    expect(t.buscar).toHaveBeenCalledTimes(2)
    expect(t.mostrar).toHaveBeenCalledTimes(1)
    expect(t.mostrar.mock.calls[0][0].id).toBe(5)
  })

  it('marcar que falha tenta de novo uma vez, depois de uma pausa', async () => {
    const t = montarFila({ itens: [item(1)] })
    t.marcar.mockRejectedValueOnce(new Error('rede'))
    t.fila.aoTrocarConta('A')
    await t.fila.verificar()
    t.festas[0].fechar()
    await esperar()
    expect(t.esperar).toHaveBeenCalledWith(1500)
    expect(t.marcar).toHaveBeenCalledTimes(2)
    expect(t.marcar).toHaveBeenNthCalledWith(2, 1)
  })

  it('festa aberta por muito tempo renova a reserva; ao fechar, para de renovar', async () => {
    const t = montarFila({ itens: [item(4)] })
    t.fila.aoTrocarConta('A')
    await t.fila.verificar()
    expect([...t.relogio.intervalos.values()].map((x) => x.ms)).toEqual([90000])
    t.relogio.tique()
    t.relogio.tique()
    expect(t.renovar).toHaveBeenCalledTimes(2)
    expect(t.renovar).toHaveBeenCalledWith(4)
    t.festas[0].fechar()
    await esperar()
    expect(t.relogio.intervalos.size).toBe(0)
  })

  it('o mesmo id não entra duas vezes', async () => {
    const t = montarFila({ itens: [item(1)], pode: false })
    t.fila.aoTrocarConta('A')
    await t.fila.verificar()
    t.estado.itens = [item(1)]
    await t.fila.verificar()
    t.estado.pode = true
    await t.fila.liberar()
    t.festas[0].fechar()
    await esperar()
    expect(t.mostrar).toHaveBeenCalledTimes(1)
  })

  it('item guardado além da reserva (2 min) é descartado e pedido de novo ao servidor', async () => {
    let t0 = 0
    const t = montarFila({ itens: [item(1)], pode: false, agora: () => t0 })
    t.fila.aoTrocarConta('A')
    await t.fila.verificar()
    t0 = 115000
    t.estado.pode = true
    t.estado.itens = [] // outra aba já pegou a linha depois que a reserva venceu
    await t.fila.liberar()
    await esperar()
    expect(t.mostrar).not.toHaveBeenCalled()
  })

  it('falha ao buscar ou ao marcar não trava a fila', async () => {
    const t = montarFila({ itens: [item(1), item(2, 'rua_limpa')] })
    t.marcar.mockRejectedValue(new Error('rede'))
    t.fila.aoTrocarConta('A')
    await t.fila.verificar()
    t.festas[0].fechar()
    await esperar()
    expect(t.marcar).toHaveBeenCalledTimes(2)
    expect(t.mostrar).toHaveBeenCalledTimes(2)
    t.buscar.mockRejectedValueOnce(new Error('rede'))
    await expect(t.fila.verificar()).resolves.toBeUndefined()
  })
})


// A prévia do Story abre por cima da festa. Escape (ou o X) fecha só a prévia: a festa segue aberta, o
// emblema não é marcado como exibido e o foco volta ao botão "Compartilhar nos Stories". Este teste usa um
// DOM falso (teste/dom-falso.js) que SIMULA a pilha de diálogos: ele cobre a ligação do código, não o
// navegador. A prova autoritativa do Escape no <dialog> aninhado é a do navegador real, em
// scripts/v5/comparar-final.mjs (provarStory, pares 11).
describe('festa com a prévia do Story por cima', () => {
  afterEach(() => { vi.unstubAllGlobals() })

  function montar() {
    const doc = criarDocumentoFalso()
    vi.stubGlobal('document', doc)
    vi.stubGlobal('URL', { createObjectURL: () => 'blob:1', revokeObjectURL() {} })
    vi.stubGlobal('File', class { constructor(_p, nome, o) { this.name = nome; this.type = o.type } })
    vi.stubGlobal('navigator', {})
    const camada = doc.createElement('div')
    camada.id = 'camada-conta'
    doc.body.append(camada)
    const marcar = vi.fn(async () => {})
    const fila = criarFila({
      buscar: async () => [{ id: 7, codigo: 'cacador_buracos', nivel: 2, anterior: 1, quantidade: 10, variedade: 3 }],
      marcar, podeAgora: () => true,
      mostrar: (it) => mostrarFesta(it, {
        aoCompartilhar: (e, origem) => abrirPreviaStory({ codigo: e.codigo, nivel: e.nivel, nome: 'Caçador de buracos', faixa: 'Nível II · Prata', arteUrl: 'x.svg', origem, gerar: async () => ({}) }),
      }),
    })
    return { doc, camada, marcar, fila }
  }

  it('trocar de conta fecha a festa e a prévia dos Stories', async () => {
    const { camada, fila } = montar()
    fila.aoTrocarConta('A')
    await fila.verificar()
    const festa = camada.querySelector('dialog.festa')
    festa.querySelector('button.story-action').click()
    const previa = camada.querySelector('dialog.story-preview')
    expect(festa.open).toBe(true)
    expect(previa.open).toBe(true)
    expect(fila.aoTrocarConta('B')).toBe(true)
    fecharDialogosDaConta(camada)
    expect(previa.open).toBe(false)
    expect(festa.open).toBe(false)
  })

  it('Escape na prévia fecha só a prévia: a festa continua e marcar não é chamado; depois o Escape da festa marca', async () => {
    const { doc, camada, marcar, fila } = montar()
    fila.aoTrocarConta('A')
    await fila.verificar()
    const festa = camada.querySelector('dialog.festa')
    expect(festa.open).toBe(true)
    const story = festa.querySelector('button.story-action')
    expect(story.textContent).toBe('Compartilhar nos Stories')
    story.click()
    const previa = camada.querySelector('dialog.story-preview')
    expect(previa.open).toBe(true)
    expect(doc.topo).toHaveLength(2)

    doc.teclarEscape()
    await esperar()
    expect(previa.open).toBe(false)
    expect(camada.querySelector('dialog.story-preview')).toBeNull()
    expect(festa.open).toBe(true)
    expect(doc.activeElement).toBe(story)
    expect(marcar).not.toHaveBeenCalled()

    doc.teclarEscape()
    await esperar()
    expect(festa.open).toBe(false)
    expect(marcar).toHaveBeenCalledTimes(1)
    expect(marcar).toHaveBeenCalledWith(7)
  })

  it('o X da prévia também devolve à festa sem marcar; "Continuar" depois marca', async () => {
    const { camada, marcar, fila } = montar()
    fila.aoTrocarConta('A')
    await fila.verificar()
    const festa = camada.querySelector('dialog.festa')
    festa.querySelector('button.story-action').click()
    camada.querySelector('button.story-close').click()
    await esperar()
    expect(festa.open).toBe(true)
    expect(marcar).not.toHaveBeenCalled()
    festa.querySelector('button.seguir').click()
    await esperar()
    expect(marcar).toHaveBeenCalledWith(7)
  })

  it('sem aoCompartilhar a festa não tem o botão', async () => {
    const doc = criarDocumentoFalso()
    vi.stubGlobal('document', doc)
    const p = mostrarFesta({ id: 1, codigo: 'rua_limpa', nivel: 3, anterior: 2, quantidade: 30, variedade: 8 })
    expect(doc.querySelector('button.story-action')).toBeNull()
    doc.querySelector('dialog.festa').close()
    await p
  })
})
