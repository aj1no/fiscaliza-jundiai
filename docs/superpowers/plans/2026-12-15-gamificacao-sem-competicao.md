# Gamificação sem competição: plano de implementação

> **Para agentes:** sub-skill obrigatória: use superpowers:subagent-driven-development ou superpowers:executing-plans para implementar este plano tarefa por tarefa. Os passos usam caixas de marcação (`- [ ]`) para acompanhar o andamento.

**Objetivo:** tirar o ranking de pessoas e os pontos da tela, e pôr no lugar o progresso pessoal (Eu) e uma conquista coletiva sem nomes (Números).

**Arquitetura:**
- Uma migration nova apaga a view `ranking_cidadaos` e acrescenta `moradores` ao jsonb de `public.estatisticas(p_periodo)`.
- O front deixa de pedir o ranking, mostra o bloco coletivo em Números e tira os pontos de Eu, do perfil público e de Sobre.
- Os textos novos saem de funções puras testadas com Vitest.

**Tecnologia:** Supabase (Postgres 17, pgTAP), Vite com JS puro em módulos ES, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-15-gamificacao-sem-competicao-design.md`

## Restrições globais

- **DOM:** só com `no()`/`textContent`. Nunca usar `innerHTML` com dados.
- **Fontes e toque:** fontes de 15px ou mais e alvos de toque de 48px.
- **Dependências:** nenhuma nova. Custo zero.
- **Proibido:** nenhuma tela pode ordenar ou comparar pessoas.
- **O que não muda:** as regras de pontos, os selos, o verificado e a proteção contra fraude. O extrato `pontos_lancamentos` continua existindo.
- **Git:** fazer `git add` só nos caminhos de cada tarefa, nunca `-A`, `.` ou `commit -a`. O repositório tem mudanças do dono fora de `estamos-de-olho/`.
- **Commits:** terminam com `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Foco da revisão

1. **Estorno.** Quem teve o único +5 do período estornado não conta como morador. A conta usa o saldo do período, que precisa ser maior que 0.
2. **Banido ou excluído.** Não conta em `moradores`, mesmo com pontos no período.
3. **Borda dos 30 dias.** Um lançamento de 31 dias atrás fica de fora; um de 29 dias entra.
4. **Eu com relatos ainda pendentes.** "M deles já foram consertados" conta só problemas com status `resolvido` e nunca passa de N.
5. **Números com `moradores` 0, ou com a RPC antiga sem o campo.** O bloco não aparece e a tela não quebra.

---

### Tarefa 1: banco (sem ranking, com `moradores`)

**Arquivos:**
- Criar: `estamos-de-olho/supabase/migrations/20261215000100_gamificacao_sem_competicao.sql`
- Alterar: `estamos-de-olho/supabase/tests/08_rankings.test.sql`
- Alterar: `estamos-de-olho/supabase/tests/18_estatisticas.test.sql`

**Interfaces:**
- **Produz:**
  - `estatisticas(p_periodo)` devolve as mesmas chaves de antes e também `moradores` (int).
  - A view `public.ranking_cidadaos` deixa de existir.

- [ ] **Passo 1: escrever os testes que devem falhar.**
  - Em `18_estatisticas.test.sql`, usar `tests.em('2026-12-10 15:00+00')`, como o arquivo já faz.
  - Inserir em `pontos_lancamentos` lançamentos de contas criadas no teste. Os nomes dos testes são estes:
    - `moradores: banco vazio é 0`: `(estatisticas('30d')->>'moradores')::int = 0`.
    - `moradores: conta com +10 há 5 dias entra`.
    - `moradores: duas contribuições da mesma conta contam 1`.
    - `moradores: lançamento de 31 dias atrás fica fora de 30d e entra em 12m`.
    - `moradores: +5 e estorno -5 no período não conta`.
    - `moradores: banido e excluído não contam`.
    - `moradores: anon também lê`, com `tests.como_anon()`.
  - Em `08_rankings.test.sql`:
    - trocar as asserções sobre `ranking_cidadaos` por `select hasnt_view('public', 'ranking_cidadaos', 'ranking de pessoas não existe mais')`;
    - manter as que usam `perfil_publico` e `selos_usuario`.
  - Acertar o `plan(N)` dos dois arquivos.

- [ ] **Passo 2: rodar os testes e ver que falham.**
  - Comando: `cd estamos-de-olho && npx supabase test db`.
  - Esperado: FAIL nos testes de `moradores` e no `hasnt_view`.

- [ ] **Passo 3: criar a migration.**
  - Fazer `drop view public.ranking_cidadaos;`.
  - Fazer `create or replace function public.estatisticas(p_periodo text)` igual à de `20261211000100_estatisticas.sql`, com mais uma chave no `jsonb_build_object`.
  - A chave nova é `'moradores'`: o número de contas `perfis` com `not banido and not excluido` cujo saldo de `pontos_lancamentos` com `criado_em >= v_inicio` (ou sem filtro em `'tudo'`) seja maior que 0.
  - Repetir `revoke all ... from public` e `grant execute ... to anon, authenticated`.
  - Atualizar o comentário de cabeçalho para citar `moradores`.

- [ ] **Passo 4: rodar os testes e ver que passam.**
  - Comando: `cd estamos-de-olho && npx supabase db reset && npx supabase test db`.
  - Esperado: `Result: PASS`.

- [ ] **Passo 5: commit.**
  - Adicionar só os três arquivos.
  - Mensagem: `feat(gamificacao): tira ranking de pessoas e conta moradores que ajudaram`.

### Tarefa 2: Números com o bloco coletivo

**Arquivos:**
- Alterar: `estamos-de-olho/web/src/numeros.js`
- Alterar: `estamos-de-olho/web/src/numeros.test.js`
- Alterar: `estamos-de-olho/web/src/telas/numeros.js`
- Alterar: `estamos-de-olho/web/src/api.js`
- Alterar: `estamos-de-olho/web/src/estilo.css`

**Interfaces:**
- **Consome:** `est.moradores` (int, pode faltar) da Tarefa 1.
- **Produz:** `textoMoradores(n: number|undefined|null) -> string|null`, em `numeros.js`.

- [ ] **Passo 1: escrever o teste que deve falhar.**

```js
it('textoMoradores', () => {
  expect(textoMoradores(12)).toBe('12 moradores ajudaram nos últimos 30 dias')
  expect(textoMoradores(1)).toBe('1 morador ajudou nos últimos 30 dias')
  expect(textoMoradores(0)).toBeNull()
  expect(textoMoradores(undefined)).toBeNull()
  expect(textoMoradores(null)).toBeNull()
})
```

- [ ] **Passo 2: rodar e ver falhar.**
  - Comando: `cd estamos-de-olho/web && npx vitest run src/numeros.test.js`.
  - Esperado: FAIL, porque `textoMoradores` não existe.

- [ ] **Passo 3: implementar.**
  - Escrever `textoMoradores` em `numeros.js`.
  - Em `telas/numeros.js`:
    - tirar `secaoRanking`, o import de `rankingCidadaos` e `seloVerificado`, e o `Promise.all`, que passa a chamar só `estatisticas(PERIODO)`;
    - quando `textoMoradores(est.moradores)` não for nulo, pôr antes do rodapé `secao('🤝 Juntos pela cidade', no('p', 'numeros-juntos', texto))`.
  - Em `api.js`, tirar `rankingCidadaos`.
  - Em `estilo.css`:
    - tirar as regras `.numeros-rank`;
    - criar `.numeros-juntos { margin: 0; font-size: 1.05rem; }`.

- [ ] **Passo 4: rodar e ver passar.**
  - Comando: `cd estamos-de-olho/web && npx vitest run && npm run build`.
  - Esperado: todos os testes passam e o build sai OK.
  - `grep -rn "rankingCidadaos\|ranking_cidadaos\|numeros-rank" src` não deve achar nada.

- [ ] **Passo 5: commit.**
  - Mensagem: `feat(numeros): troca o ranking de pessoas por Juntos pela cidade`.

### Tarefa 3: Eu, perfil público e Sobre sem pontos

**Arquivos:**
- Criar: `estamos-de-olho/web/src/progresso.js`
- Criar: `estamos-de-olho/web/src/progresso.test.js`
- Alterar: `estamos-de-olho/web/src/telas/eu.js`
- Alterar: `estamos-de-olho/web/src/telas/perfil.js`
- Alterar: `estamos-de-olho/web/src/telas/sobre.js`
- Alterar: `estamos-de-olho/web/src/estilo.css`

**Interfaces:**
- **Consome:** os itens de `meusRelatos()` têm `problema_id` e `status` (o status do problema).
- **Produz:**
  - `problemasMostrados(relatos) -> number`, movida de `telas/eu.js`;
  - `fraseAjuda(n) -> string`, movida de `telas/eu.js`, com o mesmo texto;
  - `problemasConsertados(relatos) -> number`: número de `problema_id` distintos com `status === 'resolvido'`;
  - `fraseConsertados(m, n) -> string|null`.

- [ ] **Passo 1: escrever os testes que devem falhar.**

```js
const r = (problema_id, status) => ({ problema_id, status })
it('problemasConsertados conta problemas distintos resolvidos', () => {
  expect(problemasConsertados([r('a', 'resolvido'), r('a', 'resolvido'), r('b', 'aberto'), r('c', 'pendente')])).toBe(1)
  expect(problemasConsertados([])).toBe(0)
})
it('fraseConsertados', () => {
  expect(fraseConsertados(0, 3)).toBeNull()
  expect(fraseConsertados(2, 3)).toBe('2 deles já foram consertados')
  expect(fraseConsertados(1, 3)).toBe('1 deles já foi consertado')
  expect(fraseConsertados(1, 1)).toBe('Ele já foi consertado')
})
it('fraseAjuda mantém o texto', () => {
  expect(fraseAjuda(0)).toBe('Você ainda não relatou nenhum problema.')
  expect(fraseAjuda(1)).toBe('Você ajudou a mostrar 1 problema da cidade')
  expect(fraseAjuda(3)).toBe('Você ajudou a mostrar 3 problemas da cidade')
})
```

- [ ] **Passo 2: rodar e ver falhar.**
  - Comando: `cd estamos-de-olho/web && npx vitest run src/progresso.test.js`.
  - Esperado: FAIL, porque o módulo não existe.

- [ ] **Passo 3: implementar.**
  - Criar `progresso.js` com as quatro funções.
  - No cartão de `telas/eu.js`:
    - tirar o parágrafo de pontos;
    - pôr `fraseAjuda(n)` e, se não for nula, `fraseConsertados(m, n)`, nessa ordem, antes de `listaSelos`.
  - Em `telas/perfil.js`, tirar `pontosTexto` e o parágrafo de pontos do topo.
  - Em `telas/sobre.js`, trocar o texto de privacidade por: `'É público: seu apelido, seus selos e os relatos, agregados por problema. Seu e-mail e o nome da sua conta Google nunca aparecem.'`.
  - Em `estilo.css`, tirar `.perfil-pontos` e `.eu-cartao .perfil-pontos`.

- [ ] **Passo 4: rodar e ver passar.**
  - Comando: `cd estamos-de-olho/web && npx vitest run && npm run build`.
  - Esperado: todos os testes passam e o build sai OK.
  - `grep -rn "pontosTexto\|perfil-pontos" src` não deve achar nada.

- [ ] **Passo 5: commit.**
  - Mensagem: `feat(eu): progresso pessoal no lugar dos pontos`.
