// Recorrências: raio, escopo, ordem e blocos do servidor; troca automática dita; par, outro conserto e as duas fichas; o que
// falha nunca vira "nenhum par"; resposta atrasada e clique durante a leitura.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { adiada, assentar, comDado, comTexto, instalarDom } from '../../teste/dom-painel.js'
import { ErroPainel } from '../erros.js'

const fichas = vi.hoisted(() => [])
vi.mock('../icones.js', () => ({ icone: (n) => { const e = document.createElement('svg'); e.dataset.icone = n; return e } }))
vi.mock('./ficha.js', () => ({ abrirFicha: (item, op) => fichas.push({ item, ...op }) }))
const { circulo, montarRecorrencias, opcoesDeConserto, textoDosMetros } = await import('./recorrencias.js')

const ponta = (n, extra = {}) => ({ problema_id: 'p' + n, protocolo: n, protocolo_texto: 'JO-' + String(n).padStart(5, '0'), categoria: 'buraco', bairro_id: 1, bairro: 'Centro', situacao: 'aberto', criado_em: '2026-12-20T12:00:00Z', lat: -23.18, lng: -46.88, dia: '2026-12-20', ...extra })
const conserto = (n, dia = '2026-09-29', extra = {}) => ponta(n, { situacao: 'resolvido', ciclo: 1, conserto_em: dia + 'T15:00:00Z', dia, ...extra })
const par = (n, extra = {}) => ({ novo: ponta(n), conserto: conserto(1000 + n), metros: 5.4, dias: 84, dentro: true, outros_candidatos: 0, ...extra })
const resposta = (a, { pares = [par(1), par(2)], dentro = 2, fora = 3, com_pontos = true, referencia = { modo: 'auto', valida: true, contagens: { dentro: 1, fora: 4, todos: 5 } } } = {}) => ({
  raio: a.p_raio, escopo: a.p_escopo, ordem: a.p_ordem, pagina: a.p_pagina, tamanho: 40, com_pontos, total: { dentro, fora, todos: dentro + fora }[a.p_escopo], contagens: { dentro, fora, todos: dentro + fora }, referencia, pares,
})

let raiz, tela, pedidos, responder, mapas, avisos, prefs, filtros
const listas = () => pedidos.filter((p) => p.nome === 'admin_recorrencias').map((p) => p.args)
const id = (x) => raiz.querySelector('#' + x)
const texto = () => raiz.textContent
const itens = () => raiz.querySelectorAll('button').filter((b) => 'pair' in b.dataset)
const mudar = async (s, v) => { s.value = v; s.disparar('change'); await assentar() }
const abrir = async (letras = { estatisticas: 'RX', mapa: 'R', lista: 'R' }, { importar } = {}) => {
  raiz = document.createElement('div')
  document.body.append(raiz)
  tela = montarRecorrencias({
    raiz, cliente: {}, avisar: (t) => avisos.push(t), can: (a, l) => (letras[a] ?? '').includes(l.toUpperCase()), preferencias: prefs, pedido: () => ({ p_filtros: filtros, p_referencia: { modo: 'auto' } }),
    dados: { rpc: async (nome, args, o) => { pedidos.push({ nome, args, ...o }); return responder(nome, args) } },
    importar: importar ?? (async () => ({ criarMapaDoPar: (_caixa, op) => { const m = { ...op, mostrar: vi.fn(), enquadrar: vi.fn(), remover: vi.fn() }; mapas.push(m); return m } })),
  })
  tela.carregar()
  await assentar(); await assentar()
}
beforeEach(() => {
  pedidos = []; mapas = []; avisos = []; fichas.length = 0
  prefs = { raio: 25, escopo: 'dentro', ordem: 'recentes' }
  filtros = { de: '2026-11-23', ate: '2026-12-22', bairro: null, categoria: null, situacao: null }
  responder = (nome, a) => (nome === 'admin_recorrencias' ? resposta(a) : { candidatos: [] })
  instalarDom()
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
})
afterEach(() => { tela?.dispose(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('contas da tela', () => {
  it('metros: uma casa, e duas quando arredondar contradiria o raio', () => {
    expect([[0, 25], [0.4, 25], [5.43, 25], [25, 25], [25.04, 25], [24.96, 25], [9.99, 10]].map(([m, r]) => textoDosMetros(m, r))).toEqual(['0 m', '< 1 m', '5,4 m', '25 m', '25,04 m', '25 m', '10 m'])
  })
  it('o círculo tem o raio em metros nos dois sentidos', () => {
    const c = circulo({ lat: -23.18, lng: -46.88 }, 25)
    expect(c).toHaveLength(97)
    expect(c[96]).toEqual(c[0])
    expect((c[0][0] + 46.88) * 102384).toBeCloseTo(25, 0)
    expect((c[24][1] + 23.18) * 110747).toBeCloseTo(25, 1)
  })
  it('os outros consertos seguem o escopo, na ordem do servidor', () => {
    const l = [{ metros: 30 }, { metros: 25 }, { metros: 25.01 }, { metros: 3 }]
    expect(opcoesDeConserto(l, 25, 'dentro').map((x) => x.metros)).toEqual([25, 3])
    expect(opcoesDeConserto(l, 25, 'fora').map((x) => x.metros)).toEqual([30, 25.01])
    expect(opcoesDeConserto(l, 25, 'todos')).toHaveLength(4)
  })
})

describe('lista, raio, escopo e ordem', () => {
  it('abre em 25 m, dentro, mais recentes, com os três totais e a referência', async () => {
    await abrir()
    expect(listas()).toEqual([{ p_filtros: filtros, p_referencia: { modo: 'auto' }, p_raio: 25, p_escopo: 'dentro', p_ordem: 'recentes', p_pagina: 1, p_tamanho: 40 }])
    expect(id('repeat-summary').children.map((b) => b.textContent)).toEqual(['2Dentro de 25 mReferência · 1', '3Fora do raioReferência · 4', '5Todos os paresReferência · 5'])
    expect(id('repeat-count').textContent).toBe('2 pares')
    expect(itens()[0].textContent).toBe('Buraco na viaCentro · 20/12/20265,4 m · 84 dias depois')
    expect(itens().map((b) => b.getAttribute('aria-pressed'))).toEqual(['true', 'false'])
    expect(texto()).toContain('A proximidade não confirma que o problema voltou.')
    expect(texto()).not.toMatch(/simulad|\brua|\bvia aproximada/i)
  })
  it('sem referência, nenhum número dela', async () => {
    responder = (n, a) => resposta(a, { referencia: { valida: false, motivo: 'desligada', contagens: null } })
    await abrir()
    expect(id('repeat-summary').textContent).not.toContain('Referência')
  })
  it('raio, escopo e ordem pedem de novo, da primeira página, e ficam nas preferências', async () => {
    await abrir()
    await mudar(id('repeat-radius'), '50')
    expect(listas().at(-1)).toMatchObject({ p_raio: 50, p_pagina: 1 })
    comDado(raiz, 'scope', 'fora').click(); await assentar()
    expect(listas().at(-1)).toMatchObject({ p_raio: 50, p_escopo: 'fora' })
    await mudar(id('repeat-order'), 'perto')
    expect(listas().at(-1)).toMatchObject({ p_ordem: 'perto' })
    expect(prefs).toEqual({ raio: 50, escopo: 'fora', ordem: 'perto' })
  })
  it('trocar o raio mantém o par escolhido, se ele continua na lista', async () => {
    await abrir()
    itens()[1].click(); await assentar()
    await mudar(id('repeat-radius'), '100')
    expect(itens().map((b) => b.getAttribute('aria-pressed'))).toEqual(['false', 'true'])
  })
  it('blocos de 40: próximos e anteriores', async () => {
    const pares = Array.from({ length: 40 }, (_, i) => par(i + 1))
    responder = (n, a) => resposta(a, { dentro: 60, pares: a.p_pagina === 1 ? pares : [par(50)] })
    await abrir()
    expect(comTexto(raiz, 'button', '↑ Anteriores')).toBe(null)
    comTexto(raiz, 'button', 'Próximos pares ↓').click(); await assentar()
    expect(listas().at(-1).p_pagina).toBe(2)
    expect(itens()).toHaveLength(1)
    expect(document.activeElement).toBe(itens()[0])
    expect(comTexto(raiz, 'button', 'Próximos pares ↓')).toBe(null)
    comTexto(raiz, 'button', '↑ Anteriores').click(); await assentar()
    expect(itens()).toHaveLength(40)
  })
  it('a lista encolheu com a pessoa no segundo bloco: vai para o último que existe', async () => {
    responder = (n, a) => resposta(a, { dentro: 60 })
    await abrir()
    responder = (n, a) => resposta(a, { dentro: 2, pares: a.p_pagina === 1 ? [par(1), par(2)] : [] })
    comTexto(raiz, 'button', 'Próximos pares ↓').click(); await assentar(); await assentar()
    expect(listas().at(-1).p_pagina).toBe(1)
    expect(itens()).toHaveLength(2)
  })
})

describe('nenhum par', () => {
  it('nenhum dentro do raio: mostra todos, diz a troca e exporta o que está à vista; a escolha da pessoa fica', async () => {
    responder = (n, a) => resposta(a, { dentro: 0, pares: a.p_escopo === 'dentro' ? [] : [par(1, { metros: 60, dentro: false })] })
    await abrir()
    expect(listas().map((a) => a.p_escopo)).toEqual(['dentro', 'todos'])
    expect(texto()).toContain('Nenhum par até 25 m; mostrando todos até 100 m.')
    expect(comDado(raiz, 'scope', 'todos').getAttribute('aria-pressed')).toBe('true')
    expect(tela.exportacao()).toMatchObject({ raio: 25, escopo: 'todos', ordem: 'recentes' })
    expect(prefs.escopo).toBe('dentro')
    // pedido pela pessoa, "dentro" fica vazio, sem trocar
    comDado(raiz, 'scope', 'dentro').click(); await assentar()
    expect(comDado(raiz, 'scope', 'dentro').getAttribute('aria-pressed')).toBe('true')
    expect(texto()).toContain('Nenhum par neste recorte. Tente outro raio ou período.')
    expect(texto()).not.toContain('mostrando todos')
  })
  it('na troca automática, o próximo bloco continua em "todos", e o aviso fica', async () => {
    responder = (n, a) => resposta(a, { dentro: 0, fora: 60, pares: a.p_escopo === 'dentro' ? [] : [par(a.p_pagina)] })
    await abrir()
    comTexto(raiz, 'button', 'Próximos pares ↓').click(); await assentar()
    expect(listas().at(-1)).toMatchObject({ p_escopo: 'todos', p_pagina: 2 })
    expect(itens()).toHaveLength(1)
    expect(texto()).toContain('mostrando todos até 100 m.')
    // outro raio volta ao que a pessoa tinha escolhido, e a troca se repete se precisar
    await mudar(id('repeat-radius'), '50'); await assentar()
    expect(listas().slice(-2).map((a) => [a.p_escopo, a.p_pagina])).toEqual([['dentro', 1], ['todos', 1]])
    expect(texto()).toContain('Nenhum par até 50 m;')
  })
  it('enquanto lê, ou depois de falhar, não há recorte para exportar', async () => {
    await abrir()
    const a = adiada()
    responder = () => a.promessa
    mudar(id('repeat-radius'), '50')
    expect([tela.exportacao(), tela.falhou()]).toEqual([null, false])
    a.falha(new ErroPainel('rede')); await assentar()
    expect([tela.exportacao(), tela.falhou()]).toEqual([null, true])
  })
  it('sem par nenhum: não sugere que não houve problema de novo, nem oferece outro raio', async () => {
    responder = (n, a) => resposta(a, { dentro: 0, fora: 0, pares: [] })
    await abrir()
    expect(listas()).toHaveLength(1)
    expect(id('repeat-items').textContent).toBe('Nenhum par neste recorte. Tente outro período.Isso não quer dizer que nenhum problema voltou: um relato perto de um conserto recente costuma reabrir a mesma ocorrência, e aí não há par.')
    expect(id('repeat-facts').textContent).toContain('Sem pontos para comparar.')
    expect(mapas[0].mostrar).toHaveBeenLastCalledWith(null)
  })
  it('tempo esgotado é erro, com nova tentativa, e nada do recorte anterior fica à vista', async () => {
    await abrir()
    const antes = responder
    responder = () => { throw new ErroPainel('tempo_esgotado') }
    await mudar(id('repeat-radius'), '100')
    expect(texto()).toContain('O servidor demorou demais para responder.')
    expect(texto()).not.toMatch(/Nenhum par|Sem pontos/)
    expect(id('repeat-summary').textContent).not.toMatch(/[0-9] ?Dentro|Referência/)
    expect(id('repeat-count').textContent).toBe('')
    expect(comDado(raiz, 'original', 0)).toBe(null)
    expect(mapas[0].mostrar).toHaveBeenLastCalledWith(null)
    responder = antes
    comTexto(raiz, 'button', 'Tentar novamente').click(); await assentar()
    expect(itens()).toHaveLength(2)
  })
})

describe('o par', () => {
  const CANDIDATOS = [conserto(1001), conserto(900, '2026-03-02'), conserto(901, '2026-01-02')].map((c, i) => ({ conserto: c, metros: [5.4, 12.3, 60][i], dias: [84, 293, 352][i] }))
  const comOutros = (n, a) => (n === 'admin_recorrencias' ? resposta(a, { pares: [par(1, { outros_candidatos: 2 }), par(2)] }) : { candidatos: CANDIDATOS })
  it('distância, intervalo, A e B', async () => {
    await abrir()
    expect(raiz.querySelector('.pair-summary').textContent).toBe('84 dias depois5,4 m · Dentro do raioEnquadrar')
    expect(comDado(raiz, 'original', 0).textContent).toBe('AConserto · 29/09/2026CentroJO-01001 · Resolvido ↗')
    expect(comDado(raiz, 'original', 1).textContent).toBe('BNovo relato · 20/12/2026CentroJO-00001 · Em aberto ↗')
    expect(mapas[0].mostrar.mock.calls.at(-1)[0]).toMatchObject({ raio: 25, a: { protocolo: 1001 }, b: { protocolo: 1 } })
    id('fit-pair').click()
    expect(mapas[0].enquadrar).toHaveBeenCalled()
  })
  it('só pede os outros consertos quando há; as opções seguem o escopo', async () => {
    responder = comOutros
    await abrir()
    const s = raiz.querySelector('.repeat-choices').querySelector('select')
    expect(s.children.map((o) => o.textContent)).toEqual(['29/09/2026 · 5,4 m · JO-01001 (automático)', '02/03/2026 · 12,3 m · JO-00900'])
    itens()[1].click(); await assentar()
    expect(raiz.querySelector('.repeat-choices')).toBe(null)
    expect(pedidos.filter((p) => p.nome === 'admin_recorrencia_candidatos')).toHaveLength(1)
  })
  it('outro conserto muda a comparação, e a tela e a exportação dizem que o arquivo leva o automático', async () => {
    responder = comOutros
    await abrir()
    const AVISO = 'A lista, os totais e a exportação usam o par automático.'
    const caixa = () => id('repeat-facts').textContent
    expect(caixa()).not.toContain(AVISO)
    await mudar(raiz.querySelector('.repeat-choices').querySelector('select'), '1')
    expect(raiz.querySelector('.pair-summary').textContent).toContain('293 dias depois12,3 m')
    expect(comDado(raiz, 'original', 0).textContent).toContain('JO-00900')
    expect(caixa()).toContain(AVISO)
    expect(tela.exportacao()).toMatchObject({ outroConserto: true })
    expect(itens()[0].textContent).toContain('5,4 m · 84 dias depois')
    await mudar(raiz.querySelector('.repeat-choices').querySelector('select'), '0')
    expect(caixa()).not.toContain(AVISO)
    expect(tela.exportacao()).toMatchObject({ outroConserto: false })
  })
  it('a falha dos outros consertos é dita ali, com nova tentativa, e o par continua', async () => {
    let falha = true
    responder = (n, a) => { if (n !== 'admin_recorrencias' && falha) throw new ErroPainel('rede'); return comOutros(n, a) }
    await abrir()
    expect(id('repeat-facts').textContent).toContain('Os outros consertos não carregaram.')
    expect(raiz.querySelector('.pair-summary').textContent).toContain('84 dias')
    falha = false
    comTexto(id('repeat-facts'), 'button', 'Tentar novamente').click(); await assentar()
    expect(raiz.querySelector('.repeat-choices')).not.toBe(null)
  })
  it('as duas fichas, sem perder o par nem o conserto escolhido', async () => {
    responder = comOutros
    await abrir()
    await mudar(raiz.querySelector('.repeat-choices').querySelector('select'), '1')
    const pedidosAntes = pedidos.length
    comDado(raiz, 'original', 0).click()
    const f = fichas[0]
    expect([f.item.id, f.modo]).toEqual(['p900', 'par'])
    const l = await f.sequencia.lugar(f.item)
    expect([l.anterior, l.proxima.id, l.rotulo]).toEqual([null, 'p1', '1 de 2'])
    expect((await f.sequencia.lugar(l.proxima)).rotulo).toBe('2 de 2')
    expect([f.contexto(f.item).textContent, f.contexto(l.proxima).textContent]).toEqual(['A · Conserto em 02/03/2026', 'B · Novo relato em 20/12/2026'])
    // uma possível duplicata aberta de dentro da ficha não é do par
    expect(f.contexto({ id: 'outra' })).toBe(null)
    expect(await f.sequencia.lugar({ id: 'outra' })).toMatchObject({ fora: true, anterior: { id: 'p900' }, proxima: { id: 'p1' } })
    expect(f.foco(l.proxima)).toBe(comDado(raiz, 'original', 1))
    expect(pedidos).toHaveLength(pedidosAntes)
    expect(raiz.querySelector('.pair-summary').textContent).toContain('293 dias')
  })
  it('os marcadores do mapa abrem as mesmas fichas', async () => {
    await abrir()
    mapas[0].aoAbrir(1)
    expect(fichas[0].item.id).toBe('p1')
  })
  it('sem bairro é "Sem bairro"', async () => {
    responder = (n, a) => resposta(a, { pares: [par(1, { novo: ponta(1, { bairro: null, bairro_id: null }) })] })
    await abrir()
    expect(itens()[0].textContent).toContain('Sem bairro · 20/12/2026')
    expect(comDado(raiz, 'original', 1).textContent).toContain('Sem bairro')
  })
})

describe('os outros consertos e a lista que recomeça', () => {
  const candidatos = () => pedidos.filter((p) => p.nome === 'admin_recorrencia_candidatos')
  const comOutros = (x) => resposta(x, { pares: [par(1, { outros_candidatos: 2 }), par(2)] })
  const DOIS = { com_pontos: true, candidatos: [{ conserto: conserto(1001), metros: 5.4, dias: 84 }, { conserto: conserto(9), metros: 6, dias: 100 }] }
  it('trocar o raio com eles a caminho cancela a leitura: a resposta velha não é pintada nem quebra', async () => {
    const [deles, lista] = [adiada(), adiada()]
    responder = (n, x) => (n === 'admin_recorrencias' ? comOutros(x) : deles.promessa)
    await abrir()
    expect(candidatos()).toHaveLength(1)
    responder = (n) => (n === 'admin_recorrencias' ? lista.promessa : DOIS)
    mudar(id('repeat-radius'), '50'); await assentar()
    expect(candidatos()[0].sinal.aborted).toBe(true)
    expect(id('repeat-facts').children.some((e) => e.getAttribute('aria-busy') === 'true')).toBe(false)
    deles.ok(DOIS); await assentar()
    expect(raiz.querySelector('.repeat-choices')).toBe(null)
    lista.ok(comOutros(listas().at(-1))); await assentar(); await assentar()
    expect(raiz.querySelector('.repeat-choices')).not.toBe(null)
  })
  it('"Tentar novamente" deles, durante a leitura da lista, não pede nada nem mostra mensagem interna', async () => {
    const lista = adiada()
    responder = (n, x) => { if (n !== 'admin_recorrencias') throw new ErroPainel('rede'); return comOutros(x) }
    await abrir()
    responder = () => lista.promessa
    mudar(id('repeat-order'), 'perto'); await assentar()
    comTexto(id('repeat-facts'), 'button', 'Tentar novamente').click(); await assentar()
    expect(candidatos()).toHaveLength(1)
    expect(texto()).not.toMatch(/Cannot read|null/)
  })
  it('depois de "Tentar novamente", o foco vai para o seletor que chegou, e não para o corpo da página', async () => {
    let falha = true
    responder = (n, x) => { if (n === 'admin_recorrencias') return comOutros(x); if (falha) throw new ErroPainel('rede'); return DOIS }
    await abrir()
    const tentar = async () => { const b = comTexto(id('repeat-facts'), 'button', 'Tentar novamente'); b.focus(); b.click(); await assentar() }
    await tentar()
    expect(document.activeElement).toBe(comTexto(id('repeat-facts'), 'button', 'Tentar novamente'))
    falha = false
    await tentar()
    expect(document.activeElement).toBe(raiz.querySelector('.repeat-choices').querySelector('select'))
  })
})

describe('falha no meio dos blocos', () => {
  const muitos = Array.from({ length: 40 }, (_, i) => par(i + 1, { metros: 60, dentro: false }))
  const soFora = (n, a) => resposta(a, { dentro: 0, fora: 60, pares: a.p_escopo === 'dentro' ? [] : a.p_pagina === 1 ? muitos : [par(50, { metros: 60, dentro: false })] })
  const falharNoSegundo = async () => {
    responder = soFora
    await abrir()
    responder = () => { throw new ErroPainel('rede') }
    comTexto(raiz, 'button', 'Próximos pares ↓').click(); await assentar()
    responder = soFora
  }
  it('repetir o segundo bloco, depois da troca automática, pede o mesmo bloco do mesmo escopo', async () => {
    await falharNoSegundo()
    const antes = listas().length
    expect(comDado(raiz, 'scope', 'todos').getAttribute('aria-pressed')).toBe('true')
    comTexto(raiz, 'button', 'Tentar novamente').click(); await assentar()
    expect(listas().slice(antes).map((a) => [a.p_escopo, a.p_pagina])).toEqual([['todos', 2]])
    expect(itens()).toHaveLength(1)
    expect(texto()).toContain('Nenhum par até 25 m; mostrando todos até 100 m.')
  })
  it('trocar o raio depois da falha volta ao começo e não tira o foco do seletor', async () => {
    await falharNoSegundo()
    id('repeat-radius').focus()
    await mudar(id('repeat-radius'), '50'); await assentar()
    expect(listas().at(-1)).toMatchObject({ p_escopo: 'todos', p_pagina: 1 })
    expect(document.activeElement).toBe(id('repeat-radius'))
  })
  it('"Próximos pares" que falha leva o foco para o raio, e não para o corpo da página', async () => {
    responder = (n, a) => resposta(a, { dentro: 60 })
    await abrir()
    responder = () => { throw new ErroPainel('rede') }
    const b = comTexto(raiz, 'button', 'Próximos pares ↓')
    b.focus(); b.click(); await assentar()
    expect(comTexto(raiz, 'button', 'Tentar novamente')).not.toBe(null)
    expect(document.activeElement).toBe(id('repeat-radius'))
  })
  it('"Tentar novamente" da lista some no clique, e o foco vai para o raio', async () => {
    responder = () => { throw new ErroPainel('rede') }
    await abrir()
    const b = comTexto(raiz, 'button', 'Tentar novamente')
    b.focus(); b.click()
    expect(document.activeElement).toBe(id('repeat-radius'))
    await assentar()
  })
})

describe('permissões', () => {
  const semPonto = { lat: null, lng: null }
  const SEM_MAPA = 'O mapa das recorrências só aparece para quem tem acesso a Mapa.'
  const frase = () => { const p = raiz.querySelector('.recur-sem-mapa'); return p && !p.hidden ? p.textContent : null }
  it('quem perde só o Mapa com a tela aberta vê a frase no lugar dele; se o acesso volta, o mapa também', async () => {
    await abrir()
    expect([frase(), id('repeat-map').hidden]).toEqual([null, false])
    const antes = responder
    responder = (n, a) => resposta(a, { com_pontos: false, pares: [par(1, { novo: ponta(1, semPonto), conserto: conserto(1001, '2026-09-29', semPonto) })] })
    await mudar(id('repeat-radius'), '50')
    expect([frase(), id('repeat-map').hidden, id('fit-pair')]).toEqual([SEM_MAPA, true, null])
    expect(mapas[0].mostrar).toHaveBeenLastCalledWith(null)
    responder = antes
    await mudar(id('repeat-radius'), '25')
    expect([frase(), id('repeat-map').hidden]).toEqual([null, false])
  })
  it('se o acesso cai entre a lista e os outros consertos, o mapa sai já ali', async () => {
    responder = (n, a) => (n === 'admin_recorrencias' ? resposta(a, { pares: [par(1, { outros_candidatos: 2 })] })
      : { com_pontos: false, candidatos: [{ conserto: conserto(1001, '2026-09-29', semPonto), metros: 5.4, dias: 84 }, { conserto: conserto(9, '2026-03-02', semPonto), metros: 6, dias: 293 }] })
    await abrir()
    expect([frase(), id('repeat-map').hidden, id('fit-pair')]).toEqual([SEM_MAPA, true, null])
    await mudar(raiz.querySelector('.repeat-choices').querySelector('select'), '1')
    expect(raiz.querySelector('.pair-summary').textContent).toContain('293 dias depois')
    expect(mapas.every((m) => m.mostrar.mock.calls.every(([x]) => x === null || x.a.lat != null))).toBe(true)
  })
  it('sem mapa R: nada de mapa, e o resto funciona', async () => {
    responder = (n, a) => resposta(a, { com_pontos: false, pares: [par(1, { novo: ponta(1, semPonto), conserto: conserto(1001, '2026-09-29', semPonto) })] })
    const importar = vi.fn()
    await abrir({ estatisticas: 'R', lista: 'R' }, { importar })
    expect(importar).not.toHaveBeenCalled()
    expect(texto()).toContain('O mapa das recorrências só aparece para quem tem acesso a Mapa.')
    expect(id('fit-pair')).toBe(null)
    expect(raiz.querySelector('.pair-summary').textContent).toContain('84 dias depois')
    comDado(raiz, 'original', 0).click()
    expect(fichas).toHaveLength(1)
  })
  it('sem lista R: as fichas não abrem, e a tela diz por quê', async () => {
    await abrir({ estatisticas: 'R', mapa: 'R' })
    const a = comDado(raiz, 'original', 0)
    expect([a.tagName, a.textContent]).toEqual(['DIV', 'AConserto · 29/09/2026CentroJO-01001 · Resolvido'])
    expect(texto()).toContain('A ficha de cada ocorrência só abre para quem tem acesso a Ocorrências.')
    expect(mapas[0].aoAbrir).toBe(null)
  })
})

describe('respostas fora de ordem', () => {
  it('a do raio antigo não pinta por cima da nova', async () => {
    await abrir()
    const espera = { 50: adiada(), 100: adiada() }
    responder = (n, a) => espera[a.p_raio].promessa
    mudar(id('repeat-radius'), '50'); mudar(id('repeat-radius'), '100')
    await assentar()
    espera[100].ok(resposta({ p_raio: 100, p_escopo: 'dentro', p_ordem: 'recentes', p_pagina: 1 }, { dentro: 7, pares: [par(7)] })); await assentar()
    espera[50].ok(resposta({ p_raio: 50, p_escopo: 'dentro', p_ordem: 'recentes', p_pagina: 1 }, { dentro: 4 })); await assentar()
    expect(id('repeat-summary').textContent).toContain('7Dentro de 100 m')
    expect(id('repeat-count').textContent).toBe('7 pares')
  })
  it('clique durante a leitura não escolhe nem abre linha do recorte antigo', async () => {
    await abrir()
    const a = adiada()
    responder = () => a.promessa
    mudar(id('repeat-radius'), '50'); await assentar()
    itens()[1].click(); comDado(raiz, 'original', 0).click()
    expect(fichas).toHaveLength(0)
    expect(itens()[1].getAttribute('aria-pressed')).toBe('false')
  })
  it('os outros consertos de um par não aparecem em outro', async () => {
    const a = adiada()
    responder = (n, x) => (n === 'admin_recorrencias' ? resposta(x, { pares: [par(1, { outros_candidatos: 2 }), par(2)] }) : a.promessa)
    await abrir()
    itens()[1].click(); await assentar()
    a.ok({ candidatos: [{ conserto: conserto(1001), metros: 5, dias: 1 }, { conserto: conserto(9), metros: 6, dias: 2 }] }); await assentar()
    expect(raiz.querySelector('.repeat-choices')).toBe(null)
  })
  it('fechada no meio, nada mais é pintado, e o mapa que chega depois não é criado', async () => {
    const a = adiada()
    const criar = vi.fn(() => ({ mostrar() {}, enquadrar() {}, remover() {} }))
    await abrir(undefined, { importar: () => a.promessa })
    tela.dispose()
    a.ok({ criarMapaDoPar: criar }); await assentar()
    expect(criar).not.toHaveBeenCalled()
    expect(texto()).not.toContain('Não foi possível abrir o mapa')
  })
  it('fechar a tela solta o mapa', async () => {
    await abrir()
    expect(mapas[0].remover).not.toHaveBeenCalled()
    tela.dispose()
    expect(mapas).toHaveLength(1)
    expect(mapas[0].remover).toHaveBeenCalledTimes(1)
  })
  it('a troca de tema solta o mapa antigo antes de criar o outro; duas trocas seguidas criam um só', async () => {
    await abrir()
    tela.aoMudarTema(); tela.aoMudarTema()
    expect(mapas[0].remover).toHaveBeenCalledTimes(1)
    await assentar()
    expect(mapas).toHaveLength(2)
    expect(mapas[1].remover).not.toHaveBeenCalled()
    expect(mapas[1].mostrar.mock.calls.at(-1)[0]).toMatchObject({ a: { protocolo: 1001 } })
  })
  it('o mapa que não abre oferece nova tentativa', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    let n = 0
    await abrir(undefined, { importar: async () => { if (!n++) throw new Error('x'); return { criarMapaDoPar: () => { const m = { mostrar: vi.fn(), enquadrar() {}, remover() {} }; mapas.push(m); return m } } } })
    expect(texto()).toContain('Não foi possível abrir o mapa.')
    comTexto(raiz, 'button', 'Tentar novamente').click(); await assentar()
    expect(mapas[0].mostrar).toHaveBeenCalled()
  })
})
