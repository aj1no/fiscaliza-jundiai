# Gamificação sem competição — desenho curto

**Por quê.** O dono gosta da gamificação, mas tem medo de que o ranking de pessoas vire competição e leve gente a relatar coisa falsa. As regras atuais já seguram quem age sozinho, porque só ganha ponto relato que outras pessoas confirmaram. O risco que sobra é um grupo combinar, e o placar público é o que dá motivo para isso.

**Objetivo.** Manter o lado bom (ver que você ajudou, ganhar selos) e tirar a comparação entre pessoas.

**Não objetivos.**
- Mudar as regras de pontos, selos, verificado ou a proteção contra fraude.
- A parte de relatórios (12 meses, tudo). Fica para depois.

**Anti-objetivo.** Nenhuma tela pode ordenar ou comparar pessoas.

## Caminhos considerados
1. **Tirar o ranking e ficar com o progresso pessoal.** Escolhido, junto com o 2.
2. **Conquista coletiva da cidade, sem nomes.** Escolhido, junto com o 1.
3. **Ranking só de conserto confirmado.** Descartado: fica mais difícil de fraudar, mas continua sendo competição.

## O que muda

**Números**
- Sai a seção "🏅 Quem mais ajuda a cidade".
- No lugar dela entra um bloco coletivo, sem nomes: "🤝 Juntos pela cidade: N moradores ajudaram nos últimos 30 dias".
- N conta as contas que tiveram alguma contribuição confirmada no período, ou seja, algum lançamento de pontos com data no período. Não entram contas banidas nem excluídas.
- Com N = 0, o bloco não aparece.

**Eu**
- O número de pontos sai de destaque.
- O cartão passa a mostrar o progresso pessoal em duas frases: "Você ajudou a mostrar N problemas da cidade" (já existe) e "M deles já foram consertados". A segunda frase só aparece se M ≥ 1.
- Os selos continuam como estão.

**Perfil público**
- Mostra apelido, verificado e selos.
- Não mostra mais os pontos.

**Sobre**
- O texto de privacidade deixa de dizer que os pontos são públicos.

**Banco**
- Nova migration:
  - apaga a view `ranking_cidadaos`;
  - acrescenta `moradores` ao retorno de `estatisticas(p_periodo)`, para servir também aos relatórios no futuro.
- O extrato de pontos continua existindo, porque é a base dos selos e do verificado.

**Front**
- Sai `rankingCidadaos` de `api.js`.
- Os testes pgTAP de rankings e de estatísticas acompanham a mudança.

## Decisões minhas (o dono pode corrigir)
- **Pontos.** Continuam no banco, mas somem da tela. Sem ranking, um número de pontos não diz nada para quem usa o app.
- **`perfil_publico`.** A coluna de pontos continua na view, para evitar mexer em dependências. Só a tela deixa de mostrar.
- **Bloco coletivo.** "Moradores que ajudaram" é a métrica coletiva, e não um ranking de bairros, para não trocar competição de pessoas por competição de bairros.
