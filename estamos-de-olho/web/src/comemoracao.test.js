import { describe, it, expect, vi } from 'vitest'
import { textoFesta, criarFila, podeComemorarAgora, marcarOcupado, estaOcupado, aoLiberarOcupacao, limitarIntervalo } from './comemoracao.js'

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
  const mostrar = vi.fn((it) => { const f = aberta(); festas.push({ item: it, ...f }); ordem.push(`mostrar ${it.id}`); return f.p })
  const fila = criarFila({ buscar, marcar, mostrar, podeAgora: () => estado.pode, agora })
  return { fila, festas, ordem, estado, buscar, marcar, mostrar }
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

  it('cancelar o Story não marca nem fecha a festa', async () => {
    const t = montarFila({ itens: [item(8)] })
    t.fila.aoTrocarConta('A')
    await t.fila.verificar()
    // a prévia do Story abre e é cancelada por cima da festa: a promessa da festa segue aberta
    const prevStoryCancelada = Promise.resolve('cancelada')
    await prevStoryCancelada
    await t.fila.verificar()
    await t.fila.liberar()
    await esperar()
    expect(t.marcar).not.toHaveBeenCalled()
    expect(t.mostrar).toHaveBeenCalledTimes(1)
    t.festas[0].fechar()
    await esperar()
    expect(t.marcar).toHaveBeenCalledWith(8)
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
    t.marcar.mockRejectedValueOnce(new Error('rede'))
    t.fila.aoTrocarConta('A')
    await t.fila.verificar()
    t.festas[0].fechar()
    await esperar()
    expect(t.mostrar).toHaveBeenCalledTimes(2)
    t.buscar.mockRejectedValueOnce(new Error('rede'))
    await expect(t.fila.verificar()).resolves.toBeUndefined()
  })
})
