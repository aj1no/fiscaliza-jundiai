// PNG sem dependência (só zlib): lê as capturas (8 bits, RGB ou RGBA, sem entrelaçamento) e grava RGB.
// Uma imagem é { largura, altura, px } com px em RGB, 3 bytes por pixel.
import { deflateSync, inflateSync, crc32 } from 'node:zlib'
import { readFileSync, writeFileSync } from 'node:fs'

const ASSINATURA = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])

export function decodificar(buf) {
  if (!buf.subarray(0, 8).equals(ASSINATURA)) throw new Error('não é PNG')
  let largura, altura, canais
  const partes = []
  for (let p = 8; p < buf.length;) {
    const n = buf.readUInt32BE(p)
    const tipo = buf.toString('latin1', p + 4, p + 8)
    const d = buf.subarray(p + 8, p + 8 + n)
    if (tipo === 'IHDR') {
      largura = d.readUInt32BE(0); altura = d.readUInt32BE(4)
      canais = { 2: 3, 6: 4 }[d[9]]
      if (d[8] !== 8 || !canais || d[12]) throw new Error('PNG fora do formato das capturas')
    } else if (tipo === 'IDAT') partes.push(d)
    p += 12 + n
  }
  const cru = inflateSync(Buffer.concat(partes))
  const passo = largura * canais
  const linha = Buffer.alloc(passo)
  const antes = Buffer.alloc(passo)
  const px = Buffer.alloc(largura * altura * 3)
  for (let y = 0, p = 0, o = 0; y < altura; y++) {
    const filtro = cru[p++]
    for (let i = 0; i < passo; i++, p++) {
      const a = i >= canais ? linha[i - canais] : 0
      const b = antes[i]
      const c = i >= canais ? antes[i - canais] : 0
      let soma = 0
      if (filtro === 1) soma = a
      else if (filtro === 2) soma = b
      else if (filtro === 3) soma = (a + b) >> 1
      else if (filtro === 4) {
        const q = a + b - c
        const pa = Math.abs(q - a); const pb = Math.abs(q - b); const pc = Math.abs(q - c)
        soma = pa <= pb && pa <= pc ? a : pb <= pc ? b : c
      }
      linha[i] = (cru[p] + soma) & 255
    }
    for (let x = 0; x < largura; x++) for (let k = 0; k < 3; k++) px[o++] = linha[x * canais + k]
    linha.copy(antes)
  }
  return { largura, altura, px }
}

export function codificar({ largura, altura, px }) {
  const pedaco = (tipo, d) => {
    const corpo = Buffer.concat([Buffer.from(tipo, 'latin1'), d])
    const r = Buffer.alloc(corpo.length + 8)
    r.writeUInt32BE(d.length, 0)
    corpo.copy(r, 4)
    r.writeUInt32BE(crc32(corpo), corpo.length + 4)
    return r
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(largura, 0); ihdr.writeUInt32BE(altura, 4)
  ihdr[8] = 8; ihdr[9] = 2
  // Filtro "de cima" em toda linha: telas têm muita área igual na vertical.
  const passo = largura * 3
  const cru = Buffer.alloc((passo + 1) * altura)
  for (let y = 0; y < altura; y++) {
    cru[y * (passo + 1)] = 2
    for (let i = 0; i < passo; i++) cru[y * (passo + 1) + 1 + i] = (px[y * passo + i] - (y ? px[(y - 1) * passo + i] : 0)) & 255
  }
  return Buffer.concat([ASSINATURA, pedaco('IHDR', ihdr), pedaco('IDAT', deflateSync(cru, { level: 9 })), pedaco('IEND', Buffer.alloc(0))])
}

export const lerPng = (arquivo) => decodificar(readFileSync(arquivo))
export const gravarPng = (arquivo, imagem) => writeFileSync(arquivo, codificar(imagem))
