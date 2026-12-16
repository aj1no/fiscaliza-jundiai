# Lote C: fotos privadas, moderação e envio recuperável

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** As fotos só são entregues quando o relato é público. O endereço não expõe a conta. Denúncias têm fila. O envio com foto não perde nem duplica nada.

**Architecture:**
- O bucket fica privado. A política de leitura e a de envio do Storage chamam funções booleanas `security definer` em `public`.
- O app lê as fotos por URLs assinadas em lote, válidas por 600 s.
- `relatar` confere se o arquivo pertence a quem envia.
- A retenção é feita pelo script local `fotos:limpar`, com prévia, usando `fotos_para_limpar()`, que só o `service_role` pode chamar.
- Um teste por HTTP (`teste:fotos`) prova o comportamento do Storage local.

**Tech Stack:** Supabase local (Postgres 17, Storage, pgTAP), Vite com JS puro, Vitest e scripts Node em `estamos-de-olho/scripts/`.

**Spec:** `docs/superpowers/specs/2026-12-16-fotos-privadas-e-envio-design.md`

## Global Constraints

- **Ambiente.** Só local, com dados sintéticos. Sem push, sem serviço novo e sem dependência nova. Não alterar banco remoto.
- **Git.** Use `git add <caminho>` explícito, só com os arquivos da tarefa. Nunca `git add -A`, `git add .`, `commit -a` nem `git stash`. O repositório tem alterações do dono em `backend/`, `frontend/`, `docs/` e nos README da raiz, que não podem ser tocadas.
- **Migrations novas** depois de `20261217000400`. Nunca editar migrations antigas. A última definição de `relatar` está em `20261217000300_relatar_intencao.sql`. Para mudar `relatar`, copie dessa definição (mesma assinatura, `create or replace`) e altere só a checagem da foto.
- **Funções do banco.** As RPCs públicas mantêm `security definer`, `set search_path = public, app, extensions, pg_temp`, `revoke ... from public` e `grant` explícito.
  - As funções de política recebem `grant` para `anon` e `authenticated`: `public.foto_legivel(text) returns boolean` e `public.foto_envio_permitido(text) returns boolean`.
  - `public.fotos_para_limpar()` recebe `grant` só para `service_role`.
- **Admin.** As RPCs de admin chamam `app.exigir_admin()`, que já exige o segundo fator.
- **Valores exatos:**
  - validade da URL: `600` s;
  - `config.fotos_por_dia = 20`;
  - foto sem relato: apagável depois de 24 horas, contadas de `storage.objects.created_at`;
  - foto oculta, expirada ou de conta excluída: apagável 30 dias depois de `fotos_retencao.desde`;
  - formato novo do caminho: `^[0-9a-f-]{36}\.jpg$`;
  - lado da redução extra: `960`.
- **Textos exatos:**
  - "Preparando a foto..."
  - "A foto ficou grande demais. Escolha outra ou envie sem foto."
  - Título da seção de admin: "Denúncias". Botões: "Ocultar" e "Dispensar".
- **DOM** só com `no()` e `textContent`.
- **Credenciais.** Nunca imprimir senhas nem chaves. Os scripts leem as chaves locais de `npx supabase status -o json`, por `scripts/teste/comum.mjs`.

## Review Focus

1. Um visitante sem login, uma conta comum, uma conta em observação e um admin: cada um lê exatamente o que a política permite. A conta em observação vê as próprias fotos como hoje vê os relatos.
2. Um app antigo, que envia `<uid>/<uuid>.jpg`: o upload é recusado e o relato sem foto continua funcionando.
3. Duas abas, ou dois toques no envio: no máximo um relato. A foto não é reaproveitada por outro relato nem por outra conta.
4. Trocar de foto durante o preparo, sair da tela e voltar: nenhuma foto errada é enviada.
5. A limpeza nunca apaga a foto de um relato visível, e a prévia não apaga nada.

---

### Task 1: Servidor, fotos privadas, `relatar` e retenção

**Files:**
- Create: `estamos-de-olho/supabase/migrations/20261217000500_fotos_privadas.sql`
- Test: `estamos-de-olho/supabase/tests/29_fotos_privadas.test.sql`

**Interfaces:**
- Produces: `public.foto_legivel(p_name text) returns boolean`.
  - É verdadeiro se existe um relato `r` com `r.foto_path = p_name`, `not r.oculto`, o problema com status `aberto` ou `resolvido` e `app.visivel_ao_chamador(r.usuario_id)`.
  - Também é verdadeiro quando o chamador é admin com aal2: use a checagem de `app.exigir_admin` em forma booleana, sem lançar erro.
- Produces: `public.foto_envio_permitido(p_name text) returns boolean`.
  - Exige `auth.uid()` não nulo e `p_name ~ '^[0-9a-f-]{36}\.jpg$'`.
  - Exige menos de `app.cfg('fotos_por_dia')` objetos em `storage.objects` com `bucket_id='fotos'`, `owner_id = auth.uid()::text` e `created_at > now() - interval '24 hours'`.
- **Políticas de `storage.objects`:**
  - `update storage.buckets set public = false where id = 'fotos'`.
  - Remover `fotos_insert_propria_pasta`.
  - `fotos_insert`: insert, para `authenticated`, com `bucket_id='fotos' and public.foto_envio_permitido(name)`.
  - `fotos_select`: select, para `anon` e `authenticated`, com `bucket_id='fotos' and public.foto_legivel(name)`.
- **`relatar`** muda só o passo 3: aceita `p_foto_path` null, ou no formato novo **e** com um objeto `fotos` de mesmo `name` e `owner_id = v_uid::text`, **e** sem nenhum relato usando esse `foto_path`. Senão dá `foto_invalida`.
- **Retenção:**
  - Produces: tabela `public.fotos_retencao(path text primary key, motivo text not null, desde timestamptz not null)`, com RLS ligado e sem grants.
  - Produces: `public.fotos_para_limpar() returns table(path text, bytes bigint, motivo text, apagavel boolean)`.
    - Lista os objetos do bucket `fotos` com motivo `'orfa'`, `'oculta'`, `'expirada'` ou `'conta_excluida'`.
    - Faz upsert de `fotos_retencao` para os três últimos.
    - `apagavel` é: órfã com `created_at` há mais de 24 horas, ou os outros motivos com `desde` há mais de 30 dias.
    - Fotos de relatos visíveis nunca aparecem.

- [ ] **Step 1: Escrever os testes**, com `plan(N)`. Use `set local role anon` ou `tests.como(uid)` para avaliar as funções. Insira linhas em `storage.objects` como postgres para simular arquivos (`bucket_id`, `name`, `owner_id`, `created_at`, `metadata` com `size`).
  - `legivel_aberto`: a foto de um relato de problema aberto é true para anon.
  - `legivel_pendente`: false para anon.
  - `legivel_oculto`: depois de `admin_ocultar_relato`, false para anon.
  - `legivel_orfa`: false.
  - `legivel_banido`: a foto de um autor banido é false para anon.
  - `legivel_admin`: um admin aal2 lê a foto de um pendente. Um admin aal1 não lê.
  - `envio_formato`: `uuid.jpg` é true; `<uid>/<uuid>.jpg` é false; `../x.jpg` é false; anon é false.
  - `envio_limite`: com 20 objetos da conta nas últimas 24 horas, é false. Com 19, é true.
  - `relatar_foto_dono`: o objeto é de outra conta, então `foto_invalida`.
  - `relatar_foto_inexistente`: dá `foto_invalida`.
  - `relatar_foto_reuso`: o segundo relato com a mesma foto dá `foto_invalida`.
  - `relatar_foto_formato_antigo`: dá `foto_invalida`.
  - `relatar_sem_foto`: continua igual.
  - `limpar`:
    - uma órfã com 25 horas é apagável, e com 23 horas não é;
    - uma oculta aparece com `apagavel = false` e cria a linha em `fotos_retencao`;
    - com `desde` recuado 31 dias, fica apagável;
    - a foto de um relato visível não aparece;
    - anon e authenticated não executam `fotos_para_limpar` (`throws_ok` com permissão negada).
  - `bucket_privado`: `storage.buckets.public` é false.
- [ ] **Step 2: Rodar.** `npx supabase db reset && npx supabase test db`. Esperado: o teste 29 FALHA.
- [ ] **Step 3: Implementar** a migration. Inclua `insert into public.config (chave, valor) values ('fotos_por_dia', 20)`.
- [ ] **Step 4: Rodar de novo.** Esperado: Result PASS em todos os testes. Depois rode `cd web && npm run teste:criar`.
- [ ] **Step 5: Commit** com a mensagem `feat(fotos): bucket privado, caminho opaco, leitura por política e retenção`.

### Task 2: Denúncias, servidor e tela de admin

**Files:**
- Create: `estamos-de-olho/supabase/migrations/20261217000600_denuncias_fila.sql`
- Test: `estamos-de-olho/supabase/tests/30_denuncias_fila.test.sql`
- Modify:
  - `estamos-de-olho/web/src/api.js`
  - `estamos-de-olho/web/src/telas/admin.js`
  - `estamos-de-olho/web/src/admin.js` (funções puras)
- Test: `estamos-de-olho/web/src/admin.test.js`

**Interfaces:**
- Produces: as colunas `denuncias.decisao text check (decisao in ('ocultado','dispensado'))`, `decidido_em timestamptz` e `decidido_por uuid references perfis(id)`.
- Produces: `public.admin_listar_denuncias() returns jsonb`. É um array, ordenado pela `ultima` mais recente, de objetos `{relato_id, problema_id, categoria, descricao, foto_path, quantidade, motivos (array dos 5 mais recentes), primeira, ultima}`. Só entram denúncias com `decisao is null`.
- Produces: `public.admin_decidir_denuncia(p_relato_id uuid, p_decisao text) returns void`.
  - `'ocultar'`: oculta o relato e grava `decisao='ocultado'`.
  - `'dispensar'`: grava `decisao='dispensado'`.
  - Os dois gravam `decidido_em = app.agora()` e `decidido_por = auth.uid()` em todas as denúncias abertas do relato.
  - Outro valor dá `parametros_invalidos`. Sem denúncia aberta, dá `nao_encontrado`.
- Produces, no app:
  - `api.js`: `adminListarDenuncias()` e `adminDecidirDenuncia(relatoId, decisao)`;
  - `admin.js`: a função pura `textoDenuncia(item) → string`, como "3 denúncias · última em 12/12/2026". Com quantidade 1, "1 denúncia · …".

- [ ] **Step 1: Testes pgTAP.**
  - Quem não é admin recebe o erro de admin. Um admin aal1 também.
  - Duas denúncias no mesmo relato aparecem como um item com `quantidade` 2.
  - `ocultar` oculta o relato e fecha as duas. O item some da lista.
  - `dispensar` fecha sem ocultar.
  - Uma decisão inválida dá `parametros_invalidos`.
  - Uma nova denúncia depois da decisão reabre o item, com quantidade 1.

  No Vitest, testar `textoDenuncia`.
- [ ] **Step 2: Rodar os testes.** Esperado: FALHA.
- [ ] **Step 3: Implementar a migration e a seção "Denúncias"** em `telas/admin.js`, seguindo o padrão das seções existentes.
  - A foto aparece por `createSignedUrls([foto_path], 600)`. Se a assinatura falhar, a foto não aparece.
  - Os botões "Ocultar" e "Dispensar" chamam a RPC e recarregam a seção.
- [ ] **Step 4: Rodar.** `npx supabase db reset && npx supabase test db` deve dar PASS, e `cd web && npm test && npm run build` também. Depois rode `npm run teste:criar`.
- [ ] **Step 5: Commit** com a mensagem `feat(admin): fila de denúncias com decisão registrada`.

### Task 3: App, leitura assinada e envio seguro

**Files:**
- Modify:
  - `estamos-de-olho/web/src/telas/detalhe.js`
  - `estamos-de-olho/web/src/telas/relatar.js`
  - `estamos-de-olho/web/src/imagem.js`
- Create: `estamos-de-olho/web/src/fotos.js`
- Test:
  - `estamos-de-olho/web/src/fotos.test.js`
  - `estamos-de-olho/web/src/imagem.test.js`
  - `estamos-de-olho/web/src/relatar.test.js`

**Interfaces:**
- Consumes: o caminho novo `<uuid>.jpg` e as políticas da Task 1.
- Produces, em `fotos.js`:
  - `caminhoNovaFoto(uuid) → \`${uuid}.jpg\``.
  - `urlsAssinadas(cliente, paths) → Promise<Map<path,url>>`. Faz uma chamada `cliente.storage.from('fotos').createSignedUrls(paths, 600)`, ignora os itens com erro e, se a chamada falhar, devolve um Map vazio.
- Produces, em `imagem.js`: `comprimirImagem(file)` tenta 0.75 e 0.6 em `LADO_MAX`. Se ainda passar de `TAMANHO_MAX_BYTES`, refaz em `LADO_REDUZIDO = 960` com 0.6. Se ainda passar, rejeita com `Error('foto_grande')`. Exporte `LADO_REDUZIDO` e a função pura `proximaTentativa(tamanho, etapa) → {lado, qualidade} | null`, que pode ser testada sem canvas.
- Produces, em `telas/relatar.js`, as funções puras:
  - `estadoEnvio({ preparando, temFoto }) → { enviarHabilitado, semFotoHabilitado }`: `enviarHabilitado = !preparando && temFoto`, e `semFotoHabilitado = true`;
  - `caminhoParaEnvio(fotoEnviada, foto) → 'reaproveitar' | 'subir' | 'nenhum'`: `'reaproveitar'` quando `fotoEnviada` existe e pertence a esta foto.

- [ ] **Step 1: Testes.**
  - `caminhoNovaFoto` não contém "/".
  - `urlsAssinadas` com um cliente falso: mapeia os sucessos, ignora o item com erro e devolve um Map vazio numa exceção.
  - `proximaTentativa`: a sequência e o null no fim.
  - `estadoEnvio` e `caminhoParaEnvio`.
- [ ] **Step 2: Rodar `npm test`.** Esperado: FAIL.
- [ ] **Step 3: Implementar.**
  - **`detalhe.js`:** os dois usos de `getPublicUrl` passam a usar `urlsAssinadas`, com uma chamada para todas as fotos do detalhe. Foto sem URL não aparece.
  - **`relatar.js`, preparo da foto:**
    - um contador `seqFoto` descarta preparos antigos: ao trocar, remover ou sair;
    - enquanto prepara, "Enviar" fica desabilitado e aparece "Preparando a foto...";
    - `foto_grande` mostra o texto exato.
  - **`relatar.js`, envio:**
    - o upload usa `caminhoNovaFoto(crypto.randomUUID())`;
    - depois do upload, guarde `s.fotoEnviada = { path, foto: s.foto }`;
    - numa nova tentativa, reaproveite o caminho;
    - trocar ou remover a foto zera `s.fotoEnviada`;
    - remova o comentário "a foto fica órfã (aceitável)";
    - ao sair da tela, libere a URL da prévia (`limparFoto`).
- [ ] **Step 4: Rodar `npm test && npm run build`.** Esperado: OK.
- [ ] **Step 5: Commit** com a mensagem `fix(fotos): leitura assinada, preparo sem corrida e reenvio sem duplicar`.

### Task 4: Teste HTTP do Storage e script de limpeza

**Files:**
- Create: `estamos-de-olho/scripts/fotos/limpar.mjs`
- Create: `estamos-de-olho/scripts/teste/fotos-http.mjs`
- Modify: `estamos-de-olho/web/package.json` (scripts `teste:fotos` e `fotos:limpar`)
- Test: `estamos-de-olho/scripts/fotos/limpar.test.js` (funções puras), rodado pelo Vitest do web. Confira a configuração `include` do Vitest e ajuste se precisar, como `scripts/teste/comum.test.js` já é incluído.

**Interfaces:**
- Consumes: `fotos_para_limpar()`, as políticas, `scripts/teste/comum.mjs` (`ambienteLocal`, `hostLocal`, `ErroCurto`) e as contas de `scripts/teste/.contas.json`. Essas contas são criadas por `teste:criar`. Nunca imprima as senhas.
- Produces, em `limpar.mjs`, as funções puras:
  - `resumoLimpeza(linhas) → { total, apagaveis, bytesApagaveis, porMotivo }`;
  - `podeRodar(url, argv) → boolean`, que é true para host local, ou para remoto com `--permitir-remoto`.
- Produces: `npm run fotos:limpar`. Sem argumentos, imprime só a prévia. Com `-- --apagar`, apaga os apagáveis pela API do Storage (`remove`), usando a chave `service_role` local.

- [ ] **Step 1: Testes Vitest** de `resumoLimpeza` e `podeRodar`.
- [ ] **Step 2: Escrever `fotos-http.mjs`.** Contra o local, com um JPEG mínimo gerado no próprio script, faz e confere com `assert` cada passo:
  1. A conta A sobe `<uuid>.jpg` e relata com a foto, como pendente. Ponha o relato num ponto dentro de Jundiaí, longe dos dados de teste.
  2. Anon pede a assinatura: falha ou não devolve URL.
  3. Publica o problema pela via do banco, como postgres via psql, como os testes de dados fazem. Anon assina, e o GET da URL dá 200 com `content-type image/jpeg`.
  4. O GET em `/storage/v1/object/public/fotos/<path>` não dá 200.
  5. O admin oculta o relato. Anon assina de novo, e falha.
  6. Um upload em `<uid-da-conta>/<uuid>.jpg` é recusado.
  7. Uma órfã (upload sem relato) não é assinável por anon.
  8. O limite: sobe até completar 20 no dia, e o seguinte é recusado.
  9. No fim, apaga tudo o que criou: os objetos pela API e as linhas pelo psql. O script precisa ser repetível.

  Imprime "OK" por passo e sai com código 1 na primeira falha.
- [ ] **Step 3: Rodar.** `npx supabase db reset`, `cd web && npm run teste:criar && npm run teste:fotos`. Esperado: todos os passos OK. Rode `npm run fotos:limpar` e mostre a prévia. Rode `npm test && npm run build`.
- [ ] **Step 4: Commit** com a mensagem `test(fotos): prova por HTTP no Storage local e limpeza com prévia`.
