// O Excel do relatório (kit: file('xlsx') em relatorios.js): as folhas como imagem e as planilhas de planilhas.js. O ExcelJS é o
// arquivo do kit, baixado só aqui, na hora de gerar. Ele é um script comum, e não um módulo: entra por <script> da mesma origem (CSP).
import endereco from '../vendor/exceljs.min.js?url'

export const MIME_XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
let biblioteca = null
function carregarExcelJS() {
  biblioteca ??= new Promise((ok, falhar) => {
    const s = document.createElement('script')
    s.src = endereco
    s.onload = () => ok(globalThis.ExcelJS)
    s.onerror = () => { biblioteca = null; s.remove(); falhar(new Error('ExcelJS não carregou')) }
    document.head.append(s)
  })
  return biblioteca
}

const preencher = (argb) => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } })

function escrever(livro, { nome, cabecalho, linhas, larguras, formatos, notas, alta }) {
  const aba = livro.addWorksheet(nome, { views: [{ state: 'frozen', ySplit: 1 }] })
  aba.addRows([cabecalho, ...linhas])
  cabecalho.forEach((_, i) => {
    const coluna = aba.getColumn(i + 1)
    coluna.width = larguras[i] || 21
    if (formatos[i]) coluna.numFmt = formatos[i]
  })
  aba.autoFilter = { from: 'A1', to: { row: linhas.length + 1, column: cabecalho.length } }
  aba.eachRow((linha, j) => {
    if (j === 1) linha.height = 28
    else if (alta) linha.height = 55
    linha.eachCell((celula) => {
      if (j === 1 || j % 2 === 0) celula.fill = preencher(j === 1 ? 'FF07463D' : 'FFEBF6EF')
      if (j === 1) celula.font = { bold: true, color: { argb: 'FFFFFFFF' } }
      if (alta) celula.alignment = { wrapText: true, vertical: 'middle' }
    })
  })
  // Depois de uma linha em branco: fora do filtro, da ordenação e das listras.
  notas.forEach((t, i) => { const c = aba.getCell(linhas.length + 3 + i, 1); c.value = t; c.font = { italic: true, color: { argb: 'FF496E65' } } })
}

// folhas: os canvas de desenho.js. → ArrayBuffer
export async function gerarXlsx({ titulo, folhas, planilhas, carregar = carregarExcelJS }) {
  const ExcelJS = await carregar()
  const livro = new ExcelJS.Workbook()
  livro.creator = 'Juntos de Olho'
  livro.title = titulo
  folhas.forEach((folha, i) => {
    const aba = livro.addWorksheet('Página ' + (i + 1), { views: [{ showGridLines: false }], pageSetup: { paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 1, printArea: 'A1:J43' } })
    for (let n = 1; n <= 10; n++) aba.getColumn(n).width = 8.57
    for (let n = 1; n <= 43; n++) aba.getRow(n).height = 14.8
    const imagem = livro.addImage({ base64: folha.toDataURL(), extension: 'png' })
    aba.addImage(imagem, { tl: { col: 0, row: 0 }, br: { col: 10, row: 43 }, editAs: 'absolute' })
  })
  for (const p of planilhas) escrever(livro, p)
  return livro.xlsx.writeBuffer()
}
