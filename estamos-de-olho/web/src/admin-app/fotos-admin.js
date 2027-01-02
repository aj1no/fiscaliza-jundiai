// Fotos da ficha: o bucket é privado, e o navegador só as vê por endereços assinados de curta duração. Os
// endereços vivem aqui, no src das imagens abertas e no fundo das miniaturas do perfil: nunca em log, armazenamento, histórico ou barra de endereço.
// limpar() apaga os das imagens abertas ao trocar de ficha, fechar ou sair da conta. O fundo das miniaturas sai com o conteúdo do perfil.
import { urlsAssinadas } from '../fotos.js'

// O src entra e a promessa diz se a imagem abriu.
const carregar = (img, url) => new Promise((ok) => {
  img.addEventListener('load', () => ok(true), { once: true })
  img.addEventListener('error', () => ok(false), { once: true })
  img.src = url
})

// caminhos: todas as fotos da ficha, assinadas numa chamada só.
export function criarFotos(cliente, caminhos) {
  const imagens = new Set()
  let pedido = null
  const assinar = () => { pedido = urlsAssinadas(cliente, caminhos); return pedido }
  function soltar(img) {
    if (imagens.delete(img)) img.removeAttribute('src')
  }
  return {
    // true: abriu; false: indisponível; null: a imagem já foi solta. O endereço dura 10 minutos: uma falha
    // com endereço antigo pede outro, uma vez.
    async por(img, caminho) {
      imagens.add(img)
      for (let vez = 0; vez < 2; vez++) {
        const minha = pedido ?? assinar()
        const url = (await minha).get(caminho)
        if (!imagens.has(img)) return null
        if (url && await carregar(img, url)) return true
        if (!imagens.has(img)) return null
        if (pedido === minha) pedido = null
      }
      soltar(img)
      return false
    },
    soltar,
    limpar() {
      for (const img of [...imagens]) soltar(img)
      pedido = null
    },
  }
}
