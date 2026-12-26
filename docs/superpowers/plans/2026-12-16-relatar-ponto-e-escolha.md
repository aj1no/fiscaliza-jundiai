# Relatar: ponto do problema e escolha respeitada: plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fazer o relato de um problema conhecido gravar o ponto do problema, e fazer o "Não, é aqui" nunca reabrir o problema recusado.

**Architecture:**
- Uma migration nova redefine `relatar` com o parâmetro opcional `p_recusados uuid[]`, e `problemas_proximos` com o filtro pela pessoa.
- O app passa a enviar a escolha e trata o erro `outro_parecido`.

**Tech Stack:** Supabase local (Postgres 17, PostGIS, pgTAP), Vite com JS puro, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-16-relatar-ponto-e-escolha-design.md`

## Global Constraints

- **Erros e mensagens:**
  - `outro_parecido` → "Apareceu outro problema parecido aqui perto. Confira antes de enviar."
  - `parametros_invalidos` → "Não foi possível enviar. Tente de novo."
- **Ponto de partida das funções.** A migration nova se chama `20261217000300_relatar_intencao.sql` e parte do corpo **mais recente**:
  - `relatar`: `20261217000200_area_checagens.sql`;
  - `problemas_proximos`: `20261210000600_reabertura.sql`.
  - Confira com `grep -l "function public.<nome>(" supabase/migrations/*.sql | tail -1`.
- **Assinatura de `relatar`.** Faça `drop function public.relatar(public.categoria, float8, float8, float8, float8, text, text, uuid)` e crie a nova com `p_recusados uuid[] default null` no fim.
  - Grants: `revoke all … from public` e `grant execute … to anon, authenticated`, com a assinatura nova.
  - Mantenha `security definer` e `set search_path = public, app, extensions, pg_temp`.
  - Mantenha a ordem das travas (usuário, depois categoria), `limite_diario`, a regra da foto, `checar_regras_na_hora` e a publicação.
- **Ordem das checagens.** `fora_da_area` continua logo depois de `nao_autenticado`. Com `p_problema_id`, checa só a pessoa. Sem `p_problema_id`, checa o pino e a pessoa.
- **Banco e repositório.**
  - Nunca altere dados históricos.
  - Sem push. Faça stage só dos caminhos da task, por caminho; nunca `git add -A`, `git add .`, `commit -a` nem `git stash`.
  - Trailer do commit: `Co-Authored-By: <modelo> <noreply@anthropic.com>`.
- **Comandos de teste.**
  - Banco: `cd estamos-de-olho && npx supabase db reset && npx supabase test db` precisa dar `Result: PASS`.
  - App: `cd estamos-de-olho/web && npm test && npm run build`.
  - Depois do `db reset`, rode `cd web && npm run teste:criar` para deixar os dados de teste de volta.
- **Testes novos.** Ligue `validacao_sorteio` explicitamente quando o caso depender dele (o `_helpers.psql` desliga).

## Review Focus

1. **Cliente antigo.**
   - Sem `p_recusados`, um relato a até 40 m de um aberto ainda agrupa.
   - Com `p_problema_id` e um pino arbitrário, grava o ponto do problema.
   - Fica na Task 1, nos testes `auto_39m`, `auto_41m` e `id_ponto_canonico`.
2. **Toque duplo em "Não, é aqui".**
   - O segundo envio dá `ja_relatou`, não `outro_parecido` nem um segundo pendente.
   - Fica na Task 1, teste `recusado_toque_duplo`.
3. **Recusa de um resolvido.**
   - O recusado mantém status, ciclo e os pontos de todos.
   - Fica na Task 1, teste `T01`.
4. **Sugestão que o envio recusaria.**
   - O problema está a até 150 m do pino, mas a mais de 150 m da pessoa.
   - Ele não aparece em `problemas_proximos`.
   - Fica na Task 1, teste `proximos_pela_pessoa`.
5. **`outro_parecido` no app.**
   - A tela volta ao "Onde?", sem perder a descrição nem a foto.
   - Fica na Task 2, teste da função pura `aposErroDeEnvio`.

---

### Task 1: Servidor

**Files:**
- Create: `estamos-de-olho/supabase/migrations/20261217000300_relatar_intencao.sql`
- Test: `estamos-de-olho/supabase/tests/27_relatar_intencao.test.sql`
- Modify: os pgTAP existentes que quebrarem só pela mudança de assinatura ou pelo filtro novo de `problemas_proximos`. Preserve a intenção de cada um.

**Interfaces:**
- Produces:
  - `public.relatar(p_categoria, p_lat, p_lng, p_user_lat, p_user_lng, p_descricao default null, p_foto_path default null, p_problema_id default null, p_recusados uuid[] default null) returns uuid`;
  - os erros `outro_parecido` e `parametros_invalidos`;
  - `public.problemas_proximos`, com a mesma assinatura e o filtro novo.

- [ ] **Step 1: Escrever `27_relatar_intencao.test.sql`.** Use os helpers `tests.como`, `tests.lat(norte_m)`, `tests.lng()` e o relógio injetável. O raio de agrupamento é 40, o de presença 150 e `dias_reabrir` 90. Casos:
  - **`T01`**: A está resolvido há 1 dia. B, da mesma categoria a 25 m, vem com `p_recusados = [A]`. B ganha um id novo e fica pendente. A segue `resolvido`, com o mesmo `ciclo_atual`, e a soma de `pontos_lancamentos` de A fica igual.
  - **`T02`**: a mesma situação com `p_problema_id = A`. A reabre (`status` aberto, `ciclo_atual` 2), uma vez só.
  - **`auto_39m` e `auto_41m`**: sem nenhum dos dois parâmetros. A 39 m de um aberto, agrupa. A 41 m, cria um novo. Use conjuntos de dados independentes.
  - **`id_ponto_canonico`**: com `p_problema_id`, a pessoa a 85 m e o pino na posição da pessoa. Deve valer `ST_Distance(relatos.ponto, problemas.ponto) < 0.5`.
  - **`id_151m`**: a pessoa a 151 m do problema. O erro é `fora_do_raio`, e nenhum relato novo é gravado.
  - **`id_pino_fora`**: com `p_problema_id`, o pino fora de Jundiaí (Itupeva, -23.1530, -47.0580) e a pessoa dentro, perto do problema. Funciona, porque o pino é ignorado.
  - **`id_pessoa_fora`**: a pessoa fora de Jundiaí. O erro é `fora_da_area`.
  - **`outro_parecido`**: com A e C abertos a menos de 40 m do pino, mandar `p_recusados = [A]` dá `outro_parecido`, e nenhum problema novo é criado.
  - **`recusado_toque_duplo`**: a mesma conta repete exatamente o envio do T01. O erro é `ja_relatou`, e há só um pendente novo.
  - **`ambos`**: `p_problema_id` junto com `p_recusados` dá `parametros_invalidos`.
  - **`proximos_pela_pessoa`**: o problema está a 140 m do pino e a 200 m da pessoa, com o pino a 60 m da pessoa. Ele não aparece em `problemas_proximos`. Com o problema a 100 m da pessoa, aparece.
- [ ] **Step 2: Rodar.** Esperado: FAIL.
- [ ] **Step 3: Escrever a migration** conforme os Global Constraints e o desenho.
- [ ] **Step 4: Rodar `npx supabase db reset && npx supabase test db`.** Esperado: PASS. Depois rode `cd web && npm run teste:criar`.
- [ ] **Step 5: Commit** com a mensagem `fix(relatar): grava o ponto do problema e respeita "Não, é aqui"`.

### Task 2: App

**Files:**
- Modify: `estamos-de-olho/web/src/api.js`. `relatar` aceita `recusados = null` (array de ids) e envia `p_recusados`, ou null quando a lista está vazia.
- Modify: `estamos-de-olho/web/src/telas/relatar.js`:
  - o estado `s.recusados` (array), zerado ao trocar de categoria;
  - os botões;
  - o filtro dos recusados na busca de parecidos;
  - o pino da reabertura;
  - o tratamento de `outro_parecido`.
- Modify: `estamos-de-olho/web/src/erros.js` e `erros.test.js`, com as duas mensagens.
- Modify: `estamos-de-olho/web/src/telas/sobre.js`, com o texto de privacidade abaixo.
- Test: `estamos-de-olho/web/src/relatar.test.js`

**Interfaces:**
- Consumes: `p_recusados uuid[]` e os erros `outro_parecido` e `parametros_invalidos` da Task 1. `problemas_proximos` não mudou de assinatura.
- Produces, exportados de `telas/relatar.js`, como funções puras testáveis:
  - `escolhaDoOnde(botao, parecido, recusados) → { problemaId, recusados }`, com `botao` em `'sim' | 'nao' | 'aqui'`;
  - `primeiroNaoRecusado(lista, recusados) → item | null`;
  - `pinoDaReabertura(detalhe, pos) → { lat, lng }`;
  - `aposErroDeEnvio(codigo) → 'voltar_onde' | 'mostrar_erro'`.

- [ ] **Step 1: Escrever os testes em `relatar.test.js`.**
  - `escolhaDoOnde('sim', {id:'A'}, ['X'])` → `{problemaId:'A', recusados:[]}`.
  - `escolhaDoOnde('nao', {id:'B'}, ['A'])` → `{problemaId:null, recusados:['A','B']}`.
  - `escolhaDoOnde('aqui', null, ['A'])` → `{problemaId:null, recusados:['A']}`.
  - `primeiroNaoRecusado([{id:'A'},{id:'B'}], ['A'])` → `{id:'B'}`.
  - `primeiroNaoRecusado([{id:'A'}], ['A'])` → `null`.
  - `pinoDaReabertura({aproximado:false, lat:1, lng:2}, {lat:3, lng:4})` → `{lat:1, lng:2}`.
  - Com `aproximado:true`, `pinoDaReabertura` devolve `{lat:3, lng:4}`.
  - `aposErroDeEnvio('outro_parecido')` → `'voltar_onde'`. `aposErroDeEnvio('limite_diario')` → `'mostrar_erro'`.
  - `erros.test.js` cobre as duas mensagens novas.
- [ ] **Step 2: Rodar `npm test`.** Esperado: FAIL.
- [ ] **Step 3: Implementar.**
  - No `outro_parecido`, a tela volta ao passo "Onde?" com o aviso, mantendo `s.descricao`, `s.foto` e `s.recusados`. A busca de parecidos roda de novo e mostra o primeiro não recusado.
  - Texto da tela Sobre, em uma frase no bloco de privacidade: "Ao relatar, o app envia sua localização só para conferir que você está perto. O que fica guardado é o ponto do problema escolhido ou o pino que você marcou."
- [ ] **Step 4: Rodar `npm test && npm run build`.** Esperado: os dois OK.
- [ ] **Step 5: Commit** com a mensagem `fix(relatar): app envia a escolha e trata outro parecido`.
