// Gera os ícones do PWA (olho amarelo sobre fundo asfalto) só com módulos nativos do Node.
// Uso (a partir de web/): node scripts/gerar-icones.mjs
import { deflateSync } from 'node:zlib'
import { writeFileSync, mkdirSync } from 'node:fs'

const FUNDO = [0x14, 0x14, 0x14]
const AMARELO = [0xff, 0xcc, 0x00]

function crc32(buf) {
  let c, crc = 0xffffffff
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    crc = (crc >>> 8) ^ c
  }
  return (crc ^ 0xffffffff) >>> 0
}

function bloco(tipo, dados) {
  const t = Buffer.from(tipo, 'ascii')
  const len = Buffer.alloc(4)
  len.writeUInt32BE(dados.length)
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(Buffer.concat([t, dados])))
  return Buffer.concat([len, t, dados, crc])
}

function png(tam, pixel) {
  const raw = Buffer.alloc(tam * (tam * 3 + 1))
  for (let y = 0; y < tam; y++) {
    raw[y * (tam * 3 + 1)] = 0
    for (let x = 0; x < tam; x++) {
      const [r, g, b] = pixel(x, y)
      const o = y * (tam * 3 + 1) + 1 + x * 3
      raw[o] = r; raw[o + 1] = g; raw[o + 2] = b
    }
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(tam, 0); ihdr.writeUInt32BE(tam, 4)
  ihdr[8] = 8; ihdr[9] = 2
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    bloco('IHDR', ihdr), bloco('IDAT', deflateSync(raw, { level: 9 })), bloco('IEND', Buffer.alloc(0)),
  ])
}

// Coordenadas normalizadas em [-1, 1]; escala < 1 deixa margem (zona segura do ícone maskable).
function cor(nx, ny, escala) {
  const x = nx / escala, y = ny / escala
  const W = 0.78, H = 0.46
  const lente = Math.abs(x) <= W && Math.abs(y) <= H * (1 - (x / W) ** 2)
  if (!lente) return FUNDO
  const d = Math.hypot(x, y)
  if (d <= 0.14) return FUNDO // pupila
  if (d <= 0.3) return AMARELO // íris
  if (d <= 0.38) return FUNDO // anel escuro
  return AMARELO
}

function icone(tam, escala) {
  const S = 3
  return png(tam, (px, py) => {
    let r = 0, g = 0, b = 0
    for (let i = 0; i < S; i++) for (let j = 0; j < S; j++) {
      const nx = ((px + (i + 0.5) / S) / tam) * 2 - 1
      const ny = ((py + (j + 0.5) / S) / tam) * 2 - 1
      const c = cor(nx, ny, escala)
      r += c[0]; g += c[1]; b += c[2]
    }
    const n = S * S
    return [Math.round(r / n), Math.round(g / n), Math.round(b / n)]
  })
}

const saida = new URL('../public/icons/', import.meta.url)
mkdirSync(saida, { recursive: true })
writeFileSync(new URL('icon-192.png', saida), icone(192, 1))
writeFileSync(new URL('icon-512.png', saida), icone(512, 1))
writeFileSync(new URL('icon-maskable-512.png', saida), icone(512, 0.72))
console.log('ícones gerados em public/icons/')
