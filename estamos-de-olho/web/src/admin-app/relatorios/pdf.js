// O PDF do relatório (kit: file('pdf') em relatorios.js): cada folha é uma página A4 com o mesmo desenho da prévia. Este módulo,
// com o pdf-lib, só é baixado na hora de gerar.
import { PDFDocument } from 'pdf-lib'

const A4 = [595.28, 841.89]

// folhas: os canvas de desenho.js. → Uint8Array
export async function gerarPdf({ titulo, folhas }) {
  const pdf = await PDFDocument.create()
  pdf.setTitle(titulo)
  pdf.setAuthor('Juntos de Olho')
  pdf.setLanguage('pt-BR')
  for (const folha of folhas) {
    const pagina = pdf.addPage(A4)
    pagina.drawImage(await pdf.embedPng(folha.toDataURL()), { x: 0, y: 0, width: A4[0], height: A4[1] })
  }
  return pdf.save()
}
