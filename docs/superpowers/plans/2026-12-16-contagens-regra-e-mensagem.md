# Lote B: contagens separadas, regra única e mensagem útil

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fazer o cartão, o detalhe, o envio e a mensagem para a prefeitura contarem as coisas certas, seguirem a mesma regra e não prometerem o que não é verdade.

**Architecture:**
- `detalhe_problema` ganha `ciclo_atual`, `reaberto_em` e `vistos_ciclo`, numa migration nova.
- No app, `situacao.js` concentra a regra de publicação e as contagens.
- `mensagem.js` monta o texto conforme o estado do problema e o modo (primeiro pedido ou cobrança).
- `telas/e-agora.js` mostra os modos e os avisos.

**Tech Stack:** Supabase local (Postgres 17, PostGIS, pgTAP), Vite com JS puro e Vitest.

**Spec:** `docs/superpowers/specs/2026-12-16-contagens-regra-e-mensagem-design.md`

## Global Constraints

- **Ambiente.** Só local, com dados sintéticos. Sem push, sem serviço novo e sem dependência nova. Nenhum envio real à prefeitura.
- **Higiene do git.** Use `git add <caminho>` explícito, só com os arquivos da tarefa. Nunca `git add -A`, `git add .`, `commit -a` nem `git stash`. O repositório tem alterações do dono em `backend/`, `frontend/`, `docs/` e nos README da raiz, que não podem ser tocadas.
- **DOM.** Só via `no()` e `textContent`.
- **Migrations novas** depois de `20261217000300`. Nunca editar migrations antigas.
- **Funções do banco.** As RPCs mantêm `security definer`, `set search_path = public, app, extensions, pg_temp` e os grants atuais.
- **Testes do banco.** `_helpers.psql` desliga o sorteio. Testes do sorteio ligam `validacao_sorteio = 1` dentro da transação. O relógio é controlado com `tests.em(ts)`, ou o equivalente que `_helpers.psql` já oferece.
- **Textos exatos**, copiados como estão:
  - sucesso com sorteio: "Relato recebido. Quem passar pelo local poderá ser convidado a confirmar."
  - sucesso no clássico: "Relato recebido. Ele precisa ser relatado por outras pessoas para aparecer no mapa."
  - sucesso sem dados: "Relato recebido."
  - ao lado do "Eu também vi": "Registra que você viu. Não conta para publicar nem para resolver."
  - aberto na mensagem: "O problema está aberto há N dias e foi confirmado pela comunidade no Estamos de Olho." Sem `dias_aberto`: "O problema foi confirmado pela comunidade no Estamos de Olho."
  - reaberto na mensagem: "O problema voltou a ser relatado em DD/MM/AAAA no Estamos de Olho."
  - pendente na mensagem: "O problema foi relatado no Estamos de Olho e ainda aguarda confirmação."
  - aviso fixo do e-agora: "O Estamos de olho não envia nada à prefeitura. O pedido só existe quando você enviar e receber o número do protocolo."
  - resolvido no e-agora: "Este problema já foi consertado. Não há pedido a fazer."
  - link que não carrega: "Não foi possível carregar este problema. Ele pode estar esperando confirmação ou não existir mais."
- **e-156:** `https://jundiai.sp.gov.br/156/`

## Review Focus

1. Um servidor antigo, sem `vistos_ciclo` nem `ciclo_atual`: o app não quebra e não volta a somar.
2. Uma conta em observação: o próprio toque aparece só para ela e nunca entra na mensagem externa. A mensagem não tem números.
3. Um "Eu também vi" do ciclo 1 não conta no ciclo 2, mesmo no mesmo dia.
4. A troca de modo na mensagem não apaga o texto que a pessoa editou.
5. A categoria "Outros", a falta de bairro e a localização aproximada: a mensagem continua gramatical e com acentos.

---

### Task 1: Servidor, contagens por ciclo

**Files:**
- Create: `estamos-de-olho/supabase/migrations/20261217000400_detalhe_contagens.sql`
- Test: `estamos-de-olho/supabase/tests/28_detalhe_contagens.test.sql`

**Interfaces:**
- Produces: em `detalhe_problema(p_id, p_user_lat, p_user_lng)`, os novos campos:
  - `ciclo_atual int`;
  - `reaberto_em timestamptz | null`;
  - `vistos_ciclo int`.

  Os outros campos ficam idênticos.
- Produces: `app.vistos_ciclo_vis(p_problema uuid, p_ciclo int) returns int`. Ela conta contas distintas e válidas (`app.conta_valida`) cujo `vistos.criado_em` está entre o `inicio` do ciclo e o `fim` (quando houver). Soma 1 quando o chamador está em observação e tem toque no período, como `vistos_total_vis`.

- [ ] **Step 1: Escrever os testes**, com `plan(N)`:
  - **`mesmo_autor_dois_dias`:** um aberto. O autor toca "Eu também vi" hoje e amanhã (relógio). `vistos_ciclo` fica 1, e `relatores_ciclo` fica 1.
  - **`dois_vistos`:** duas outras contas tocam, e `vistos_ciclo` vira 2.
  - **`reabertura_zera`:** um problema resolvido e reaberto (ciclo 2), com vistos só no ciclo 1.
    - `vistos_ciclo` é 0.
    - `ciclo_atual` é 2.
    - `reaberto_em` é igual a `ciclos.inicio` do ciclo 2.
    - `vistos_total` continua contando o antigo.
  - **`mesmo_dia_antes`:** um visto antes da reabertura, no mesmo dia, não conta no ciclo 2.
  - **`nao_reaberto`:** no ciclo 1, `reaberto_em` é null.
  - **`banida`:** o visto de uma conta banida não conta.
  - **`observacao`:**
    - a conta em observação vê `vistos_ciclo` 1;
    - outra conta vê 0;
    - anônimo vê 0.
  - **`campos_iguais`:** compare um detalhe antes e depois sem os três campos novos. As chaves antigas continuam presentes.
- [ ] **Step 2: Rodar.** `npx supabase db reset` e depois `npx supabase test db`. Esperado: o teste 28 FALHA.
- [ ] **Step 3: Implementar.**
  - Copie a definição atual de `detalhe_problema` de `20261216000300_sorteio_continua.sql`, como `create or replace`, e acrescente os três campos.
  - Crie `app.vistos_ciclo_vis` sem grant para anon ou authenticated, porque fica no schema `app`.
- [ ] **Step 4: Rodar de novo.** `npx supabase db reset && npx supabase test db`. Esperado: Result PASS. Depois rode `cd web && npm run teste:criar`.
- [ ] **Step 5: Commit** com a mensagem `feat(detalhe): vistos por ciclo e data da reabertura`.

### Task 2: App, regra única e contagens separadas

**Files:**
- Modify:
  - `estamos-de-olho/web/src/situacao.js`
  - `estamos-de-olho/web/src/telas/relatar.js` (`mensagemDeSucesso`)
  - `estamos-de-olho/web/src/telas/cartao.js` e `telas/detalhe.js` (a dica ao lado do "Eu também vi")
  - `estamos-de-olho/web/src/como-funciona.js`
- Test:
  - `estamos-de-olho/web/src/situacao.test.js`
  - `relatar.test.js`
  - `como-funciona.test.js`

**Interfaces:**
- Consumes: `vistos_ciclo` da Task 1, que pode faltar num servidor antigo.
- Produces, em `situacao.js`: `regraDePublicacao(d) → { modo: 'sorteio'|'classico'|null, feitos: number|null, meta: number|null, texto: string }`.
  - **sorteio:** `limiar_sorteado != null`. O texto é `"X de Y confirmações"`, e o título do pendente é "Esperando confirmação de quem passa pelo local".
  - **clássico:** `sorteadas_sim` e `limiar_sorteado` nulos, com `limiar_publicacao > 0`. O texto é `"X de Y relatos"`, com X = `relatores_ciclo`, e o título é "Esperando mais pessoas relatarem".
  - **null:** qualquer outro caso, inclusive `d` nulo. O texto é "Esperando confirmação", e o título também.
- Produces, em `situacao.js`: `contagemAberto(d) → string`.
  - Exemplos: "1 relato", "3 relatos", "1 relato · visto de novo por 1 pessoa", "2 relatos · visto de novo por 3 pessoas".
  - A parte dos vistos usa `vistos_ciclo` e só aparece quando ele é maior que 0. Nunca usa `vistos_total`.
- Remove: a função `pessoasViram`. A Task 3 deixa de usá-la em `mensagem.js`, e esta tarefa não pode quebrar o build. Mantenha-a até a Task 3, ou troque o uso em `mensagem.js` por uma constante temporária: o build tem de passar.

- [ ] **Step 1: Escrever os testes.**
  - `regraDePublicacao`:
    - com sorteio, 0/2 e 1/2;
    - um limiar diferente, como 3;
    - o clássico 2/3;
    - `{}` e `null` devolvem neutro.
  - `blocoSituacao`: o pendente usa a regra. O aberto usa `contagemAberto`, e o autor com relato e visto aparece como "1 relato · visto de novo por 1 pessoa", nunca "2".
  - `mensagemDeSucesso`: os três textos exatos, e "somou" continua igual.
  - `paragrafosComoFunciona({sorteio:null})`: não contém "diferentes o relatam", que é o texto clássico. Use um texto neutro: "Um problema só aparece no mapa depois de ser confirmado por moradores. Enquanto isso ele fica pendente, com a localização aproximada."
  - `textoSituacaoRelato('pendente')` → "Esperando confirmação".
- [ ] **Step 2: Rodar `npm test`.** Esperado: FAIL.
- [ ] **Step 3: Implementar.**
  - Ponha a dica do "Eu também vi" como `no('p','dica', …)` logo abaixo do botão, no cartão e no detalhe.
- [ ] **Step 4: Rodar `npm test && npm run build`.** Esperado: OK.
- [ ] **Step 5: Commit** com a mensagem `fix(situacao): uma regra só e contagens sem soma`.

### Task 3: App, mensagem para a prefeitura

**Files:**
- Modify:
  - `estamos-de-olho/web/src/mensagem.js`
  - `estamos-de-olho/web/src/telas/e-agora.js`
  - `estamos-de-olho/web/src/canais.js` (e156)
- Test: `estamos-de-olho/web/src/mensagem.test.js`

**Interfaces:**
- Consumes: `status`, `dias_aberto`, `ciclo_atual`, `reaberto_em`, `aproximado`, `raio_m`, `lat`, `lng`, `bairro` e `categoria` do detalhe.
- Produces: `montarMensagem(d, { urlProblema, modo = 'primeiro' }) → { assunto, corpo } | null`.
  - Resolvido → null.
  - `modo` é `'primeiro'` ou `'cobrar'`.
  - **primeiro:** abre com "Olá. Gostaria de pedir o conserto de <cat> <lugar>." Sem linha de protocolo.
  - **cobrar:** abre com "Olá. Já pedi o conserto de <cat> <lugar> e ainda não foi resolvido." Leva "Protocolo do 156: [escreva aqui]".
  - **Localização exata:** "Localização no mapa: <maps>".
  - **Localização aproximada:** "Localização aproximada (área de cerca de <raio_m ?? 200> m): <maps>", e na linha seguinte "Rua ou ponto de referência: [escreva aqui]".
  - **Situação:**
    - pendente: o texto exato de pendente, mais a linha "O que estou vendo: [escreva aqui]", e nenhum link;
    - aberto com `ciclo_atual > 1` e `reaberto_em`: o texto de reaberto, com a data em pt-BR DD/MM/AAAA, mais "Ver detalhes: <url>";
    - aberto: o texto de aberto, mais "Ver detalhes: <url>".
  - Nenhum número de pessoas.
- Produces, em `mensagem.js`: `deveTrocarTexto(atual, ultimoGerado) → boolean`, que devolve true só quando `atual === ultimoGerado`.

- [ ] **Step 1: Escrever os testes.**
  - pendente sem "http" de app (o link do Google Maps pode), sem "Fotos" e sem "Protocolo";
  - aberto com "Ver detalhes: " seguido da url;
  - reaberto com a data;
  - aproximado com o raio e a linha da referência;
  - "Outros" e a falta de bairro ("em Jundiaí");
  - cobrar com protocolo e primeiro sem;
  - resolvido → null;
  - nenhum corpo casa `/\d+ morador/`;
  - `deveTrocarTexto`.
- [ ] **Step 2: Rodar `npm test`.** Esperado: FAIL.
- [ ] **Step 3: Implementar `e-agora.js`.**
  - Dois botões de alternância, "Primeiro pedido" e "Cobrar um pedido", com `aria-pressed`. Trocar de modo só refaz o texto se `deveTrocarTexto`. Se não refizer, o status diz "Você editou a mensagem, então ela não foi trocada."
  - Os rótulos ficam "✉️ Abrir no meu e-mail (Ouvidoria)" e "💬 Mandar pelo WhatsApp da prefeitura".
  - O aviso fixo fica sob os botões. "Mensagem copiada." continua.
  - Se `montarMensagem` devolver null, mostra o texto de resolvido. Se o carregamento falhar, mostra o texto de link que não carrega.
  - Em `canais.js`, `e156.href` passa a ser a URL do e-156, com o comentário "conferido em 16/12/2026". Marque o WhatsApp com "dono: reconferir".
- [ ] **Step 4: Rodar `npm test && npm run build`.** Esperado: OK.
- [ ] **Step 5: Commit** com a mensagem `fix(mensagem): sem número, sem link restrito, primeiro pedido e cobrança`.
