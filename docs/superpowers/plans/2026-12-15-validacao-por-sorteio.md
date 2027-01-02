# Validação por sorteio: plano de implementação

> **Para agentes:** sub-skill obrigatória: use superpowers:subagent-driven-development ou superpowers:executing-plans para implementar este plano tarefa por tarefa. Os passos usam caixas de marcação (`- [ ]`) para acompanhar o andamento.

**Objetivo:** quem confirma um problema passa a ser sorteado pelo servidor entre as pessoas no local. Isso vale para publicar pendentes e para checar, de tempos em tempos, se os abertos continuam lá.

**Arquitetura:**
- **Banco.**
  - Uma tabela nova, `sorteios`, e duas RPCs públicas: `sortear_pergunta` e `responder_pergunta`, mais `dispensar_pergunta`.
  - Funções `app.*` com as regras de elegibilidade, chance, independência e desfecho.
  - `relatar` deixa de publicar quando a chave nova `validacao_sorteio` = 1.
- **Front.** Um cartão de pergunta no mapa e textos novos na página do problema, no Sobre e na tela de admin.

**Tecnologia:** Supabase (Postgres 17, PostGIS, pg_cron, pgTAP); Vite com JS puro em módulos ES; Leaflet; Vitest com funções puras.

**Spec:** `docs/superpowers/specs/2026-12-15-validacao-por-sorteio-design.md`. Ler as seções 5.1 a 5.8; elas são a autoridade.

## Restrições globais

- **Regras no banco.** Toda regra de contagem e de sorteio roda no banco, em funções `security definer` com `set search_path` fixo, `revoke all ... from public` e `grant execute ... to anon, authenticated`. Nunca confiar no cliente.
- **Custo e dependências.** Nenhuma dependência nova. Custo zero.
- **Localização.** A posição de quem responde **não é guardada** em nenhuma tabela.
- **Presença.** Raio de `app.cfg('raio_presenca_m')` (150).
- **Chaves novas em `config` e seus padrões:**

  | Chave | Padrão |
  |---|---|
  | `validacao_sorteio` | 1 |
  | `sorteio_chance_pct` | 50 |
  | `sorteio_validade_min` | 10 |
  | `sorteio_max_dia` | 5 |
  | `confirmacoes_sorteadas_publicar` | 2 |
  | `nao_para_descartar` | 2 |
  | `nao_para_analise` | 3 |
  | `dias_ampliar_sorteio` | 7 |
  | `dias_limpar_sorteios` | 90 |

- **DOM.** Só com `no()`/`textContent`; nunca `innerHTML` com dados.
- **Acessibilidade.** Fonte do corpo 16px (mínimo 15px), alvos de toque de 48px, contraste AA. Situação nunca indicada só por cor.
- **Git.**
  - `git add` só dos caminhos da tarefa, nunca `-A`, `.` ou `commit -a`. O repositório tem mudanças do dono fora de `estamos-de-olho/`.
  - Os commits terminam com `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- **Testes do banco.**
  - `npx supabase db reset && npx supabase test db`, rodado em `estamos-de-olho/`, termina com `Result: PASS`.
  - O helper `supabase/tests/_helpers.psql` passa a fixar `validacao_sorteio = 0`. Assim os testes antigos seguem a regra antiga (3 relatos publicam).
  - Os testes novos ligam a chave com `update config set valor = 1 where chave = 'validacao_sorteio'`.
  - Para tornar o sorteio determinístico, os testes usam `sorteio_chance_pct` = 0 ou 100.

## Foco da revisão

1. **Forçar o sorteio.** Chamar `sortear_pergunta` várias vezes no mesmo lugar não pode criar um sorteio novo para um par (conta, problema, ciclo) que já foi sorteado. As exceções são as de 5.7.1: os 7 dias e o relato novo.
2. **Quem relatou ou é ligado a quem relatou.** Essa conta nunca recebe pergunta sobre esse problema. Isso vale para contas criadas até `obs_seq_minutos` de um relator e para contas que relataram junto com um relator em `obs_grupo_problemas` ou mais problemas.
3. **Resposta fora do raio ou depois de vencida.** É recusada (`fora_do_raio`, `pergunta_expirada`) e não conta.
4. **Empate num pendente** (≥2 Sim e ≥2 Não). Vai para em análise com motivo `publicacao`. Não publica nem descarta.
5. **Pendentes que já existiam quando a chave é ligada.** Não publicam só por terem 3 relatos. Passam a esperar 2 Sim sorteados.
6. **Ler as regras do sorteio.** Um anônimo que consulta a tabela `config` não vê a chance, o limite diário nem as contagens de descarte e verificação.

---

### Task 1: tabela, chaves e sorteio

**Arquivos:**
- Criar: `estamos-de-olho/supabase/migrations/20261216000100_sorteio_base.sql`
- Alterar: `estamos-de-olho/supabase/tests/_helpers.psql`
- Criar: `estamos-de-olho/supabase/tests/19_sorteio.test.sql`

**Interfaces:**
- **Produz:**
  - Tabela `public.sorteios`:
    - colunas: `id uuid pk default gen_random_uuid()`, `usuario_id uuid not null references perfis`, `problema_id uuid not null references problemas on delete cascade`, `ciclo int not null`, `tipo text not null check (tipo in ('publicar','continua'))`, `sorteada boolean not null`, `criado_em timestamptz not null default app.agora()`, `expira_em timestamptz`, `resposta text check (resposta in ('sim','nao','nao_sei'))`, `respondida_em timestamptz`;
    - `unique (usuario_id, problema_id, ciclo)`;
    - RLS ligada, sem políticas;
    - sem grant de tabela para anon ou authenticated.
  - Linhas novas em `config`, com os valores da tabela de restrições globais.
  - Política `config_leitura` recriada para esconder do público, além de `obs_%`, as chaves que permitiriam prever o sorteio: `sorteio_chance_pct`, `sorteio_max_dia`, `sorteio_validade_min`, `nao_para_descartar`, `nao_para_analise`, `dias_ampliar_sorteio` e `dias_limpar_sorteios`. `validacao_sorteio` e `confirmacoes_sorteadas_publicar` continuam públicas, porque a página do problema mostra "1 de 2".
  - `app.conta_elegivel_sorteio(p_usuario uuid) returns boolean`: verdadeiro se `app.conta_valida`, apelido não nulo e `not em_observacao`.
  - `app.independente(p_usuario uuid, p_problema uuid) returns boolean`: falso quando existe algum relator do ciclo atual (que não seja a própria conta) que se encaixa em pelo menos um destes casos:
    - |`perfis.criado_em` da conta − do relator| ≤ `obs_seq_minutos`;
    - os dois relataram juntos em `obs_grupo_problemas` ou mais problemas distintos (em qualquer época).
  - `app.chance_sorteio(p_usuario uuid, p_problema uuid) returns int`, de 0 a 100:
    - 100 se o problema é `pendente` e `app.agora() - criado_em >= dias_ampliar_sorteio`;
    - senão, `sorteio_chance_pct`, dobrado (no máximo 100) se a conta tem mais de 30 dias e pelo menos um lançamento `relato` em `pontos_lancamentos`.
  - `public.sortear_pergunta(p_user_lat float8, p_user_lng float8) returns jsonb`:
    - devolve `{id, problema_id, categoria, tipo, expira_em}` ou `null`;
    - retorna `null` se não houver login;
    - lança `localizacao_invalida` se a posição for nula.
  - `public.dispensar_pergunta(p_sorteio_id uuid) returns void`: só funciona para o dono da pergunta; faz `expira_em = app.agora()`.
- **Algoritmo de `sortear_pergunta`** (o sorteio usa `random() * 100 < chance`):
  1. Se a conta não for elegível, devolve null.
  2. Se a conta tem uma pergunta sorteada, sem resposta e não vencida, devolve essa mesma.
  3. Se `sorteio_max_dia` perguntas sorteadas foram criadas nas últimas 24 h, devolve null.
  4. Monta os candidatos, ordenados por distância e depois por id. Entra o problema que, ao mesmo tempo:
     - está a até `raio_presenca_m`;
     - tem status `pendente` (com `not em_analise`) ou `aberto` (com `analise_motivo` diferente de `verificacao`);
     - a conta não relatou no ciclo atual;
     - a conta não tem confirmação de resolução no ciclo atual;
     - não tem linha `sorteada = true` da conta no ciclo atual;
     - passa em `app.independente`.
  5. Para cada candidato, em ordem:
     - se já existe uma linha `sorteada = false`, ela só pode ser sorteada de novo se estiver **vencida**. Vencida quer dizer: o problema é pendente e (`criado_em` da linha < `problema.criado_em + dias_ampliar_sorteio` ≤ agora, ou existe relato do ciclo mais novo que a linha). Se não estiver vencida, pula o candidato;
     - sorteia com `app.chance_sorteio`;
     - grava a linha ou atualiza a existente, com `tipo` = `publicar` para pendente e `continua` para aberto;
     - se sorteou, define `expira_em = agora + sorteio_validade_min`, devolve a pergunta e **para**.

- [ ] **Passo 1: escrever os testes que devem falhar.**
  - Em `19_sorteio.test.sql`, depois de `\ir _helpers.psql`, ligar `validacao_sorteio = 1`.
  - Usar `tests.criar_usuario` e os helpers de relato e de "logar como" que já existem em `_helpers.psql`.
  - Testes:
    - `chance 100: pendente perto vira pergunta tipo publicar`;
    - `chance 0: nada; segunda chamada também nada (não re-sorteia)`;
    - `chance 0 e depois 100: par já sorteado como não não muda sem 7 dias nem relato novo`;
    - `7 dias depois (tests.em): par não sorteado é sorteado de novo com 100`;
    - `relato novo no pendente libera novo sorteio do par não sorteado`;
    - `quem relatou não é perguntado`;
    - `conta criada a 5 min de um relator não é perguntada`;
    - `conta em observação, sem apelido ou anônima: null`;
    - `fora do raio (200 m): null`;
    - `devolve o mais próximo e só um`, com dois pendentes a 50 m e a 100 m;
    - `pergunta aberta é devolvida de novo na segunda chamada`;
    - `limite de 5 por dia`;
    - `dispensar faz a próxima chamada não devolver a mesma`;
    - `aberto perto vira pergunta tipo continua`;
    - `chance_sorteio: 50 normal, 100 conta antiga com relato, 100 pendente com 7 dias`;
    - `sorteios sem grant para anon/authenticated`, com `has_table_privilege` falso.
    - `anon não lê sorteio_chance_pct em config, mas lê confirmacoes_sorteadas_publicar`.
  - No fim do arquivo, `select * from finish();`.

- [ ] **Passo 2: rodar e ver os testes falharem.**
  - Comando: `cd estamos-de-olho && npx supabase test db`.
  - Esperado: FAIL em `19_sorteio`.

- [ ] **Passo 3: escrever a migration.**
  - Fazer o que está em Interfaces.
  - Em `_helpers.psql`, acrescentar `update config set valor = 0 where chave = 'validacao_sorteio';` depois da criação do schema `tests`.

- [ ] **Passo 4: rodar e ver passar.**
  - Comando: `cd estamos-de-olho && npx supabase db reset && npx supabase test db`.
  - Esperado: `Result: PASS`.

- [ ] **Passo 5: commit.**
  - Mensagem: `feat(sorteio): tabela de sorteios e sortear_pergunta`.

### Task 2: responder e publicar pendentes

**Arquivos:**
- Criar: `estamos-de-olho/supabase/migrations/20261216000200_sorteio_publicar.sql`
- Criar: `estamos-de-olho/supabase/tests/20_sorteio_publicar.test.sql`

**Interfaces:**
- **Consome:** as definições da Task 1.
- **Produz:**
  - Os checks de `pontos_lancamentos.tipo` e `eventos.tipo`:
    - recriar o check de `pontos_lancamentos.tipo` com `'confirmacao_sorteada'` a mais;
    - criar o índice único parcial `(usuario_id, problema_id, ciclo)` `where tipo = 'confirmacao_sorteada'`;
    - `eventos.tipo` não muda; o descarte usa o evento `'expirado'`, que já existe.
  - `public.responder_pergunta(p_sorteio_id uuid, p_resposta text, p_user_lat float8, p_user_lng float8) returns jsonb`, que devolve `{status}` com o status do problema depois da resposta.
    - Erros, nesta ordem: `nao_autenticado`, `nao_encontrado` (inclusive se a pergunta não é da conta, ou se `sorteada` = false), `ja_respondida`, `pergunta_expirada`, `resposta_invalida`, `fora_do_raio`.
    - Grava `resposta` e `respondida_em`. Não grava a posição.
    - Trava o problema com `for update` e chama `app.avaliar_pendente(problema)` se `tipo = 'publicar'`. O ramo `continua` fica na Task 3.
  - `app.sorteadas(p_problema uuid, p_ciclo int, p_resposta text) returns int`: conta as respostas daquele tipo em linhas `sorteada = true` de contas que ainda passam em `app.conta_valida`.
  - `app.avaliar_pendente(p_problema uuid) returns void`. Com `S = sorteadas sim` e `N = sorteadas nao`:
    - **publicar**, se S ≥ `confirmacoes_sorteadas_publicar`, S > N e há pelo menos 1 relator válido. Chama `app.tentar_publicar`, que mantém as regras de em análise e de recusa, e depois `app.pontuar_sorteadas(p, 'sim')`;
    - **empate**, se S ≥ 2 e N ≥ 2 e não publicou: `em_analise = true, analise_motivo = 'publicacao'`;
    - **descartar**, se N ≥ `nao_para_descartar` e S = 0: `status = 'expirado'`, evento `'expirado'`, e depois `app.pontuar_sorteadas(p, 'nao')`.
  - `app.pontuar_sorteadas(p_problema uuid, p_resposta text) returns void`: lança +5 de `confirmacao_sorteada` para cada resposta sorteada igual a `p_resposta` no ciclo atual, com `on conflict do nothing`.
  - `relatar`, com `create or replace` a partir da versão mais recente, em `20261210001900_correcoes_finais.sql`: o ramo que chama `app.tentar_publicar` ao atingir `relatos_para_publicar` só roda quando `app.cfg('validacao_sorteio') = 0`.
  - `admin_decidir_analise`: ao aprovar o motivo `publicacao` com `validacao_sorteio = 1`, publica se S ≥ `confirmacoes_sorteadas_publicar`, sem exigir mais que S > N, porque o admin desempata. Com a chave em 0, continua como hoje.
  - `detalhe_problema`: acrescenta `sorteadas_sim int` (S do ciclo atual) e `limiar_sorteado int` (`confirmacoes_sorteadas_publicar`), ou `null` em ambos quando `validacao_sorteio = 0`. Fazer `drop` e recriar com o mesmo retorno mais essas duas colunas, e repetir os grants da versão em `20261210001900`.

- [ ] **Passo 1: escrever os testes que devem falhar.**
  - Com `validacao_sorteio = 1` e chance 100. Testes:
    - `3 relatos não publicam mais`;
    - `2 sim sorteados publicam e dão +5 a cada um`;
    - `1 sim não publica`;
    - `2 sim e 1 não publicam`;
    - `2 sim e 2 não: em análise publicacao`;
    - `2 não e 0 sim: expirado com evento`;
    - `resposta depois de 10 min: pergunta_expirada`;
    - `resposta a 400 m: fora_do_raio`;
    - `responder duas vezes: ja_respondida`;
    - `pergunta de outra conta: nao_encontrado`;
    - `nao_sei não conta`;
    - `com chave 0, 3 relatos publicam (regra antiga)`;
    - `detalhe_problema traz sorteadas_sim e limiar_sorteado`;
    - `admin aprova empate e publica`;
    - `nenhuma coluna de sorteios guarda posição`, com `hasnt_column` para `lat` e `lng`.
  - O teste do em análise precisa de base de contas antigas suficiente. Copiar o setup de `11_em_analise.test.sql` só se precisar testar a regra de conta nova, que **não** é objetivo aqui.

- [ ] **Passo 2: rodar e ver falhar.**
  - Esperado: FAIL em `20_sorteio_publicar`.

- [ ] **Passo 3: escrever a migration.**
  - Fazer o que está em Interfaces.

- [ ] **Passo 4: rodar e ver passar.**
  - Comando: `npx supabase db reset && npx supabase test db`.
  - Esperado: `Result: PASS`, com todos os arquivos antigos ainda passando.

- [ ] **Passo 5: commit.**
  - Mensagem: `feat(sorteio): responder pergunta e publicar por confirmações sorteadas`.

### Task 3: checagem contínua dos abertos e limpeza

**Arquivos:**
- Criar: `estamos-de-olho/supabase/migrations/20261216000300_sorteio_continua.sql`
- Criar: `estamos-de-olho/supabase/tests/21_sorteio_continua.test.sql`

**Interfaces:**
- **Consome:** as definições das Tasks 1 e 2.
- **Produz:**
  - Coluna nova `problemas.verificacao_zerada_em timestamptz null`.
  - O check de `analise_motivo` é recriado aceitando `'verificacao'`.
  - `responder_pergunta`, no ramo `tipo = 'continua'`, chama `app.avaliar_aberto(problema)`.
    - Um `sim` também insere um "visto" do dia na tabela que alimenta "visto por N pessoas", do mesmo jeito que `eu_tambem_vi`, sem passar do limite diário.
  - `app.nao_seguidos(p_problema uuid) returns int` conta as respostas `nao` do ciclo atual em `sorteios` com tipo `continua`:
    - só a partir de `coalesce(verificacao_zerada_em, '-infinity')`;
    - em ordem de `respondida_em`, depois do último `sim` (e excluindo esse `sim`);
    - `nao_sei` e linhas sem resposta são ignoradas.
  - `app.avaliar_aberto(p_problema uuid) returns void`: se `app.nao_seguidos ≥ nao_para_analise`, faz `em_analise = true, analise_motivo = 'verificacao'`.
  - `public.admin_decidir_verificacao(p_problema uuid, p_decisao text) returns public.status_problema`:
    - exige admin;
    - o problema precisa estar em análise com motivo `verificacao`, senão lança `nao_em_analise`;
    - `p_decisao` aceita `continua`, `resolvido` ou `falso`, senão lança `decisao_invalida`.
    - O que cada decisão faz:
      - `continua`: tira a análise, faz `verificacao_zerada_em = agora` e chama `pontuar_sorteadas(p, 'sim')`;
      - `resolvido`: tira a análise, chama `app.resolver(p)` e depois `pontuar_sorteadas(p, 'nao')`;
      - `falso`: tira a análise, `status = 'expirado'`, evento `'expirado'`, e depois `pontuar_sorteadas(p, 'nao')`.
  - Quando o problema é resolvido pelo caminho voluntário, `app.resolver` passa a chamar `app.pontuar_sorteadas(p, 'nao')` para o ciclo que fecha, só com `validacao_sorteio = 1`.
  - `admin_listar_em_analise`:
    - devolve também o motivo `verificacao`;
    - `contribuicoes` = `app.nao_seguidos`.
  - `detalhe_problema`: acrescenta `em_verificacao boolean`, verdadeiro quando `em_analise and analise_motivo = 'verificacao'`, e mantém o resto. A marca de outros motivos continua escondida do público.
  - `app.limpar_sorteios() returns int`: apaga linhas com `sorteada = false` ou com `resposta is null`, quando `criado_em < agora - dias_limpar_sorteios`. Agendada no pg_cron como `limpar-sorteios`, às `30 6 * * *`. Usar o mesmo padrão idempotente de unschedule/schedule de `20261210000800_contas.sql:279-281`.

- [ ] **Passo 1: escrever os testes que devem falhar.**
  - Com a chave em 1 e chance 100. Testes:
    - `3 não seguidos: em análise verificacao`;
    - `não, não, sim, não: não entra em análise`;
    - `nao_sei não quebra a sequência`;
    - `em verificação não recebe novas perguntas`;
    - `em verificação ainda pode ser resolvido por 3 confirmações voluntárias`;
    - `admin continua: sai da análise e precisa de 3 não novos`;
    - `admin resolvido: status resolvido e +5 para quem disse não`;
    - `admin falso: status expirado`;
    - `decisão inválida e não-admin: erro`;
    - `sim continua conta como visto`;
    - `detalhe mostra em_verificacao só para esse motivo`;
    - `limpar_sorteios apaga só as antigas não respondidas`.

- [ ] **Passo 2: rodar e ver falhar.**

- [ ] **Passo 3: escrever a migration.**

- [ ] **Passo 4: rodar e ver passar.**
  - Comando: `npx supabase db reset && npx supabase test db`.
  - Esperado: `Result: PASS`.

- [ ] **Passo 5: commit.**
  - Mensagem: `feat(sorteio): checagem contínua dos abertos e limpeza`.

### Task 4: cartão de pergunta no mapa

**Arquivos:**
- Criar: `estamos-de-olho/web/src/pergunta.js`
- Criar: `estamos-de-olho/web/src/pergunta.test.js`
- Criar: `estamos-de-olho/web/src/telas/pergunta.js`
- Alterar: `estamos-de-olho/web/src/api.js`
- Alterar: `estamos-de-olho/web/src/erros.js`
- Alterar: `estamos-de-olho/web/src/telas/mapa.js`
- Alterar: `estamos-de-olho/web/src/estilo.css`

**Interfaces:**
- **Consome:** as RPCs `sortear_pergunta`, `responder_pergunta` e `dispensar_pergunta`, das Tasks 1 a 3.
- **Produz:**
  - Em `api.js`:
    - `sortearPergunta(lat, lng) -> Promise<object|null>`;
    - `responderPergunta(id, resposta, lat, lng) -> Promise<{status}>`;
    - `dispensarPergunta(id) -> Promise<void>`.
  - Em `pergunta.js`:
    - `textoPergunta({ tipo, categoria }) -> string`;
    - `TEXTO_OBRIGADO`;
    - `deveSortearDeNovo(ultima, atual, agoraMs, ultimaMs) -> boolean`: verdadeiro se nunca sorteou, ou se andou mais de 100 m **e** passaram 60 s.
  - `erros.js` ganha mensagens para `pergunta_expirada`, `ja_respondida` e `fora_do_raio`, se ainda não existir.

- [ ] **Passo 1: escrever os testes que devem falhar.**

```js
it('textoPergunta', () => {
  expect(textoPergunta({ tipo: 'publicar', categoria: 'buraco' })).toBe('Você vê um buraco aqui?')
  expect(textoPergunta({ tipo: 'continua', categoria: 'buraco' })).toBe('Ainda tem um buraco aqui?')
})
it('TEXTO_OBRIGADO', () => {
  expect(TEXTO_OBRIGADO).toBe('Obrigado! Sua resposta ajuda a manter o mapa certo.')
})
it('deveSortearDeNovo', () => {
  const a = { lat: -23.1857, lng: -46.8978 }
  expect(deveSortearDeNovo(null, a, 0, null)).toBe(true)
  const b = { lat: -23.1857 + 150 / 111320, lng: -46.8978 }
  expect(deveSortearDeNovo(a, b, 61000, 0)).toBe(true)
  expect(deveSortearDeNovo(a, b, 30000, 0)).toBe(false)
  const c = { lat: -23.1857 + 50 / 111320, lng: -46.8978 }
  expect(deveSortearDeNovo(a, c, 61000, 0)).toBe(false)
})
```

  `textoPergunta` usa `categoria(id).comArtigo`, de `categorias.js`.

- [ ] **Passo 2: rodar e ver falhar.**
  - Comando: `cd estamos-de-olho/web && npx vitest run src/pergunta.test.js`.

- [ ] **Passo 3: implementar.**
  - **Quando sortear.** Em `telas/mapa.js`, toda vez que `posicao` for atualizada (os pontos onde hoje se faz `posicao = p`):
    - se houver sessão (o módulo `sessao.js`) e `deveSortearDeNovo` for verdadeiro, chamar `sortearPergunta`;
    - se vier uma pergunta e nenhum cartão de problema estiver aberto, abrir o cartão de pergunta;
    - erros do sorteio são silenciosos e não aparecem para a pessoa.
  - **O cartão** (`telas/pergunta.js`):
    - o mesmo visual do cartão de problema (`telas/cartao.js`) no rodapé do mapa;
    - o ícone de `urlIcone(categoria)`, com `alt=""`;
    - o título é `textoPergunta`;
    - três botões de 48px: **Sim**, **Não** e **Não sei**;
    - um botão de fechar com `aria-label="Fechar"`, que chama `dispensarPergunta`.
  - **Ao responder:**
    - pegar a posição atual com `obterPosicao`;
    - chamar `responderPergunta`;
    - mostrar `TEXTO_OBRIGADO` num `p` com `role="status"`, fechar depois de 3 s e recarregar o mapa;
    - em caso de erro, mostrar `mensagemDe(codigo)` com `role="alert"`.
  - **Teclado e leitor de tela:** o foco vai para o título quando o cartão abre, e Esc fecha, como o cartão de problema.

- [ ] **Passo 4: rodar e ver passar.**
  - Comando: `npx vitest run && npm run build`.
  - Esperado: todos os testes passam e o build sai OK.

- [ ] **Passo 5: commit.**
  - Mensagem: `feat(sorteio): cartão de pergunta no mapa`.

### Task 5: página do problema, Sobre e admin

**Arquivos:**
- Alterar: `estamos-de-olho/web/src/situacao.js`
- Alterar: `estamos-de-olho/web/src/situacao.test.js`
- Alterar: `estamos-de-olho/web/src/telas/detalhe.js`
- Alterar: `estamos-de-olho/web/src/telas/sobre.js`
- Alterar: `estamos-de-olho/web/src/telas/admin.js`
- Alterar: `estamos-de-olho/web/src/admin.js`
- Alterar: `estamos-de-olho/web/src/admin.test.js`
- Alterar: `estamos-de-olho/web/src/api.js`

**Interfaces:**
- **Consome:**
  - de `detalhe_problema`: `sorteadas_sim`, `limiar_sorteado` e `em_verificacao`;
  - de `admin_listar_em_analise`: o motivo `verificacao`;
  - a RPC `admin_decidir_verificacao(p_problema, p_decisao)`.
- **Produz:**
  - Em `api.js`: `adminDecidirVerificacao(id, decisao)`.
  - Em `admin.js`: `textoMotivoAnalise(motivo)`, que devolve `'Para publicar'`, `'Para resolver'` ou `'Para verificar'`.
  - `AVISO_VERIFICACAO = 'Moradores disseram que talvez não esteja mais aqui'`, em `situacao.js`.

- [ ] **Passo 1: escrever os testes que devem falhar.**
  - Em `situacao.test.js`:
    - um pendente com `sorteadas_sim: 1, limiar_sorteado: 2` tem título `'Esperando confirmação de quem passa pelo local'` e detalhe `'1 de 2'`;
    - com `sorteadas_sim: null`, o pendente mantém o texto antigo (`'Esperando mais pessoas confirmarem'`, `relatores_ciclo de limiar_publicacao`);
    - um aberto com `em_verificacao: true` traz `AVISO_VERIFICACAO`, no campo que `blocoSituacao` usa para observações, ou num campo novo `aviso`.
  - Em `admin.test.js`: `textoMotivoAnalise('verificacao')` devolve `'Para verificar'`, e o mesmo para os outros dois motivos.

- [ ] **Passo 2: rodar e ver falhar.**

- [ ] **Passo 3: implementar.**
  - **`situacao.js`.** Aplicar o texto novo do pendente e o aviso.
  - **`detalhe.js`.** Quando `blocoSituacao` trouxer o aviso, mostrar `AVISO_VERIFICACAO` num `p` com classe `aviso`, logo abaixo do bloco de situação.
  - **`sobre.js`.**
    - Trocar a frase "Um problema só aparece no mapa quando ${quantas(publicar)} diferentes o relatam. Enquanto isso ele fica pendente, com a localização aproximada." por: "Um problema só aparece no mapa depois que pessoas sorteadas confirmam, no local, que ele existe. Enquanto isso ele fica pendente, com a localização aproximada."
    - Manter o resto do parágrafo.
    - Acrescentar o parágrafo: "Quem confirma é escolhido por sorteio entre as pessoas que passam pelo local, para que ninguém consiga combinar confirmações. Depois de publicado, o app também pergunta, de vez em quando, a quem passa por perto se o problema continua lá."
  - **`telas/admin.js`.** O item em análise usa `textoMotivoAnalise`. Para `verificacao`, os botões são:
    - **Continua no mapa**, que chama `adminDecidirVerificacao(id, 'continua')`;
    - **Foi consertado**, com `'resolvido'`;
    - **Era falso**, com `'falso'`.
    Todos usam `botaoDireto`, que já existe.

- [ ] **Passo 4: rodar e ver passar.**
  - Comando: `npx vitest run && npm run build`.

- [ ] **Passo 5: commit.**
  - Mensagem: `feat(sorteio): textos da página do problema, Sobre e admin`.
