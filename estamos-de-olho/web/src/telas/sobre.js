import { no } from '../dom.js'
import { config } from '../config.js'
import { lerValidacaoSorteio, lerRelatosParaPublicar, lerConfirmacoesParaResolver } from '../config-db.js'
import { paragrafosComoFunciona } from '../como-funciona.js'

function secao(titulo, ...paragrafos) {
  const s = no('div', 'detalhe-secao')
  s.append(no('h2', null, titulo))
  for (const p of paragrafos) s.append(typeof p === 'string' ? no('p', null, p) : p)
  return s
}

export function montar(el) {
  let ativo = true
  const raiz = no('section', 'sobre')
  const comoFunciona = no('div', 'detalhe-secao')

  function textoComoFunciona(opcoes) {
    comoFunciona.replaceChildren(
      no('h2', null, 'Como funciona'),
      ...paragrafosComoFunciona(opcoes).map((t) => no('p', null, t)),
    )
  }
  textoComoFunciona({ sorteio: null, publicar: null, resolver: null })
  Promise.all([lerValidacaoSorteio(), lerRelatosParaPublicar(), lerConfirmacoesParaResolver()])
    .then(([sorteio, publicar, resolver]) => {
      if (ativo) textoComoFunciona({ sorteio, publicar, resolver })
    })

  const atrib = no('p')
  atrib.append('Mapa: ', config.tileAttribution, '. Bairros: © ')
  const osm = no('a', null, 'OpenStreetMap contributors')
  osm.href = 'https://www.openstreetmap.org/copyright'
  osm.target = '_blank'
  osm.rel = 'noopener noreferrer'
  atrib.append(osm, ', licença ODbL. A delimitação dos bairros é aproximada.')

  raiz.append(
    no('h1', null, 'Sobre o Estamos de olho'),
    no('p', null, 'Mapa colaborativo de problemas de zeladoria urbana de Jundiaí, para dar visibilidade a quanto tempo cada problema fica aberto e quanto a cidade leva para resolvê-lo.'),
    no('p', 'aviso-independente', 'Projeto independente de interesse cidadão, sem vínculo com a Prefeitura de Jundiaí.'),
    comoFunciona,
    secao('Privacidade',
      'É público: seu apelido, seus selos e os relatos, agregados por problema. Seu e-mail e o nome da sua conta Google nunca aparecem.',
      'Ao relatar ou confirmar, o app envia sua localização (GPS) só para conferir se você está perto do problema. Ela não fica guardada junto com o relato. O que fica guardado é o ponto do problema que você escolheu ou o ponto onde você deixou o 📍. Se você não mover o 📍, esse ponto é a posição em que você estava. O ponto do problema fica público, então quem conhece o lugar pode deduzir que alguém esteve ali. Enquanto um problema está pendente, ele aparece como uma área aproximada para quem está longe do local.',
      'A checagem de GPS é feita no seu navegador e pode ser burlada. Ela é uma barreira contra trotes casuais, não uma garantia: a garantia real vem de exigir a confirmação de várias contas diferentes.',
      'As fotos têm os metadados (inclusive a localização) removidos antes do envio. Evite fotografar rostos e placas de veículos. Fotos e descrições podem ser denunciadas.'),
    secao('Atribuições', atrib),
  )
  el.replaceChildren(raiz)
  return () => { ativo = false }
}
