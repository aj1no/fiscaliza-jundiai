# Contas em observação: plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Detectar comportamento suspeito sem custo e deixar a conta "em observação" (nada dela conta até o admin liberar), segurar problemas decididos só por contas novas, dar ao admin uma tela para decidir, e pôr Turnstile nos formulários de e-mail.

**Architecture:** Tudo no Postgres do Supabase. Um predicado único de conta válida substitui `not banido` nas contagens. Regras baratas rodam dentro das RPCs de ação; regras pesadas rodam num job pg_cron a cada 15 min. Entrar em observação reaproveita `app.recalcular_problema`; publicar e resolver passam por `app.tentar_publicar` / `app.tentar_resolver`, que aplicam a regra de contas novas. Front: uma tela `#/admin` e o widget Turnstile em `entrar.js`.

**Tech Stack:** Supabase CLI 3.6 (Postgres 17, PostGIS, pg_cron, pgTAP), Vite + JS puro, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-10-observacao-contas-design.md` (estende `docs/superpowers/specs/2026-12-10-estamos-de-olho-design.md`).

## Global Constraints

- Branch `feat/observacao-contas`. Stage só caminhos sob `estamos-de-olho/` e `docs/superpowers/` explicitamente; nunca `git add -A`, `git add .` ou `git commit -a` (a pasta tem mudanças antigas do dono). Não fazer push. Trailer: `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Migrações novas a partir de `estamos-de-olho/supabase/migrations/20261210001200_*.sql`, uma por tarefa de banco. Nunca editar migrações existentes; redefinir funções com `create or replace` (mesma assinatura) ou `drop` + `create` com os mesmos grants.
- RLS ligada em toda tabela nova, sem grant ao cliente. Funções chamáveis pelo cliente: `public`, `security definer`, `set search_path = public, app, extensions, pg_temp`, `revoke all ... from public` e `grant execute ... to anon, authenticated`. Helpers ficam no schema `app` sem grant.
- Tempo sempre por `app.agora()`; dia por `app.hoje()` (São Paulo). Números sempre por `app.cfg(chave)`, nunca literais.
- Nada de dado pessoal novo: sem IP, aparelho ou posição gravados.
- A pessoa em observação nunca recebe erro nem mensagem diferente por estar em observação: toda ação é aceita como antes.
- Chaves `obs_*` da `config` não podem ser lidas por anon/authenticated (revelariam as regras).
- Padrões de config (valores exatos): `obs_rajada_acoes=5`, `obs_rajada_minutos=3`, `obs_confirmacoes_dia=5`, `obs_conta_nova_dias=7`, `obs_base_contas_antigas=30`, `obs_grupo_problemas=3`, `obs_grupo_minutos=10`, `obs_seq_contas=3`, `obs_seq_minutos=10`, `obs_janela_dias=30`.
- DOM só com `textContent`/`no()` de `dom.js`; nunca `innerHTML` com dado.
- Testes: `cd estamos-de-olho && npx supabase test db` (pgTAP, helpers em `supabase/tests/_helpers.psql` por `\ir`) e `cd estamos-de-olho/web && npm test && npm run build`. Os 410 + 63 testes atuais continuam passando.

## Review Focus

- Admin libera uma conta cujos problemas já tinham sido publicados por outras contas enquanto ela estava em observação: não pode publicar de novo, duplicar eventos nem lançar pontos em dobro (Task 3).
- Conta em observação que também é admin, ou admin que se auto-libera: `admin_liberar` e `admin_banir` sobre o próprio id devem funcionar sem travar e sem deixar o admin sem acesso (Task 3).
- Varredura do cron rodando duas vezes seguidas sobre os mesmos dados: não gera sinais repetidos nem recalcula de novo (Task 5).
- Problema recusado pelo admin que depois recebe a mudança de limiar (`admin_definir_limiar` baixando o valor) sem contribuição nova: não volta para a fila e não publica (Task 2).
- Login com captcha ligado e o widget sem carregar (sem rede para a Cloudflare): o formulário mostra uma mensagem clara e não fica girando para sempre (Task 8).

---

### Task 1: Conta válida, colunas novas e config escondida

**Files:**
- Create: `estamos-de-olho/supabase/migrations/20261210001200_observacao_base.sql`
- Test: `estamos-de-olho/supabase/tests/10_observacao_base.test.sql`

**Interfaces:**
- Produces:
  - `perfis.em_observacao boolean not null default false`, `perfis.observacao_desde timestamptz`, `perfis.liberada_em timestamptz`.
  - `problemas.em_analise boolean not null default false`, `problemas.analise_motivo text check (analise_motivo in ('publicacao','resolucao'))`, `problemas.analise_recusada_em timestamptz`.
  - Tabela `public.sinais_suspeita(id uuid pk default gen_random_uuid(), usuario_id uuid not null references perfis(id), regra text not null check (regra in ('rajada','confirmacao_em_massa','grupinho','contas_em_sequencia')), detalhe jsonb not null default '{}', criado_em timestamptz not null default app.agora())`, índice `(usuario_id, criado_em)`.
  - `app.conta_valida(p_usuario uuid) returns boolean` (stable): `not banido and not em_observacao`.
  - Índices `(usuario_id, criado_em)` em `relatos`, `vistos`, `confirmacoes_resolucao`, `contestacoes`.
  - As linhas `obs_*` da Global Constraints em `config`.

- [ ] **Step 1: Write the failing tests** (`10_observacao_base.test.sql`)
  - `has_column` para as 6 colunas novas e `has_table('public','sinais_suspeita')`; RLS ligada nela (`relrowsecurity`); `anon` e `authenticated` sem privilégio de select nela.
  - As 10 chaves `obs_*` existem com os valores exatos.
  - Como `authenticated`, `select count(*) from config where chave like 'obs_%'` = 0 e `relatos_para_publicar` continua visível.
  - Conta em observação não conta: 3 contas relatam o mesmo ponto, uma delas é marcada `em_observacao = true` antes do terceiro relato (update direto como postgres): o problema fica `pendente` e `app.relatores_validos` = 2.
  - Mesmo cenário para `app.confirmacoes_validas`: confirmação de conta em observação não conta.
  - "Eu também vi" de conta em observação não entra na contagem de vistos de `detalhe_problema` para um terceiro.
  - Guarda de regressão: `select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public','app') and p.prosrc ~ 'not\s+\w+\.banido'` = 0, e o mesmo em `pg_views.definition` para as views de `public`.

- [ ] **Step 2: Run tests, verify they fail**
  Run: `cd estamos-de-olho && npx supabase test db`
  Expected: FAIL em `10_observacao_base` (colunas inexistentes).

- [ ] **Step 3: Write the migration**
  Colunas, tabela, índices, config e `app.conta_valida`. Trocar a policy `config_leitura` por `using (chave not like 'obs\_%')`. Redefinir, trocando cada `not pf.banido` / `not u.banido` por `app.conta_valida(<id>)` (copiar o corpo da definição mais recente de cada uma: procurar com `grep -n "function <nome>\|view <nome>" supabase/migrations/*.sql` e usar a da migração de número maior): `app.relatores_validos`, `app.confirmacoes_validas`, `app.publicar`, `app.resolver`, `public.problemas_no_mapa`, `public.detalhe_problema`, `public.meus_relatos`, `app.selos_usuario` e as views de ranking e `perfil_publico`. `not pf.excluido` continua onde está.

- [ ] **Step 4: Run tests, verify they pass**
  Run: `cd estamos-de-olho && npx supabase db reset && npx supabase test db`
  Expected: `Result: PASS`, todos os arquivos.

- [ ] **Step 5: Commit**
  `git add estamos-de-olho/supabase/migrations/20261210001200_observacao_base.sql estamos-de-olho/supabase/tests/10_observacao_base.test.sql`
  `git commit -m "feat(observacao): conta válida, colunas e config obs escondida"`

### Task 2: Problemas em análise (contas novas decidindo)

**Files:**
- Create: `estamos-de-olho/supabase/migrations/20261210001300_em_analise.sql`
- Test: `estamos-de-olho/supabase/tests/11_em_analise.test.sql`

**Interfaces:**
- Consumes: Task 1 (`app.conta_valida`, colunas de `problemas`).
- Produces:
  - `app.regra_conta_nova_ativa() returns boolean`: `obs_conta_nova_dias > 0` e existem ≥ `obs_base_contas_antigas` perfis válidos, não excluídos, com `criado_em <= agora - obs_conta_nova_dias dias`.
  - `app.so_contas_novas(p_problema uuid, p_motivo text) returns boolean`: todas as contribuições válidas (relatos do ciclo atual para `publicacao`; confirmações não zeradas do ciclo atual para `resolucao`) vêm de perfis com `criado_em > agora - obs_conta_nova_dias dias`.
  - `app.tentar_publicar(p_problema uuid) returns boolean` e `app.tentar_resolver(p_problema uuid) returns boolean`: chamador já travou a linha e já viu o limiar atingido. Se `analise_recusada_em` não é nulo e não há contribuição válida com `criado_em > analise_recusada_em`, não faz nada e devolve false. Senão, se `app.regra_conta_nova_ativa() and app.so_contas_novas(...)`, marca `em_analise = true, analise_motivo = ...` e devolve false. Senão limpa `em_analise`/`analise_motivo`, chama `app.publicar` / `app.resolver` e devolve true.
  - `public.admin_listar_em_analise() returns table(problema_id uuid, categoria public.categoria, bairro text, motivo text, contribuicoes int, criado_em timestamptz)`.
  - `public.admin_decidir_analise(p_problema uuid, p_aprovar boolean) returns public.status_problema`: aprovar confere o limiar atual (`relatos_para_publicar` / `confirmacoes_para_resolver`) e chama `app.publicar` / `app.resolver` direto (sem a regra); se não atinge mais, só limpa a marca. Recusar limpa a marca e grava `analise_recusada_em = app.agora()`. Erros: `nao_encontrado`, `nao_em_analise`.
  - `app.recalcular_problema` passa a limpar `em_analise`/`analise_motivo` quando o problema cai abaixo do limiar.

- [ ] **Step 1: Write the failing tests** (`11_em_analise.test.sql`; criar contas antigas com `tests.criar_usuario(apelido, true, agora - interval '30 days')`)
  - Base insuficiente (29 contas antigas): 3 contas novas relatam → `aberto`, `em_analise = false`.
  - Base suficiente (30 contas antigas): 3 contas novas relatam → `pendente`, `em_analise = true`, `analise_motivo = 'publicacao'`; `detalhe_problema` para anon/terceiro não expõe `em_analise`.
  - Com o problema em análise, uma conta antiga relata → `aberto`, `em_analise = false`, evento `publicado` uma vez.
  - Mesmo para resolução: 3 confirmações de contas novas → continua `aberto`, `em_analise = true`, `analise_motivo = 'resolucao'`.
  - `obs_conta_nova_dias = 0` desliga: 3 novas com base suficiente → `aberto`.
  - `admin_decidir_analise(id, true)` publica; com um dos 3 banido antes, só limpa a marca e o status fica `pendente`.
  - `admin_decidir_analise(id, false)` grava `analise_recusada_em`; depois `admin_definir_limiar('relatos_para_publicar', 2)` não publica nem recoloca em análise; uma nova contribuição de conta nova depois disso recoloca em análise.
  - Não-admin recebe `sem_permissao` nas duas RPCs admin.

- [ ] **Step 2: Run tests, verify they fail**
  Run: `cd estamos-de-olho && npx supabase test db`
  Expected: FAIL em `11_em_analise`.

- [ ] **Step 3: Write the migration**
  Helpers e RPCs acima. Trocar as chamadas diretas a `app.publicar`/`app.resolver` por `app.tentar_publicar`/`app.tentar_resolver` em `public.relatar` (corpo de `20261210001100_ajustes_finais.sql`), `public.confirmar_resolucao` e `public.admin_definir_limiar` (no laço, contar `v_mudou` só quando devolve true). Redefinir `app.recalcular_problema` com a limpeza da marca.

- [ ] **Step 4: Run tests, verify they pass**
  Run: `cd estamos-de-olho && npx supabase db reset && npx supabase test db`
  Expected: `Result: PASS`.

- [ ] **Step 5: Commit**
  `git add` da migração e do teste; `git commit -m "feat(observacao): problemas em análise quando só contas novas decidem"`

### Task 3: Entrar e sair de observação

**Files:**
- Create: `estamos-de-olho/supabase/migrations/20261210001400_observacao_contas.sql`
- Test: `estamos-de-olho/supabase/tests/12_observacao_contas.test.sql`

**Interfaces:**
- Consumes: Task 1, Task 2 (`app.tentar_publicar`, `app.tentar_resolver`).
- Produces:
  - `app.colocar_em_observacao(p_usuario uuid, p_regra text, p_detalhe jsonb) returns boolean`: insere o sinal sempre; se a conta não estava em observação, marca `em_observacao = true, observacao_desde = app.agora()` e roda `app.recalcular_problema` em cada problema que ela tocou (relatos e confirmações), em ordem de id. Devolve true se mudou o estado da conta.
  - `app.problemas_tocados(p_usuario uuid) returns setof uuid` (relatos ∪ confirmações, ordenado).
  - `public.admin_liberar(p_usuario uuid) returns int`: tira a observação, grava `liberada_em = app.agora()`; para cada problema tocado (ordem de id, trava a linha), se `pendente` e `relatores_validos >= cfg` chama `app.tentar_publicar`; se `aberto` e `confirmacoes_validas >= cfg` chama `app.tentar_resolver`. Devolve quantos mudaram de status. Erros `nao_encontrado`, `nao_em_observacao`.
  - `public.admin_listar_observacao() returns table(usuario_id uuid, apelido text, conta_criada_em timestamptz, observacao_desde timestamptz, sinais jsonb)`; `sinais` = array de `{regra, criado_em, detalhe}` mais recentes primeiro.
  - `public.admin_banir` redefinido: também zera `em_observacao`.

- [ ] **Step 1: Write the failing tests**
  - Conta A ajudou a publicar (3 relatores); `app.colocar_em_observacao(A, 'rajada', '{}')` → problema volta a `pendente`, pontos de relato/pioneiro dele somem, 1 linha em `sinais_suspeita`.
  - Chamar de novo para A → nova linha de sinal, devolve false, nenhum recálculo extra (eventos inalterados).
  - `admin_liberar(A)` → problema volta a `aberto`, evento `publicado` aparece exatamente 2 vezes no total (o de antes e o de agora) e pontos de relato existem uma vez por relator.
  - Liberar A quando o problema já foi publicado por uma 4ª conta enquanto A estava em observação → nada muda, devolve 0, sem pontos duplicados.
  - Liberar com só contas novas e base suficiente → problema fica `em_analise`, não publica.
  - `admin_banir` de conta em observação → `banido = true, em_observacao = false`.
  - Admin em observação chama `admin_liberar` em si mesmo → funciona.
  - `admin_listar_observacao` devolve A com o sinal; não-admin recebe `sem_permissao`.
  - A conta em observação continua conseguindo relatar normalmente (sem erro).

- [ ] **Step 2: Run tests, verify they fail**
- [ ] **Step 3: Write the migration** (funções acima, grants das RPCs públicas).
- [ ] **Step 4: Run tests, verify they pass** (`npx supabase db reset && npx supabase test db` → `Result: PASS`)
- [ ] **Step 5: Commit** `feat(observacao): entrar, liberar e listar contas em observação`

### Task 4: Regras na hora (rajada e confirmação em massa)

**Files:**
- Create: `estamos-de-olho/supabase/migrations/20261210001500_regras_na_hora.sql`
- Test: `estamos-de-olho/supabase/tests/13_regras_na_hora.test.sql`

**Interfaces:**
- Consumes: Task 3 (`app.colocar_em_observacao`).
- Produces:
  - `app.checar_regras_na_hora(p_usuario uuid) returns void`: chamada no fim de cada ação aceita. Ações contadas só com `criado_em > coalesce(liberada_em, '-infinity')`.
    - Rajada: soma de relatos + vistos + confirmações + contestações do usuário com `criado_em >= agora - obs_rajada_minutos min` ≥ `obs_rajada_acoes` → `colocar_em_observacao(u, 'rajada', {acoes, minutos})`.
    - Confirmação em massa: confirmações do usuário (zeradas inclusive) com `(criado_em at time zone 'America/Sao_Paulo')::date = app.hoje()` ≥ `obs_confirmacoes_dia` → `colocar_em_observacao(u, 'confirmacao_em_massa', {confirmacoes})`.
    - Não faz nada se a conta já está em observação.
  - Chamada inserida no fim de `public.relatar`, `public.eu_tambem_vi`, `public.confirmar_resolucao` e `public.contestar_resolucao` (redefinir com o corpo mais recente de cada um).

- [ ] **Step 1: Write the failing tests** (relógio com `app.agora_teste`)
  - 4 ações em 3 min → não entra; a 5ª em 2 min 59 s → entra, regra `rajada`; a ação foi aceita (devolveu o valor normal).
  - 5 ações espalhadas em 4 min → não entra.
  - Mistura de tipos conta: 2 relatos + 2 vistos + 1 contestação em 3 min → entra.
  - Liberada há 1 min com 5 ações antes da liberação → a próxima ação não recoloca (só 1 depois de `liberada_em`).
  - 5 confirmações no mesmo dia em São Paulo, espaçadas mais de 3 min → entra com `confirmacao_em_massa`; 4 hoje e 1 ontem (23h59 São Paulo) → não entra.
  - A 3ª confirmação que resolveria um problema, vinda da conta que acabou de entrar em observação, não resolve.

- [ ] **Step 2–4:** falhar, implementar, passar (`Result: PASS`).
- [ ] **Step 5: Commit** `feat(observacao): regras de rajada e confirmação em massa`

### Task 5: Varredura a cada 15 min (grupinho e contas em sequência)

**Files:**
- Create: `estamos-de-olho/supabase/migrations/20261210001600_varredura.sql`
- Test: `estamos-de-olho/supabase/tests/14_varredura.test.sql`

**Interfaces:**
- Consumes: Task 3.
- Produces:
  - `app.varrer_suspeitas() returns int` (quantas contas entraram em observação). Só contribuições = relatos e confirmações de resolução, de contas válidas, nos últimos `obs_janela_dias`, depois do `liberada_em` de cada conta.
    - Grupinho: pares (a, b), a < b, com contribuições no mesmo problema a menos de `obs_grupo_minutos` uma da outra, em ≥ `obs_grupo_problemas` problemas distintos → as duas contas, `detalhe = {com: <outra>, problemas: [...]}`.
    - Contas em sequência: grupos de ≥ `obs_seq_contas` perfis com `criado_em` dentro de uma janela de `obs_seq_minutos` que contribuíram no mesmo problema em até 24 h entre a primeira e a última contribuição → todas, `detalhe = {contas: [...], problema: <id>}`.
    - Idempotente: não insere sinal se já existe um da mesma regra para a mesma conta com o mesmo `detalhe->'problemas'`/`detalhe->'problema'`.
  - `cron.schedule('varrer-suspeitas', '*/15 * * * *', 'select app.varrer_suspeitas()')`, com `cron.unschedule` antes (idempotente em `db reset`).

- [ ] **Step 1: Write the failing tests**
  - A e B relatam juntos (5 min de diferença) em 3 problemas → as duas em observação, 1 sinal `grupinho` cada.
  - A e B juntos em 2 problemas → nada. Juntos em 3 mas com 11 min de diferença em um deles → nada.
  - Vistos e contestações não formam grupinho.
  - 3 contas criadas em 8 min relatam o mesmo problema em 6 h → as 3 em observação com `contas_em_sequencia`; criadas em 12 min → nada.
  - Rodar `app.varrer_suspeitas()` duas vezes → a segunda devolve 0 e não cria sinais.
  - Banida não forma par; `cron.job` tem `varrer-suspeitas` uma única vez.

- [ ] **Step 2–4:** falhar, implementar, passar.
- [ ] **Step 5: Commit** `feat(observacao): varredura de grupinho e contas em sequência`

### Task 6: A própria pessoa em observação vê tudo normal

**Files:**
- Create: `estamos-de-olho/supabase/migrations/20261210001700_visao_propria.sql`
- Test: `estamos-de-olho/supabase/tests/15_visao_propria.test.sql`

**Interfaces:**
- Consumes: Task 1.
- Produces: `public.detalhe_problema` e `public.meus_relatos` redefinidos: quando `auth.uid()` está em observação, `relatores_ciclo`, confirmações pendentes e contagem de vistos somam 1 se ela tem a contribuição correspondente; descrições e fotos dela aparecem para ela. Status, mapa e rankings não mudam.

- [ ] **Step 1: Write the failing tests**
  - A (em observação) + B relatam: para A, `relatores_ciclo = 2`; para B e para anon, `= 1`. Status `pendente` para os dois.
  - A confirma resolução de um problema aberto: para A as confirmações pendentes incluem a dele; para C não.
  - A deu "eu também vi": o contador de A soma 1, o de C não.
  - Em `meus_relatos` de A, o problema aparece com a contagem que inclui A.

- [ ] **Step 2–4:** falhar, implementar, passar.
- [ ] **Step 5: Commit** `feat(observacao): contadores normais para quem está em observação`

### Task 7: Tela de admin

**Files:**
- Create: `estamos-de-olho/supabase/migrations/20261210001800_admin_resumo.sql`, `estamos-de-olho/web/src/telas/admin.js`, `estamos-de-olho/web/src/admin.js`, `estamos-de-olho/web/src/admin.test.js`
- Modify: `estamos-de-olho/web/src/api.js`, `estamos-de-olho/web/src/router.js`, `estamos-de-olho/web/src/router.test.js`, `estamos-de-olho/web/src/main.js` (registrar a tela), `estamos-de-olho/web/src/telas/perfil.js`, `estamos-de-olho/web/src/estilo.css`
- Test: `estamos-de-olho/supabase/tests/16_admin_resumo.test.sql`

**Interfaces:**
- Consumes: RPCs das Tasks 2 e 3, `admin_banir`.
- Produces:
  - `public.admin_resumo() returns jsonb`: `null` para quem não é admin (sem erro), senão `{"observacao": int, "em_analise": int}`.
  - `api.js`: `adminResumo()`, `adminListarObservacao()`, `adminLiberar(usuarioId)`, `adminBanir(usuarioId)`, `adminListarEmAnalise()`, `adminDecidirAnalise(problemaId, aprovar)`.
  - `admin.js` (puro): `textoMotivo(regra: string): string` e `textoSinal(sinal: {regra, criado_em, detalhe}): string`.
  - Rota `#/admin` → `{ tela: 'admin', params: {} }`.

- [ ] **Step 1: Write the failing tests**
  - pgTAP: `admin_resumo()` é `null` para usuário comum e para anon; para admin devolve as contagens certas.
  - Vitest `admin.test.js`: `textoMotivo('rajada')` = `'Muitas ações em poucos minutos'`; `'confirmacao_em_massa'` = `'Muitas confirmações de conserto no mesmo dia'`; `'grupinho'` = `'Sempre age junto com a mesma conta'`; `'contas_em_sequencia'` = `'Criada junto com outras contas que agiram no mesmo lugar'`; regra desconhecida = `'Outro motivo'`. `textoSinal` inclui o motivo e a data no formato de `formato.js`.
  - Vitest `router.test.js`: `#/admin` → tela `admin`.

- [ ] **Step 2: Run tests, verify they fail**
- [ ] **Step 3: Implement**
  - Migração com `admin_resumo`.
  - `telas/admin.js` `montar(el, params)` (devolve função de desmontar): chama `adminResumo()`; se `null`, mostra "Esta página é só para administradores." com link para o mapa. Senão, duas seções: **Contas em observação** (apelido, "conta criada há X dias", lista de `textoSinal`, botões **Liberar** e **Banir**, cada um com confirmação "Tem certeza?" antes de chamar) e **Problemas em análise** (categoria, bairro, motivo "Para publicar"/"Para resolver", link `#/p/:id`, botões **Publicar** ou **Resolver** e **Recusar**). Botões desabilitados durante a chamada; depois recarrega as listas. Listas vazias: "Nada para revisar agora."
  - `perfil.js` (`#/eu`): se `adminResumo()` não é `null`, mostra o link "Administração" com o total de pendências entre parênteses quando > 0.
- [ ] **Step 4: Run tests, verify they pass**
  Run: `cd estamos-de-olho && npx supabase test db` e `cd web && npm test && npm run build` → tudo verde.
- [ ] **Step 5: Commit** `feat(observacao): tela de administração`

### Task 8: Turnstile nos formulários de e-mail e README

**Files:**
- Create: `estamos-de-olho/web/src/captcha.js`, `estamos-de-olho/web/src/captcha.test.js`
- Modify: `estamos-de-olho/web/src/telas/entrar.js`, `estamos-de-olho/web/src/erros.js`, `estamos-de-olho/web/.env.example`, `estamos-de-olho/README.md`

**Interfaces:**
- Produces (`captcha.js`):
  - `captchaAtivo(env = import.meta.env): boolean` → `!!env.VITE_TURNSTILE_SITE_KEY`.
  - `montarCaptcha(container: HTMLElement): { token(): Promise<string|null>, reset(): void, destruir(): void }`. Sem chave: `token()` resolve `null` na hora. Com chave: carrega uma vez `https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit`, renderiza com `appearance: 'interaction-only'`; `token()` rejeita com `Error('captcha_indisponivel')` se o script não carregar ou não houver token em 15 s.

- [ ] **Step 1: Write the failing tests** (`captcha.test.js`)
  - `captchaAtivo({})` = false; `captchaAtivo({ VITE_TURNSTILE_SITE_KEY: 'x' })` = true.
  - Sem chave, `montarCaptcha(div).token()` resolve `null` e nenhum `<script>` é inserido.
  - Com chave e `window.turnstile` falso que nunca chama o callback, `token()` rejeita com `captcha_indisponivel` (timers falsos do Vitest).
  - `erros.js`: `mensagemDe('captcha_indisponivel')` = `'Não foi possível verificar que você não é um robô. Confira sua internet e tente de novo.'`; o código de erro do Supabase para captcha inválido (`captcha_failed`) dá a mesma mensagem.

- [ ] **Step 2: Run tests, verify they fail** (`cd estamos-de-olho/web && npm test`)
- [ ] **Step 3: Implement**
  - `entrar.js`: um `montarCaptcha` por formulário de e-mail; passa `options: { captchaToken }` em `signUp`, `signInWithPassword` e `resetPasswordForEmail` quando o token não é `null`; `reset()` depois de cada tentativa; erro de captcha usa `mensagemDe`. O botão do Google não muda.
  - `.env.example`: `# VITE_TURNSTILE_SITE_KEY=` com comentário "chave do site Turnstile; vazio desliga o captcha".
  - README, seção nova "Proteção contra robôs e contas em observação": criar o widget no painel da Cloudflare (grátis), pôr a chave do site no Cloudflare Pages e a secreta em Supabase → Authentication → Bot and Abuse Protection (provider Turnstile); chaves de teste da Cloudflare para desenvolvimento; que o login com Google não usa captcha; como ajustar as chaves `obs_*` por SQL (como postgres) e o que cada uma faz; a tela `#/admin`.
- [ ] **Step 4: Run tests, verify they pass** (`npm test && npm run build`)
- [ ] **Step 5: Commit** `feat(observacao): Turnstile nos formulários de e-mail e README`
