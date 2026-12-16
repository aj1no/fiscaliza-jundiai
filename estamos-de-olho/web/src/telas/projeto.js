// Página "Sobre o projeto" da v5 (main#pagina-projeto de juntos-verde/index.html), rota `sobre`.
// O texto da prévia que prometia dados só no navegador foi trocado pelo do serviço conectado, e
// as regras de "Como funciona" e a privacidade da tela Sobre anterior entram nas seções da v5.
import { no } from '../dom.js'
import { config } from '../config.js'
import { lerValidacaoSorteio, lerRelatosParaPublicar, lerConfirmacoesParaResolver } from '../config-db.js'
import { paragrafosComoFunciona } from '../como-funciona.js'
import { abrirV5 } from '../v5/casca.js'

export const TITULO = 'Sobre o projeto · Juntos de Olho'

export const TEXTO_SERVICO = 'O Juntos de Olho é uma iniciativa independente do Fiscaliza Jundiaí, de interesse cidadão e sem vínculo com a Prefeitura de Jundiaí. Para relatar e confirmar, você entra com sua conta. Os relatos, as confirmações e as fotos ficam guardados no serviço do projeto e aparecem para os outros moradores.'

export const PRIVACIDADE = [
  'É público: seu apelido, seus selos e os relatos, agregados por problema. Seu e-mail e o nome da sua conta Google nunca aparecem.',
  'Ao relatar ou confirmar, o app envia sua localização (GPS) só para conferir se você está perto do problema. Ela não fica guardada junto com o relato. O que fica guardado é o ponto do problema que você escolheu ou o ponto onde você deixou o 📍. Se você não mover o 📍, esse ponto é a posição em que você estava. O ponto do problema fica público, então quem conhece o lugar pode deduzir que alguém esteve ali. Enquanto um problema está pendente, ele aparece como uma área aproximada para quem está longe do local.',
  'A checagem de GPS é feita no seu navegador e pode ser burlada. Ela é uma barreira contra trotes casuais, não uma garantia: a garantia real vem de exigir a confirmação de várias contas diferentes.',
  'As fotos têm os metadados (inclusive a localização) removidos antes do envio. Evite fotografar rostos e placas de veículos. Fotos e descrições podem ser denunciadas.',
]

export function montar(el) {
  let ativo = true
  const { conteudo: pagina, fechar } = abrirV5(el, 'v5-projeto', TITULO)

  // Como funciona: depois dos três passos da v5, as regras atuais (dependem da configuração).
  const regras = no('div', 'regras')
  pagina.querySelector('.etapas .largura').append(regras)
  const textoRegras = (opcoes) => regras.replaceChildren(...paragrafosComoFunciona(opcoes).map((t) => no('p', null, t)))
  textoRegras({ sorteio: null, publicar: null, resolver: null })
  Promise.all([lerValidacaoSorteio(), lerRelatosParaPublicar(), lerConfirmacoesParaResolver()])
    .then(([sorteio, publicar, resolver]) => {
      if (ativo) textoRegras({ sorteio, publicar, resolver })
    })

  // Transparência: o serviço conectado no lugar da prévia local, privacidade e atribuições.
  const coluna = pagina.querySelector('.transparencia > div')
  coluna.querySelector('p').textContent = TEXTO_SERVICO
  const atrib = no('p', 'atribuicoes')
  const osm = no('a', null, 'OpenStreetMap contributors')
  osm.href = 'https://www.openstreetmap.org/copyright'
  osm.target = '_blank'
  osm.rel = 'noopener noreferrer'
  atrib.append('Mapa: ', config.tileAttribution, '. Bairros: © ', osm, ', licença ODbL. A delimitação dos bairros é aproximada.')
  coluna.querySelector('a.pilula').before(
    no('h3', null, 'Privacidade'),
    ...PRIVACIDADE.map((t) => no('p', null, t)),
    atrib,
  )

  window.scrollTo(0, 0)
  pagina.querySelector('#titulo-projeto').focus({ preventScroll: true })

  return () => {
    ativo = false
    fechar()
  }
}
