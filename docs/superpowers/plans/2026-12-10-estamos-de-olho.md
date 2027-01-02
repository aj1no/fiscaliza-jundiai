# Estamos de olho — Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Construir o "Estamos de olho", mapa colaborativo e público de problemas de zeladoria de Jundiaí, com regras de validação (3 relatos para publicar, 3 confirmações para resolver) rodando no banco.

**Architecture:** Todas as regras ficam no Supabase: Postgres + PostGIS, com funções RPC `security definer` no schema `public`, funções internas no schema `app`, RLS negando acesso direto às tabelas e views para os rankings. O front é um site estático (Vite + JS puro + Leaflet + supabase-js), instalável como PWA. Os testes de regras usam pgTAP (`supabase test db`) contra o Supabase local. Os módulos puros do front usam Vitest.

**Tech Stack:** Supabase CLI (Docker), Postgres 15 + PostGIS + pg_cron + pgTAP, Node ≥ 20, Vite 6, Vitest 3, Leaflet 1.9, @supabase/supabase-js 2.

**Spec:** `docs/superpowers/specs/2026-12-10-estamos-de-olho-design.md`

## Global Constraints

- Todo o código fica em `estamos-de-olho/` na raiz do repositório. Não tocar no backend Python nem em outros arquivos.
- O repositório tem muitas alterações não commitadas que não são deste trabalho. Em todo commit, use `git add` só com os caminhos da tarefa. **Nunca** use `git add -A`, `git add .` nem `git commit -a`.
- Branch: `feat/estamos-de-olho`. Não fazer push sem pedido do dono.
- Título do app: **Estamos de olho**. Interface 100% em português do Brasil.
- Fuso de "dia" para limites diários e "mês" do ranking: `America/Sao_Paulo`.
- Limiares ficam na tabela `config`, nunca fixos no código: `relatos_para_publicar=3`, `confirmacoes_para_resolver=3`, `raio_agrupamento_m=40`, `raio_presenca_m=150`, `raio_ponto_exato_m=300`, `raio_area_pendente_m=200`, `dias_expirar_pendente=60`, `dias_reabrir=90`, `dias_estorno_confirmacao=30`, `limite_relatos_dia=10`, `limite_vistos_dia=20`, `verificado_relatos=20`, `verificado_dias=30`.
- `relatos_para_publicar` e `confirmacoes_para_resolver` vão **subir com o tempo** (spec §6.3.1). Nenhum código (SQL, front ou teste) pode assumir o valor 3: sempre leia `app.cfg(...)`, e no front use o limiar devolvido pela API. Os testes que dependem do limiar o leem de `app.cfg` ou o fixam explicitamente.
- Distâncias são inclusivas (`<=`), calculadas em `geography` (metros).
- O tempo nas funções vem sempre de `app.agora()`, nunca de `now()` direto, para os testes poderem fixar o relógio.
- O e-mail e o nome do Google nunca saem do banco. A posição do usuário nunca é gravada.
- Erros de regra são `raise exception '<codigo>'` com os códigos da tabela da Tarefa 4. O front traduz o código para uma mensagem.
- Tiles: a URL e a atribuição vêm de config (`VITE_TILE_URL`, `VITE_TILE_ATTRIBUTION`), nunca fixas no código.
- Visual: preto asfalto + amarelo sinalização, como no protótipo https://claude.ai/artifact/J5R6yGe7ztwwa5YnGy2UqQ.

## Review Focus

1. **Virada do dia em São Paulo:** 10 relatos às 23h (horário de SP) bloqueiam o 11º às 23h30, mas um relato às 00h10 do dia seguinte passa, mesmo sendo o mesmo dia em UTC. Teste na Tarefa 4.
2. **Raios exatos:** um relato a exatamente 40 m se junta ao problema e um a 41 m cria outro; um usuário a 150 m pode relatar e a 151 m não. Teste na Tarefa 4.
3. **Pendente visto de longe:** quem está a mais de 300 m nunca recebe o ponto exato de um pendente, nem pelo mapa nem pelo detalhe, e o centro aproximado é estável entre chamadas. Teste na Tarefa 7.
4. **Reenvio após falha de rede:** quem reenvia um relato que já entrou recebe `ja_relatou`, e o front mostra isso como sucesso ("Seu relato já está registrado"), não como erro. Teste na Tarefa 10 (`erros.test.js`).
5. **Apelido repetido com maiúsculas diferentes:** "Ana" e "ana" colidem (`apelido_em_uso`), e apelidos com espaço ou menos de 3 caracteres são recusados (`apelido_invalido`). Teste na Tarefa 8.

---

## Estrutura de arquivos

```
estamos-de-olho/
├─ README.md                         # dev local + deploy (Tarefa 16)
├─ supabase/
│  ├─ config.toml                    # gerado por `supabase init`, ajustado (T1)
│  ├─ migrations/
│  │  ├─ 20261210000100_base.sql             # extensões, schema app, config, app.agora/cfg/hoje (T1)
│  │  ├─ 20261210000200_tabelas.sql          # enums, tabelas, índices, RLS, trigger de perfil (T2)
│  │  ├─ 20261210000300_bairros.sql          # app.bairro_de (T3)
│  │  ├─ 20261210000310_bairros_dados.sql    # gerado pelo script (T3)
│  │  ├─ 20261210000400_relatar.sql          # relatar, problemas_proximos (T4)
│  │  ├─ 20261210000500_resolucao.sql        # confirmar_resolucao, contestar_resolucao (T5)
│  │  ├─ 20261210000600_reabertura.sql       # reabertura e estorno dentro de relatar (T6)
│  │  ├─ 20261210000700_leitura.sql          # eu_tambem_vi, problemas_no_mapa, detalhe_problema, meus_relatos (T7)
│  │  ├─ 20261210000800_contas.sql           # apelido, exclusão, denúncia, admin, ban, expiração (T8)
│  │  ├─ 20261210000900_rankings.sql         # selos, perfil_publico, rankings (T9)
│  │  └─ 20261210001000_storage.sql          # bucket fotos (T9)
│  ├─ tests/
│  │  ├─ _helpers.psql               # helpers incluídos com \ir (não é teste)
│  │  ├─ 00_base.test.sql
│  │  ├─ 01_tabelas_rls.test.sql
│  │  ├─ 02_bairros.test.sql
│  │  ├─ 03_relatar.test.sql
│  │  ├─ 04_resolucao.test.sql
│  │  ├─ 05_reabertura.test.sql
│  │  ├─ 06_leitura.test.sql
│  │  ├─ 07_contas.test.sql
│  │  └─ 08_rankings.test.sql
│  └─ scripts/importar_bairros.mjs   # Overpass → migration de dados (T3)
└─ web/
   ├─ package.json, vite.config.js, index.html, .env.example
   ├─ public/manifest.webmanifest, public/icons/*, public/sw.js
   └─ src/
      ├─ main.js            # monta o shell e o roteador
      ├─ config.js          # lê import.meta.env
      ├─ supabase.js        # cliente
      ├─ api.js             # wrappers das RPCs, lança ErroApp
      ├─ erros.js           # código → mensagem pt-BR
      ├─ geo.js             # distanciaMetros, obterPosicao
      ├─ formato.js         # textos de dias/"há X dias"
      ├─ imagem.js          # dimensoesAlvo, comprimirImagem
      ├─ categorias.js      # lista, rótulos, cores
      ├─ router.js          # rotas por hash
      ├─ estilo.css
      └─ telas/ mapa.js detalhe.js relatar.js ranking.js perfil.js entrar.js apelido.js sobre.js
```

Como rodar (a partir de `estamos-de-olho/`, com o Docker Desktop aberto):
- Banco: `npx supabase start` e depois `npx supabase test db`
- Reaplicar migrations: `npx supabase db reset`
- Front (a partir de `estamos-de-olho/web/`): `npm test` (Vitest) e `npm run dev`

---

### Task 1: Projeto Supabase, base e harness de testes

**Files:**
- Create: `estamos-de-olho/supabase/config.toml` (via `npx supabase init`)
- Create: `estamos-de-olho/supabase/migrations/20261210000100_base.sql`
- Create: `estamos-de-olho/supabase/tests/_helpers.psql`
- Test: `estamos-de-olho/supabase/tests/00_base.test.sql`

**Interfaces:**
- Produces:
  - extensões `postgis`, `pg_cron`, `citext`, `pgtap` (esta só para testes, `create extension if not exists pgtap with schema extensions`)
  - schema `app`, sem acesso para `anon`/`authenticated`
  - tabela `public.config(chave text primary key, valor numeric not null)` com os valores das Global Constraints
  - `app.agora() returns timestamptz`: `coalesce(nullif(current_setting('app.agora_teste', true), '')::timestamptz, now())`
  - `app.cfg(p_chave text) returns numeric` (lança `config_ausente` se a chave não existir)
  - `app.hoje() returns date`: `(app.agora() at time zone 'America/Sao_Paulo')::date`
  - helpers de teste (schema `tests`, criado dentro da transação do teste):
    - `tests.criar_usuario(p_apelido text, p_confirmado bool default true, p_criado_em timestamptz default null) returns uuid`: insere em `auth.users` (com `email_confirmed_at` nulo se não confirmado) e define o apelido do perfil (o perfil existe a partir da Tarefa 2; até lá a função só insere em `auth.users`)
    - `tests.como(p_uid uuid)`: `set local role authenticated` + `set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true)`
    - `tests.como_anon()` e `tests.como_admin_db()` (`reset role`)
    - `tests.em(p_ts timestamptz)`: `set_config('app.agora_teste', p_ts::text, true)`
    - `tests.lat(p_norte_m float8) returns float8`: `-23.1857 + p_norte_m / 111320.0` (longitude fixa `tests.lng() = -46.8978`)

- [ ] **Step 1: Inicializar o projeto**

Run (em `estamos-de-olho/`): `npx supabase init`
Expected: cria `supabase/config.toml`. Em `[db]`, mantenha `major_version = 15` ou maior.

- [ ] **Step 2: Escrever o teste que falha**

```sql
-- 00_base.test.sql
begin;
\ir _helpers.psql
select plan(5);
select has_extension('postgis');
select is(app.cfg('relatos_para_publicar'), 3::numeric);
select throws_ok($$select app.cfg('nao_existe')$$, 'config_ausente');
select tests.em('2026-03-01 02:30+00');
select is(app.hoje(), '2026-02-28'::date, 'dia conta no fuso de São Paulo');
select is(app.agora(), '2026-03-01 02:30+00'::timestamptz);
select * from finish();
rollback;
```

- [ ] **Step 3: Rodar e ver falhar**

Run: `npx supabase start` e depois `npx supabase test db`
Expected: FAIL (schema `app` não existe). Se der erro no `\ir`, o harness não inclui arquivos relativos. Nesse caso, mova os helpers para `supabase/tests/00_helpers.test.sql`, que roda primeiro e cria `tests.*` **fora** de transação com `plan(0)`/`skip`, e registre essa troca no plano.

- [ ] **Step 4: Escrever a migration `20261210000100_base.sql` e os helpers**

- [ ] **Step 5: Rodar e ver passar**

Run: `npx supabase db reset` e depois `npx supabase test db`
Expected: `00_base.test.sql .. ok`

- [ ] **Step 6: Commit**

```bash
git add estamos-de-olho/supabase
git commit -m "feat(estamos-de-olho): projeto supabase, config e harness de testes"
```

---

### Task 2: Tabelas, RLS e perfil automático

**Files:**
- Create: `estamos-de-olho/supabase/migrations/20261210000200_tabelas.sql`
- Test: `estamos-de-olho/supabase/tests/01_tabelas_rls.test.sql`

**Interfaces:**
- Produces (todas em `public`, RLS ligada e **sem policies**, logo `anon`/`authenticated` não leem nem escrevem diretamente; o acesso é só por RPC e views):
  - `type categoria as enum ('buraco','mato_alto','iluminacao','lixo_entulho','calcada','sinalizacao','arvore','vazamento_esgoto','outros')`
  - `type status_problema as enum ('pendente','aberto','resolvido','expirado')`
  - `perfis(id uuid pk, apelido citext unique null, criado_em timestamptz not null, admin bool default false, banido bool default false, excluido bool default false)`. Sem FK para `auth.users`, para o id sobreviver à exclusão da conta. O trigger `after insert on auth.users` cria o perfil com `criado_em = new.created_at`.
  - `bairros(id serial pk, nome text not null, geom geometry(MultiPolygon,4326) null, centro geography(Point,4326) null)`
  - `problemas(id uuid pk default gen_random_uuid(), categoria categoria, ponto geography(Point,4326), bairro_id int null references bairros, status status_problema, criado_em, publicado_em null, resolvido_em null, ciclo_atual int not null default 1, limiar_publicacao int null)` com índice GiST em `ponto`. `limiar_publicacao` = o limiar em vigor quando o problema foi publicado.
  - `ciclos(problema_id uuid, numero int, inicio timestamptz, fim timestamptz null, limiar_resolucao int null, primary key (problema_id, numero))`. `limiar_resolucao` = o limiar em vigor quando o ciclo foi resolvido.
  - `config_historico(id bigserial pk, chave text, valor_antigo numeric, valor_novo numeric, alterado_por uuid null, alterado_em timestamptz)`
  - `relatos(id uuid pk, problema_id uuid, ciclo int, usuario_id uuid references perfis, categoria categoria, ponto geography(Point,4326), descricao text null check (char_length(descricao) <= 500), foto_path text null, oculto bool default false, criado_em, unique (problema_id, ciclo, usuario_id))`
  - `confirmacoes_resolucao(id uuid pk, problema_id, ciclo int, usuario_id, criado_em, zerada_em timestamptz null)` com índice único parcial `(problema_id, ciclo, usuario_id) where zerada_em is null`. Decisão: depois de uma contestação, quem foi zerado pode confirmar de novo.
  - `contestacoes(id uuid pk, problema_id, ciclo int, usuario_id, dia date, criado_em, unique (problema_id, usuario_id, dia))`
  - `vistos(id uuid pk, problema_id, usuario_id, dia date, criado_em, unique (problema_id, usuario_id, dia))`
  - `pontos_lancamentos(id uuid pk, usuario_id, problema_id, ciclo int, tipo text check (tipo in ('relato','pioneiro','confirmacao','estorno_confirmacao')), pontos int, criado_em)`. Índice único parcial `(usuario_id, problema_id, tipo) where tipo in ('relato','pioneiro')` e outro `(usuario_id, problema_id, ciclo, tipo) where tipo in ('confirmacao','estorno_confirmacao')`.
  - `eventos(id bigserial pk, problema_id, ciclo int, tipo text check (tipo in ('relatado','publicado','resolvido','reaberto','contestado','expirado')), criado_em)`
  - `denuncias(id uuid pk, relato_id uuid references relatos, usuario_id, motivo text, criado_em)`
  - `selos(codigo text pk, nome text, descricao text)` com as 6 linhas da spec §7 (`primeiro_relato`, `cacador_buracos`, `olho_no_mato`, `fiscal_do_bairro`, `confirmador`, `pioneiro`)
  - `grant usage on schema public` mantido; `revoke all on all tables in schema public from anon, authenticated`, depois `grant select on config, selos to anon, authenticated`

- [ ] **Step 1: Escrever o teste que falha**

```sql
-- 01_tabelas_rls.test.sql (trecho; plan(7))
select tests.criar_usuario('ana') as ana \gset
select ok(exists(select 1 from perfis where id = :'ana'), 'perfil criado pelo trigger');
select is((select apelido::text from perfis where id = :'ana'), 'ana');
select tests.como_anon();
select throws_ok($$select * from problemas$$, '42501');           -- permission denied
select tests.como(:'ana');
select throws_ok($$insert into relatos(problema_id) values (gen_random_uuid())$$, '42501');
select throws_ok($$select * from pontos_lancamentos$$, '42501');
select is((select count(*) from selos), 6::bigint);
select is((select valor from config where chave = 'raio_agrupamento_m'), 40::numeric);
```

- [ ] **Step 2: Rodar e ver falhar** — `npx supabase test db` → FAIL (`perfis` não existe)
- [ ] **Step 3: Escrever a migration** e atualizar `tests.criar_usuario` para gravar o apelido em `perfis`
- [ ] **Step 4: Rodar e ver passar** — `npx supabase db reset` e depois `npx supabase test db` → tudo ok
- [ ] **Step 5: Commit**

```bash
git add estamos-de-olho/supabase
git commit -m "feat(estamos-de-olho): tabelas, RLS e perfil automático"
```

---

### Task 3: Bairros de Jundiaí

**Files:**
- Create: `estamos-de-olho/supabase/scripts/importar_bairros.mjs`
- Create: `estamos-de-olho/supabase/migrations/20261210000300_bairros.sql`
- Create (gerado): `estamos-de-olho/supabase/migrations/20261210000310_bairros_dados.sql`
- Test: `estamos-de-olho/supabase/tests/02_bairros.test.sql`

**Interfaces:**
- Produces: `app.bairro_de(p_ponto geography) returns int`. Retorna o bairro cujo `geom` contém o ponto. Se nenhum contiver, retorna o bairro com `centro` mais próximo a até 3 km. Se não houver, retorna `null` (o front mostra "Sem bairro").
- Script: `node supabase/scripts/importar_bairros.mjs > supabase/migrations/20261210000310_bairros_dados.sql`. Consulta a Overpass API (`https://overpass-api.de/api/interpreter`) pela área de Jundiaí (relation `boundary=administrative`, `name=Jundiaí`, `admin_level=8`). Busca polígonos `admin_level=10` ou `place=neighbourhood|suburb` (área) e, como reserva, nós `place=neighbourhood|suburb`. Gera `insert into bairros(nome, geom, centro) values (...)` com `ST_Multi(ST_GeomFromGeoJSON(...))` e `centro` no ponto/centróide. Escreve no stderr quantos polígonos e quantos pontos encontrou. Use `User-Agent: estamos-de-olho-import` (genérico, sem dados pessoais).
- Antes de rodar o script, procure dados oficiais da Prefeitura de Jundiaí (portal de dados abertos/GeoJundiaí). Se houver GeoJSON oficial de bairros com licença aberta, adapte o script para lê-lo de um arquivo local e prefira essa fonte. Registre no README qual fonte foi usada e a licença (OSM: ODbL, exige atribuição).

- [ ] **Step 1: Escrever o teste que falha** (cria bairros de teste próprios, independentes dos dados importados)

```sql
-- 02_bairros.test.sql (plan(3))
insert into bairros(nome, geom, centro) values
  ('Teste Centro', ST_Multi(ST_Buffer(ST_SetSRID(ST_MakePoint(-46.8978,-23.1857),4326)::geography, 500)::geometry), null),
  ('Teste Ponto',  null, ST_SetSRID(ST_MakePoint(-46.80,-23.10),4326)::geography);
select is((select nome from bairros where id = app.bairro_de(ST_SetSRID(ST_MakePoint(-46.8978,-23.1857),4326)::geography)), 'Teste Centro');
select is((select nome from bairros where id = app.bairro_de(ST_SetSRID(ST_MakePoint(-46.801,-23.101),4326)::geography)), 'Teste Ponto', 'reserva pelo centro mais próximo');
select is(app.bairro_de(ST_SetSRID(ST_MakePoint(-40,-10),4326)::geography), null, 'longe de tudo: sem bairro');
```

Para o teste não depender dos dados importados, comece com `delete from bairros;` dentro da transação.

- [ ] **Step 2: Rodar e ver falhar** — `npx supabase test db` → FAIL
- [ ] **Step 3: Implementar `app.bairro_de`** na migration `..._300`
- [ ] **Step 4: Escrever o script, rodar e conferir o SQL gerado** — o stderr deve mostrar mais de 20 bairros. Se vier menos, registre no README que a cobertura é parcial.
- [ ] **Step 5: Rodar e ver passar** — `npx supabase db reset` e depois `npx supabase test db` → ok, e `select count(*) from bairros` > 0
- [ ] **Step 6: Commit**

```bash
git add estamos-de-olho/supabase
git commit -m "feat(estamos-de-olho): bairros de Jundiaí e atribuição por geometria"
```

---

### Task 4: `relatar()` — agrupamento, publicação, pontos e limites

**Files:**
- Create: `estamos-de-olho/supabase/migrations/20261210000400_relatar.sql`
- Modify: `estamos-de-olho/supabase/tests/_helpers.psql` (adicionar `tests.relatar_em`)
- Test: `estamos-de-olho/supabase/tests/03_relatar.test.sql`

**Interfaces:**
- Consumes: tabelas da T2, `app.agora/cfg/hoje` (T1), `app.bairro_de` (T3)
- Produces:
  - `public.relatar(p_categoria categoria, p_lat float8, p_lng float8, p_user_lat float8, p_user_lng float8, p_descricao text default null, p_foto_path text default null, p_problema_id uuid default null) returns uuid` (id do problema), com `security definer`, `set search_path = public, app, extensions` e `grant execute to authenticated`
  - `public.problemas_proximos(p_categoria categoria, p_lat float8, p_lng float8, p_user_lat float8, p_user_lng float8) returns table(id uuid, categoria categoria, status status_problema, distancia_m int, criado_em timestamptz)`. Mesma checagem de presença. Retorna problemas pendentes/abertos/resolvidos-há-até-90-dias da categoria a até `raio_presenca_m` do pino, do mais próximo ao mais distante.
  - `app.exigir_usuario_apto() returns uuid`: erros `nao_autenticado`, `email_nao_confirmado` (`auth.users.email_confirmed_at is null`), `sem_apelido`, `conta_banida`, `conta_excluida`
  - `app.exigir_presenca(p_ponto geography, p_user_lat float8, p_user_lng float8)`: erro `fora_do_raio` se a distância for maior que `raio_presenca_m`
  - `app.publicar(p_problema uuid)`: status `aberto`, `publicado_em = app.agora()`, `limiar_publicacao = app.cfg('relatos_para_publicar')`, evento `publicado`, +10 `relato` para cada relator válido ainda sem lançamento e +5 `pioneiro` para o autor do primeiro relato
  - `app.relatores_validos(p_problema uuid, p_ciclo int) returns int`: conta usuários distintos com `not banido`
  - helper `tests.relatar_em(p_uid uuid, p_cat categoria, p_norte_m float8, p_dist_usuario_m float8 default 0) returns uuid`: chama `tests.como(p_uid)` e `relatar` com o pino em `tests.lat(p_norte_m)` e o usuário em `tests.lat(p_norte_m + p_dist_usuario_m)`, depois volta para `tests.como_admin_db()`
- Códigos de erro (lista completa, usada também pelo front): `nao_autenticado`, `email_nao_confirmado`, `sem_apelido`, `conta_banida`, `conta_excluida`, `fora_do_raio`, `limite_diario`, `ja_relatou`, `problema_incompativel`, `nao_encontrado`, `status_invalido`, `ja_confirmou`, `sem_confirmacoes_pendentes`, `ja_contestou_hoje`, `ja_viu_hoje`, `apelido_invalido`, `apelido_em_uso`, `foto_invalida`, `sem_permissao`, `config_ausente`, `config_invalida`

Algoritmo de `relatar` (a ordem importa):
1. `uid := app.exigir_usuario_apto()`, depois `app.exigir_presenca(pino, usuario)`.
2. Limite diário: se o usuário já fez `limite_relatos_dia` relatos com `(criado_em at time zone 'America/Sao_Paulo')::date = app.hoje()`, lança `limite_diario`.
3. `p_foto_path`, se vier, deve começar com `uid::text || '/'`; senão, `foto_invalida`.
4. `perform pg_advisory_xact_lock(hashtext('relatar:' || p_categoria))`, para dois relatos simultâneos não criarem duplicados.
5. Escolha do problema:
   - Se veio `p_problema_id`: o problema precisa ter a mesma categoria e estar em status agrupável; senão, `problema_incompativel`. Ele também precisa estar a até `raio_presenca_m` do usuário (`fora_do_raio`).
   - Senão: pega o problema da mesma categoria, com status `pendente` ou `aberto` (ou `resolvido` com `resolvido_em >= agora - dias_reabrir`, a partir da T6), a até `raio_agrupamento_m` do pino e mais próximo (`order by ST_Distance`).
6. Nenhum problema encontrado: insere o problema (`pendente`, `ponto` = pino, `bairro_id = app.bairro_de(pino)`), o ciclo 1 com `inicio = agora` e o evento `relatado`.
7. Se o usuário já tem relato em `(problema, ciclo_atual)`, lança `ja_relatou`. Senão, insere o relato.
8. Se o problema está `pendente` e `app.relatores_validos(problema, 1) >= relatos_para_publicar`, chama `app.publicar`. Se já está `aberto` e o usuário ainda não tem lançamento `relato` nesse problema, insere +10.
9. Retorna o id do problema.

- [ ] **Step 1: Escrever os testes que falham** (`03_relatar.test.sql`, um usuário por apelido: `a`..`f`, relógio fixo com `tests.em('2026-12-10 15:00+00')`)

```sql
select tests.relatar_em(:'a','buraco',0) as p \gset
select is((select status::text from problemas where id=:'p'), 'pendente');
select is((select inicio from ciclos where problema_id=:'p' and numero=1), '2026-12-10 15:00+00'::timestamptz);
select is(tests.relatar_em(:'b','buraco',40), :'p'::uuid, '40 m exatos agrupa');
select isnt(tests.relatar_em(:'c','buraco',41), :'p'::uuid, '41 m do ponto do problema cria outro');
select isnt(tests.relatar_em(:'c','mato_alto',5), :'p'::uuid, 'categoria diferente cria outro');
select is((select coalesce(sum(pontos),0) from pontos_lancamentos), 0::bigint, 'pendente não dá pontos');
select is(tests.relatar_em(:'d','buraco',10), :'p'::uuid);                       -- 3º relator distinto
select is((select status::text from problemas where id=:'p'), 'aberto');
select is((select publicado_em from problemas where id=:'p'), '2026-12-10 15:00+00'::timestamptz);
select results_eq($$select usuario_id, sum(pontos)::int from pontos_lancamentos group by 1 order by 2 desc, 1$$, ...);
  -- a: 15 (10 + 5 pioneiro), b: 10, d: 10
select is(tests.relatar_em(:'e','buraco',0), :'p'::uuid);
select is((select sum(pontos)::int from pontos_lancamentos where usuario_id=:'e'), 10, 'relato depois de aberto ganha +10 na hora');
select throws_ok(format($$select tests.relatar_em(%L,'buraco',0)$$, :'a'), 'ja_relatou');
select lives_ok(format($$select tests.relatar_em(%L,'lixo_entulho',500,150)$$, :'f'), '150 m de distância pode');
select throws_ok(format($$select tests.relatar_em(%L,'lixo_entulho',900,151)$$, :'f'), 'fora_do_raio');
-- dois candidatos: o mais próximo vence
-- p_problema_id explícito junta; com categoria errada lança problema_incompativel
-- usuário não confirmado → email_nao_confirmado; sem apelido → sem_apelido; tests.como_anon() → nao_autenticado
-- limite diário com virada em SP:
--   tests.em('2026-12-11 02:00+00') (23h SP, dia 10): 10 relatos de :'g' em pontos distantes 500 m entre si → ok
--   tests.em('2026-12-11 02:30+00') 11º → throws 'limite_diario'
--   tests.em('2026-12-11 03:10+00') (00h10 SP, dia 11) → lives_ok
-- foto_path de outro usuário → foto_invalida
```

O relato do `c` a 41 m fica a só 1 m do relato do `b`, mas cria outro problema: a distância é medida até o **ponto do problema** (o do primeiro relato), não até outros relatos. Depois disso, o relato do `d` a 10 m tem dois candidatos (31 m do problema do `c` e 10 m do `p`) e vai para o mais próximo, `p`.

- [ ] **Step 2: Rodar e ver falhar** — `npx supabase test db` → FAIL (`relatar` não existe)
- [ ] **Step 3: Implementar a migration `..._400`** seguindo o algoritmo acima
- [ ] **Step 4: Rodar e ver passar** — `npx supabase db reset` e depois `npx supabase test db` → tudo ok
- [ ] **Step 5: Commit**

```bash
git add estamos-de-olho/supabase
git commit -m "feat(estamos-de-olho): relatar com agrupamento, publicação, pontos e limites"
```

---

### Task 5: Confirmar e contestar resolução

**Files:**
- Create: `estamos-de-olho/supabase/migrations/20261210000500_resolucao.sql`
- Modify: `estamos-de-olho/supabase/tests/_helpers.psql` (`tests.confirmar_em`, `tests.contestar_em`, `tests.problema_aberto`)
- Test: `estamos-de-olho/supabase/tests/04_resolucao.test.sql`

**Interfaces:**
- Consumes: `app.exigir_usuario_apto`, `app.exigir_presenca` (T4)
- Produces:
  - `public.confirmar_resolucao(p_problema_id uuid, p_user_lat float8, p_user_lng float8) returns status_problema`
    - erros: `nao_encontrado`, `status_invalido` (se não estiver `aberto`), `fora_do_raio`, `ja_confirmou` (já existe confirmação não zerada no ciclo atual)
    - ao atingir `confirmacoes_para_resolver` confirmações válidas (não zeradas e de usuário não banido) no ciclo, chama `app.resolver(p_problema)`: status `resolvido`, `resolvido_em = agora`, `ciclos.fim = agora`, `ciclos.limiar_resolucao = app.cfg('confirmacoes_para_resolver')`, evento `resolvido` e +5 `confirmacao` (com `ciclo`) para cada confirmador válido do ciclo
  - `public.contestar_resolucao(p_problema_id uuid, p_user_lat float8, p_user_lng float8) returns void`
    - erros: `nao_encontrado`, `status_invalido`, `fora_do_raio`, `sem_confirmacoes_pendentes` (0 confirmações válidas no ciclo), `ja_contestou_hoje`
    - marca `zerada_em = agora` nas confirmações válidas do ciclo, insere em `contestacoes` (`dia = app.hoje()`) e o evento `contestado`. Não gera pontos.
  - `app.confirmacoes_validas(p_problema uuid, p_ciclo int) returns int`
  - helpers: `tests.problema_aberto(p_cat categoria default 'buraco') returns uuid` (cria 3 usuários e relata até abrir), `tests.confirmar_em(p_uid, p_problema, p_dist_m float8 default 0) returns status_problema` e `tests.contestar_em(p_uid, p_problema, p_dist_m float8 default 0)`
- Decisão da spec: quem relatou pode confirmar a resolução.

- [ ] **Step 1: Escrever os testes que falham**

```sql
select tests.problema_aberto() as p \gset
select is(tests.confirmar_em(:'x',:'p'), 'aberto'::status_problema);
select is(tests.confirmar_em(:'y',:'p'), 'aberto'::status_problema);
select throws_ok(format($$select tests.confirmar_em(%L,%L)$$, :'x', :'p'), 'ja_confirmou');
select lives_ok(format($$select tests.contestar_em(%L,%L)$$, :'z', :'p'));
select is(app.confirmacoes_validas(:'p',1), 0, 'contestação zera');
select throws_ok(format($$select tests.contestar_em(%L,%L)$$, :'z', :'p'), 'sem_confirmacoes_pendentes');
-- x, y e w confirmam de novo (x e y podem, porque foram zerados) → 'resolvido'
select is((select status::text from problemas where id=:'p'), 'resolvido');
select ok((select fim is not null from ciclos where problema_id=:'p' and numero=1));
select is((select count(*) from pontos_lancamentos where tipo='confirmacao' and problema_id=:'p'), 3::bigint, 'só as 3 válidas ganham +5');
-- relator do problema pode confirmar (lives_ok)
-- confirmar em pendente → status_invalido; a 151 m → fora_do_raio
-- contestar 2x no mesmo dia (com nova confirmação entre elas) → ja_contestou_hoje; no dia seguinte → ok
```

- [ ] **Step 2: Rodar e ver falhar**
- [ ] **Step 3: Implementar**
- [ ] **Step 4: Rodar e ver passar** — `npx supabase db reset` e depois `npx supabase test db`
- [ ] **Step 5: Commit** — `git add estamos-de-olho/supabase` e depois `git commit -m "feat(estamos-de-olho): confirmar e contestar resolução"`

---

### Task 6: Reabertura, ciclos e estorno

**Files:**
- Create: `estamos-de-olho/supabase/migrations/20261210000600_reabertura.sql` (`create or replace function public.relatar` com o passo de reabertura)
- Test: `estamos-de-olho/supabase/tests/05_reabertura.test.sql`

**Interfaces:**
- Consumes: `relatar` (T4), `confirmar_resolucao` (T5)
- Produces:
  - em `relatar`: problemas `resolvido` com `resolvido_em >= agora - dias_reabrir` entram no agrupamento. Um relato sobre um deles: `ciclo_atual += 1`, novo `ciclos(numero, inicio = agora)`, status `aberto`, `resolvido_em = null`, evento `reaberto` e relato gravado no novo ciclo. Se `agora - resolvido_em <= dias_estorno_confirmacao`, cada lançamento `confirmacao` do ciclo anterior recebe um `estorno_confirmacao` de -5 (mesmo `ciclo`). +10 para o reabridor só se ele nunca teve lançamento `relato` nesse problema.
  - `app.dias_aberto(p_problema uuid) returns int`: `floor(sum(coalesce(fim, app.agora()) - inicio) / 1 dia)` sobre todos os ciclos
  - `app.duracoes_resolucao`: não é função. Os rankings (T9) leem `ciclos where fim is not null`.

- [ ] **Step 1: Escrever os testes que falham**

```sql
-- relógio: aberto em 2026-01-01, resolvido em 2026-01-11 (10 dias)
-- tests.em('2026-01-31') relato do :'a' (que já relatou no ciclo 1) no mesmo ponto
select is((select status::text from problemas where id=:'p'), 'aberto', 'um relato reabre');
select is((select ciclo_atual from problemas where id=:'p'), 2);
select is((select count(*) from eventos where problema_id=:'p' and tipo='reaberto'), 1::bigint);
select is((select sum(pontos)::int from pontos_lancamentos where tipo like '%confirmacao' and problema_id=:'p'), 0, 'reaberto em 20 dias estorna os +5');
select is((select sum(pontos)::int from pontos_lancamentos where usuario_id=:'a'), 15, 'reabrir não rende pontos de novo');
-- tests.em('2026-02-10'): dias_aberto = 10 (ciclo 1) + 10 (ciclo 2 até agora) = 20
select is(app.dias_aberto(:'p'), 20);
-- outro problema resolvido em 2026-01-11 e relatado em 2026-03-01 (49 dias): reabre e NÃO estorna (> 30)
-- outro resolvido em 2026-01-11 e relatado em 2026-04-15 (94 dias): cria problema NOVO pendente
```

- [ ] **Step 2: Rodar e ver falhar**
- [ ] **Step 3: Implementar**
- [ ] **Step 4: Rodar e ver passar** — `npx supabase db reset` e depois `npx supabase test db` (os testes das T4/T5 continuam passando)
- [ ] **Step 5: Commit** — `git add estamos-de-olho/supabase` e depois `git commit -m "feat(estamos-de-olho): reabertura em ciclos e estorno de confirmações"`

---

### Task 7: Leitura — mapa, detalhe, "eu também vi", meus relatos

**Files:**
- Create: `estamos-de-olho/supabase/migrations/20261210000700_leitura.sql`
- Test: `estamos-de-olho/supabase/tests/06_leitura.test.sql`

**Interfaces:**
- Consumes: `app.dias_aberto` (T6), `app.relatores_validos` (T4), `app.confirmacoes_validas` (T5)
- Produces (todas `security definer`; `problemas_no_mapa` e `detalhe_problema` com `grant execute to anon, authenticated`; as outras só para `authenticated`):
  - `public.eu_tambem_vi(p_problema_id uuid) returns int` (total de pessoas distintas que viram). Exige login (`nao_autenticado`). Só vale para `aberto` (qualquer logado) ou `pendente`; senão, `status_invalido`. Limites: `ja_viu_hoje` e `limite_diario` (`limite_vistos_dia`). Não exige presença e não gera pontos.
  - `app.centro_aproximado(p_id uuid, p_ponto geography) returns geography`: `ST_Project(p_ponto, d, az)`, com `d` entre 0 e 100 m e `az` entre 0 e 2π, ambos tirados de `md5(p_id::text)`. É determinístico, e o ponto verdadeiro sempre cai dentro do círculo de 200 m.
  - `app.ponto_visivel(p_status, p_ponto, p_user_lat, p_user_lng) returns bool`: verdadeiro se não for pendente, ou se a posição do usuário foi informada e está a até `raio_ponto_exato_m`
  - `public.problemas_no_mapa(p_user_lat float8 default null, p_user_lng float8 default null, p_categorias categoria[] default null, p_status text default null) returns table(id uuid, categoria categoria, status status_problema, lat float8, lng float8, aproximado bool, raio_m int, dias_aberto int, relatores int, vistos int)`
    - `p_status`: `'abertos'`, `'resolvidos'` ou null (abertos + resolvidos + pendentes, estes só para `authenticated`). `expirado` nunca aparece.
    - pendente fora do raio: `lat/lng` do centro aproximado, `aproximado = true`, `raio_m = raio_area_pendente_m`
  - `problemas_no_mapa` também devolve `limiar_publicacao int` = o limiar atual (`app.cfg`) para pendentes e o gravado no problema para os demais
  - `public.detalhe_problema(p_id uuid, p_user_lat float8 default null, p_user_lng float8 default null) returns jsonb` com as chaves: `id, categoria, status, bairro, lat, lng, aproximado, raio_m, criado_em, publicado_em, resolvido_em, dias_aberto, relatores_total, relatores_ciclo, limiar_publicacao (como no mapa), limiar_resolucao (atual, para o ciclo em aberto), confirmacoes_pendentes, vistos_total, visto_ultimo, fotos ([{relato_id, path}]), descricoes ([{relato_id, texto, apelido, criado_em}]), linha_do_tempo ([{tipo, em}] por ordem de data), ja_relatei_ciclo, ja_confirmei, pode_contestar_hoje`
    - `nao_encontrado` para expirado, para id inexistente e para pendente visto por `anon`
    - pendente: `fotos = []` e `descricoes = []` sempre. Relatos `oculto` nunca aparecem. O apelido de conta excluída aparece como "conta excluída".
  - `public.meus_relatos() returns table(problema_id uuid, categoria categoria, status status_problema, relatado_em timestamptz, ciclo int)`

- [ ] **Step 1: Escrever os testes que falham**

```sql
-- pendente do :'a' no ponto 0; :'b' consulta de 301 m e de 300 m
select is((select aproximado from problemas_no_mapa(tests.lat(301), tests.lng()) where id=:'p'), true);
select isnt((select lat from problemas_no_mapa(tests.lat(301), tests.lng()) where id=:'p'), tests.lat(0));
select is((select lat from problemas_no_mapa(tests.lat(301), tests.lng()) where id=:'p'),
          (select lat from problemas_no_mapa(tests.lat(301), tests.lng()) where id=:'p'), 'centro aproximado é estável');
select ok((select ST_DWithin(ST_SetSRID(ST_MakePoint(lng,lat),4326)::geography, (select ponto from problemas where id=:'p'), 100)
           from problemas_no_mapa(tests.lat(301), tests.lng()) where id=:'p'), 'ponto real dentro do círculo');
select is((select aproximado from problemas_no_mapa(tests.lat(300), tests.lng()) where id=:'p'), false);
select is((detalhe_problema(:'p', tests.lat(301), tests.lng()))->>'aproximado', 'true');
select is(jsonb_array_length(detalhe_problema(:'p', tests.lat(0), tests.lng())->'fotos'), 0, 'pendente sem fotos');
-- anon: problemas_no_mapa() não traz o pendente; detalhe_problema(:'p') → nao_encontrado
-- anon vê aberto com aproximado = false
-- filtros: p_categorias, p_status='resolvidos'
-- eu_tambem_vi: retorna 1, depois 2 com outro usuário; o mesmo usuário no mesmo dia → ja_viu_hoje; anon → nao_autenticado
-- 21º visto do dia → limite_diario
-- linha_do_tempo de um problema aberto: ['relatado','publicado']
-- relato oculto não aparece em descricoes
```

- [ ] **Step 2: Rodar e ver falhar**
- [ ] **Step 3: Implementar**
- [ ] **Step 4: Rodar e ver passar** — `npx supabase db reset` e depois `npx supabase test db`
- [ ] **Step 5: Commit** — `git add estamos-de-olho/supabase` e depois `git commit -m "feat(estamos-de-olho): leitura do mapa e detalhe com privacidade de pendentes"`

---

### Task 8: Contas, moderação e expiração

**Files:**
- Create: `estamos-de-olho/supabase/migrations/20261210000800_contas.sql`
- Test: `estamos-de-olho/supabase/tests/07_contas.test.sql`

**Interfaces:**
- Produces:
  - `public.definir_apelido(p_apelido text) returns void`. Exige login, mas não exige apelido nem e-mail confirmado. Valida `^[[:alnum:]_.-]{3,20}$` (aceita acentos no locale UTF-8); se falhar, `apelido_invalido`. Colisão sem diferenciar maiúsculas (citext) dá `apelido_em_uso`. Pode trocar o apelido depois.
  - `public.excluir_minha_conta() returns void`: perfil com `excluido = true` e `apelido = null`, depois `delete from auth.users where id = auth.uid()`. Relatos, confirmações e lançamentos ficam. A função pertence a `postgres`.
  - `public.denunciar(p_relato_id uuid, p_motivo text) returns void`: exige login. `motivo` com até 300 caracteres.
  - `public.admin_ocultar_relato(p_relato_id uuid) returns void` e `public.admin_banir(p_usuario uuid) returns void`: só para `perfis.admin`; senão, `sem_permissao`
  - `app.recalcular_problema(p_problema uuid)`:
    - `aberto` com `ciclo_atual = 1` e `relatores_validos(p,1) < limiar`: volta a `pendente`, `publicado_em = null`, apaga os lançamentos `relato`/`pioneiro` do problema e apaga o evento `publicado`.
    - `resolvido` com `confirmacoes_validas(p, ciclo_atual) < limiar`: volta a `aberto`, `resolvido_em = null`, `ciclos.fim = null` e apaga os lançamentos `confirmacao` desse ciclo.
    - Decisão: a reabertura (ciclo > 1) causada por um banido **não** é desfeita.
  - `admin_banir`: `banido = true`, apaga todos os lançamentos do usuário e chama `app.recalcular_problema` para cada problema em que ele relatou ou confirmou
  - `app.expirar_pendentes() returns int`: pendentes com `criado_em < agora - dias_expirar_pendente` passam a `expirado` e ganham evento `expirado`. Retorna quantos expirou. Agendamento: `select cron.schedule('expirar-pendentes', '15 6 * * *', 'select app.expirar_pendentes()')` (03h15 em SP).
  - Admin: o dono marca `perfis.admin = true` pelo painel do Supabase (documentado no README da T16).
  - `public.admin_definir_limiar(p_chave text, p_valor int) returns int` (spec §6.3.1): só admin (`sem_permissao`). `p_chave` só pode ser `relatos_para_publicar` ou `confirmacoes_para_resolver`, e `p_valor` precisa estar entre 2 e 50; senão, `config_invalida` (código novo: incluir na lista da T4 e em `erros.js`). Grava em `config_historico` e atualiza `config`. Depois reavalia na hora: para `relatos_para_publicar`, publica todo pendente não expirado com `relatores_validos(p,1) >= novo`; para `confirmacoes_para_resolver`, resolve todo aberto com `confirmacoes_validas(p, ciclo_atual) >= novo`. Retorna quantos problemas mudaram de status. Problemas já abertos ou resolvidos nunca voltam atrás.
  - `app.recalcular_problema` (ban) compara com o limiar **gravado** (`limiar_publicacao` / `limiar_resolucao`), não com o atual, para que subir o limiar depois não desfaça publicações antigas.

- [ ] **Step 1: Escrever os testes que falham**

```sql
select tests.como(:'novo');
select lives_ok($$select definir_apelido('Ana')$$);
-- outro usuário: definir_apelido('ana') → apelido_em_uso; 'a b' → apelido_invalido; 'ab' → apelido_invalido; 'joão_1' → ok
-- excluir_minha_conta: perfil.apelido null, excluido true, auth.users sem a linha, relatos dele ainda contam (status do problema não muda)
-- admin_banir por não admin → sem_permissao
-- problema aberto por a,b,c; banir c → volta a pendente; pontos de a e b somem
-- problema resolvido por x,y,z; banir z → volta a aberto; lançamentos de confirmacao do ciclo somem
-- pendente criado há 61 dias → expirar_pendentes() = 1, status expirado; há 59 dias → continua
-- expirado não absorve relatos: novo relato no mesmo ponto cria outro problema
-- admin_ocultar_relato → relato some de detalhe_problema.descricoes
select ok(exists(select 1 from cron.job where jobname = 'expirar-pendentes'));
-- limiares crescentes:
--   pendente P1 com 2 relatores e aberto P2 com 3; admin_definir_limiar('relatos_para_publicar', 5) → 0 mudanças;
--   P2 continua aberto com limiar_publicacao = 3; P1 precisa de 5 (3º e 4º relatos não publicam, o 5º publica com limiar_publicacao = 5)
--   pendente P3 com 4 relatores sob limiar 5; admin_definir_limiar(..., 4) → retorna 1, P3 aberto com limiar_publicacao = 4
--   confirmações: aberto com 2 confirmações; limiar de resolução 3 → 5: a 3ª não resolve, a 5ª resolve com ciclos.limiar_resolucao = 5
--   baixar para 2 com um aberto que tem 2 confirmações válidas → resolvido na hora
--   config_historico tem uma linha por mudança (valor antigo, novo, quem)
--   não admin → sem_permissao; valor 1 ou 51 → config_invalida; chave 'raio_presenca_m' → config_invalida
--   ban depois de subir o limiar: problema publicado com 3 e limiar atual 5, banir 1 relator (sobram 2 < 3) → volta a pendente; com 4 relatores, banir 1 (sobram 3 >= 3 gravado) → continua aberto
```

- [ ] **Step 2: Rodar e ver falhar**
- [ ] **Step 3: Implementar**
- [ ] **Step 4: Rodar e ver passar** — `npx supabase db reset` e depois `npx supabase test db`
- [ ] **Step 5: Commit** — `git add estamos-de-olho/supabase` e depois `git commit -m "feat(estamos-de-olho): apelido, exclusão de conta, moderação, ban e expiração"`

---

### Task 9: Selos, perfil público, rankings e storage de fotos

**Files:**
- Create: `estamos-de-olho/supabase/migrations/20261210000900_rankings.sql`
- Create: `estamos-de-olho/supabase/migrations/20261210001000_storage.sql`
- Test: `estamos-de-olho/supabase/tests/08_rankings.test.sql`

**Interfaces:**
- Produces (views com o dono `postgres` e sem `security_invoker`, então leem as tabelas protegidas; `grant select to anon, authenticated`):
  - `app.selos_usuario` (view interna) `(usuario_id uuid, selo text)`, derivada dos lançamentos de usuários não banidos:
    - `primeiro_relato`: pelo menos 1 lançamento `relato`
    - `cacador_buracos` / `olho_no_mato`: pelo menos 10 lançamentos `relato` em problemas `buraco` / `mato_alto`
    - `fiscal_do_bairro`: pelo menos 10 lançamentos `relato` com o mesmo `bairro_id`
    - `confirmador`: `count(confirmacao) - count(estorno_confirmacao) >= 10`
    - `pioneiro`: pelo menos 10 lançamentos `pioneiro`
  - `public.perfil_publico(id uuid, apelido text, criado_em timestamptz, pontos int, verificado bool, selos text[])`. Exclui banidos e excluídos. `verificado` = pelo menos `verificado_relatos` lançamentos `relato` e conta com `criado_em <= agora - verificado_dias`. Nunca expõe `bairro_id`.
  - `public.ranking_cidadaos(id uuid, apelido text, pontos_total int, pontos_mes int, verificado bool)`. `pontos_mes` = lançamentos do mês corrente no fuso de SP. Só aparecem perfis com apelido.
  - `public.ranking_bairros(bairro text, abertos int, mais_antigo_dias int, tempo_medio_resolucao_dias numeric(6,1), ciclos_resolvidos int)`. Considera problemas `aberto`/`resolvido`. O tempo médio usa os ciclos com `fim` (spec §6.3). Problemas sem bairro entram como `'Sem bairro'`.
  - `public.ranking_categorias(categoria categoria, abertos int, mais_antigo_dias int, tempo_medio_resolucao_dias numeric(6,1), ciclos_resolvidos int)`
  - Storage: bucket `fotos`, `public = true`, `file_size_limit = 2097152`, `allowed_mime_types = '{image/jpeg}'`. Policy de insert em `storage.objects` para `authenticated`: `bucket_id = 'fotos' and (storage.foldername(name))[1] = auth.uid()::text`. Sem update nem delete para usuários.

- [ ] **Step 1: Escrever os testes que falham**

```sql
-- problema A (bairro 'Teste') aberto em 2026-01-01, resolvido em 2026-01-11 → 10 dias; reaberto em 2026-02-01, resolvido em 2026-02-05 → 4 dias
select is((select tempo_medio_resolucao_dias from ranking_bairros where bairro='Teste'), 7.0::numeric(6,1));
select is((select ciclos_resolvidos from ranking_bairros where bairro='Teste'), 2);
-- pontos: o pioneiro tem 15 no ranking_cidadaos; com tests.em no mês seguinte, pontos_mes = 0 e pontos_total = 15
-- verificado: usuário com 20 relatos confirmados e conta de 29 dias → false; com 30 dias → true
-- selos: 10 buracos confirmados → 'cacador_buracos' em perfil_publico.selos; 9 → não
-- confirmador com 10 confirmações e 1 estorno → sem selo
-- banido some do ranking_cidadaos
-- anon consegue select em ranking_bairros e perfil_publico; não consegue em app.selos_usuario
select ok(exists(select 1 from storage.buckets where id='fotos' and public));
```

- [ ] **Step 2: Rodar e ver falhar**
- [ ] **Step 3: Implementar**
- [ ] **Step 4: Rodar e ver passar** — `npx supabase db reset` e depois `npx supabase test db`
- [ ] **Step 5: Commit** — `git add estamos-de-olho/supabase` e depois `git commit -m "feat(estamos-de-olho): selos, rankings e bucket de fotos"`

---

### Task 10: Front — esqueleto, módulos puros e shell

**Files:**
- Create: `estamos-de-olho/web/package.json`, `vite.config.js`, `index.html`, `.env.example`, `src/main.js`, `src/config.js`, `src/supabase.js`, `src/api.js`, `src/erros.js`, `src/geo.js`, `src/formato.js`, `src/categorias.js`, `src/router.js`, `src/estilo.css`
- Test: `estamos-de-olho/web/src/*.test.js`

**Interfaces:**
- Produces:
  - `config.js`: `export const config = { supabaseUrl, supabaseAnonKey, tileUrl, tileAttribution, centro: [-23.1857, -46.8978], zoom: 13 }`, lido de `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_TILE_URL` (padrão `https://tile.openstreetmap.org/{z}/{x}/{y}.png`) e `VITE_TILE_ATTRIBUTION` (padrão `© OpenStreetMap`)
  - `supabase.js`: `export const supabase = createClient(...)`
  - `erros.js`: `class ErroApp extends Error { codigo }`, `mensagemDe(codigo: string) → string` (pt-BR, um texto por código da T4, mais `sem_gps`, `gps_negado` e `desconhecido`) e `ehSucessoEquivalente(codigo) → bool` (verdadeiro para `ja_relatou` e `ja_viu_hoje`)
  - `api.js`: uma função por RPC, `relatar({categoria, lat, lng, userLat, userLng, descricao, fotoPath, problemaId})`, `problemasProximos`, `confirmarResolucao`, `contestarResolucao`, `euTambemVi`, `problemasNoMapa({userLat, userLng, categorias, status})`, `detalheProblema(id, pos)`, `meusRelatos`, `definirApelido`, `excluirMinhaConta`, `denunciar`, `rankingBairros`, `rankingCategorias`, `rankingCidadaos({mes})`, `perfilPublico(id)`, `meuPerfil()`. Cada erro do Supabase vira `ErroApp(codigo)` (o código vem de `error.message`) e retorna os dados já desembrulhados.
  - `geo.js`: `distanciaMetros(a: {lat,lng}, b: {lat,lng}) → number` (haversine, R = 6371008.8) e `obterPosicao({timeoutMs = 15000}) → Promise<{lat,lng,precisao}>` (rejeita com `ErroApp('gps_negado')` se a permissão for negada e `ErroApp('sem_gps')` nos outros casos)
  - `formato.js`: `textoDiasAberto(n) → 'aberto há 1 dia' | 'aberto há N dias' | 'aberto hoje'`, `textoHa(data, agora = new Date()) → 'hoje' | 'há 1 dia' | 'há N dias'` e `textoVistos(total, ultimo) → 'visto por N pessoas · última vez há X dias'` (singular "visto por 1 pessoa")
  - `categorias.js`: `CATEGORIAS: Array<{id, rotulo, cor, icone}>`, com os 9 ids do enum e os rótulos da spec §6.2, e `categoria(id)`
  - `router.js`: `rotear(hash) → {tela: string, params: object}` para `#/` e `#/mapa` (`mapa`), `#/p/:id` (`detalhe`), `#/relatar`, `#/ranking`, `#/ranking/:aba` (`bairros|categorias|cidadaos`), `#/eu`, `#/u/:id` (`perfil`), `#/entrar`, `#/apelido` e `#/sobre`; qualquer outro hash vira `mapa`. Também `iniciarRoteador(telas, elemento)`: escuta `hashchange` e chama `telas[tela].montar(elemento, params)`, que devolve uma função de desmontagem.
  - Shell (`index.html` + `main.js`): cabeçalho com "Estamos de olho" e o botão Entrar/apelido, `<main id="tela">` e a barra inferior Mapa · Ranking · Eu. Uma tela sem módulo mostra "Em construção".
  - Estilo: fundo `#141414`, texto `#f2f2f2` e destaque `#FFCC00` (amarelo sinalização). Áreas de toque com pelo menos 44 px.

- [ ] **Step 1: Criar o projeto** — `npm create vite@latest web -- --template vanilla` em `estamos-de-olho/`, depois `npm i leaflet @supabase/supabase-js` e `npm i -D vitest`. Adicione `"test": "vitest run"`.
- [ ] **Step 2: Escrever os testes que falham**

```js
// geo.test.js
expect(Math.round(distanciaMetros({lat:-23.1857,lng:-46.8978},{lat:-23.1857+150/111320,lng:-46.8978}))).toBe(150)
// obterPosicao com navigator.geolocation mockado: erro code 1 → rejeita ErroApp com codigo 'gps_negado'; code 3 → 'sem_gps'; sem navigator.geolocation → 'sem_gps'
// formato.test.js
expect(textoDiasAberto(0)).toBe('aberto hoje'); expect(textoDiasAberto(1)).toBe('aberto há 1 dia'); expect(textoDiasAberto(147)).toBe('aberto há 147 dias')
expect(textoVistos(1, ontem)).toBe('visto por 1 pessoa · última vez há 1 dia')
// router.test.js
expect(rotear('#/p/abc')).toEqual({tela:'detalhe', params:{id:'abc'}}); expect(rotear('#/xyz')).toEqual({tela:'mapa', params:{}})
expect(rotear('#/ranking/cidadaos')).toEqual({tela:'ranking', params:{aba:'cidadaos'}})
// erros.test.js
expect(ehSucessoEquivalente('ja_relatou')).toBe(true); expect(mensagemDe('ja_relatou')).toBe('Seu relato já está registrado.')
expect(mensagemDe('codigo_que_nao_existe')).toBe(mensagemDe('desconhecido'))
// cada código listado na Tarefa 4 tem mensagem própria (não cai em 'desconhecido')
// categorias.test.js: 9 categorias, ids iguais ao enum, cores distintas
```

- [ ] **Step 3: Rodar e ver falhar** — `npm test` → FAIL
- [ ] **Step 4: Implementar os módulos e o shell**
- [ ] **Step 5: Rodar e ver passar** — `npm test` → tudo verde. `npm run dev` abre o shell com as três abas.
- [ ] **Step 6: Commit** — `git add estamos-de-olho/web` (confira que `node_modules` e `.env` estão no `.gitignore` de `web/`) e depois `git commit -m "feat(estamos-de-olho): esqueleto do front, roteador e módulos puros"`

---

### Task 11: Entrar, cadastrar e escolher apelido

**Files:**
- Create: `estamos-de-olho/web/src/telas/entrar.js`, `src/telas/apelido.js`, `src/sessao.js`
- Test: `estamos-de-olho/web/src/sessao.test.js`

**Interfaces:**
- Consumes: `supabase`, `api.definirApelido`, `api.meuPerfil`
- Produces:
  - `sessao.js`: `estadoSessao() → {usuario, perfil}` e `aoMudarSessao(cb)`. Também `proximaRota({usuario, perfil}, rotaPedida) → string`: sem usuário e rota que exige login (`relatar`, `eu`, `apelido`) → `#/entrar`; usuário sem apelido → `#/apelido`; senão, a rota pedida.
  - `entrar.js`: botão "Entrar com Google" (`signInWithOAuth({provider:'google', options:{redirectTo: location.origin}})`), formulário de e-mail/senha com abas Entrar e Criar conta (`signUp` com `emailRedirectTo`), "Esqueci a senha" (`resetPasswordForEmail`) e a tela de nova senha quando chega o evento `PASSWORD_RECOVERY`. Depois do cadastro mostra "Enviamos um link de confirmação para seu e-mail."
  - `apelido.js`: campo com a regra `3–20 letras, números, _ . -`, erro traduzido por `mensagemDe`, e texto avisando que o apelido é público
- Configuração local: em `supabase/config.toml`, `[auth] site_url = "http://localhost:5173"`, `additional_redirect_urls`, `[auth.email] enable_confirmations = true` e `[auth.external.google] enabled = true` com `client_id = "env(GOOGLE_CLIENT_ID)"` e `secret = "env(GOOGLE_CLIENT_SECRET)"`

- [ ] **Step 1: Escrever o teste que falha** — `proximaRota`: sem usuário e `relatar` → `#/entrar`; sem usuário e `mapa` → `#/mapa`; usuário com `perfil.apelido` nulo e `mapa` → `#/apelido`; usuário completo e `eu` → `#/eu`
- [ ] **Step 2: Rodar e ver falhar** — `npm test`
- [ ] **Step 3: Implementar**
- [ ] **Step 4: Rodar e ver passar** — `npm test` → verde. Teste manual: criar conta por e-mail, abrir o link no Mailpit (http://localhost:54324), escolher o apelido e ver o apelido no cabeçalho.
- [ ] **Step 5: Commit** — `git add estamos-de-olho/web estamos-de-olho/supabase/config.toml` e depois `git commit -m "feat(estamos-de-olho): login Google/e-mail e escolha de apelido"`

---

### Task 12: Tela do mapa

**Files:**
- Create: `estamos-de-olho/web/src/telas/mapa.js`, `src/marcadores.js`
- Test: `estamos-de-olho/web/src/marcadores.test.js`

**Interfaces:**
- Consumes: `api.problemasNoMapa`, `geo.obterPosicao`, `CATEGORIAS`, `config.tileUrl`
- Produces:
  - `marcadores.js`: `estiloMarcador(problema) → {tipo: 'pino'|'area', cor, opacidade, raio_m?}`. Pendente aproximado vira `area` (círculo de `raio_m`, tracejado e apagado). Pendente exato vira `pino` com opacidade 0.5. `resolvido` vira `pino` com a cor da categoria e opacidade 0.6. `aberto` vira `pino` cheio.
  - `mapa.js`: mapa Leaflet centrado em Jundiaí. Tenta `obterPosicao()` sem bloquear; com a posição, mostra o ponto do usuário e repassa a posição para `problemasNoMapa`. Filtro de categoria (multiseleção) e alternância Todos/Abertos/Resolvidos. Toque no pino ou na área abre `#/p/:id`. O botão flutuante "+" vai para `#/relatar`. O selo "aguardando confirmação (n/L)" no popup aparece só para pendentes, com `L = limiar_publicacao` vindo da API (nunca fixo em 3). Exporte `textoAguardando(relatores, limiar)` em `formato.js`, com o teste `textoAguardando(2, 5) === 'aguardando confirmação (2/5)'`. Recarrega ao voltar para a tela.

- [ ] **Step 1: Escrever o teste que falha** — os quatro casos de `estiloMarcador` acima
- [ ] **Step 2: Rodar e ver falhar**
- [ ] **Step 3: Implementar**
- [ ] **Step 4: Rodar e ver passar** — `npm test`. Teste manual com dados criados via SQL no Supabase local: anônimo não vê pendentes; logado longe vê o círculo; logado com posição simulada perto (DevTools > Sensors) vê o pino.
- [ ] **Step 5: Commit** — `git add estamos-de-olho/web` e depois `git commit -m "feat(estamos-de-olho): tela do mapa com filtros e pendentes aproximados"`

---

### Task 13: Detalhe do problema

**Files:**
- Create: `estamos-de-olho/web/src/telas/detalhe.js`, `src/acoes.js`
- Test: `estamos-de-olho/web/src/acoes.test.js`

**Interfaces:**
- Consumes: `api.detalheProblema`, `api.euTambemVi`, `api.confirmarResolucao`, `api.contestarResolucao`, `api.denunciar`, `geo`, `formato`
- Produces:
  - `acoes.js`: `acoesVisiveis(detalhe, {logado, distanciaM, raioPresencaM = 150}) → string[]`, um subconjunto ordenado de `['relatar','vi','resolvido','contestar','compartilhar']`:
    - `compartilhar` sempre aparece
    - `relatar` aparece se logado, status diferente de `expirado`, `!ja_relatei_ciclo` (ou status `resolvido`) e `distanciaM <= raio`
    - `vi` aparece se logado e o status for `aberto` ou `pendente`
    - `resolvido` aparece se logado, status `aberto`, `!ja_confirmei` e `distanciaM <= raio`
    - `contestar` aparece se logado, status `aberto`, `confirmacoes_pendentes` entre 1 e `limiar_resolucao` − 1, `pode_contestar_hoje` e `distanciaM <= raio`
    - sem posição (`distanciaM == null`), as ações que exigem presença somem e aparece a dica "Ative a localização para relatar ou confirmar"
  - `detalhe.js`: categoria, bairro, `textoDiasAberto`, "confirmado por N pessoas", `textoVistos`, fotos (URL pública do bucket `fotos`) e descrições, cada uma com botão "denunciar" que chama `api.denunciar(relato_id, motivo)` (motivo com até 300 caracteres), linha do tempo com rótulos pt-BR, minimapa e os botões de `acoesVisiveis`. "Relatar este também" vai para `#/relatar?problema=<id>`. Compartilhar usa `navigator.share` e, sem ele, copia o link `location.origin + '/#/p/' + id`. Erros com `ehSucessoEquivalente` aparecem como confirmação, não como erro.

- [ ] **Step 1: Escrever os testes que falham** — um caso por regra de `acoesVisiveis` (incluindo `confirmacoes_pendentes = 0` e `= 3` sem `contestar`, anônimo só com `compartilhar` e `distanciaM = 151` sem `relatar`/`resolvido`/`contestar`)
- [ ] **Step 2: Rodar e ver falhar**
- [ ] **Step 3: Implementar**
- [ ] **Step 4: Rodar e ver passar** — `npm test` e um teste manual dos quatro botões contra o Supabase local
- [ ] **Step 5: Commit** — `git add estamos-de-olho/web` e depois `git commit -m "feat(estamos-de-olho): detalhe do problema e ações por status e distância"`

---

### Task 14: Fluxo de relatar com foto

**Files:**
- Create: `estamos-de-olho/web/src/telas/relatar.js`, `src/imagem.js`
- Test: `estamos-de-olho/web/src/imagem.test.js`, `src/relatar.test.js`

**Interfaces:**
- Consumes: `api.relatar`, `api.problemasProximos`, `geo`, `supabase.storage`
- Produces:
  - `imagem.js`: `dimensoesAlvo(largura, altura, ladoMax = 1280) → {largura, altura}` (nunca aumenta a imagem e mantém a proporção arredondada) e `comprimirImagem(file) → Promise<Blob>`, que usa `createImageBitmap(file, {imageOrientation: 'from-image'})`, um canvas e `toBlob('image/jpeg', 0.75)`. Recodificar no canvas descarta o EXIF, inclusive o GPS. Se o blob passar de 2 MB, refaz com qualidade 0.6.
  - `relatar.js` (etapas): 1) obter GPS (erro → mensagem e botão "tentar de novo"); 2) pino arrastável preso a um raio de 150 m da posição (se arrastado para fora, volta à borda), com o círculo do raio visível; 3) escolher a categoria; 4) `problemasProximos` em "É algum destes?", com escolha que define `problemaId`; 5) foto opcional, com o aviso "Evite rostos e placas de carro"; 6) descrição opcional (até 500 caracteres, com contador); 7) enviar: sobe a foto para `fotos/<uid>/<uuid>.jpg`, chama `relatar` e vai para `#/p/<id>` com a mensagem "Relato enviado. Ele aparece no mapa quando 3 pessoas confirmarem." (ou "Relato somado ao problema." se o problema já estava aberto).
  - `limitarAoRaio(centro, ponto, raioM) → {lat,lng}`, exportada de `relatar.js` para teste
  - Com `?problema=<id>` na rota, pula as etapas 2 a 4 e usa o ponto do problema

- [ ] **Step 1: Escrever os testes que falham**

```js
expect(dimensoesAlvo(4000, 3000)).toEqual({largura:1280, altura:960})
expect(dimensoesAlvo(800, 600)).toEqual({largura:800, altura:600})
expect(dimensoesAlvo(1000, 3000)).toEqual({largura:427, altura:1280})
// limitarAoRaio: ponto a 300 m vira um ponto a 150 m (±1) na mesma direção; ponto a 100 m não muda
```

- [ ] **Step 2: Rodar e ver falhar**
- [ ] **Step 3: Implementar**
- [ ] **Step 4: Rodar e ver passar** — `npm test` e um teste manual: relatar com foto de celular (confira que o arquivo enviado não tem EXIF com `exiftool` ou similar), ver o "É algum destes?" com um problema existente e a mensagem de limite diário
- [ ] **Step 5: Commit** — `git add estamos-de-olho/web` e depois `git commit -m "feat(estamos-de-olho): fluxo de relatar com pino limitado e foto sem EXIF"`

---

### Task 15: Ranking, perfil "Eu", perfil público e Sobre

**Files:**
- Create: `estamos-de-olho/web/src/telas/ranking.js`, `src/telas/perfil.js`, `src/telas/sobre.js`, `src/selos.js`
- Test: `estamos-de-olho/web/src/selos.test.js`

**Interfaces:**
- Consumes: `api.rankingBairros/Categorias/Cidadaos`, `api.perfilPublico`, `api.meusRelatos`, `api.excluirMinhaConta`
- Produces:
  - `selos.js`: `SELOS: Record<codigo, {nome, descricao, icone}>` com os 6 códigos da T2 e `selosDe(codigos: string[]) → Array<{codigo,nome,descricao,icone}>`, que ignora códigos desconhecidos
  - `ranking.js`: abas Bairros, Categorias e Cidadãos (`#/ranking/:aba`). Bairros e Categorias mostram abertos, mais antigo ("aberto há N dias") e tempo médio de resolução ("—" sem dados). Cidadãos alterna Geral/Mês, com o selo de verificado ao lado do apelido e link para `#/u/:id`.
  - `perfil.js`: `#/eu` mostra apelido (editável), pontos, selos, verificado, "Meus relatos" com status e link, "Sair" e "Excluir minha conta" (confirmação com digitação do apelido, depois `excluirMinhaConta` e `signOut`). `#/u/:id` mostra apelido, selos e pontos.
  - `sobre.js`: como funciona (a regra dos 3, "eu também vi" não valida, contestação), aviso "Projeto independente de interesse cidadão, sem vínculo com a Prefeitura de Jundiaí", privacidade (o que é público e que o GPS não é gravado) e atribuição dos tiles e dos bairros

- [ ] **Step 1: Escrever o teste que falha** — `selosDe(['pioneiro','xyz'])` retorna um item com o nome "Pioneiro"
- [ ] **Step 2: Rodar e ver falhar**
- [ ] **Step 3: Implementar**
- [ ] **Step 4: Rodar e ver passar** — `npm test` e uma conferência manual das três abas com dados de teste
- [ ] **Step 5: Commit** — `git add estamos-de-olho/web` e depois `git commit -m "feat(estamos-de-olho): ranking, perfis e página sobre"`

---

### Task 16: PWA, README de deploy e verificação final

**Files:**
- Create: `estamos-de-olho/web/public/manifest.webmanifest`, `public/sw.js`, `public/icons/icon-192.png`, `icon-512.png`, `icon-maskable-512.png`
- Modify: `estamos-de-olho/web/index.html` (link do manifest, `theme-color #141414`), `src/main.js` (registrar o SW só em produção)
- Create: `estamos-de-olho/README.md`

**Interfaces:**
- Produces:
  - manifest: `name "Estamos de olho"`, `short_name "De olho"`, `lang "pt-BR"`, `start_url "/#/mapa"`, `display "standalone"`, `background_color "#141414"`, `theme_color "#FFCC00"` e os três ícones (olho estilizado amarelo sobre fundo asfalto)
  - `sw.js`: cache da casca do app (`CACHE = 'edo-v1'`, com o HTML, o JS e o CSS gerados) e estratégia stale-while-revalidate. Requisições ao Supabase e aos tiles vão sempre à rede, sem cache, para não servir dados velhos nem desrespeitar a política de tiles. Apaga caches antigos no `activate`.
  - README com estas seções:
    1. o que é (com link para a spec)
    2. desenvolvimento local (Docker Desktop, `npx supabase start`, `npx supabase test db`, `web/.env` a partir do `.env.example`, `npm run dev`, Mailpit)
    3. criar o projeto no Supabase (plano grátis, região São Paulo), `npx supabase link` e `npx supabase db push`, e ativar o pg_cron
    4. Google OAuth passo a passo: Google Cloud Console → tela de consentimento → credencial "Aplicativo da Web" → URI de redirecionamento `https://<projeto>.supabase.co/auth/v1/callback` → colar o client id e o secret em Authentication > Providers > Google → configurar Site URL e Redirect URLs
    5. e-mail: SMTP próprio recomendado para produção, porque o SMTP padrão do Supabase tem limite baixo
    6. deploy do front no Cloudflare Pages (build `npm run build`, pasta `web/dist`, variáveis `VITE_*`)
    7. tiles: OSM só para desenvolvimento; em produção, um provedor com chave grátis (ex.: MapTiler ou Stadia) via `VITE_TILE_URL`
    8. tornar alguém admin (`update perfis set admin = true where apelido = '...'`) e subir os limiares com o tempo (`select admin_definir_limiar('relatos_para_publicar', 5)` no SQL Editor, logado como admin, ou pela API), explicando as regras de transição da spec §6.3.1 e como consultar `config_historico`
    9. aviso sobre o plano grátis, que pausa após 7 dias sem atividade, e como reativar
    10. fontes e licenças (OSM ODbL)

- [ ] **Step 1: Escrever manifest, SW, ícones e README**
- [ ] **Step 2: Build** — `npm run build` em `web/` → sem erros
- [ ] **Step 3: Verificação ponta a ponta** — `npx vite preview` contra o Supabase local, no navegador com viewport de celular: entrar, escolher apelido, relatar com 3 contas no mesmo ponto até virar aberto, "eu também vi", 2 confirmações, contestar, 3 confirmações até resolvido, conferir ranking e perfil, abrir como anônimo e ver só o aberto/resolvido. No Lighthouse, a seção PWA deve marcar "instalável".
- [ ] **Step 4: Rodar todos os testes** — `npx supabase test db` e `npm test` → tudo verde
- [ ] **Step 5: Commit** — `git add estamos-de-olho` e depois `git commit -m "feat(estamos-de-olho): PWA e README de deploy"`
