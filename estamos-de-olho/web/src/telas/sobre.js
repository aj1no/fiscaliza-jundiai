import { no } from '../dom.js'
import { config } from '../config.js'
import { lerRelatosParaPublicar, lerConfirmacoesParaResolver } from '../config-db.js'

const quantas = (n) => (n ? `${n} pessoas` : 'várias pessoas')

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

  function textoComoFunciona(publicar, resolver) {
    comoFunciona.replaceChildren(
      no('h2', null, 'Como funciona'),
      no('p', null, `Um problema só aparece no mapa depois que pessoas sorteadas confirmam, no local, que ele existe. Enquanto isso ele fica pendente, com a localização aproximada. Só vira resolvido quando ${quantas(resolver)} diferentes confirmam, no local, que foi resolvido. Esses números podem subir com o tempo, e o app sempre mostra o valor atual.`),
      no('p', null, 'Quem confirma é escolhido por sorteio entre as pessoas que passam pelo local, para que ninguém consiga combinar confirmações. Depois de publicado, o app também pergunta, de vez em quando, a quem passa por perto se o problema continua lá.'),
      no('p', null, '"Eu também vi" é só um sinal de que o problema continua lá: não valida o problema, não conta para publicar nem para resolver e não dá pontos.'),
      no('p', null, 'Contestação: se um problema aberto tem confirmações de resolução em andamento e ainda não foi resolvido, quem estiver no local pode tocar em "Não está resolvido". Isso zera as confirmações pendentes daquele ciclo e fica registrado na linha do tempo.'),
    )
  }
  textoComoFunciona(null, null)
  Promise.all([lerRelatosParaPublicar(), lerConfirmacoesParaResolver()]).then(([p, r]) => {
    if (ativo) textoComoFunciona(p, r)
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
      'Sua localização (GPS) é usada só para conferir se você está perto do problema e não é gravada. O que fica público é a localização do problema, não a sua. Enquanto um problema está pendente, ele aparece como uma área aproximada para quem está longe do local.',
      'A checagem de GPS é feita no seu navegador e pode ser burlada. Ela é uma barreira contra trotes casuais, não uma garantia: a garantia real vem de exigir relatos de várias contas diferentes.',
      'As fotos têm os metadados (inclusive a localização) removidos antes do envio. Evite fotografar rostos e placas de veículos. Fotos e descrições podem ser denunciadas.'),
    secao('Atribuições', atrib),
  )
  el.replaceChildren(raiz)
  return () => { ativo = false }
}
