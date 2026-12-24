import { describe, expect, it } from 'vitest'
import { lerExplicacoes } from './capturar.mjs'
import { ajustarArquivo, errosDosAjustes, mudancaDe, quantoDifere, referenciaPara, semTransicaoNosNomes } from './referencia.mjs'

const a = (de, para, extra = {}) => ({ id: 'x', motivo: 'm', tipo: 'texto', arquivo: 'dash.js', de, para, ...extra })
const tipo = (t, de, para, extra) => errosDosAjustes([a(de, para, { tipo: t, ...extra })])

describe('ajustes do kit: o tipo declarado, no lugar exato', () => {
  it('troca o texto e aceita só o número de vezes declarado', () => {
    expect(ajustarArquivo("t='Buraco'", [a('Buraco', 'Buraco na via')])).toBe("t='Buraco na via'")
    expect(ajustarArquivo('a a', [a('a', 'b', { vezes: 2 })])).toBe('b b')
    expect(() => ajustarArquivo('a a', [a('a', 'b')])).toThrow(/x: "a" aparece 2 vezes, esperado 1/)
    expect(() => ajustarArquivo('nada', [a('a b', 'c')])).toThrow(/aparece 0 vezes/)
  })
  it('$ no texto novo é texto', () => {
    expect(ajustarArquivo('R', [a('R', "$& $1 '$'")])).toBe("$& $1 '$'")
  })
  it('recusa classe, estilo e CSS em qualquer tipo, sem motivo, ou que não muda nada', () => {
    for (const t of ['texto', 'layout', 'estado']) {
      expect(tipo(t, "'<b>Um</b>'", "'<b style=\"color:red\">Um</b>'").join()).toMatch(/classe, estilo/)
      expect(tipo(t, "'<b class=\"x\">Um</b>'", "'<b class=\"y\">Um</b>'").join()).toMatch(/classe, estilo/)
    }
    expect(tipo('estado', 'x()', "e.style.top='0'").join()).toMatch(/classe, estilo/)
    expect(tipo('texto', "'<b class=\"x\">Um</b>'", "'<b class=\"x\">Dois</b>'")).toEqual([])
    expect(tipo('texto', "'Um'", "'Dois'", { arquivo: 'dash.css' })[0]).toMatch(/arquivo/)
    expect(tipo('texto', "'Um'", "'Dois'", { motivo: '' })[0]).toMatch(/motivo/)
    expect(tipo('texto', "'Um'", "'Um'")[0]).toMatch(/não muda/)
  })
  it('um elemento pode sair inteiro, com a classe dele, só como layout; trocar a classe de um que fica, não', () => {
    const rua = "'<b>'+b+'</b><small class=\"street\">Rua X</small>'"
    expect(tipo('layout', rua, "'<b>'+b+'</b>'")).toEqual([])
    expect(tipo('dado', rua, "'<b>'+b+'</b>'").join()).toMatch(/classe, estilo/)
    expect(tipo('layout', rua, "'<b class=\"street\">'+b+'</b>'").join()).toMatch(/classe, estilo/)
    expect(tipo('layout', "'<b>'+b+'</b>'", rua).join()).toMatch(/classe, estilo/) // entrar com classe, também não
  })
  it('a folha de fotos só se troca inteira, como dado', () => {
    const folha = { id: 'x', motivo: 'm', tipo: 'dado', arquivo: 'exemplos.png' }
    expect(errosDosAjustes([folha])).toEqual([])
    expect(errosDosAjustes([{ ...folha, tipo: 'texto' }]).join()).toMatch(/é dado/)
    expect(errosDosAjustes([{ ...folha, motivo: '' }]).join()).toMatch(/motivo/)
    expect(errosDosAjustes([{ ...folha, de: 'a', para: 'b' }]).join()).toMatch(/não se edita/)
    expect(errosDosAjustes([{ ...folha, arquivo: 'outra.png' }]).length).toBeGreaterThan(0)
  })
  it('recusa ajuste sem tipo ou com tipo desconhecido', () => {
    expect(tipo(undefined, "'Um'", "'Dois'").join()).toMatch(/sem tipo/)
    expect(tipo('outro', "'Um'", "'Dois'").join()).toMatch(/sem tipo/)
    expect(tipo([], "'Um'", "'Dois'").join()).toMatch(/sem tipo/)
    expect(tipo(['texto', 'dado'], "'Um'+x", "'Dois'+y").join()).toMatch(/nada mais muda/)
  })
  it('texto: aceita o que se lê e recusa código, até o escondido numa string', () => {
    expect(tipo('texto', "box('Evolução dos relatos'", "box('Evolução das ocorrências'")).toEqual([])
    expect(tipo('texto', "'Base simulada. '+mean(rows)+'.'", "'Por data. '+mean(rows)+'. Compara com hoje.'")).toEqual([])
    expect(tipo('texto', '<b>R</b>Rodolfo', '<b>D</b>Dono Teste', { arquivo: 'index.html' })).toEqual([])
    for (const [de, para] of [
      ['paint(m);icons()', 'paint(m)'], // chamada
      ["addSource('limits',{data:city})", "addSource('limits',{data:outro})"], // dado
      ["$('#map')", "$('#outro')"], ["fetch('a.json')", "fetch('b.json')"], ["f('limits')", "f('bairros')"], // nome dentro de string
      ['`a ${x}`', '`a ${y}`'], // expressão num modelo
      ["Texto'+foo()+'fim", "Texto'+bar()+'fim"], // trecho que começa dentro de uma string
    ]) {
      expect(mudancaDe(a(de, para)).codigo, de).toBe(true)
      expect(tipo('texto', de, para).join(), de).toMatch(/dado ou estado/)
      expect(tipo('layout', de, para).join(), de).toMatch(/dado ou estado/)
      expect(tipo('dado', de, para), de).toEqual([])
      expect(tipo('estado', de, para), de).toEqual([])
    }
  })
  it('elemento novo ou de outro tamanho só como layout', () => {
    for (const [de, para, x] of [
      ['<span>Exemplo</span>', '<svg width="0" height="25"></svg>', { arquivo: 'index.html' }],
      ["'<a>Um</a>'", "'<a>Um</a><span>Dois</span>'", {}],
    ]) {
      expect(tipo('texto', de, para, x).join()).toMatch(/tem de ser layout/)
      expect(tipo('dado', de, para, x).join()).toMatch(/tem de ser layout/)
      expect(tipo('layout', de, para, x)).toEqual([])
    }
    expect(tipo(['estado', 'layout'], "(k?'<em>'+n+'</em>':'')", "''")).toEqual([])
    expect(tipo('estado', "(k?'<em>'+n+'</em>':'')", "''").join()).toMatch(/tem de ser layout/)
  })
  it('o tipo não pode dizer mais do que a troca muda', () => {
    expect(tipo('dado', "'Um'", "'Dois'").join()).toMatch(/diz mais/)
    expect(tipo('layout', "'Um'", "'Dois'").join()).toMatch(/diz mais/)
  })
  it('os ajustes de divergencias.json passam, e trocar o tipo de qualquer um reprova', () => {
    const todos = Object.values(lerExplicacoes().ajustes.grupos).flat()
    expect(errosDosAjustes(todos)).toEqual([])
    for (const x of todos) {
      expect(errosDosAjustes([{ ...x, tipo: undefined }]).length, x.id).toBeGreaterThan(0)
      expect(errosDosAjustes([{ ...x, tipo: x.tipo === 'texto' ? 'dado' : 'texto' }]).length, x.id).toBeGreaterThan(0)
    }
  })
})

describe('referência de cada tela', () => {
  const o = { ajustada: false, inverso: false, produto: '1', oficial: '1', kit: '1', kitAjustado: '1' }
  it('a imagem oficial só quando o navegador é o que a fez', () => {
    expect(referenciaPara(o)).toEqual({ alvo: 'oficial' })
    expect(referenciaPara({ ...o, produto: '2', kit: '2' })).toEqual({ alvo: 'kit' })
    expect(referenciaPara({ ...o, inverso: true })).toEqual({ alvo: 'kit' })
    expect(referenciaPara({ ...o, ajustada: true })).toEqual({ alvo: 'kit-ajustado' })
  })
  it('produto e kit de navegadores diferentes não se comparam', () => {
    expect(referenciaPara({ ...o, produto: '2' }).erro).toMatch(/navegador/)
    expect(referenciaPara({ ...o, ajustada: true, kitAjustado: null }).erro).toMatch(/kit-ajustado/)
  })
})

it('nomes do mapa sem a transição: exatamente um lugar no MapLibre', () => {
  expect(semTransicaoNosNomes('a,fadeDuration:300,b,fadeDuration:0')).toBe('a,fadeDuration:0,b,fadeDuration:0')
  expect(semTransicaoNosNomes('outro arquivo')).toBe(null)
  expect(() => semTransicaoNosNomes('fadeDuration:300 fadeDuration:300')).toThrow()
})

it('diferença entre imagens de alturas diferentes conta a sobra', () => {
  const img = (altura, v) => ({ largura: 2, altura, px: Buffer.alloc(2 * altura * 3, v) })
  expect(quantoDifere(img(2, 0), img(2, 0))).toBe(0)
  expect(quantoDifere(img(2, 0), img(3, 0))).toBe(2)
  expect(quantoDifere(img(2, 0), img(2, 1))).toBe(4)
})
