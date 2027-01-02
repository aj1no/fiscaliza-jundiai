# Lote D · Números claros, perguntas e mapa por área · Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implementar os itens 08 a 10: números com unidade e período, perguntas que chegam à tela e são medidas, e mapa consultado pela área visível sem perda silenciosa.

**Architecture:** Três migrations aditivas no Supabase local, cada uma com teste pgTAP próprio. As funções puras do app ficam em módulos testados pelo Vitest; as telas só ligam essas funções ao DOM. Uma prova por HTTP cobre o limite de 1000 linhas.

**Tech Stack:** Postgres 17 + PostGIS (Supabase CLI), pgTAP, Vite + JS puro + Leaflet, Vitest, Node (scripts).

> **Situação (16/12/2026):** Tarefa 1 concluída em 5d3c2bb. Por decisão do dono, as Tarefas 2 e 3 não foram executadas aqui: suas regras foram levadas para a integração da v5 (mapa MapLibre).

**Spec:** `docs/superpowers/specs/2026-12-16-numeros-perguntas-mapa-design.md`

## Global Constraints

- Todos os caminhos são relativos a `estamos-de-olho/`.
- **Commits e git.**
  - Stage só por caminho explícito, dentro de `estamos-de-olho/` ou `docs/superpowers/`. Nunca usar `git add -A`, `git add .`, `commit -a` nem `git stash`.
  - Não tocar em `backend/`, `frontend/`, `docs/` fora de `docs/superpowers/`, nos README da raiz, em `.env.example` nem no `.gitignore` da raiz.
  - Sem push. Sem dependência nova. Sem serviço pago. Nunca commitar chave; `web/.env` fica ignorado.
  - Trailer de commit: `Co-Authored-By: <nome do seu modelo> <noreply@anthropic.com>`.
- **RPCs.**
  - Toda RPC nova é `security definer` com `set search_path = public, app, extensions, pg_temp`.
  - Revogar de `public` e conceder explicitamente.
  - Admin chama `app.exigir_admin()`.
- **Compatibilidade com versões instaladas.**
  - `estatisticas` mantém todos os campos atuais.
  - `problemas_no_mapa` não muda.
  - `dispensar_pergunta` mantém a assinatura.
- **Interface.**
  - O DOM é montado só com `no()` e `textContent`.
  - Textos em pt-BR, com a marca "Estamos de olho".
- **Testes.**
  - `_helpers.psql` desliga o sorteio. Teste que precisa dele usa `update config set valor = 1 where chave = 'validacao_sorteio'`.
  - Relógio por `tests.em(ts)`. Contas por `tests.criar_usuario` e `tests.como(uid, aal)`.
- **Comandos de verificação.**
  - Banco: `npx supabase db reset` e depois `npx supabase test db` (na pasta `estamos-de-olho/`).
  - App: `npm test` e `npm run build` (na pasta `web/`).
  - Depois do reset, rode `npm run teste:criar` em `web/` para devolver os dados de teste.

## Review Focus

- Pendente aproximado perto da borda da caixa: o recorte usa o centro aproximado, nunca o ponto real. Teste: o pendente cujo ponto real está dentro da caixa, mas o centro aproximado está fora, não aparece. → Tarefa 3.
- Pergunta aberta e pessoa a 2 km: `sortear_pergunta` devolve null e não cria outra; ao voltar para perto, a mesma pergunta volta. → Tarefa 2.
- Período `tudo` com problema resolvido, reaberto e resolvido de novo: `publicados` conta 1, `consertos` conta 2 e `publicados_resolvidos` conta 1. → Tarefa 1.
- Cartão aberto quando a pergunta chega: ela não se perde nem gasta outra; abre ao fechar o cartão se ainda vale. → Tarefa 2 (função pura `podeRetomar`).
- Mapa com 1001 pontos visíveis: aviso de incompleto e nenhum pino duplicado ao juntar caixas. → Tarefa 3 (prova por HTTP).

---

### Task 1: Números com unidade e período (item 08)

**Files:**
- Create: `supabase/migrations/20261217000700_estatisticas_claras.sql`
- Create: `supabase/tests/31_estatisticas_claras.test.sql`
- Modify: `web/src/numeros.js`, `web/src/numeros.test.js`, `web/src/telas/numeros.js`, `web/src/situacao.js`, `web/src/situacao.test.js`, `web/src/telas/como-funciona.js` (exclusões em uma frase)
- Modify: `detalhe_problema`, dentro da mesma migration: copie a definição de `20261217000400_detalhe_contagens.sql` e acrescente `ciclo_inicio`.

**Interfaces:**
- Produz: em `estatisticas(p_periodo)`, os campos novos `referencia`, `periodo_inicio`, `publicados`, `consertos` e `publicados_resolvidos`; e, em cada item de `por_categoria`, `publicados`, `consertos` e `publicados_resolvidos`. Os campos antigos continuam iguais.
- Produz: `detalhe_problema(...)` com o campo novo `ciclo_inicio` (timestamptz, início do ciclo atual).
- Produz, em `web/src/numeros.js`:
  - `textoPeriodo(p)`: `'30d'` → `'nos últimos 30 dias'`, `'12m'` → `'nos últimos 12 meses'`, `'tudo'` → `'desde o início'`.
  - `textoDeTotal(x, y)`: `'Sem dados'` quando y é 0; senão `'X de Y'`.
  - `linhasConsertadas(cats)`: tipos com `publicados > 0`, ordenados por `publicados_resolvidos` e depois por `publicados`, ambos decrescentes.
- Produz, em `web/src/situacao.js`: `textoDias(n)` dá `'menos de 1 dia'` para 0, `'1 dia'` para 1 e `'{n} dias'` para os demais.

- [ ] **Step 1: escrever os testes pgTAP.** Arquivo `31_estatisticas_claras.test.sql`, com os casos do aceite do dono:
  - um problema antigo fechado agora;
  - um novo, aberto;
  - um resolvido duas vezes (2 ciclos fechados no período);
  - um reaberto depois de longa pausa;
  - um expirado;
  - uma categoria vazia.

  Para cada um, verifique `30d`, `12m` e `tudo`. Asserções obrigatórias:
  - O resolvido duas vezes publicado no período dá `publicados = 1`, `consertos = 2` e `publicados_resolvidos = 1`.
  - O expirado não conta em nada.
  - `periodo_inicio` é null em `tudo`.
  - Os campos antigos (`relatados`, `consertados`) continuam com o valor anterior.
  - A categoria vazia tem `publicados = 0`.
  - `detalhe_problema` devolve `ciclo_inicio` igual ao `inicio` do ciclo atual.

- [ ] **Step 2:** rode e confira que os testes novos falham.
- [ ] **Step 3:** escreva a migration. Comente no SQL as exclusões (pendente e expirado ficam fora; ciclo sem fim não entra no tempo).
- [ ] **Step 4:** rode o reset e o `test db`. Tudo deve passar, inclusive o `18_estatisticas`, sem nenhuma alteração.
- [ ] **Step 5: testes Vitest.**
  - `textoPeriodo`, `textoDeTotal(0, 0) === 'Sem dados'`, `textoDeTotal(0, 1) === '0 de 1'` e a ordem de `linhasConsertadas`.
  - Em `situacao.test.js`, um resolvido com `ciclo_atual: 1`, `dias_aberto: 0` e menos de 24 h dá `'Ficou menos de 1 dia aberto · consertado em …'`.
  - Um resolvido com `ciclo_atual: 2`, `ciclo_inicio` 3 dias antes de `resolvido_em` e `dias_aberto: 10` dá `'Último ciclo: 3 dias · 10 dias aberto ao todo · consertado em …'`.
  - Arredondamento para baixo: 3,9 dias dá `'3 dias'`.

- [ ] **Step 6: implementar.**
  - Faça `blocoResolvido` usar `textoDias`, `dias_aberto` e `ciclo_inicio`.
  - Sem `ciclo_inicio`, de uma versão antiga do servidor, use o cálculo antigo com arredondamento para baixo.
  - Na tela Números:
    - os cartões e a linha "Dos publicados {período}, resolvidos hoje", com o texto da spec;
    - a seção "O que mais foi consertado", que mostra "X de Y resolvidos hoje";
    - a nota de bairros, com o texto exato da spec.
  - Remova os usos de `porcentagem` e `textoPorcentagem` que ficarem sem uso, e os testes deles.
  - Se a versão do servidor não trouxer `publicados`, use os campos antigos sem percentual.
- [ ] **Step 7:** rode `npm test` e `npm run build`.
- [ ] **Step 8:** commit `feat(numeros): publicados, consertos e resolvidos hoje com período e unidade`.

### Task 2: Perguntas que chegam à tela e são medidas (item 09)

**Files:**
- Create: `supabase/migrations/20261217000800_perguntas_exibidas.sql`
- Create: `supabase/tests/32_perguntas_exibidas.test.sql`
- Modify: `web/src/pergunta.js`, `web/src/pergunta.test.js`, `web/src/api.js`, `web/src/telas/mapa.js`, `web/src/telas/pergunta.js`, `web/src/telas/admin.js`
- Modify, na mesma migration: `sortear_pergunta`. Copie a definição mais recente, de `20261217000200_area_checagens.sql`, e mude só o passo 2.

**Interfaces:**
- Produz, no SQL:
  - `marcar_pergunta_exibida(p_sorteio_id uuid) returns void`, com grant para authenticated. Grava `exibida_em` só se for null. Pergunta de outra conta, ou inexistente, dá `nao_encontrado`.
  - `admin_metricas_perguntas(p_dias int default 30) returns jsonb` com `{geradas, exibidas, respondidas, dispensadas, vencidas, desde}`. `p_dias` vai de 1 a 365; fora disso dá `parametros_invalidos`.
- Produz, em `api.js`: `marcarPerguntaExibida(id)` e `adminMetricasPerguntas(dias = 30)`.
- Produz, em `web/src/pergunta.js`:
  - `podeSortearAgora({ visivel, cartaoAberto, emCurso })`, que dá boolean.
  - `podeRetomar(guardada, pos, agoraMs)`. `guardada` é `{ pergunta, pos, }`; o resultado é true se `pergunta.expira_em > agora` e `distanciaMetros(guardada.pos, pos) <= 100`.
  - `deveRecarregarPinos(ultimaPos, pos, ultimaMs, agoraMs)`: true se nunca recarregou, ou se andou mais de 50 m e passaram pelo menos 30000 ms.

- [ ] **Step 1: testes pgTAP.**
  - `marcar_pergunta_exibida`:
    - guarda o primeiro horário e a segunda chamada não muda;
    - dá `nao_encontrado` para outra conta;
    - anon recebe erro.
  - `dispensar_pergunta` grava `dispensada_em`.
  - `sortear_pergunta`:
    - pessoa a 2 km da pergunta aberta: devolve null, não cria linha nova e não gasta cota (`count` de sorteadas igual);
    - de volta para perto, devolve a mesma `id`.
  - `admin_metricas_perguntas`:
    - conta corretamente 5 sorteios: 1 só gerado, 1 exibido, 1 respondido, 1 dispensado e 1 vencido;
    - recusa admin sem aal2 e conta comum;
    - não tem nenhuma chave com `lat`, `lng` ou `ponto`.
- [ ] **Step 2:** rode e confira que falham.
- [ ] **Step 3:** escreva a migration. O raio de "fora" é `app.cfg('raio_presenca_m')`, o mesmo de `responder_pergunta`.
- [ ] **Step 4:** reset e `test db`, tudo passa.
- [ ] **Step 5: testes Vitest.**
  - `podeSortearAgora`: tabela verdade.
  - `podeRetomar`: vencida dá false; 150 m dá false; 80 m e válida dá true.
  - `deveRecarregarPinos`: nunca recarregou dá true; 40 m dá false; 60 m com 10 s dá false; 60 m com 31 s dá true.
- [ ] **Step 6: implementar o app.**
  - **Em `telas/mapa.js`:**
    - Ligue `podeSortearAgora` e uma flag `sorteando`. Se a resposta chegar com `.folha` aberta, guarde `{ pergunta, pos }`.
    - Ao fechar qualquer cartão, chame `retomarPergunta()`, que usa `podeRetomar`. Ligue isso pelo caminho de fechamento existente, sem `MutationObserver` se der para evitar.
    - No evento `visibilitychange` para visível, chame `tentarSortear` sem o freio de distância e tempo: o servidor devolve a pergunta aberta sem gastar cota. A cota não depende do freio.
    - No vigia de posição, chame `carregar()` quando `deveRecarregarPinos` permitir, sem recentralizar.
  - **Em `telas/pergunta.js`:** ao abrir, chame `marcarPerguntaExibida`, em modo fire-and-forget com `.catch(() => {})`.
  - **Dispensa e navegação:** confira que desmontar a tela não chama `dispensar`; só o botão de dispensa e o fechar explícito chamam.
  - **Em `telas/admin.js`:** seção "Perguntas (30 dias)" com as cinco contagens e a nota "Exibidas: contadas a partir desta versão do app." Sem taxa. A seção não bloqueia a primeira pintura.
- [ ] **Step 7:** rode `npm test` e `npm run build`.
- [ ] **Step 8:** commit `feat(perguntas): exibir só com espaço, retomar sem gastar cota e medir estados`.

### Task 3: Mapa pela área visível (item 10)

**Files:**
- Create: `supabase/migrations/20261217000900_mapa_area.sql`
- Create: `supabase/tests/33_mapa_area.test.sql`
- Create: `web/src/area.js`, `web/src/area.test.js`
- Create: `scripts/teste/mapa-http.mjs`, seguindo o padrão de `scripts/teste/fotos-http.mjs` e `comum.mjs`.
- Modify: `web/src/api.js`, `web/src/telas/mapa.js`, `web/package.json` (script `teste:mapa`)

**Interfaces:**
- Produz, no SQL: `problemas_na_area(p_oeste float8, p_sul float8, p_leste float8, p_norte float8, p_user_lat float8 default null, p_user_lng float8 default null, p_categorias public.categoria[] default null, p_status text default null, p_limite int default 500)`.
  - Devolve as mesmas colunas de `problemas_no_mapa`, ordenadas por `criado_em desc, id`.
  - Devolve no máximo `p_limite + 1` linhas.
  - Grant para anon e authenticated.
- Produz, em `api.js`: `problemasNaArea({ caixa: {oeste, sul, leste, norte}, userLat, userLng, categorias, status, limite = 500 })`.
- Produz, em `web/src/area.js`:
  - `caixaComMargem(b, margem = 0.2)`, onde b é `{oeste, sul, leste, norte}`;
  - `chaveConsulta(caixa, filtros)`, que arredonda a 4 casas e devolve uma string;
  - `resultadoDaArea(linhas, limite = 500)`, que dá `{ pinos, incompleto }`;
  - `AVISO_INCOMPLETO = 'Há mais problemas nesta área. Aproxime o mapa.'`.

- [ ] **Step 1: testes pgTAP.**
  - Caixa que contém 3 de 5 problemas devolve 3.
  - Ordem estável.
  - Com `p_limite = 2`, devolve 3 linhas, o sinal de incompleto.
  - `p_limite` 0 ou 501 é ajustado para 1 ou 500.
  - Caixa invertida, nula ou com lado de 0,6° dá `area_invalida`.
  - Filtro de status e de categoria igual ao de `problemas_no_mapa`.
  - Anon não vê pendente com coordenada real.
  - O pendente cujo ponto real está dentro da caixa, mas o centro aproximado está fora, não aparece; o contrário aparece, com `aproximado = true`.
- [ ] **Step 2:** rode e confira que falham.
- [ ] **Step 3:** escreva a migration, filtrando pela posição mostrada. Use a mesma lateral de `problemas_no_mapa` (`app.ponto_visivel` e `app.centro_aproximado`).
- [ ] **Step 4:** reset e `test db`, tudo passa.
- [ ] **Step 5: testes Vitest de `area.js`.**
  - `caixaComMargem` com 20%.
  - Chaves iguais para caixas que diferem só na 5ª casa.
  - `resultadoDaArea` com 501 linhas dá 500 pinos e `incompleto` true; com 500, false.
- [ ] **Step 6: implementar a tela do mapa.**
  - `carregar()` usa `map.getBounds()` com margem, espera 300 ms depois de `moveend` e pula a consulta quando a chave é igual à última bem-sucedida.
  - Mantém o descarte de resposta antiga por `seq` e mostra `AVISO_INCOMPLETO` quando faltar pino.
  - Na falha, não limpa os pinos e mostra uma mensagem que diz onde ficam os canais de atendimento, pelo nome real da aba ou tela no app.
  - Filtros e atualização depois de responder continuam funcionando.
- [ ] **Step 7: prova por HTTP em `scripts/teste/mapa-http.mjs`.**
  - Recusa rodar fora do ambiente local, com `ambienteLocal`.
  - Insere, por psql, N problemas `aberto` sintéticos espalhados dentro de Jundiaí, com N = 999, 1000 e 1001.
  - Para cada N:
    - mostra que `problemas_no_mapa`, via anon HTTP, devolve `min(N, 1000)`, documentando o corte;
    - mostra que `problemas_na_area`, percorrendo uma grade de caixas (no máximo 0,5° de lado e limite 500, subdividindo quando vier incompleto), cobre os N `id` sem duplicar.
  - Imprime o tempo e os bytes de cada modo.
  - No fim, apaga tudo o que criou. Rodar de novo funciona.
  - Acrescente `"teste:mapa": "node ../scripts/teste/mapa-http.mjs"` em `web/package.json`.
- [ ] **Step 8:** rode `npm test`, `npm run build`, `npm run teste:mapa` e `npm run teste:criar`.
- [ ] **Step 9:** commit `feat(mapa): consulta pela área visível com limite, aviso e prova de 1001 pontos`.
