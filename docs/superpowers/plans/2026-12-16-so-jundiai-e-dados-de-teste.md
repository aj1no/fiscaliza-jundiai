# Só Jundiaí e dados de teste: plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** O servidor só aceita ações dentro de Jundiaí, o mapa fica preso à cidade, e dois comandos criam e apagam dados de teste locais.

**Architecture:**
- O contorno do município vem do OpenStreetMap e vira uma tabela `areas_atendidas`, gerada por script como os bairros.
- `app.dentro_da_area()` é chamada no início das RPCs que recebem posição.
- O app só ganha a mensagem de erro e os limites do mapa.
- Os dados de teste são dois scripts Node que chamam as RPCs como as pessoas e mexem só em datas por SQL.

**Tech Stack:** Supabase local (Postgres 17, PostGIS, pgTAP), Vite com JS puro, Leaflet, Vitest, Node 20 com `@supabase/supabase-js`, que já está em `web/`.

**Spec:** `docs/superpowers/specs/2026-12-16-so-jundiai-e-dados-de-teste-design.md`

## Global Constraints

**Erro e mensagem**
- O código de erro é `fora_da_area`.
- A mensagem no app é exatamente "Por enquanto o Estamos de olho funciona só em Jundiaí."

**Fonte e licença do contorno**
- A fonte é a relação OSM `boundary=administrative`, `admin_level=8`, `name=Jundiaí`.
- A migration traz o comentário de atribuição "© colaboradores do OpenStreetMap, licença ODbL", igual a `20261210000310_bairros_dados.sql`.

**RPCs**
- Cada RPC redefinida parte do corpo **mais recente** (o último arquivo de migration que a define).
- Use `create or replace`. Mantenha `security definer`, `set search_path = public, app, extensions, pg_temp` e os grants.
- A checagem `fora_da_area` vem logo depois de `nao_autenticado` e antes de qualquer outra.

**Custos e repositório**
- Nenhuma dependência nova, nenhum serviço pago.
- Faça stage só dos caminhos citados em cada task (`git add -- <caminhos>`). Nunca use `git add -A`, `git add .` ou `commit -a`.
- O commit termina com `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Nunca commite chaves nem senhas. `scripts/teste/.contas.json` vai para o `.gitignore` de `estamos-de-olho/`.

**Dados de teste**
- Os scripts recusam qualquer `API_URL` cujo host não seja `127.0.0.1` ou `localhost`. Saem com código 1 e a mensagem "Os dados de teste só rodam no Supabase local."
- A marca de dado de teste é o e-mail terminando em `@teste.local`.
- As contas são `ana_teste`, `bia_teste`, `caio_teste`, `dani_teste`, `edu_teste` e `fe_teste`. A `ana_teste` é admin.
- A senha é gerada a cada `teste:criar`, gravada em `scripts/teste/.contas.json` e nunca impressa no terminal.

**Testes**
- Banco: `cd estamos-de-olho && npx supabase db reset && npx supabase test db` precisa terminar com `Result: PASS`.
- App: `cd estamos-de-olho/web && npm test` precisa passar.

## Review Focus

1. **Testes pgTAP antigos com pontos fora de Jundiaí.** Eles passam a falhar com `fora_da_area`. Os pontos precisam ser movidos para dentro da cidade, sem afrouxar a checagem. É a Task 2, Step 4.
2. **Ponto na divisa ou polígono mal fechado.** `ST_MakeValid` e `ST_Covers` em geography: um ponto a cerca de 50 m para dentro da divisa passa, e um a cerca de 50 m para fora não. É a Task 1, teste `divisa`.
3. **`teste:limpar` com uma conta real que relatou um problema de teste.** O problema fica, porque nem todos os relatos são de teste, mas as linhas das contas de teste nele saem. A contagem impressa reflete isso. É a Task 4, Step 5.
4. **Supabase parado ou URL remota.** Os scripts saem com código 1 e uma mensagem clara, sem stack trace e sem criar nada. É a Task 4, Step 6.
5. **`teste:criar` rodado duas vezes seguidas.** Dá os mesmos números de contas e problemas, sem duplicar nada e sem erro de "apelido em uso". É a Task 4, Step 6.

---

### Task 1: Área atendida (dados e função)

**Files:**
- Create: `estamos-de-olho/supabase/scripts/importar_area.mjs`
- Create: `estamos-de-olho/supabase/migrations/20261217000100_area_atendida.sql`: tabela e função.
- Create: `estamos-de-olho/supabase/migrations/20261217000110_area_atendida_dados.sql`: GERADO pelo script.
- Test: `estamos-de-olho/supabase/tests/25_area_atendida.test.sql`

**Interfaces:**
- Produces:
  - tabela `public.areas_atendidas(id serial pk, nome text not null, geom extensions.geometry(MultiPolygon,4326) not null)`, com RLS ligado, sem policies e sem grants;
  - `app.dentro_da_area(p_ponto extensions.geography) returns boolean`, `stable`, que devolve true se alguma área cobre o ponto (`ST_Covers(geom::geography, p_ponto)`);
  - comentário no topo do arquivo gerado com o retângulo `-- bbox: sul,oeste,norte,leste` em 4 casas decimais, que a Task 3 usa.

- [ ] **Step 1: Escrever o teste `25_area_atendida.test.sql`.** Use o padrão dos arquivos vizinhos (`\ir _helpers.psql`, `begin; select plan(N); … rollback;`). Pontos (lat, lng):
  - centro de Jundiaí (-23.1857, -46.8978) → true;
  - Serra do Japi (-23.2300, -46.9500) → true;
  - centro de Itupeva (-23.1530, -47.0580) → false;
  - centro de Várzea Paulista (-23.2110, -46.8280) → false;
  - Praça da Sé, São Paulo (-23.5505, -46.6340) → false;
  - `divisa`: pegue um ponto da borda com `ST_PointOnSurface(ST_Boundary(geom))`. Deslocado 50 m em direção ao centroide → true. Deslocado 50 m para o lado oposto → false (use `ST_Project` em geography);
  - `select count(*) = 1 from areas_atendidas`;
  - como `anon`, `select` em `areas_atendidas` dá erro de permissão (`throws_ok`).
- [ ] **Step 2: Rodar `npx supabase test db`.** Esperado: FAIL, porque a relação ainda não existe.
- [ ] **Step 3: Escrever `importar_area.mjs`.**
  - Use o mesmo esqueleto de `importar_bairros.mjs`: endpoints, retry, User-Agent e log no stderr.
  - A consulta é `relation["boundary"="administrative"]["admin_level"="8"]["name"="Jundiaí"]; out geom;`.
  - Ele emite um `insert into public.areas_atendidas (nome, geom)` com `ST_Multi(ST_CollectionExtract(ST_MakeValid(ST_BuildArea(ST_Collect(array[...linhas...]))),3))`, em que cada linha é um `ST_SetSRID(ST_GeomFromGeoJSON('<LineString dos membros way outer/inner>'),4326)`. Quem monta os anéis é o PostGIS.
  - Imprime antes o comentário `-- bbox:` e o comentário de atribuição.
- [ ] **Step 4: Escrever a migration 000100 e gerar a 000110.** Rode `node supabase/scripts/importar_area.mjs > supabase/migrations/20261217000110_area_atendida_dados.sql`.
- [ ] **Step 5: Rodar `npx supabase db reset && npx supabase test db`.** Esperado: PASS.
- [ ] **Step 6: Commit** dos 4 arquivos, com a mensagem `feat(area): contorno de Jundiaí e app.dentro_da_area`.

### Task 2: O servidor recusa fora da área

**Files:**
- Create: `estamos-de-olho/supabase/migrations/20261217000200_area_checagens.sql`
- Test: `estamos-de-olho/supabase/tests/26_area_checagens.test.sql`
- Modify: os testes pgTAP antigos que usam pontos fora da área (Step 4).
- Modify: `estamos-de-olho/web/src/erros.js`, que ganha `fora_da_area` com a mensagem dos Global Constraints, e o teste dele, se existir.

**Interfaces:**
- Consumes: `app.dentro_da_area(geography)` (Task 1).
- Produces:
  - `relatar` levanta `fora_da_area` se o pino (`p_lat`, `p_lng`) **ou** a pessoa (`p_user_lat`, `p_user_lng`) estiver fora;
  - `confirmar_resolucao`, `contestar_resolucao` e `responder_pergunta` levantam `fora_da_area` se a pessoa estiver fora;
  - `sortear_pergunta` devolve `null` (sem erro) se a pessoa estiver fora.
- Ruling: `eu_tambem_vi` não muda. Ela não recebe posição, e o problema já está dentro da área, porque `relatar` garante isso.

- [ ] **Step 1: Escrever o teste `26_area_checagens.test.sql`.** Use Itupeva (-23.1530, -47.0580) como "fora" e os helpers `tests.como`, `tests.lat` e `tests.lng`.
  - `relatar` com o pino fora → `throws_ok … 'fora_da_area'`.
  - `relatar` com o pino dentro e a pessoa fora → `fora_da_area`.
  - `relatar` com tudo dentro → `lives_ok`.
  - `confirmar_resolucao` e `contestar_resolucao` num problema aberto, com a pessoa fora → `fora_da_area`.
  - `responder_pergunta` num sorteio válido, com a pessoa fora → `fora_da_area`.
  - `sortear_pergunta(fora)` → `is(…, null)`.
  - `fora_da_area` vem antes de `limite_diario`. Para provar, use uma conta já no limite diário que relata fora; o erro é `fora_da_area`.
- [ ] **Step 2: Rodar os testes.** Esperado: FAIL nos casos novos.
- [ ] **Step 3: Escrever a migration 000200,** redefinindo as 5 funções a partir do corpo mais recente de cada uma. Hoje são:
  - `relatar`: 20261216000200;
  - `confirmar_resolucao`: 20261210001500;
  - `contestar_resolucao`: 20261210001900;
  - `responder_pergunta` e `sortear_pergunta`: 20261216000400.

  Antes de copiar, confira com `grep -l "function public.<nome>(" supabase/migrations/*.sql | tail -1`.
- [ ] **Step 4: Rodar a suíte inteira.** Todo teste antigo que agora falha com `fora_da_area` usou um ponto fora de Jundiaí. Por exemplo, os que usam (-23.10, -46.80) ou (-23.101, -46.801). Mova o ponto para dentro, preservando a intenção do teste (as distâncias relativas). Não mude a checagem.
- [ ] **Step 5: `erros.js`:** adicione `fora_da_area` e rode `npm test`.
- [ ] **Step 6: Rodar `npx supabase db reset && npx supabase test db`.** Esperado: PASS.
- [ ] **Step 7: Commit,** com a mensagem `feat(area): servidor recusa ações fora de Jundiaí`.

### Task 3: Mapa preso a Jundiaí

**Files:**
- Modify: `estamos-de-olho/web/src/config.js`, que ganha `limites: [[sul, oeste], [norte, leste]]`, e `zoomMinimo`.
- Create: `estamos-de-olho/web/src/limites.js` e `estamos-de-olho/web/src/limites.test.js`
- Modify: `estamos-de-olho/web/src/telas/mapa.js`, `telas/relatar.js` e `telas/detalhe.js`: todo `L.map(...)` passa a usar as opções do Step 3.

**Interfaces:**
- Consumes: o comentário `-- bbox:` de `20261217000110_area_atendida_dados.sql` (Task 1).
- Produces: `opcoesMapa(config) → { maxBounds, maxBoundsViscosity: 1.0, minZoom }`. `maxBounds` é o bbox com folga de 0.02° em cada lado, e `minZoom = config.zoomMinimo`, que vale 11.

- [ ] **Step 1: Escrever o teste `limites.test.js`.**
  - Com `limites: [[-23.30,-47.05],[-23.05,-46.75]]`, `opcoesMapa` devolve `maxBounds [[-23.32,-47.07],[-23.03,-46.73]]`, com tolerância de 1e-9.
  - `maxBoundsViscosity` vale 1.
  - `minZoom` vale 11.
- [ ] **Step 2: Rodar `npm test`.** Esperado: FAIL.
- [ ] **Step 3: Implementar `limites.js`.** Preencha `config.limites` com o bbox da Task 1 e espalhe `...opcoesMapa(config)` nas opções dos três `L.map`.
- [ ] **Step 4: Rodar `npm test && npm run build`.** Esperado: os dois OK.
- [ ] **Step 5: Commit,** com a mensagem `feat(area): mapa preso à região de Jundiaí`.

### Task 4: Dados de teste locais

**Files:**
- Create: `estamos-de-olho/scripts/teste/comum.mjs`, com o ambiente local, a trava de host, o psql via docker e o cliente.
- Create: `estamos-de-olho/scripts/teste/criar.mjs`
- Create: `estamos-de-olho/scripts/teste/limpar.mjs`
- Create: `estamos-de-olho/scripts/teste/comum.test.js` (Vitest)
- Modify: `estamos-de-olho/web/package.json`, com os scripts `"teste:criar": "node ../scripts/teste/criar.mjs"` e `"teste:limpar": "node ../scripts/teste/limpar.mjs"`.
- Modify: `estamos-de-olho/web/vite.config.js` ou a config do Vitest, só se for preciso incluir `../scripts/teste/*.test.js`.
- Modify: `estamos-de-olho/.gitignore` (`scripts/teste/.contas.json`).
- Modify: `estamos-de-olho/README.md`, com a seção "Dados de teste (só no computador)" contando os dois comandos e a trava.

**Interfaces:**
- Consumes: as RPCs públicas: `definir_apelido`, `relatar`, `eu_tambem_vi`, `confirmar_resolucao`, `sortear_pergunta`, `responder_pergunta` e `admin_liberar`.
- Produces:
  - `hostLocal(url: string) → boolean`;
  - `ambienteLocal() → { url, anon, service }`, que lê `npx supabase status -o json` com cwd em `estamos-de-olho/`;
  - `sql(texto) → string`, que roda `docker exec -i supabase_db_estamos-de-olho psql -U postgres -d postgres -At`;
  - `limpar() → { problemas, contas }`, exportada de `limpar.mjs` e chamada também por `criar.mjs`.

**Como o `criar.mjs` funciona.** O roteiro atual do controlador fica em `C:/Users/takem/AppData/Local/Temp/claude/s/440118599341/scratchpad/e2e/seed.mjs` e é só uma referência de como chamar as RPCs.
1. Durante a montagem, deixe `validacao_sorteio = 0` e as chaves `obs_*` em valores que não disparam observação. Guarde os valores originais e restaure-os num `finally`.
2. Recue `perfis.criado_em` em 40 dias para as 6 contas.
3. Os pontos são os `centro` de bairros diferentes dentro da área. Escolha-os por SQL, ordenados por id, para o resultado ser estável.
4. Crie todas as categorias e os estados do desenho:
   - pendentes;
   - abertos com descrição e "visto";
   - um com conserto informado (1 confirmação);
   - resolvidos;
   - um em verificação (3 "Não" de `continua` vindos de contas diferentes, com `sorteio_chance_pct` em 100 só nessa hora);
   - um expirado (recue as datas e rode a função de expiração que já existe no banco).
5. No fim:
   - volte `validacao_sorteio = 1`;
   - deixe 1 de 2 confirmações sorteadas num pendente;
   - deixe uma pergunta sorteada aberta para `dani_teste` no pendente de `mato_alto`;
   - libere todas as contas `@teste.local` com `admin_liberar` como admin aal2;
   - deixe `ana_teste` com `admin = true`;
   - imprima um resumo de contagens por status, sem a senha.

**Como o `limpar()` funciona,** numa transação SQL:
1. Apaga os problemas em que todos os relatos são de perfis cujo e-mail em `auth.users` termina em `@teste.local`. Isso cascateia ciclos, relatos, eventos, sorteios etc.
2. Apaga as linhas das contas de teste em: relatos, confirmacoes_resolucao, contestacoes, vistos, pontos_lancamentos, denuncias, sinais_suspeita e sorteios.
3. Apaga os perfis de teste e depois `auth.users` dessas contas.
4. Imprime "Apagados: N problemas, M contas de teste."

- [ ] **Step 1: Escrever o teste `comum.test.js`.**
  - `hostLocal('http://127.0.0.1:54321')` e `hostLocal('http://localhost:54321')` → true.
  - `hostLocal('https://abc.supabase.co')`, `hostLocal('http://127.0.0.1.evil.com')` e `hostLocal('não é url')` → false.
- [ ] **Step 2: Rodar `npm test`.** Esperado: FAIL.
- [ ] **Step 3: Implementar `comum.mjs`.** `hostLocal` usa `new URL(url).hostname` com comparação exata e devolve false se a URL for inválida.
- [ ] **Step 4: Implementar `limpar.mjs` e `criar.mjs`.**
- [ ] **Step 5: Verificar a limpeza seletiva.**
  - Crie uma conta `real@exemplo.local` com um problema próprio e um relato num problema de teste.
  - Rode `npm run teste:limpar`.
  - Confira por SQL que o problema próprio e o problema compartilhado continuam, que não sobrou nenhum perfil `@teste.local`, e que o relato real continua.
  - Apague a conta real no fim.
- [ ] **Step 6: Verificar o roteiro.**
  - `npm run teste:criar` duas vezes seguidas dá contagens idênticas, com 6 contas.
  - Com `docker stop supabase_db_estamos-de-olho`, sai com código 1 e uma mensagem curta. Suba o banco de novo com `npx supabase start`.
  - Com `API_URL` apontando para `https://exemplo.supabase.co`, a trava recusa. Teste isso pela função `hostLocal`, sem rede.
- [ ] **Step 7: Rodar `npm test`.** Esperado: PASS.
- [ ] **Step 8: Commit,** com a mensagem `feat(teste): comandos teste:criar e teste:limpar`.
