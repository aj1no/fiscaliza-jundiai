import { describe, expect, it } from 'vitest'
import { codificar, decodificar } from './png.mjs'
import { ausenciaDe } from './capturar.mjs'
import { comPendentes, mesclar, motivosDeFalha, resumoAGravar } from './comparar.mjs'
import { caixaDoQueFalta, comparar, desenharDiff, esperaDoDono, ladoALado, maisTipica, TETO_OSCILA } from './regioes.mjs'

const L = 100
const A = 100
function imagem(pontos = {}) {
  const px = Buffer.alloc(L * A * 3, 200)
  for (const [k, v] of Object.entries(pontos)) { const [x, y] = k.split(',').map(Number); px.fill(v, (y * L + x) * 3, (y * L + x) * 3 + 3) }
  return { largura: L, altura: A, px }
}
// Explicada: saiu um rótulo do kit (o ponto está só no kit; no produto fica o fundo).
const livre = (x, y, w = 5, h = 5) => ({ id: 'nome', motivo: 'rótulo que saiu', x, y, w, h, vazio: true })

describe('png', () => {
  it('codifica e decodifica sem perda', () => {
    const px = Buffer.from(Array.from({ length: 7 * 5 * 3 }, (_, i) => (i * 37) % 256))
    const volta = decodificar(codificar({ largura: 7, altura: 5, px }))
    expect([volta.largura, volta.altura]).toEqual([7, 5])
    expect(volta.px.equals(px)).toBe(true)
  })
})

describe('comparar', () => {
  it('iguais: passa com zero', () => {
    expect(comparar(imagem(), imagem())).toMatchObject({ ok: true, total: 0, fora: 0 })
  })
  it('um pixel fora das regiões, por uma unidade de cor, reprova', () => {
    const r = comparar(imagem({ '50,60': 201 }), imagem(), [])
    expect(r).toMatchObject({ ok: false, fora: 1 })
    expect(caixaDoQueFalta(r, L)).toEqual([50, 60, 51, 61])
  })
  it('a diferença dentro da região explicada passa; a vizinha não', () => {
    expect(comparar(imagem(), imagem({ '11,11': 0 }), [livre(10, 10)])).toMatchObject({ ok: true, total: 1, fora: 0 })
    expect(comparar(imagem(), imagem({ '11,11': 0, '15,11': 0 }), [livre(10, 10)])).toMatchObject({ ok: false, fora: 1 })
  })
  it('região que cobriria um painel, ou que não explica nada, reprova', () => {
    expect(comparar(imagem(), imagem({ '11,11': 0 }), [livre(0, 0, 40, 40)]).erros.join()).toContain('grande demais')
    expect(comparar(imagem(), imagem(), [livre(10, 10)]).erros.join()).toContain('sem diferença nenhuma')
  })
  it('região deslocada: tem de ser o mesmo desenho do kit em outro lugar', () => {
    const movida = { id: 'botao', motivo: 'desceu', x: 10, y: 20, w: 50, h: 5, do_kit: [10, 30] }
    // No lugar de onde saiu ficou o fundo: essa parte também precisa de explicação.
    const origem = { id: 'origem', motivo: 'saiu daqui', x: 10, y: 30, w: 5, h: 5, vazio: true }
    expect(comparar(imagem({ '12,22': 0 }), imagem({ '12,32': 0 }), [movida, origem]).ok).toBe(true)
    const r = comparar(imagem({ '12,22': 0, '40,22': 0 }), imagem({ '12,32': 0 }), [movida, origem])
    expect(r).toMatchObject({ ok: false, fora: 1 })
  })
  it('curva: só na região marcada, 1/255 por canal e até 12 pixels', () => {
    const movida = { id: 'cartao', motivo: 'desceu', x: 10, y: 20, w: 50, h: 5, do_kit: [10, 30], curva: true }
    const origem = { id: 'origem', motivo: 'saiu daqui', x: 10, y: 30, w: 5, h: 5, vazio: true }
    const kit = imagem({ '12,32': 0 })
    const com = (n, v) => imagem({ '12,22': 0, ...Object.fromEntries(Array.from({ length: n }, (_, i) => [`${20 + i},22`, v])) })
    expect(comparar(com(12, 201), kit, [movida, origem])).toMatchObject({ ok: true, fora: 0, curva: 12 })
    expect(comparar(com(13, 201), kit, [movida, origem])).toMatchObject({ ok: false, fora: 1 })
    expect(comparar(com(1, 202), kit, [movida, origem])).toMatchObject({ ok: false, fora: 1 })
    expect(comparar(com(1, 201), kit, [{ ...movida, curva: undefined }, origem])).toMatchObject({ ok: false, fora: 1 })
  })
  it('oscilação do navegador: só vale a cor exata vista nos dois lados', () => {
    const p = imagem({ '50,60': 201 })
    expect(comparar([p, imagem()], [imagem()])).toMatchObject({ ok: true, total: 1, fora: 0, oscilam: 1 })
    expect(comparar([p, imagem({ '50,60': 202 })], [imagem(), imagem({ '50,60': 199 })])).toMatchObject({ ok: false, fora: 1, oscilam: 0 })
  })
  it('oscilação tem teto: um bloco que só bate numa repetição reprova', () => {
    const bloco = Object.fromEntries(Array.from({ length: 900 }, (_, i) => [`${20 + (i % 30)},${20 + Math.floor(i / 30)}`, 0]))
    const r = comparar([imagem(bloco), imagem(bloco), imagem()], [imagem()])
    expect(r).toMatchObject({ ok: false, fora: 0, oscilam: 900 })
    expect(r.erros.join()).toContain('só batem numa repetição')
    const pontos = (n) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`${20 + i},20`, 203]))
    expect(comparar([imagem(pontos(TETO_OSCILA)), imagem()], [imagem()]).ok).toBe(true)
    expect(comparar([imagem(pontos(TETO_OSCILA + 1)), imagem()], [imagem()]).ok).toBe(false)
  })
  it('defeito que só aparece numa repetição reprova', () => {
    expect(comparar([imagem(), imagem(), imagem({ '50,50': 100 })], [imagem()]).erros.join()).toContain('a repetição 2 do produto mostra outra coisa')
    expect(comparar([imagem(), imagem({ '50,50': 203 })], [imagem()]).ok).toBe(true)
  })
  it('conta os pixels que cada repetição tem diferentes da principal, também abaixo da folga', () => {
    const r = comparar([imagem(), imagem(), imagem({ '1,1': 201, '2,2': 203 }), imagem({ '3,3': 90 })], [imagem(), imagem({ '4,4': 201 })])
    expect(r.repeticoes).toEqual([0, 2, 1])
    expect(r.repeticoes_kit).toEqual([1])
    expect(comparar(imagem(), imagem()).repeticoes).toEqual([])
  })
  it('a captura principal é a mais típica', () => {
    expect(maisTipica([imagem({ '1,1': 9, '2,2': 9 }), imagem(), imagem({ '1,1': 9 }), imagem()])).toBe(1)
    expect(maisTipica([imagem()])).toBe(0)
  })
  it('região sem conferência, ou com duas, reprova', () => {
    const kit = imagem({ '11,11': 0 })
    expect(comparar(imagem(), kit, [{ ...livre(10, 10), vazio: undefined }]).erros.join()).toContain('sem conferência')
    expect(comparar(imagem(), kit, [{ ...livre(10, 10), texto: 'a' }]).erros.join()).toContain('mais de uma')
  })
  it('vazio: resto do rótulo, ou bloco de outra cor, reprova', () => {
    const kit = imagem({ '11,11': 0 })
    expect(comparar(imagem({ '13,13': 90 }), kit, [livre(10, 10)]).ok).toBe(false)
    const bloco = Object.fromEntries(Array.from({ length: 25 }, (_, i) => [`${10 + (i % 5)},${10 + Math.floor(i / 5)}`, 0]))
    expect(comparar(imagem(bloco), kit, [livre(10, 10)]).erros.join()).toContain('devia estar vazia')
  })
  it('texto sem par no kit: a cor declarada vale só onde o kit está vazio', () => {
    const r = { id: 'novo', motivo: 'botão só do produto', x: 10, y: 10, w: 10, h: 5, texto: 'Ver', tinta: [9, 9, 9] }
    const escrito = (v) => imagem({ '12,12': v, '13,12': v, '14,12': v })
    expect(comparar(escrito(9), imagem(), [r], { novo: 'Ver' })).toMatchObject({ ok: true })
    expect(comparar(escrito(30), imagem(), [r], { novo: 'Ver' }).erros.join()).toContain('cores do texto')
    expect(comparar(escrito(9), escrito(5), [r], { novo: 'Ver' }).erros.join()).toContain('a cor é a do kit')
  })
  it('texto num cartão que o kit não tem: o fundo declarado vale só onde o kit é liso', () => {
    const r = { id: 'novo', motivo: 'cartão só do produto', x: 10, y: 10, w: 10, h: 5, texto: 'Ver', tinta: [9, 9, 9], fundo: [255, 255, 255] }
    const cartao = (fundo, mais = {}) => imagem({ ...Object.fromEntries(Array.from({ length: 50 }, (_, i) => [`${10 + (i % 10)},${10 + Math.floor(i / 10)}`, fundo])), '12,12': 9, '13,12': 9, ...mais })
    const erros = (p, kit = imagem(), q = r) => comparar(p, kit, [q], { novo: 'Ver' }).erros.join()
    expect(erros(cartao(255))).toBe('')
    expect(erros(cartao(250))).toContain('cores do texto')
    expect(erros(cartao(255), imagem({ '11,11': 0 }))).toContain('o fundo é o do kit')
    expect(erros(cartao(255), imagem(), { ...r, tinta: undefined })).toContain('fundo declarado sem tinta')
  })
  it('cores: o canto de um cartão que o kit não tem só mistura as cores declaradas, todas presentes, onde o kit é liso', () => {
    const r = { id: 'canto', motivo: 'canto arredondado', x: 10, y: 10, w: 5, h: 5, cores: [[200, 200, 200], [180, 180, 180], [255, 255, 255]] }
    const erros = (pontos, kit = imagem(), q = r) => comparar(imagem(pontos), kit, [q]).erros.join()
    const canto = { '12,12': 180, '13,12': 190, '13,13': 255 }
    expect(erros(canto)).toBe('')
    expect(erros({ ...canto, '14,14': 170 })).toContain('cor que não é das declaradas em 14,14')
    expect(erros({ ...canto, '13,13': 254 })).toContain('falta a cor 255,255,255')
    expect(erros(canto, imagem({ '11,11': 0 }))).toContain('o kit tem desenho ali')
    expect(erros(canto, imagem(), { ...r, w: 41, h: 41, cores: r.cores })).toContain('região grande demais')
    expect(erros(canto, imagem(), { ...r, texto: 'x' })).toContain('com mais de uma')
  })
  it('texto: confere o texto da página e as cores e a quantidade de tinta', () => {
    const r = { id: 'nome', motivo: 'nome real', x: 10, y: 10, w: 10, h: 5, texto: 'Ana' }
    const kit = imagem({ '11,11': 0, '12,11': 100 })
    const bom = imagem({ '14,12': 0, '15,12': 60, '16,12': 0 })
    expect(comparar(bom, kit, [r], { nome: 'Ana' }).ok).toBe(true)
    expect(comparar(bom, kit, [r], { nome: 'undefined' }).erros.join()).toContain('esperado "Ana"')
    expect(comparar(bom, kit, [r]).ok).toBe(false)
    expect(comparar(imagem(), kit, [r], { nome: 'Ana' }).ok).toBe(false) // está no DOM, mas não foi pintado
    expect(comparar(imagem({ '14,12': 0, '15,12': 230 }), kit, [r], { nome: 'Ana' }).ok).toBe(false)
    const bloco = Object.fromEntries(Array.from({ length: 24 }, (_, i) => [`${10 + (i % 10)},${10 + Math.floor(i / 10)}`, 0]))
    expect(comparar(imagem(bloco), kit, [r], { nome: 'Ana' }).erros.join()).toContain('não parece texto')
  })
  it('texto com opacidade: a tinta é a do kit esmaecida; botão que ficou ativo reprova', () => {
    const r = { id: 'botao', motivo: 'desabilitado', x: 10, y: 10, w: 10, h: 5, texto: 'Ver como', opacidade: 0.5 }
    const kit = imagem({ '11,11': 0, '12,11': 100 })
    expect(comparar(imagem({ '11,11': 100, '13,11': 150 }), kit, [r], { botao: 'Ver como' }).ok).toBe(true)
    expect(comparar(imagem({ '11,11': 0, '13,11': 150 }), kit, [r], { botao: 'Ver como' }).erros.join()).toContain('cores do texto')
  })
  it('cor com a tinta do kit declarada: tem de ser a que está na imagem', () => {
    const kit = imagem({ '11,11': 3, '12,11': 100 })
    const r = { id: 'seta', motivo: 'traço fino', x: 10, y: 10, w: 5, h: 5, cor: [40, 40, 40], tinta_do_kit: [0, 0, 0] }
    const f = imagem()
    const fundo = f.px[0]
    const com = (v) => Math.round(fundo + (40 - fundo) * ((v - fundo) / (0 - fundo)))
    const produto = imagem({ '11,11': com(3), '12,11': com(100) })
    expect(comparar(produto, kit, [r]).ok).toBe(true)
    expect(comparar(produto, kit, [{ ...r, tinta_do_kit: [20, 20, 20] }]).erros.join()).toContain('a tinta do kit ali é')
  })
  it('o mesmo texto em outra cor: confere a cor do kit que sai e a que entra', () => {
    const letras = (cor) => imagem(Object.fromEntries([11, 12, 13, 14].map((x) => [`${x},12`, cor])))
    const r = { id: 'botao', motivo: 'ilegível no kit', x: 10, y: 10, w: 10, h: 5, texto: 'Confirmar', tinta: [255, 255, 255], tinta_do_kit: [190, 190, 190] }
    const de = (produto, kit, mais = {}, texto = 'Confirmar') => comparar(letras(produto), letras(kit), [{ ...r, ...mais }], { botao: texto }).erros.join()
    expect(de(255, 190)).toBe('')
    expect(de(240, 190)).toContain('cores do texto')
    expect(de(255, 150)).toContain('a tinta do kit ali é')
    expect(de(255, 190, {}, 'Outro')).toContain('texto "Outro"')
    expect(de(255, 190, { tinta_do_kit: undefined })).toContain('mas o kit tem desenho ali')
  })
  it('cor: o mesmo desenho do kit com outra tinta', () => {
    const kit = imagem({ '11,11': 0, '12,11': 100 })
    const base = { id: 'seta', motivo: 'outra tinta', x: 10, y: 10, w: 5, h: 5 }
    expect(comparar(imagem({ '11,11': 40, '12,11': 120 }), kit, [{ ...base, cor: [40, 40, 40] }]).ok).toBe(true)
    expect(comparar(imagem({ '11,11': 40 }), kit, [{ ...base, cor: [40, 40, 40] }]).ok).toBe(false)
  })
  it('cor: um canal quase sem contraste no kit não atrapalha, e outra cor no desenho do kit reprova', () => {
    // A bolinha da aba no kit (230,120,71 sobre branco) e no painel (83,111,103): a borda real das duas capturas.
    const cores = (pontos) => { const f = imagem(); f.px.fill(255); for (const [[x, y], c] of pontos) c.forEach((v, k) => { f.px[(y * f.largura + x) * 3 + k] = v }); return f }
    const r = { id: 'bolinha', motivo: 'outra cor', x: 10, y: 10, w: 5, h: 5, cor: [83, 111, 103] }
    const kit = cores([[[11, 11], [248, 215, 200]], [[12, 11], [230, 120, 71]]])
    expect(comparar(cores([[[11, 11], [203, 212, 209]], [[12, 11], [83, 111, 103]]]), kit, [r]).ok).toBe(true)
    expect(comparar(cores([[[11, 11], [150, 180, 175]], [[12, 11], [83, 111, 103]]]), kit, [r]).ok).toBe(false)
    const doisDesenhos = cores([[[11, 11], [255, 255, 71]], [[12, 11], [230, 120, 71]]])
    expect(comparar(cores([[[11, 11], [83, 111, 103]], [[12, 11], [83, 111, 103]]]), doisDesenhos, [r]).ok).toBe(false)
  })
  it('gravar com ids troca só esses no resumo', () => {
    expect(mesclar([{ id: '29', v: 1 }, { id: '32', v: 1 }], [{ id: '32', v: 2 }, { id: '30', v: 2 }], 'id')).toEqual([{ id: '29', v: 1 }, { id: '30', v: 2 }, { id: '32', v: 2 }])
  })
  it('comparação completa troca o resumo inteiro; a parcial, só os seus', () => {
    const gravado = [{ id: '29', v: 1 }, { id: '99', v: 1 }]
    const novo = [{ id: '29', v: 2 }]
    expect(resumoAGravar(gravado, novo, 'id', { completa: true })).toEqual(novo)
    expect(resumoAGravar(gravado, novo, 'id', { completa: false })).toEqual([{ id: '29', v: 2 }, { id: '99', v: 1 }])
  })
  it('captura com erro reprova a comparação, mesmo com os pixels iguais e sem gravar', () => {
    expect(motivosDeFalha({ resumo: [{ ok: true }], errosDeCaptura: [] })).toEqual([])
    expect(motivosDeFalha({ resumo: [{ ok: true }], errosDeCaptura: [['29-equipe', 'CSP']] }).join()).toContain('A captura teve 1 erro(s)')
    expect(motivosDeFalha({ resumo: [{ ok: false }], errosDeCaptura: [] }).join()).toContain('diferença sem explicação')
  })
  it('sem decisão do proprietário: conta à parte, nunca aprova, e não esconde o que está fora', () => {
    const p = [{ id: 'contador', motivo: 'm', x: 10, y: 10, w: 5, h: 5 }]
    const de = (pontos, pend = p, ajustes) => { const r = comparar(imagem(pontos), imagem()); return [r.ok, esperaDoDono(r, pend, imagem(pontos), ajustes)] }
    expect(de({ '11,11': 0 })).toEqual([false, { pixels: 1, resto: 0, outros: 0, so: true, erros: [], itens: [{ id: 'contador', pixels: 1 }] }])
    expect(de({ '11,11': 0, '50,50': 201 })).toMatchObject([false, { pixels: 1, resto: 1, so: false }])
    expect(de({ '50,50': 0 })).toMatchObject([false, { so: false, erros: ['pendência sem diferença: contador (10,10)'] }])
    expect(de({ '11,11': 0 }, [])).toEqual([false, null])
    // Vários retângulos: cada um tem de ter diferença.
    const dois = [{ id: 'rotulo', motivo: 'm', caixas: [[10, 10, 5, 5], [30, 10, 5, 5]] }]
    expect(de({ '11,11': 0, '31,11': 0 }, dois)).toMatchObject([false, { so: true, itens: [{ id: 'rotulo', pixels: 2 }] }])
    expect(de({ '11,11': 0 }, dois)[1]).toMatchObject({ so: false, erros: ['pendência sem diferença: rotulo (30,10)'] })
    // Fora da imagem: não há pixel a contar, mas o ajuste que a compensa tem de estar na tela.
    const fora = [{ id: 'caixa', motivo: 'm', fora_da_imagem: true, ajuste: 'espaco' }]
    expect(de({}, fora, [{ id: 'espaco' }])).toEqual([true, { pixels: 0, resto: 0, outros: 0, so: true, erros: [], itens: [{ id: 'caixa', pixels: 0 }] }])
    expect(de({}, fora, [])[1]).toMatchObject({ so: false, erros: ['pendência caixa: fora da imagem, e sem o ajuste espaco'] })
    // Escrita no kit ajustado: o resto da imagem continua a 0 px, e uma diferença nova não se esconde.
    const noKit = [{ id: 'rodape', motivo: 'm', no_kit_ajustado: true, ajuste: 'rodape' }]
    expect(de({}, noKit, [{ id: 'rodape' }])[1]).toMatchObject({ so: true, erros: [] })
    expect(de({ '11,11': 0 }, noKit, [{ id: 'rodape' }])[1]).toMatchObject({ so: false, resto: 1 })
    expect(de({}, noKit, [])[1]).toMatchObject({ so: false, erros: ['pendência rodape: sem o ajuste rodape'] })
    expect(motivosDeFalha({ resumo: [{ id: '09', ok: false, espera: { so: true, resto: 0 } }], errosDeCaptura: [] })).toEqual(['Sem aprovação do proprietário: 09.'])
    expect(motivosDeFalha({ resumo: [{ id: '09', ok: false, espera: { so: false, resto: 2, erros: ['pendência sem diferença: x (1,1)'] } }], errosDeCaptura: [] })).toEqual(['Há diferença sem explicação.', '09: pendência sem diferença: x (1,1).', 'Sem aprovação do proprietário: 09.'])
  })
  it('pendência aberta com imagens iguais: reprova, com o nome, e não se grava', () => {
    const r = comPendentes(comparar(imagem(), imagem()), [{ id: 'contador', motivo: 'm', x: 10, y: 10, w: 5, h: 5 }], imagem())
    expect([r.fora, r.ok]).toEqual([0, false])
    expect(motivosDeFalha({ resumo: [{ id: '13', ...r }], errosDeCaptura: [] })).toEqual(['13: pendência sem diferença: contador (10,10).', 'Sem aprovação do proprietário: 13.'])
    const fora = comPendentes(comparar(imagem(), imagem()), [{ id: 'caixa', motivo: 'm', fora_da_imagem: true, ajuste: 'espaco' }], imagem(), [{ id: 'espaco' }])
    expect([fora.ok, motivosDeFalha({ resumo: [{ id: '13', ...fora }], errosDeCaptura: [] })]).toEqual([false, ['Sem aprovação do proprietário: 13.']])
    expect(comPendentes(comparar(imagem(), imagem()), [], imagem())).toMatchObject({ ok: true, espera: null })
  })
  it('elemento que o painel não tem: o que foi para o lugar dele é o do kit sem ele, pixel a pixel', () => {
    const p = [{ id: 'botao', motivo: 'm', x: 10, y: 10, w: 20, h: 5, sem: '#botao' }]
    const de = (produto, sem) => { const i = imagem(produto); return esperaDoDono(comparar(i, imagem({ '12,12': 0, '25,12': 0 })), p, i, [], { botao: sem }) }
    expect(de({ '22,12': 0 }, imagem({ '22,12': 0 }))).toMatchObject({ pixels: 3, resto: 0, so: true })
    expect(de({ '22,12': 1 }, imagem({ '22,12': 0 }))).toMatchObject({ so: false, erros: ['pendência botao: 1 pixels não são os do kit sem #botao'] })
    expect(de({ '22,12': 0 }, null)).toMatchObject({ so: false, erros: ['pendência botao: falta a captura do kit sem #botao'] })
  })
  it('pendência com texto: a frase, o fundo e a tinta também são conferidos, e uma diferença nova ali dentro não se esconde', () => {
    const p = [{ id: 'nota', motivo: 'm', x: 10, y: 10, w: 10, h: 5, texto: 'nova' }]
    const kit = imagem({ '12,12': 0, '13,12': 0 })
    const de = (pontos, texto = 'nova', q = p) => { const i = imagem(pontos); return esperaDoDono(comparar(i, kit), q, i, [], {}, kit, { nota: texto }) }
    expect(de({ '15,12': 0, '16,12': 0 })).toMatchObject({ pixels: 4, so: true, erros: [] })
    expect(de({ '15,12': 0, '16,12': 0 }, 'outra')).toMatchObject({ so: false, erros: ['pendência nota: texto "outra", esperado "nova"'] })
    expect(de({ '15,12': 90, '16,12': 90 }).erros[0]).toMatch(/^pendência nota: cores do texto/)
    // Onde o kit não tem nada, a tinta é declarada.
    const vazio = (q) => { const i = imagem({ '15,12': 0, '16,12': 0 }); return esperaDoDono(comparar(i, imagem()), q, i, [], {}, imagem(), { nota: 'nova' }).erros }
    expect(vazio([{ ...p[0], tinta: [0, 0, 0] }])).toEqual([])
    expect(vazio([{ ...p[0], tinta: [9, 9, 9] }])[0]).toMatch(/cores do texto/)
  })
  it('tela que falta só numa repetição é falha intermitente, não tela ausente', () => {
    expect(ausenciaDe('01-geral', 'área em preparação', 0)).toEqual({ ausente: { id: '01-geral', motivo: 'área em preparação' } })
    expect(ausenciaDe('01-geral', 'área em preparação', 3)).toEqual({ erro: ['01-geral', 'falha intermitente: a captura principal saiu, e a repetição 3 não (área em preparação)'] })
  })
  it('tamanhos diferentes reprovam sem recortar', () => {
    const menor = { largura: L, altura: A - 1, px: Buffer.alloc(L * (A - 1) * 3, 200) }
    expect(comparar(menor, imagem())).toMatchObject({ ok: false, fora: null })
  })
  it('lado a lado e diff saem no tamanho certo', () => {
    const p = imagem()
    const r = comparar(p, imagem({ '11,11': 0 }), [livre(10, 10)])
    expect(ladoALado(imagem(), p)).toMatchObject({ largura: 2 * L, altura: A })
    const d = desenharDiff(p, r, [livre(10, 10)])
    expect([...d.px.subarray((11 * L + 11) * 3, (11 * L + 11) * 3 + 3)]).toEqual([30, 90, 230])
  })
})
