// Página "Sobre o projeto" da v5 (main#pagina-projeto de juntos-verde/index.html), rota `sobre`.
// Única troca de texto: o parágrafo da prévia (dados só no navegador) pelo do serviço conectado.
import { abrirV5 } from '../v5/casca.js'

export const TITULO = 'Sobre o projeto · Juntos de Olho'

export const TEXTO_SERVICO = 'O Juntos de Olho é uma iniciativa independente do Fiscaliza Jundiaí. Para relatar e confirmar, você entra com sua conta. Os relatos e as fotos ficam no serviço do projeto e aparecem para os outros moradores. Nada é enviado à Prefeitura.'

export function montar(el) {
  const { conteudo: pagina, fechar } = abrirV5(el, 'v5-projeto', TITULO)
  try {
    // Só o parágrafo da prévia é trocado, no lugar, pelo do serviço conectado. Regras, privacidade e
    // atribuições ficam em v5/textos-servico.js (etapa 2: diálogo "Dados do mapa").
    pagina.querySelector('.transparencia > div p').textContent = TEXTO_SERVICO

    window.scrollTo(0, 0)
    pagina.querySelector('#titulo-projeto').focus({ preventScroll: true })

    return fechar
  } catch (e) {
    fechar()
    throw e
  }
}
