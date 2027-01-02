import { contagem, plural } from './plural.js'

// "1 pessoa diferente confirma", "3 pessoas diferentes confirmam"; sem número, "várias pessoas diferentes".
const quantas = (n, singular, plurais) =>
  n ? `${contagem(n, 'pessoa diferente', 'pessoas diferentes')} ${plural(n, singular, plurais)}` : `várias pessoas diferentes ${plurais}`

// Parágrafos de "Como funciona" (tela Sobre). sorteio: validacao_sorteio ligada (true), desligada
// (false) ou desconhecida (null, usa o texto da regra antiga, que vale com a chave em 0).
export function paragrafosComoFunciona({ sorteio, publicar, resolver }) {
  // Confirmar no local não é o único caminho: com o sorteio ligado, os "Não" seguidos das perguntas
  // levam o problema à equipe, que pode marcar resolvido (admin_decidir_verificacao); e confirmações
  // só de contas novas vão para a análise da equipe antes (tentar_resolver). A equipe ajusta os
  // limites para cima ou para baixo (admin_definir_limiar, 2 a 50).
  const caminhoSorteio = sorteio
    ? ', ou quando pessoas sorteadas que passam por lá dizem que ele não está mais lá e a equipe confere'
    : ''
  const resolvido = `Um problema vira resolvido quando ${quantas(resolver, 'confirma', 'confirmam')}, no local, que foi resolvido${caminhoSorteio}. Em alguns casos, a equipe confere antes de marcar como resolvido. Esses números podem mudar com o tempo.`
  const inicio = sorteio == null
    ? [
        `Um problema só é publicado no mapa depois de ser confirmado por moradores. Até lá ele fica pendente: só quem tem conta o vê, como “Em validação”, e quem está longe vê só uma área aproximada. ${resolvido}`,
      ]
    : sorteio
    ? [
        `Um problema só é publicado no mapa depois que pessoas sorteadas confirmam, no local, que ele existe. Até lá ele fica pendente: só quem tem conta o vê, como “Em validação”, e quem está longe vê só uma área aproximada. ${resolvido}`,
        'Quem confirma que o problema existe é escolhido por sorteio entre as pessoas que passam pelo local, para dificultar que alguém combine confirmações. Depois de publicado, o app também pergunta, de vez em quando, a quem passa por perto se o problema continua lá.',
      ]
    : [
        `Um problema só é publicado no mapa quando ${quantas(publicar, 'o relata', 'o relatam')}. Até lá ele fica pendente: só quem tem conta o vê, como “Em validação”, e quem está longe vê só uma área aproximada. ${resolvido}`,
      ]
  return [
    ...inicio,
    '"Eu também vi" é só um sinal de que o problema continua lá: não valida o problema, não conta para publicar nem para resolver e não dá pontos.',
    'Nos números da cidade, problemas pendentes e expirados não entram, e um conserto só conta no tempo médio depois que o ciclo termina.',
    'Contestação: se um problema aberto tem confirmações de resolução em andamento e ainda não foi resolvido, quem estiver no local pode tocar em “Não, continua com problema”. Isso zera as confirmações pendentes daquele ciclo e fica registrado na linha do tempo.',
  ]
}
