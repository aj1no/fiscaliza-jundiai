# Lote D · números claros, perguntas que chegam à tela e mapa completo

Itens 08, 09 e 10 do plano de correções do dono. Desenho aprovado pelo dono em 2026-12-16 ("Aprovo, segue").

## Intenção

- **08.** A tela de números não pode chamar um problema resolvido e reaberto de "1 de 2 consertados (50%)". Também não pode atribuir à prefeitura todo conserto percebido.
- **09.** Pergunta sorteada não pode se perder porque havia outro cartão na tela, nem reaparecer fora do raio. O dono precisa saber quantas perguntas foram geradas, exibidas, respondidas, dispensadas e vencidas.
- **10.** O mapa não pode perder pinos em silêncio quando a cidade passar de 1000 problemas visíveis.

## Fora do escopo

- Medir no celular em rede móvel.
- Comparar eficiência entre bairros.
- Mudar a regra do sorteio.
- Agrupamento visual de pinos (cluster) e lista acessível (P2).
- Mudar dados históricos.

## Restrições

- Ambiente local apenas, com dados sintéticos. Sem push, sem serviço pago, sem dependência nova.
- Versões instaladas do app continuam funcionando: os campos antigos de `estatisticas` e a RPC `problemas_no_mapa` ficam como estão.
- O recorte do mapa nunca revela o ponto real de um pendente aproximado.
- Métricas de perguntas só agregadas, sem coordenadas novas.

## Abordagens consideradas

- **08.** As opções eram trocar o percentual por outra fórmula ou mostrar números absolutos com unidade e período.
  - Escolhido: absolutos, com os rótulos da tabela do dono. Não exige metodologia nova para um percentual, e o próprio plano a recomenda como alternativa provisória.
- **09.** As opções eram sortear sempre e descartar no cliente (como hoje), enfileirar no servidor, ou só sortear quando há espaço e guardar a resposta que chegou tarde.
  - Escolhido: o último. Não gasta cota, porque o servidor devolve a pergunta aberta sem custo, e não pede tabela nova.
- **10.** As opções eram paginar a cidade inteira, recortar pela área visível, ou agrupar no servidor.
  - Escolhido: recortar pela área visível com limite e aviso. É o menor volume por chamada, e o agrupamento fica para quando houver densidade real.

## Desenho

### 08 · números

A RPC `estatisticas(p_periodo)` mantém todos os campos antigos e ganha os campos abaixo.

| Campo | Significado |
|---|---|
| `referencia` | `app.agora()` da consulta |
| `periodo_inicio` | início do período; null em `tudo` |
| `publicados` | IDs distintos publicados (aberto ou resolvido) no período |
| `consertos` | ciclos encerrados no período |
| `abertos` | IDs abertos agora, de qualquer data (já existe) |
| `publicados_resolvidos` | IDs publicados no período que estão resolvidos hoje |
| `tempo_medio_dias` | média dos ciclos encerrados no período (já existe; o rótulo muda) |
| `por_categoria[]` | `publicados`, `consertos` e `publicados_resolvidos` a mais |

- Exclusões, documentadas no SQL e na tela "Como funciona":
  - pendentes e expirados não entram;
  - ciclo sem fim não entra no tempo.

**Tela Números**
- Os cartões passam a ser:
  - "Publicados {período}";
  - "Consertos confirmados {período}";
  - "Abertos agora";
  - "Tempo médio por conserto".
- {período} é "nos últimos 30 dias", "nos últimos 12 meses" ou "desde o início".
- Linha "Dos publicados {período}, resolvidos hoje": "X de Y", ou "Sem dados" quando Y = 0.
- **Por tipo de problema.**
  - A seção "O que a prefeitura mais conserta" vira "O que mais foi consertado".
  - Cada tipo mostra "X de Y resolvidos hoje" dos publicados no período, ordenado por X e depois por Y, sem percentual.
  - Tipos sem publicados não aparecem.
  - A barra é proporcional a X/Y só quando Y > 0.
- A seção de bairros ganha a nota: "Bairro pelo ponto marcado no mapa; perto da divisa pode ser o vizinho."

**Cartão de resolvido (`situacao.js`)**
- O detalhe ganha `ciclo_inicio`, o início do ciclo atual. O tempo total já vem em `dias_aberto`, do servidor, que soma os ciclos e não conta dias resolvidos.
- Com 1 ciclo: "Ficou {N} aberto · consertado em {data}".
- Com mais ciclos: "Último ciclo: {N} · {M} aberto ao todo · consertado em {data}".
- Arredondamento único, para baixo. "menos de 1 dia" quando der 0; "1 dia"; "{n} dias".

### 09 · perguntas

**Servidor**
- `sorteios` ganha `exibida_em` e `dispensada_em`.
- Nova `marcar_pergunta_exibida(p_sorteio_id)`, para a própria conta. É idempotente, guarda só a primeira vez e dá `nao_encontrado` em pergunta de outra conta.
- `dispensar_pergunta` também grava `dispensada_em`.
- `sortear_pergunta`: quando a pergunta aberta é de um problema fora do raio de presença em relação à posição atual, devolve null, sem criar outra e sem gastar cota. Ela vence naturalmente.
- Nova `admin_metricas_perguntas(p_dias int default 30)`, que exige admin com aal2. Devolve `{geradas, exibidas, respondidas, dispensadas, vencidas, desde}`, contando sorteios com `sorteada` e `criado_em` na janela. Vencidas são as sem resposta, sem dispensa e com `expira_em` já passado. Nenhuma coordenada.
- Exibidas só contam a partir desta versão. O admin mostra isso, e não há taxa de exibição.

**App (`telas/mapa.js` e `pergunta.js`)**
- Só sorteia com a tela visível, sem `.folha` aberta e sem chamada em curso.
- Se a resposta chega com um cartão aberto, a pergunta fica guardada. Ao fechar o cartão, ela abre se ainda não venceu e se a pessoa está a até 100 m de onde ela foi sorteada. Retomar não chama o servidor.
- Ao voltar a tela para visível, tenta sortear de novo. A pergunta aberta volta sem gastar cota.
- Ao abrir o cartão da pergunta, chama `marcarPerguntaExibida`, sem bloquear e ignorando erro.
- Só o "Agora não", ou fechar explicitamente, chama `dispensar`. Sair da tela ou navegar não dispensa.
- Ao andar, os pinos recarregam quando a pessoa se moveu mais de 50 m e passaram 30 s desde a última recarga. O mapa não é recentralizado.

### 10 · mapa

**Servidor**
- Nova `problemas_na_area(p_oeste, p_sul, p_leste, p_norte, p_user_lat, p_user_lng, p_categorias, p_status, p_limite int default 500)`.
- Mesmas colunas e mesma visibilidade de `problemas_no_mapa`.
- O filtro da caixa usa a posição mostrada: o ponto real quando visível, o centro aproximado quando não.
- Ordem estável: `criado_em desc, id`.
- Devolve até `p_limite + 1` linhas; a linha a mais é o sinal de incompleto.
- `p_limite` fica entre 1 e 500.
- Caixa inválida (nulo, invertida, ou com lado maior que 0,5°) dá `area_invalida`.
- `problemas_no_mapa` fica como está, para versões antigas.

**App**
- A consulta usa a área visível com 20% de margem e dispara 300 ms depois de o mapa parar.
- Descarta respostas antigas pela sequência e não repete uma consulta idêntica: mesma caixa arredondada a 4 casas e mesmos filtros.
- Com mais de 500, desenha 500 e mostra "Há mais problemas nesta área. Aproxime o mapa."
- Na falha, mantém os pinos que já estavam e mostra a mensagem dizendo onde estão os canais de atendimento.

**Prova por HTTP (`npm run teste:mapa`)**
- Cria 999, 1000 e 1001 problemas abertos sintéticos dentro de Jundiaí.
- Mostra que `problemas_no_mapa` corta em 1000.
- Mostra que `problemas_na_area`, consultada em caixas que cobrem a área, devolve todos sem duplicar e sinaliza incompleto quando passa do limite.
- Mede tempo e bytes.
- Apaga tudo no fim.

## Riscos registrados

- **Filtro do mapa sem índice.** O filtro de área calcula a posição mostrada de cada problema elegível; não há índice espacial nessa posição. Isso basta até alguns milhares de linhas; depois, vai precisar de coluna materializada com GiST.
- **Contagem de exibidas.** "Exibidas" depende do app novo. As versões antigas nunca marcam.

## Deixado ao implementador

Nomes internos de funções auxiliares, a mensagem exata da falha do mapa (desde que aponte onde estão os canais), e como ligar o fechamento do cartão à retomada.
