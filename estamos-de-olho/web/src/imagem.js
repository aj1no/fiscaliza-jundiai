export const LADO_MAX = 1280
export const TAMANHO_MAX_BYTES = 2 * 1024 * 1024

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
    const { largura, altura } = dimensoesAlvo(bitmap.width, bitmap.height)
    const canvas = document.createElement('canvas')
    canvas.width = largura
    canvas.height = altura
    canvas.getContext('2d').drawImage(bitmap, 0, 0, largura, altura)
    let blob = await paraBlob(canvas, 0.75)
    if (blob.size > TAMANHO_MAX_BYTES) blob = await paraBlob(canvas, 0.6)
    return blob
  } finally {
    bitmap.close?.()
  }
}
