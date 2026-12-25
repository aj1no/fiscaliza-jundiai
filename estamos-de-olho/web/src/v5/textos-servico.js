// Textos do serviço que a página "Sobre o projeto" da v5 não mostra (ela fica igual à referência).
// Aparecem no diálogo "Dados do mapa" (telas/mapa.js), depois do conteúdo da v5.
export { paragrafosComoFunciona } from '../como-funciona.js'

// Parágrafo da página "Sobre o projeto" no lugar do texto da prévia (está também em index.html, #v5-projeto).
export const TEXTO_SERVICO = 'O Juntos de Olho é uma iniciativa independente do Fiscaliza Jundiaí. Para relatar e confirmar, você entra com sua conta. Depois que o problema é publicado, os relatos e as fotos aparecem para qualquer pessoa no mapa. Nada é enviado à Prefeitura.'

export const PRIVACIDADE = [
  'É público: seu apelido, seus emblemas, a marca de conta com muitos relatos publicados (quando houver), a data de criação da conta e os relatos, agregados por problema. As descrições que você escreve aparecem com seu apelido, a data e a hora. Seu e-mail e o nome da sua conta Google nunca aparecem.',
  'Ao relatar, confirmar, contestar ou responder uma pergunta, o app envia sua localização (GPS) para conferir se você está perto do problema; em “Quero avisar a prefeitura”, ela serve para mostrar o ponto exato. Ela não fica guardada junto com o relato. O que fica guardado é o ponto do problema que você escolheu ou o ponto onde você deixou o 📍. Se você não mover o 📍, esse ponto é a posição em que você estava. O ponto do problema fica público, então quem conhece o lugar pode deduzir que alguém esteve ali. Enquanto um problema está pendente, ele aparece como uma área aproximada para quem está longe do local.',
  'Com a localização ligada, o mapa também envia sua posição ao servidor enquanto você navega por ele, para mostrar o ponto exato dos problemas pendentes perto de você e para sortear perguntas. Essa posição não fica guardada. Fica registrado perto de quais problemas você passou, com data e hora, e, quando há pergunta, a sua resposta. Para conferir abusos, a equipe do projeto pode ver os horários e os locais dos problemas que sua conta relatou ou confirmou.',
  'A checagem de GPS usa a posição informada pelo seu navegador e pode ser burlada. Ela é uma barreira contra trotes casuais, não uma garantia: a proteção principal vem de exigir a confirmação de várias contas diferentes.',
  'As fotos têm os metadados (inclusive a localização) removidos antes do envio. Evite fotografar rostos e placas de veículos. Fotos e descrições podem ser denunciadas.',
]


// Atribuição dos bairros: `Bairros: © <link>, licença ODbL. …`. A cartografia do mapa (GeoJundiaí,
// OpenStreetMap e SITU) já tem crédito no próprio "Dados do mapa" da v5.
export const ATRIBUICAO = {
  bairros: 'Bairros: © ',
  rotuloOsm: 'OpenStreetMap contributors',
  urlOsm: 'https://www.openstreetmap.org/copyright',
  fim: ', licença ODbL. A delimitação dos bairros é aproximada.',
}
