// Página "Sobre o projeto" da v5 (main#pagina-projeto de juntos-verde/index.html), rota `sobre`.
// O parágrafo da prévia (dados só no navegador) foi trocado, no index.html, pelo do serviço conectado
// (TEXTO_SERVICO, em v5/textos-servico.js). Aqui só se liga a lista de licenças do "Licenças e créditos".
import { abrirV5 } from '../v5/casca.js'
import { ligarLicencas } from '../licencas.js'

export const TITULO = 'Sobre o projeto · Juntos de Olho'

export function montar(el) {
  const { conteudo: pagina, fechar } = abrirV5(el, 'v5-projeto', TITULO)
  try {
    const licencas = pagina.querySelector('#licencas-app')
    ligarLicencas(licencas, licencas.querySelector('#lista-creditos'))

    window.scrollTo(0, 0)
    pagina.querySelector('#titulo-projeto').focus({ preventScroll: true })

    return fechar
  } catch (e) {
    fechar()
    throw e
  }
}
