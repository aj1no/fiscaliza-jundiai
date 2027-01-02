// As fotos das provas: desenhos feitos aqui, um por categoria, só na pilha descartável. Nenhuma é foto de verdade,
// nem a folha ilustrativa do kit (exemplos.png), que não entra no projeto.
// - enviarFotos(): a semente diz que registros têm foto (como no kit, ~75%) e aponta para FOTO_DA_CATEGORIA; aqui os
//   arquivos vão para o bucket privado;
// - folhaDoKit(): as mesmas fotos na folha de 3 × 3 que o CSS do kit recorta. Na captura da ficha, o kit mostra a
//   foto que está no banco, e o quadro dela é comparado pixel a pixel.
import { cliente, ErroCurto, statusDescartavel } from './comum.mjs'
import { abrirNavegador } from './previa.mjs'

export const FOTO_DA_CATEGORIA = (categoria) => `semente-${categoria}.jpg`
// A largura do quadro da ficha: mostrada sem mudar de escala, a foto sai igual pelo <img> do painel e pelo fundo do kit.
const LADO = 445

// Roda na página: barras cinzentas de cima a baixo, noutra ordem e com outras larguras em cada categoria. É tão simples
// de propósito, para a foto sair igual, pixel a pixel, pelos dois caminhos (<img> no painel, fundo no kit):
// - nada muda na vertical: a foto quadrada é cortada numa posição quebrada (120,4 px), que o navegador arredonda de um
//   jeito em cada um. O corte vertical é conferido à parte (e2e/e4-fichas.mjs);
// - só cinzas, em blocos inteiros do JPEG: com cor, os dois caminhos decodificam com 1/255 de diferença.
function desenho([i, lado]) {
  const c = Object.assign(document.createElement('canvas'), { width: lado, height: lado })
  const x = c.getContext('2d')
  const cinzas = [150, 230, 60, 190, 100, 210, 35]
  for (let k = 0, de = 0; de < lado; k++) {
    const v = cinzas[(k * (1 + (i % 3)) + i) % cinzas.length]
    x.fillStyle = `rgb(${v},${v},${v})`
    x.fillRect(de, 0, lado, lado)
    de += 16 * (1 + ((k * 5 + i) % 4))
  }
  return c.toDataURL('image/jpeg', 0.85)
}

// Os JPEGs das 9 categorias, na ordem do catálogo.
export async function desenharFotos(quantas = 9) {
  const nav = await abrirNavegador('chrome')
  try {
    const page = await nav.newPage()
    const urls = []
    for (let i = 0; i < quantas; i++) urls.push(await page.evaluate(desenho, [i, LADO]))
    return urls.map((u) => Buffer.from(u.split(',')[1], 'base64'))
  } finally { await nav.close() }
}

export async function enviarFotos(categorias) {
  const s = statusDescartavel()
  const bucket = cliente(s.url, s.service).storage.from('fotos')
  const fotos = await desenharFotos(categorias.length)
  for (const [i, c] of categorias.entries()) {
    const { error } = await bucket.upload(FOTO_DA_CATEGORIA(c), fotos[i], { contentType: 'image/jpeg', upsert: true })
    if (error) throw new ErroCurto(`foto ${c}: ${error.message}`)
  }
}

// A folha do kit com as fotos que estão no bucket: a da categoria i na coluna i % 3 e na linha i / 3 (dash.js, snippet).
export async function folhaDoKit(categorias) {
  const s = statusDescartavel()
  const bucket = cliente(s.url, s.service).storage.from('fotos')
  const fotos = []
  for (const c of categorias) {
    const { data, error } = await bucket.download(FOTO_DA_CATEGORIA(c))
    if (error) throw new ErroCurto('Faltam as fotos da semente no bucket: aplique a semente (admin-v1:semear -- --aplicar).')
    fotos.push(Buffer.from(await data.arrayBuffer()).toString('base64'))
  }
  const nav = await abrirNavegador('msedge')
  try {
    const page = await nav.newPage()
    const url = await page.evaluate(async ([fs, lado]) => {
      const c = Object.assign(document.createElement('canvas'), { width: 3 * lado, height: 3 * lado })
      for (const [i, f] of fs.entries()) {
        const img = Object.assign(new Image(), { src: 'data:image/jpeg;base64,' + f })
        await img.decode()
        c.getContext('2d').drawImage(img, (i % 3) * lado, Math.floor(i / 3) * lado)
      }
      return c.toDataURL('image/png')
    }, [fotos, LADO])
    return Buffer.from(url.split(',')[1], 'base64')
  } finally { await nav.close() }
}
