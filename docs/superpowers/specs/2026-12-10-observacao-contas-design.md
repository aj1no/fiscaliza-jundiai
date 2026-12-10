# Estamos de olho: contas em observação (anti-fraude sem custo)

> Complementa `2026-12-10-estamos-de-olho-design.md`. Projeto 1 de 2: o projeto 2, simplificação para idosos e
> pessoas com dificuldade com tecnologia, vem depois e tem design próprio.

## 1. Intenção e porquê

O mapa só serve de pressão pública se o dado for verdadeiro. A regra de N contas diferentes
(publicar e resolver) já impede que **uma conta** sozinha decida. O ponto fraco que sobra é **uma pessoa com
várias contas**: hoje basta ter vários e-mails, que são grátis e infinitos. Alguém da prefeitura ou da oposição
poderia publicar problemas falsos ou marcar consertos falsos.

O dono quer endurecer isso **sem custo**: nada de SMS por enquanto (fica para depois). O caminho é observar o
comportamento das contas no servidor e **segurar** o que parece armação, sem punir quem é honesto.

## 2. Objetivos, não-objetivos, anti-objetivos

**Objetivos**
- Detectar comportamento suspeito com regras sobre dados que o banco já tem.
- Conta suspeita fica **em observação**: para ela tudo parece normal, mas relatos, confirmações de resolução,
  contestações e "eu também vi" dela **não contam** para publicar, resolver ou para os contadores públicos,
  até o admin decidir.
- O admin tem uma tela simples com a lista e dois botões: **Liberar** e **Banir**.
- Um problema que só contas novas estão decidindo fica **em análise** (problema, não conta) até o admin olhar.
- Bloqueio invisível contra robôs na criação de conta e no login por e-mail (Cloudflare Turnstile, grátis).
- Todos os números das regras ficam na tabela `config`, ajustáveis como os limiares.

**Não-objetivos**
- Verificar identidade real (SMS, CPF, gov.br): fica para depois.
- Limite por IP. Rejeitado: no 4G milhares de pessoas saem pelo mesmo IP, quem frauda troca de IP desligando o
  Wi-Fi, e o idoso e o filho na mesma casa teriam o mesmo IP. Também não guardamos IP (LGPD).
- Aviso por e-mail ou push ao admin.

**Anti-objetivos (seria fracasso mesmo funcionando)**
- Castigar o idoso honesto que apertou o botão várias vezes: nada é bloqueado automaticamente, e a pessoa
  nunca recebe mensagem de "você é suspeito".
- Deixar o app mais lento ou mais complicado para quem usa normalmente.
- Revelar ao fraudador qual regra o pegou ou que ele foi pego.

## 3. Restrições

- Tudo o que já vale continua valendo: RLS em todas as tabelas, cliente sem grant de tabela, só RPCs
  `security definer` com `search_path` fixo, nada no schema `app` chamável pelo cliente, relógio `app.agora()`,
  testes pgTAP para cada regra e Vitest para o front.
- Custo zero de infraestrutura: Postgres e pg_cron já existentes; Turnstile no plano grátis da Cloudflare.
- Não guardar dado pessoal novo: nada de IP, aparelho ou posição.
- Limiar gravado por problema e por ciclo (spec §6.3.1) continua sendo a referência de recálculo.

## 4. Caminhos considerados

1. **Na hora:** checar todas as regras dentro de cada RPC. Pega tudo na hora, mas a regra do "grupinho" é pesada
   e deixaria cada toque mais lento.
2. **Varredura periódica:** um job a cada 15 min marca suspeitos. Leve, mas um problema falso pode ficar no mapa
   até 15 min.
3. **Misto (escolhido pelo dono):** regras baratas na hora, regras pesadas na varredura de 15 min. Quando uma conta
   entra em observação, o banco refaz a conta de cada problema que ela tocou (reaproveita
   `app.recalcular_problema`, já usado pelo banimento).

## 5. Design

### 5.1 Modelo de dados

- `perfis.em_observacao boolean not null default false`, `perfis.observacao_desde timestamptz`,
  `perfis.liberada_em timestamptz`.
- Nova tabela `public.sinais_suspeita` (RLS ligada, sem grant ao cliente): `id`, `usuario_id`, `regra`
  (`rajada` | `confirmacao_em_massa` | `grupinho` | `contas_em_sequencia`), `detalhe jsonb` (ids dos problemas e
  contas envolvidas, contagens), `criado_em`. Uma linha por disparo; é o histórico que o admin lê.
- `problemas.em_analise boolean not null default false`, `problemas.analise_motivo text`
  (`publicacao` | `resolucao`) e `problemas.analise_recusada_em timestamptz`.

### 5.2 O que "não conta" significa

Um único predicado, `app.conta_valida(perfil)`: `not banido and not em_observacao`. Ele substitui
`not pf.banido` em `app.relatores_validos`, `app.confirmacoes_validas`, contagem de vistos, descrições e fotos do
detalhe e selos/rankings. A troca é mecânica e precisa de um teste que garanta que nenhum `not pf.banido` sobrou
nas funções de contagem.

Pontos (**chamada minha**): `app.recalcular_problema` é reaproveitado como está, igual ao banimento. Se a entrada em
observação desfaz uma publicação ou resolução, os pontos daquele problema saem (de todos que contribuíram); se a
conta for liberada e o problema voltar a publicar ou resolver, `app.publicar` / `app.resolver` lançam de novo.
Conta em observação não ganha pontos novos. Os pontos dela em problemas que não foram desfeitos ficam.

**Chamada minha:** para a própria pessoa em observação, só o **detalhe do problema** e **Meus relatos** somam a
contribuição dela nos contadores (o "1/3" dela continua aparecendo), para não revelar a observação. O mapa, o
status e os rankings não mudam por ela: um problema que só ela relatou continua pendente para ela também. Ela
continua no ranking com os pontos que tinha.

### 5.3 Regras na hora (dentro das RPCs)

Avaliadas no fim de cada ação aceita, olhando só ações depois de `liberada_em` (conta liberada não é repescada
pelo mesmo comportamento antigo). A ação é sempre aceita; se a regra dispara, a conta entra em observação na mesma
transação e os problemas que ela tocou são recalculados.

| Regra | Dispara quando | Config (padrão) |
|---|---|---|
| Rajada | ≥ `obs_rajada_acoes` ações (relato, visto, confirmação, contestação) em `obs_rajada_minutos` | 5 em 3 min |
| Confirmação em massa | ≥ `obs_confirmacoes_dia` confirmações de resolução no mesmo dia (São Paulo) | 5 |

Quais ações contam na rajada: as quatro (relato, "eu também vi", confirmação, contestação), por pedido do dono
("5 vistos em menos de 3 min"). Como é só observação, sem bloqueio, o honesto não é castigado: o admin libera.
Na confirmação em massa contam também as confirmações depois zeradas por contestação (o ato aconteceu).
**Chamadas minhas.**

A regra de **contas novas decidindo** é sobre o problema: no momento em que um problema atingiria o limiar de
publicar ou de resolver, se **todas** as contribuições válidas vêm de contas criadas há menos de
`obs_conta_nova_dias` (7), o problema **não** muda de status: fica `em_analise = true` com o motivo. Ele continua
pendente (ou aberto) para todo mundo até o admin decidir.

**Partida (decisão do dono):** a regra só vale quando a cidade já tem uma base. Ela fica inativa enquanto houver
menos de `obs_base_contas_antigas` (30) contas válidas com mais de `obs_conta_nova_dias` dias. Antes disso, os
problemas publicam e resolvem normalmente. As outras regras valem desde o primeiro dia. `obs_conta_nova_dias = 0`
desliga a regra de vez.

**Ciclo de vida de `em_analise` (chamadas minhas):**
- Invisível ao público: o problema aparece como pendente (ou aberto, se o motivo é resolução).
- A cada nova contribuição válida a regra é reavaliada. Se agora há uma conta antiga, o problema sai da análise e
  publica ou resolve sozinho pelo caminho normal.
- `app.recalcular_problema` tira a marca quando o problema cai abaixo do limiar (por banimento ou observação).
- Aprovar confere de novo o limiar atual antes de publicar ou resolver; se não atinge mais, só tira a marca.
- Recusar tira a marca e grava `analise_recusada_em`; o problema só volta à fila se chegar uma contribuição válida
  nova depois disso.
- `em_analise` não bloqueia expiração de pendentes, reabertura nem contestação.

### 5.4 Regras na varredura (pg_cron a cada 15 min)

Olham os últimos 30 dias, só ações depois de `liberada_em` de cada conta.

| Regra | Dispara quando | Config (padrão) |
|---|---|---|
| Grupinho | o mesmo par de contas contribuiu no mesmo problema, com menos de `obs_grupo_minutos` (10) entre as duas ações, em ≥ `obs_grupo_problemas` (3) problemas diferentes | 3 problemas, 10 min |
| Contas em sequência | ≥ `obs_seq_contas` (3) contas criadas dentro de `obs_seq_minutos` (10) que contribuem no mesmo problema em até 24 h | 3 contas, 10 min |

Nas duas regras, "contribuição" é só relato e confirmação de resolução (as ações que decidem), e só de contas
válidas (banidas e já em observação não formam grupo novo). Quando uma regra dispara, **todas** as contas do grupo
entram em observação. **Chamadas minhas.**

Quando dispara, as contas envolvidas entram em observação e os problemas que elas tocaram são recalculados. A
varredura é idempotente: conta já em observação não gera sinal repetido para a mesma regra e o mesmo problema.

### 5.5 Recalcular

- **Entrar em observação:** para cada problema que a conta tocou, em ordem de id, `app.recalcular_problema`
  (desfaz publicação no ciclo 1 e resolução, como o banimento faz hoje).
- **Liberar:** marca `liberada_em`, tira a observação e, para cada problema que a conta tocou, se agora atinge o
  limiar **atual**, publica ou resolve pelo caminho normal (`app.publicar` / `app.resolver`), como
  `admin_definir_limiar` já faz. A regra de contas novas também vale nesse caminho.
- **Banir:** como hoje (`admin_banir`), e também tira a observação.

### 5.6 Admin

RPCs novas (só admin, via `app.exigir_admin()`): `admin_listar_observacao()` (contas com apelido, data de criação,
sinais com regra, data e detalhe, quantidade de ações), `admin_liberar(p_usuario)`, `admin_listar_em_analise()`,
`admin_decidir_analise(p_problema, p_aprovar boolean)`: aprovar publica ou resolve pelo caminho normal; recusar
tira a marca e o problema segue esperando novas contribuições (outras contas podem completar o limiar, e aí ele é
reavaliado).

Tela nova `#/admin`, visível só para `perfis.admin`, com um link no perfil do admin e um contador de pendências.
Duas listas simples: **Contas em observação** (apelido, há quanto tempo existe, motivo em português claro, botões
Liberar e Banir com confirmação) e **Problemas em análise** (categoria, bairro, link para o detalhe, botões Publicar
ou Resolver e Recusar).

### 5.7 Bloqueio contra robôs

Cloudflare Turnstile pela integração nativa do Supabase Auth (`auth.captcha`, provider `turnstile`). O Supabase
liga o captcha em todos os formulários de e-mail de uma vez, então ele vale no cadastro, no login com senha e no
"esqueci a senha": o token vai do front no `options.captchaToken` dessas chamadas. O widget fica no modo invisível
ou gerenciado, que na maioria das vezes não pede nada à pessoa. O login com Google não usa (o Google já protege).

A chave do site vai em `VITE_TURNSTILE_SITE_KEY`; sem ela, o front não mostra o widget (desenvolvimento local).
Em produção o dono liga o captcha no painel do Supabase com a chave secreta; o README explica isso e as chaves de
teste da Cloudflare. **Chamada minha.**

## 6. O que fica para quem constrói

- Índices para as consultas das regras (por `usuario_id, criado_em` nas tabelas de ação).
- Os nomes exatos das RPCs e colunas acima podem mudar se ficarem mais claros, mantendo o comportamento.
- Calibrar os padrões das regras não faz parte: o dono ajusta pela tabela `config` com o uso real.
