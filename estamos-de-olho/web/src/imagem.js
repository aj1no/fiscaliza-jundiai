export const LADO_MAX = 1280
export const LADO_REDUZIDO = 960
export const TAMANHO_MAX_BYTES = 2 * 1024 * 1024

const TENTATIVAS = [
  { lado: LADO_MAX, qualidade: 0.75 },
  { lado: LADO_MAX, qualidade: 0.6 },
  { lado: LADO_REDUZIDO, qualidade: 0.6 },
]

// etapa = quantas tentativas já foram feitas; tamanho = bytes da última. null = parar.
export function proximaTentativa(tamanho, etapa) {
  if (etapa > 0 && tamanho <= TAMANHO_MAX_BYTES) return null
  return TENTATIVAS[etapa] ?? null
}

// Nunca aumenta a imagem; mantém a proporção, com o lado maior em ladoMax.
export function dimensoesAlvo(largura, altura, ladoMax = LADO_MAX) {
  const maior = Math.max(largura, altura)
  if (maior <= ladoMax) return { largura, altura }
  const f = ladoMax / maior
  return { largura: Math.max(1, Math.round(largura * f)), altura: Math.max(1, Math.round(altura * f)) }
}

const paraBlob = (canvas, qualidade) =>
  new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('falha_ao_codificar'))), 'image/jpeg', qualidade))

// Recodificar no canvas descarta todo o EXIF (inclusive GPS); a orientação é aplicada antes.
export async function comprimirImagem(file) {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  try {
    let blob = null
    let etapa = 0
    for (let t = proximaTentativa(0, 0); t; t = proximaTentativa(blob.size, etapa)) {
      const { largura, altura } = dimensoesAlvo(bitmap.width, bitmap.height, t.lado)
      const canvas = document.createElement('canvas')
      canvas.width = largura
      canvas.height = altura
      canvas.getContext('2d').drawImage(bitmap, 0, 0, largura, altura)
      blob = await paraBlob(canvas, t.qualidade)
      etapa += 1
    }
    if (blob.size > TAMANHO_MAX_BYTES) throw new Error('foto_grande')
    return blob
  } finally {
    bitmap.close?.()
  }
}
