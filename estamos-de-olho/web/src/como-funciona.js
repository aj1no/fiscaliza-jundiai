import { contagem, plural } from './plural.js'

// "1 pessoa diferente confirma", "3 pessoas diferentes confirmam"; sem número, "várias pessoas diferentes".
const quantas = (n, singular, plurais) =>
  n ? `${contagem(n, 'pessoa diferente', 'pessoas diferentes')} ${plural(n, singular, plurais)}` : `várias pessoas diferentes ${plurais}`

// Parágrafos de "Como funciona" (tela Sobre). sorteio: validacao_sorteio ligada (true), desligada
// (false) ou desconhecida (null, usa o texto da regra antiga, que vale com a chave em 0).
export function paragrafosComoFunciona({ sorteio, publicar, resolver }) {
  const resolvido = `Só vira resolvido quando ${quantas(resolver, 'confirma', 'confirmam')}, no local, que foi resolvido. Esses números podem subir com o tempo, e o app sempre mostra o valor atual.`
  const inicio = sorteio == null
    ? [
        `Um problema só aparece no mapa depois de ser confirmado por moradores. Enquanto isso ele fica pendente, com a localização aproximada. ${resolvido}`,
      ]
    : sorteio
    ? [
        `Um problema só aparece no mapa depois que pessoas sorteadas confirmam, no local, que ele existe. Enquanto isso ele fica pendente, com a localização aproximada. ${resolvido}`,
        'Quem confirma é escolhido por sorteio entre as pessoas que passam pelo local, para que ninguém consiga combinar confirmações. Depois de publicado, o app também pergunta, de vez em quando, a quem passa por perto se o problema continua lá.',
      ]
    : [
        `Um problema só aparece no mapa quando ${quantas(publicar, 'o relata', 'o relatam')}. Enquanto isso ele fica pendente, com a localização aproximada. ${resolvido}`,
      ]
  return [
    ...inicio,
    '"Eu também vi" é só um sinal de que o problema continua lá: não valida o problema, não conta para publicar nem para resolver e não dá pontos.',
    'Nos números da cidade, problemas pendentes e expirados não entram, e um conserto só conta no tempo médio depois que o ciclo termina.',
    'Contestação: se um problema aberto tem confirmações de resolução em andamento e ainda não foi resolvido, quem estiver no local pode tocar em "Não está resolvido". Isso zera as confirmações pendentes daquele ciclo e fica registrado na linha do tempo.',
  ]
}
