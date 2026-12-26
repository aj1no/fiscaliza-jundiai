import { describe, expect, it } from 'vitest'
import { ajustesDe, BLOCOS_NAS_RECORRENCIAS, casoNoProduto, COM_CENARIO, lerExplicacoes, mapaForaDaVista, mesmoMapa, PAR_DEPOIS, pendentesDe, regioesDe, temDesenho } from './capturar.mjs'

const L = 200
const imagem = (cor, altura = 200) => {
  const px = Buffer.alloc(L * altura * 3)
  for (let i = 0; i < px.length; i++) px[i] = cor(Math.floor(i / 3) % L, Math.floor(i / 3 / L))
  return { largura: L, altura, px }
}
const ruas = (x, y) => ((x + y) % 4 < 2 ? 100 : 200)
const mapa = (desvio = 0, altura) => imagem((x, y) => ruas(x, y) + desvio, altura)
const lisa = (v, altura) => imagem(() => v, altura)
const inteira = { x: 10, y: 10, width: 160, height: 160 }
const fracionaria = { x: 10.2, y: 10.2, width: 160, height: 160 }

describe('capturar', () => {
  it('no lugar inteiro, o mapa da captura tem de ser o da janela', () => {
    expect(mesmoMapa(mapa(), inteira, mapa(1), inteira)).toBe(true)
    expect(mesmoMapa(mapa(), inteira, mapa(2), inteira)).toBe(false)
  })
  it('na posição fracionária, aceita a reamostragem e reprova outro mapa', () => {
    expect(mesmoMapa(mapa(), fracionaria, mapa(10), fracionaria)).toBe(true)
    expect(mesmoMapa(mapa(), fracionaria, imagem((x, y) => 300 - ruas(x, y)), fracionaria)).toBe(false)
  })
  it.each([['inteira', inteira], ['fracionária', fracionaria]])('mapa em branco reprova, na posição %s', (_, c) => {
    for (const v of [0, 150, 255]) {
      expect(mesmoMapa(lisa(v), c, lisa(v), c)).toBe(false) // em branco nos dois
      expect(mesmoMapa(mapa(), c, lisa(v), c)).toBe(false) // só na captura
      expect(mesmoMapa(lisa(v), c, mapa(), c)).toBe(false) // só na janela
    }
  })
  it('bolhas e botões sobre um mapa em branco não contam como desenho', () => {
    const comBolhas = imagem((x, y) => ((x - 60) ** 2 + (y - 60) ** 2 < 400 || (x - 130) ** 2 + (y - 110) ** 2 < 400 ? 30 : 230))
    expect(temDesenho(comBolhas, inteira)).toBe(false)
    expect(mesmoMapa(comBolhas, inteira, comBolhas, inteira)).toBe(false)
  })
  it('na ficha o mínimo é menor, e o mapa em branco com o pino e os botões continua reprovando', () => {
    const naFicha = 0.5
    const espacado = imagem((x, y) => (y < 120 ? ruas(x, y) : 230)) // ruas em 3 de cada 4 blocos
    const soPino = imagem((x, y) => ((x - 90) ** 2 + (y - 90) ** 2 < 300 || (x > 150 && y < 45) ? 30 : 230))
    expect([temDesenho(espacado, inteira), temDesenho(espacado, inteira, naFicha)]).toEqual([false, true])
    expect(temDesenho(soPino, inteira, naFicha)).toBe(false)
    expect(mesmoMapa(soPino, inteira, soPino, inteira, naFicha)).toBe(false)
  })
  it('nas Recorrências bastam as poucas ruas em volta do par; as letras, a escala, os botões e o crédito num mapa em branco, não', () => {
    const minimo = BLOCOS_NAS_RECORRENCIAS
    const pecas = (x, y) => (x - 70) ** 2 + (y - 70) ** 2 < 200 || (x < 35 && y < 35) || (x < 45 && y > 160) || (x > 135 && y > 160)
    const poucasRuas = imagem((x, y) => (pecas(x, y) ? 30 : Math.abs(x - y) < 25 ? ruas(x, y) : 230))
    const emBranco = imagem((x, y) => (pecas(x, y) ? 30 : 230))
    expect([temDesenho(poucasRuas, inteira), temDesenho(poucasRuas, inteira, minimo)]).toEqual([false, true])
    expect([temDesenho(emBranco, inteira, minimo), temDesenho(emBranco, inteira, 0.2)]).toEqual([false, true])
  })
  it('só um mapa dentro de um diálogo pode ficar fora da vista', () => {
    expect(mapaForaDaVista({ altura: 39, noDialogo: true })).toBe(true)
    expect(mapaForaDaVista({ altura: -200, noDialogo: true })).toBe(true)
    expect(mapaForaDaVista({ altura: 40, noDialogo: true })).toBe(false)
    expect(mapaForaDaVista({ altura: 0, noDialogo: false })).toBe(false)
  })
  it('mapa que passa da janela não é conferido pela metade: reprova', () => {
    const baixo = { x: 10, y: 100, width: 160, height: 160 }
    const todo = { x: 10, y: 60.0, width: 160, height: 80 }
    expect(mesmoMapa(mapa(), baixo, mapa(0, 400), baixo)).toBe(false)
    expect(mesmoMapa(mapa(), { ...baixo, y: 300 }, lisa(0, 400), { ...baixo, y: 300 })).toBe(false) // todo abaixo da janela
    expect(mesmoMapa(mapa(), todo, mapa(0, 400), { ...todo, y: 260 })).toBe(true) // a página rolou 200 px
    const semOFim = imagem((x, y) => (y < 300 ? ruas(x, y) : 0), 400)
    expect(mesmoMapa(mapa(), todo, semOFim, { ...todo, y: 260 })).toBe(false) // o fim do mapa sumiu da captura
  })
  it('tela com ajustes não leva as regiões comuns', () => {
    const e = { todas: [{ id: 'a' }], ajustes: { telas: { t1: ['g'] }, grupos: { g: [] } }, telas: { t1: [{ id: 'b' }], t2: [{ id: 'c' }] } }
    expect(regioesDe(e, 't1').map((r) => r.id)).toEqual(['b'])
    expect(regioesDe(e, 't2').map((r) => r.id)).toEqual(['a', 'c'])
    e.telas['t1-inverso'] = [{ id: 'd' }]
    expect([regioesDe(e, 't1', true), regioesDe(e, 't2', true), regioesDe(e, 't1')].map((l) => l.map((r) => r.id))).toEqual([['d'], ['a', 'c'], ['b']])
  })
})

it('caminho no produto: só muda onde o do kit não existe', () => {
  const doKit = { id: '09-revisao', path: '?revisar=1', steps: ['x'], dialog: 'sheet' }
  expect(casoNoProduto(doKit)).toMatchObject({ id: '09-revisao', path: '#lista', dialog: 'sheet' })
  expect(casoNoProduto({ ...doKit, id: '10-moderacao' })).toEqual({ ...doKit, id: '10-moderacao' })
})
it('o que espera o proprietário: por tela, com motivo e retângulo, e fora das regiões', () => {
  const e = lerExplicacoes()
  for (const [chave, lista] of Object.entries(e.pendentes)) {
    expect(Number(chave.slice(0, 2)), chave).toBeGreaterThanOrEqual(9)
    expect(lista.length, chave).toBeGreaterThan(0)
    for (const p of lista) {
      const lugar = p.fora_da_imagem ? ajustesDe(e, chave.replace('-inverso', '')).some((a) => a.id === p.ajuste) : (p.caixas ?? [[p.x, p.y, p.w, p.h]]).flat().every(Number.isInteger)
      expect([p.motivo.length > 20, lugar], p.id).toEqual([true, true])
    }
    const ids = lista.map((p) => p.id)
    expect((e.telas[chave] ?? []).filter((r) => ids.includes(r.id))).toEqual([])
  }
  const p = { pendentes: { a: [{ id: 'x' }], 'a-inverso': [], b: [{ id: 'y' }], 'b-inverso': [{ id: 'z' }] } }
  expect(pendentesDe(p, 'a', true)).toBe(p.pendentes.a) // vazia no inverso não encerra
  expect([pendentesDe(p, 'b')[0].id, pendentesDe(p, 'b', true)[0].id, pendentesDe(p, 'c')]).toEqual(['y', 'z', []])
})
it('09 a 15: nada espera o proprietário, e o que ele aprovou em 25/12/2026 está nas telas certas', () => {
  const e = lerExplicacoes()
  const telas = ['09-revisao', ...COM_CENARIO]
  expect(telas.flatMap((id) => [...pendentesDe(e, id), ...pendentesDe(e, id, true)])).toEqual([])
  const aprovados = (id, inverso) => [...ajustesDe(e, id), ...regioesDe(e, id, inverso)].filter((x) => /aprovad[oa] pelo proprietário em 25\/12\/2026/i.test(x.motivo)).map((x) => x.id).filter((x) => x !== 'efeito-da-reversao')
  expect(Object.fromEntries(telas.map((id) => [id, aprovados(id)]))).toEqual({
    '09-revisao': ['analise-sem-causa', 'contador'],
    '10-moderacao': ['sem-exportar', 'motivo-do-servidor'],
    '11-contas': ['sem-exportar', 'motivo-do-servidor'],
    '12-trecho': ['sem-exportar', 'motivo-do-servidor'],
    '13-suspender': ['motivo-do-servidor', 'alertas-acima-da-vista', 'contador'],
    '14-penalidades': ['sem-exportar'],
    '15-reverter': ['sem-exportar', 'confirmar-legivel'],
  })
  expect(aprovados('15-reverter', true)).toEqual(['sem-exportar']) // no inverso, o texto já é legível no kit
  expect(COM_CENARIO).toHaveLength(6)
})

it('16 a 19: só os textos à espera do proprietário, cada um com a frase conferida, e nenhuma região livre', () => {
  const e = lerExplicacoes()
  const telas = ['16-comunidade', '17-perfil', '18-emblemas', '19-ficha-perfil']
  const ids = (inverso) => telas.map((id) => pendentesDe(e, id, inverso).map((p) => p.id))
  expect(ids(false)).toEqual([['busca-da-comunidade', 'nota-do-diretorio'], ['nota-do-resumo'], ['texto-do-livro'], []])
  expect(ids(true)).toEqual(ids(false))
  for (const id of telas) {
    for (const inverso of [false, true]) {
      expect(regioesDe(e, id, inverso)).toEqual([])
      for (const p of pendentesDe(e, id, inverso)) expect([typeof p.texto, p.sem, p.fora_da_imagem], p.id).toEqual(['string', undefined, undefined])
    }
    expect(PAR_DEPOIS[id]).toBeUndefined()
  }
  // O espaço vazio que compensa uma nota aponta para a pendência dela: sai junto, quando o proprietário decidir.
  for (const [id, ajuste, pendencia] of [['16-comunidade', 'lugar-da-nota-do-diretorio', 'nota-do-diretorio'], ['17-perfil', 'lugar-da-nota-do-resumo', 'nota-do-resumo']]) {
    expect(ajustesDe(e, id).find((a) => a.id === ajuste).motivo).toContain(pendencia)
    expect(pendentesDe(e, id).find((p) => p.id === pendencia).motivo).toContain(ajuste)
  }
})

it('20 a 23: só a frase do rodapé espera o proprietário, conferida linha a linha, e nenhuma região livre', () => {
  const e = lerExplicacoes()
  for (const id of ['20-estatisticas', '21-categorias', '22-horarios', '23-recorrencias']) {
    for (const inverso of [false, true]) {
      expect(regioesDe(e, id, inverso)).toEqual([])
      expect(pendentesDe(e, id, inverso).map((p) => [p.id, p.texto, p.sem, p.fora_da_imagem])).toEqual([
        ['nota-da-analise', 'as contas diferentes que relataram nessas ocorrências. Contas excluídas não entram nesse número.', undefined, undefined],
        ['nota-da-analise-fim', 'Recusadas não entram.', undefined, undefined],
      ])
    }
    expect(PAR_DEPOIS[id]).toBeUndefined()
    // A linha vazia que compensa a frase sai junto com a pendência. Na 22 a página cabe na janela, e não é preciso.
    const lugar = ajustesDe(e, id).find((a) => a.id === 'lugar-do-rodape')
    expect(Boolean(lugar)).toBe(id !== '22-horarios')
    if (lugar) expect([lugar.motivo.includes('nota-da-analise-fim'), pendentesDe(e, id)[1].motivo.includes('lugar-do-rodape')]).toEqual([true, true])
  }
})

// Quem declara ajustes ou regiões para uma tela tem de tirá-la de PAR_DEPOIS: senão a execução completa a pularia.
const comPar = (e) => Object.keys(PAR_DEPOIS).filter((id) => ajustesDe(e, id) || e.telas[id] || e.telas[id + '-inverso'])
it('tela que fica para depois não tem ajuste nem região', () => {
  const e = lerExplicacoes()
  expect(comPar(e)).toEqual([])
  const [id] = Object.keys(PAR_DEPOIS)
  expect(comPar({ ...e, telas: { ...e.telas, [id]: [] } })).toEqual([id])
  expect(comPar({ ...e, telas: { ...e.telas, [id + '-inverso']: [] } })).toEqual([id])
  expect(comPar({ ...e, ajustes: { ...e.ajustes, telas: { ...e.ajustes.telas, [id]: ['menu'] } } })).toEqual([id])
})
