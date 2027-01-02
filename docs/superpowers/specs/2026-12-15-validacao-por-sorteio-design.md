# Validação por sorteio: desenho

## 1. Por quê

Hoje a regra de publicação é pública e previsível. Um problema aparece no mapa quando 3 contas diferentes o relatam estando a até 150 m do local. Quem conhece a regra sabe exatamente o que fazer para publicar algo falso: juntar 3 contas, ir ao lugar ou falsificar o GPS, e relatar.

A proteção contra fraude já pega muitos grupos combinados (contas criadas juntas, contas que agem sempre juntas, rajadas de ações). Mas a fraqueza de fundo continua: **quem confirma escolhe confirmar**.

O dono quer seguir o exemplo do Waze, que pergunta a quem passa pelo local se o alerta continua valendo. O objetivo é que o mapa mostre com fidelidade o que está acontecendo de verdade.

**A ideia central:** quem confirma um problema passa a ser escolhido pelo sistema, por sorteio, entre as pessoas que estão no local. Quem quer fraudar não controla quem é perguntado.

## 2. Objetivos, não objetivos, anti-objetivos

**Objetivos**
- **Publicação por sorteio.** Um problema só é publicado depois que pessoas sorteadas pelo sistema confirmam, no local, que ele existe.
- **Checagem contínua.** Depois de publicado, o app continua perguntando "ainda está aí?" a pessoas sorteadas que passam perto. Um problema que ninguém mais vê perde força e sai do mapa.
- **Transparência.** O cidadão continua entendendo como funciona: o app mostra o progresso e o Sobre explica que existe sorteio, sem revelar a fórmula.

**Não objetivos**
- Impedir a falsificação de GPS. Isso é impossível num app web. O sorteio reduz o ganho de quem falsifica, mas não detecta a falsificação.
- Mudar a confirmação de "foi consertado" (resolução). Ela continua voluntária, com 3 confirmações. Se der certo aqui, ela pode virar sorteio num projeto seguinte. Ver também a seção 5.4.
- Notificação no celular (push). O app é grátis e estático; só pergunta a quem abrir o app.
- Os relatórios (12 meses, tudo) e a parte de outras áreas de fiscalização.

**Anti-objetivos.** Seria um fracasso, mesmo funcionando tecnicamente, se:
- **o mapa ficar vazio** porque, com pouca gente usando, ninguém é sorteado e nada é publicado;
- **a pergunta aparecer o tempo todo** e irritar quem só quer olhar o mapa;
- **o sorteio puder ser forçado**, por exemplo reabrindo o app até ser sorteado;
- **a localização das pessoas ficar guardada** além do necessário para responder.

## 3. Restrições

- **Regras no banco.** Toda regra de contagem e de sorteio roda no banco (RPC `security definer`), nunca confiando no cliente. Sem dependências novas, custo zero.
- **Presença.** Mantém a exigência atual: estar a até `raio_presenca_m` (150 m) do problema.
- **Limiares em `config`.** Ficam na tabela `config`, ajustáveis pelo admin, como os outros.
- **Acessibilidade.** Mesmas regras do redesign (público idoso): fonte de 16px no corpo e no mínimo 15px, toque de 48px, contraste AA, e situação nunca mostrada só por cor.
- **Ambiente.** Supabase (Postgres 17, PostGIS, pg_cron disponível) e PWA estático (Vite, JS puro, Leaflet).

## 4. Caminhos considerados

1. **Sortear quem valida** (escolhido, junto com o 3). O servidor sorteia quem recebe a pergunta, e só respostas a perguntas sorteadas contam para publicar.
2. **Limiar escondido e variável** (descartado). O número de confirmações variaria entre 3 e 5, sem aparecer. Não impede um grupo grande e tira a transparência do "1 de 3".
3. **Checagem contínua "ainda está aí?"** (escolhido, junto com o 1). Mantém o mapa fiel ao longo do tempo e tira do mapa problema falso ou já resolvido.

O dono escolheu **1 com 3**.

## 5. Como funciona (o que foi decidido)

### 5.1 Relatar continua igual, mas não publica sozinho

- A pessoa relata como hoje. O relato cria o problema pendente, ou se junta a um pendente existente.
- Relatos continuam valendo para os selos e para "Você ajudou a mostrar N problemas".
- **Muda só isto:** juntar relatos não publica mais o problema. O que publica são as confirmações sorteadas (5.3).
- Quem relatou um problema nunca é sorteado para confirmar esse mesmo problema no mesmo ciclo.

### 5.2 O sorteio

**Quando acontece.**
- O app manda a posição para o servidor ao abrir o mapa, como já faz hoje em `problemas_no_mapa`, para decidir entre mostrar o pino exato ou a área aproximada.
- O sorteio roda numa RPC nova, `sortear_pergunta(p_user_lat, p_user_lng)`, que o app chama quando:
  - abre o mapa com localização, e
  - a posição muda mais de 100 m.

**Quem pode ser sorteado.** Contas logadas, com apelido, que não estão banidas, excluídas nem em observação, e que estão a até 150 m de um problema candidato.

**Problemas candidatos.** Pendentes ou abertos, do ciclo atual, em que a conta não relatou, não foi sorteada e não confirmou.

**Sorteio uma única vez.**
- Para cada par (conta, problema, ciclo), o servidor sorteia **uma única vez** e guarda o resultado, sorteada ou não.
- Reabrir o app não sorteia de novo. Isso impede forçar o sorteio.

**Chance.**
- Cada par tem chance `sorteio_chance_pct` (config, padrão 50) de virar pergunta.
- **Proposta minha:** contas com mais de 30 dias e pelo menos um relato confirmado têm o dobro da chance, até 100%. Contas novas pesam menos.

**Independência.** Mesmo sorteada, a conta é descartada se tiver sinal de ligação com quem relatou aquele problema. Os sinais são os que a proteção contra fraude já usa:
- foi criada até `obs_seq_minutos` antes ou depois de um relator;
- agiu junto com um relator em `obs_grupo_problemas` ou mais problemas.

**Uma pergunta de cada vez.**
- A RPC devolve no máximo **uma** pergunta: a do candidato mais próximo.
- Uma conta recebe no máximo `sorteio_max_dia` perguntas por dia (config, padrão 5).

**Validade da pergunta.**
- A pergunta vale `sorteio_validade_min` minutos (config, padrão 10).
- Ao responder, a pessoa precisa estar no raio de novo. A posição é checada e **não é guardada**; guarda-se só "estava no raio: sim".

### 5.3 Publicar

Pergunta para pendente: "Você vê [categoria com artigo] aqui?", com os botões **Sim**, **Não** e **Não sei**.

Um pendente é publicado quando tem:
- pelo menos 1 relato, **e**
- pelo menos `confirmacoes_sorteadas_publicar` respostas **Sim** de pessoas sorteadas (config, padrão 2), **e**
- mais Sim do que Não entre as respostas sorteadas.

"Não sei" não conta para nenhum lado.

O que continua valendo:
- a regra atual de "em análise" (`tentar_publicar`, contas novas e recusa anterior);
- a expiração de pendentes depois de 60 dias.

**Muitos Não.** Um pendente com `nao_para_descartar` respostas Não sorteadas (config, padrão 2), e sem nenhum Sim, sai do mapa, como os expirados. Ele vira `expirado`, com o motivo registrado na linha do tempo.

### 5.4 Checagem contínua de abertos

- **A pergunta.** Para problema aberto: "Ainda tem [categoria com artigo] aqui?", com os botões **Sim**, **Não** e **Não sei**.
- **Sim.** Reforça o problema e aparece em "visto por N pessoas · última vez há X dias", como o "Eu também vi". Não conta para resolver.
- **Não.** `nao_para_analise` respostas Não sorteadas seguidas, sem nenhum Sim entre elas (config, padrão 3), põem o problema **em análise** com o motivo novo `verificacao`. O administrador decide se ele foi resolvido, se era falso ou se continua.
- **Na tela.** Enquanto está em análise por verificação, o problema continua no mapa, com o aviso "Moradores disseram que talvez não esteja mais aqui".

### 5.5 Na tela

- **A pergunta.** Aparece no rodapé do mapa como um cartão, igual ao cartão de problema, com o ícone da categoria.
  - Botões de 48px: Sim, Não e Não sei.
  - Fechar sem responder perde a pergunta. Ela não volta.
- **Depois de responder:** "Obrigado! Sua resposta ajuda a manter o mapa certo."
- **Página do problema pendente:** "Esperando confirmação de quem passa pelo local · 1 de 2". O "1 de 2" conta só as confirmações sorteadas.
- **Sobre.** Ganha um parágrafo: quem confirma é escolhido por sorteio entre quem passa pelo local, para que ninguém consiga combinar confirmações. O texto não dá a chance nem os critérios.
- **Botões da página do problema.** O botão "Relatar este também", para quem está perto de um pendente, continua existindo e conta como relato. Não conta como confirmação.

### 5.6 Pontos e selos

- Resposta sorteada que acompanhou o resultado final ganha +5 pontos, no lançamento novo `confirmacao_sorteada`. Acompanhar o resultado significa: Sim num problema que foi publicado, ou Não num que saiu do mapa ou foi resolvido.
- Os pontos não aparecem na tela (desenho de 2026-12-15) e servem para os selos e o verificado.
- Os selos não mudam.

### 5.7 Dados

- **Tabela nova `sorteios`:** (usuario_id, problema_id, ciclo, sorteada bool, criado_em, expira_em, resposta 'sim'|'nao'|'nao_sei' null, respondida_em).
  - Única por (usuario_id, problema_id, ciclo).
  - Sem posição.
- **Leitura e escrita.** RLS sem políticas de leitura direta; tudo passa por RPC.
- **RPC `responder_pergunta`:** `responder_pergunta(p_sorteio_id, p_resposta, p_user_lat, p_user_lng)` valida o dono, a validade e a presença, depois aplica 5.3 ou 5.4.
- **Limpeza.** Linhas não sorteadas e não respondidas com mais de 90 dias são apagadas pelo pg_cron, para não acumular rastros de onde as pessoas passaram.

### 5.7.1 Quando ninguém é sorteado: a chance sobe com o tempo (decisão do dono)

Cidade com pouca gente usando não pode deixar o mapa vazio. Este caminho nunca volta a aceitar confirmação escolhida por quem confirma.

- **Depois de 7 dias.** Um pendente sem confirmações sorteadas suficientes depois de `dias_ampliar_sorteio` dias (config, padrão 7) passa a ter **chance de 100%**: todos os elegíveis que passarem perto são perguntados. Os pares que antes saíram "não sorteada" para esse problema contam como ainda não sorteados e entram no sorteio de novo, agora com 100%.
- **Relato novo.** Num pendente, um relato novo também abre um novo sorteio: os pares "não sorteada" anteriores a esse relato podem ser sorteados de novo, com a chance normal.
- **O que não muda.** A independência e a cota do dia continuam valendo. O sorteio continua sendo do servidor.
- **Na tela.** A página do problema pendente não muda o texto, porque a regra é interna.

### 5.8 Detalhes do sorteio e da contagem (respostas à revisão)

**Ordem do sorteio.**
- `sortear_pergunta` percorre os candidatos do mais próximo ao mais longe.
- Só sorteia pares que ainda não foram sorteados, e **para no primeiro que vira pergunta**.
- Os candidatos que ficaram depois dele continuam sem sorteio e podem ser sorteados numa chamada seguinte.
- Assim, nenhum par fica marcado como "sorteado" sem que a pergunta seja mostrada.

**Cota do dia.**
- `sorteio_max_dia` conta perguntas criadas, ou seja, pares sorteados.
- Fechar sem responder gasta a pergunta e a cota.

**Não seguidos (5.4).**
- A contagem vale no ciclo atual e soma respostas de contas diferentes.
- Um Sim zera a contagem.
- "Não sei" e perguntas sem resposta não quebram a sequência.
- Quando o admin decide "continua", a contagem também zera. Para isso guarda-se o momento da decisão e só contam respostas posteriores a ele.

**Problema em análise por verificação.**
- Não recebe novas perguntas.
- As confirmações voluntárias de "foi consertado" continuam funcionando e podem resolvê-lo.

**Empate num pendente.**
- Com pelo menos 2 Sim e pelo menos 2 Não, o pendente vai para **em análise** (motivo `publicacao`), em vez de ficar parado.

**Pontos de `confirmacao_sorteada`.**
- São lançados no momento do desfecho: publicação, descarte, resolução, ou decisão do admin.
- Só para respostas que acompanharam esse desfecho.

**Peso.**
- O dobro da chance vale para contas com mais de 30 dias e com pelo menos um relato num problema que foi publicado.

**Migração dos dados que já existem.**
- Problemas abertos e resolvidos continuam como estão.
- Pendentes já existentes passam para a regra nova: os relatos continuam valendo como relatos, e o problema passa a esperar as confirmações sorteadas.
- `relatar` deixa de publicar ao atingir 3 relatos; quem publica é `responder_pergunta`.
- `eu_tambem_vi` não muda.

## 6. O que fica para quem constrói

- Os nomes internos das funções auxiliares e a ordem das migrations.
- Como o app detecta que a posição mudou mais de 100 m, e o intervalo mínimo entre chamadas.
- O texto exato do aviso de "em análise por verificação" no painel do admin, seguindo o padrão das telas de admin.
- Os testes: pgTAP para todas as regras de 5.2 a 5.4, e Vitest para os textos novos.

## 7. Decisões minhas (o dono pode corrigir)

- **Valores iniciais:** 7 dias para a chance subir a 100% (decidido pelo dono: a chance sobe com o tempo);
  - 2 confirmações sorteadas para publicar;
  - 50% de chance;
  - 10 minutos de validade;
  - 5 perguntas por dia;
  - 2 Não para descartar um pendente;
  - 3 Não seguidos para mandar um aberto à análise.
- **Peso das contas.** Contas antigas e com relato confirmado têm o dobro da chance de serem sorteadas.
- **Abertos com muitos Não** vão para a análise do admin, e não são resolvidos automaticamente.
- **A resolução (foi consertado)** continua voluntária neste projeto.
- **A posição de quem responde não é guardada.**
