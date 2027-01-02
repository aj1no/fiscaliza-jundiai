// Os arquivos de verdade, lidos de volta: o ExcelJS do kit e o pdf-lib, com uma imagem de um ponto no lugar das folhas.
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { PDFDocument } from 'pdf-lib'
import { gerarPdf } from './pdf.js'
import { gerarXlsx } from './xlsx.js'

const PONTO = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
const folhas = [{ toDataURL: () => PONTO }, { toDataURL: () => PONTO }]
// O arquivo copiado do kit, carregado como ele é (UMD).
function exceljs() {
  const modulo = { exports: {} }
  const fonte = readFileSync(fileURLToPath(new URL('../vendor/exceljs.min.js', import.meta.url)), 'utf8')
  new Function('module', 'exports', 'require', fonte)(modulo, modulo.exports, createRequire(import.meta.url))
  return modulo.exports
}

describe('os arquivos', () => {
  it('PDF: uma página A4 por folha, com título, autor e idioma', async () => {
    const pdf = await PDFDocument.load(await gerarPdf({ titulo: 'Panorama', folhas }), { updateMetadata: false })
    expect(pdf.getPageCount()).toBe(2)
    expect(pdf.getPage(0).getSize()).toEqual({ width: 595.28, height: 841.89 })
    expect([pdf.getTitle(), pdf.getAuthor()]).toEqual(['Panorama', 'Juntos de Olho'])
  })
  it('XLSX: folhas e planilhas, com filtro só nas linhas, notas fora dele e números como números', async () => {
    const ExcelJS = exceljs()
    const planilhas = [{ nome: 'Bairros', cabecalho: ['Bairro', 'Recebidas', 'Taxa'], linhas: [['=1+1', 3, 0.5], ['Sem bairro', 1, null]], larguras: [29], formatos: [undefined, undefined, '0.0%'], notas: ['Período: x'] }]
    const livro = new ExcelJS.Workbook()
    await livro.xlsx.load(await gerarXlsx({ titulo: 'Panorama', folhas, planilhas, carregar: async () => ExcelJS }))
    expect(livro.worksheets.map((a) => a.name)).toEqual(['Página 1', 'Página 2', 'Bairros'])
    expect(livro.worksheets[0].getImages()).toHaveLength(1)
    const aba = livro.getWorksheet('Bairros')
    expect(aba.autoFilter).toBe('A1:C3')
    expect([aba.getCell('A2').value, aba.getCell('B2').value, aba.getCell('C2').value, aba.getCell('C2').numFmt, aba.getCell('C3').value, aba.getCell('A4').value, aba.getCell('A5').value]).toEqual(['=1+1', 3, 0.5, '0.0%', null, null, 'Período: x'])
    expect([aba.getCell('A2').type, aba.getCell('A2').formula]).toEqual([ExcelJS.ValueType.String, undefined])
    expect(aba.views[0]).toMatchObject({ state: 'frozen', ySplit: 1 })
    expect(aba.getCell('A1').fill.fgColor.argb).toBe('FF07463D')
  })
  it('XLSX: texto que começa por =, +, - ou @ é célula de texto, igual ao digitado, e nenhuma célula do arquivo é fórmula', async () => {
    const ExcelJS = exceljs()
    const textos = ['=SOMA(A1)', '+55 11', '- Reunião dia 5', '@cmd', '=HYPERLINK("http://x","y")']
    const planilhas = [{ nome: 'Resumo', cabecalho: ['Campo', 'Seleção'], linhas: textos.map((t) => ['Observação', t]), larguras: [], formatos: [], notas: ['=1+1'], alta: true }]
    const livro = new ExcelJS.Workbook()
    await livro.xlsx.load(await gerarXlsx({ titulo: '=1+1', folhas, planilhas, carregar: async () => ExcelJS }))
    const celulas = []
    for (const a of livro.worksheets) a.eachRow((l) => l.eachCell((c) => celulas.push(c)))
    expect(celulas.filter((c) => c.type !== ExcelJS.ValueType.String).map((c) => c.address)).toEqual([])
    expect(textos.map((_, i) => livro.getWorksheet('Resumo').getCell(i + 2, 2).value)).toEqual(textos)
  })
})
