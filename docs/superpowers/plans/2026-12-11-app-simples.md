# Estamos de olho, nova cara: plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deixar o app simples e acessível para todas as idades:
- tema claro e escuro, seguindo o sistema;
- mapa com ícones e cartão do pino;
- relatar em 3 passos;
- página do problema por situação;
- as abas Números e E agora?, e a aba Eu nova.

**Architecture:** O app continua em Vite, JavaScript puro e Leaflet.
- **Regras puras em módulos testados no Vitest:** `icones.js`, `situacao.js`, `acoes.js`, `mensagem.js`, `canais.js` e `numeros.js`. As telas (`telas/*.js`) só montam o DOM a partir dessas regras.
- **Banco:** ganha uma única RPC nova, `estatisticas`, com teste em pgTAP. Nada nas regras de relatar, confirmar ou observar muda.

**Tech Stack:** Vite 5, JavaScript ES modules, Leaflet, Supabase (Postgres 17, PostGIS, pgTAP), Vitest.

**Spec:** `docs/superpowers/specs/2026-12-11-app-simples-design.md`. É obrigatório ler; as seções citadas abaixo são requisitos.

## Global Constraints

- **Custo zero:** nenhuma dependência npm nova e nenhum serviço externo novo.
- **Segurança do DOM:** o DOM é montado só com `no()`/`textContent`. Nunca usar `innerHTML` com dados. HTML estático fixo é permitido.
- **Tema:**
  - segue `prefers-color-scheme`, sem botão de tema;
  - cores exatas da tabela em spec §5.1;
  - claro: fundo `#FFFFFF`, superfície `#F4F4F0`, texto `#1A1A1A`, texto secundário `#4D4D4D`, bordas `#CFCFC8`;
  - escuro: `#141414`, `#232323`, `#F2F2F2`, `#C0C0C0`, `#3D3D3D`;
  - destaque `#FFCC00`, com texto `#1A1A1A`.
- **Situações:** aberto `#D32F2F`, aguardando (pendente) `#757575`, resolvido `#2E7D32` com ✓.
- **Tamanhos mínimos:** letra de 15px em qualquer texto e 16px no texto corrido. Alvo de toque de 48px.
- **Contraste e leitor de tela:** contraste WCAG AA nos dois temas, e a situação nunca indicada só pela cor. Todo ícone tem `alt`, e todo botão só com ícone tem `aria-label`.
- **Textos:** em português simples, com a cópia exata da spec quando ela fixa o texto.
- **Regras e RPCs:** as RPCs existentes não mudam de assinatura nem de regra (`relatar`, `eu_tambem_vi`, `confirmar_resolucao`, `contestar_resolucao`, `detalhe_problema`, `problemas_no_mapa`).
- **Git:**
  - adicionar só os caminhos alterados, sob `estamos-de-olho/` e `docs/superpowers/`, nomeando cada um;
  - nunca `git add -A`, `git add .` ou `commit -a`, porque o repo tem mudanças não relacionadas do dono;
  - não fazer push;
  - trailer: `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`;
  - arquivos em UTF-8 válido.
- **Verificação de cada tarefa:**
  - `cd estamos-de-olho/web && npm test && npm run build`;
  - tarefas de banco também rodam `cd estamos-de-olho && npx supabase db reset && npx supabase test db`.

## Review Focus

1. **Localização negada ou indisponível** (em "Perto de mim" e no passo "Onde?"): o mapa fica no centro da cidade, aparece a mensagem "Ative a localização para relatar ou confirmar" e nada trava. Testado em T7 (`passoOnde`).
2. **Problema sem bairro** (`bairro` nulo) no cartão, na página e na mensagem pronta: o texto diz "em Jundiaí" e nunca "no bairro null". Testado em T5 e T9.
3. **Período sem dados em Números:** os zeros aparecem como "0" e as porcentagens como "—", sem divisão por zero e sem quebrar a tela. Testado em T10 (SQL) e T11 (`porcentagem`).
4. **Falha ao carregar o problema ao tocar no pino** (rede, ou problema oculto ou expirado): o cartão mostra "Não foi possível abrir este problema." com o botão Fechar. Testado em T6 (`estadoCartao`).
5. **Pendente aproximado para quem está longe:** continua área, sem pino e sem ponto exato. Testado em T3 (`estiloPino`).

---

## Etapa 1: base visual (T1 a T6)

### Task 1: Rotas novas

**Files:**
- Modify: `estamos-de-olho/web/src/router.js` (`rotear`)
- Modify: `estamos-de-olho/web/src/rotas.js` (`EXIGEM_LOGIN`)
- Test: `estamos-de-olho/web/src/router.test.js`, `estamos-de-olho/web/src/rotas.test.js`

**Interfaces:**
- Produces:
  - `rotear('#/numeros')` → `{ tela: 'numeros', params: {} }`;
  - `rotear('#/e-agora')` → `{ tela: 'e-agora', params: {} }`;
  - `rotear('#/e-agora/<id>')` → `{ tela: 'e-agora', params: { id } }`;
  - `rotear('#/ranking')` e `rotear('#/ranking/<qualquer>')` → `{ tela: 'numeros', params: {} }`;
  - `EXIGEM_LOGIN = new Set(['relatar', 'apelido'])`, sem `eu`.

- [ ] **Step 1: Write the failing tests.**
  - `router.test.js`:
    - 'numeros e e-agora são rotas': as três formas acima;
    - 'ranking redireciona para numeros': `#/ranking` e `#/ranking/bairros` → `{ tela: 'numeros', params: {} }`;
    - 'e-agora com id inválido (%E0) volta ao mapa'.
  - `rotas.test.js`:
    - 'deslogado pode abrir #/eu': `proximaRota({ usuario: null, perfil: null }, '#/eu') === '#/eu'`;
    - 'deslogado em #/relatar vai para #/eu': `'#/eu'`.
  - Atualizar os testes existentes que esperavam `#/entrar` para `eu` e `relatar`.
- [ ] **Step 2:** Run `cd estamos-de-olho/web && npx vitest run src/router.test.js src/rotas.test.js`. Expected: FAIL nos casos novos.
- [ ] **Step 3: Implement.**
  - Em `rotas.js`, `relatar` sem login passa a ir para `#/eu` (o "Entrar" sai do topo; spec §9 etapa 1).
  - `apelido` continua indo para `#/entrar`.
- [ ] **Step 4:** Run the same command. Expected: PASS. Depois rode `npm test`, que deve passar inteiro.
- [ ] **Step 5:** Commit `feat(app-simples): rotas numeros, e-agora e eu sem login`.

### Task 2: Tema, casca e aba Eu sem login

**Files:**
- Modify: `estamos-de-olho/web/index.html` (topo, abas, `meta theme-color` para os dois temas)
- Modify: `estamos-de-olho/web/src/estilo.css` (variáveis e tamanhos)
- Modify: `estamos-de-olho/web/src/main.js` (registro de telas, `ABA_DA_TELA`, botão da conta)
- Create: `estamos-de-olho/web/src/telas/eu.js`
- Create: `estamos-de-olho/web/src/telas/numeros.js` (provisória)
- Create: `estamos-de-olho/web/src/telas/e-agora.js` (provisória)

**Interfaces:**
- Consumes: as rotas de T1.
- Produces:
  - variáveis CSS `--fundo --superficie --texto --texto-suave --borda --destaque --destaque-texto --aberto --aguardando --resolvido --toque`, que todas as tarefas usam;
  - `telas/eu.js` exporta `montar(el, params)`. Sem usuário, mostra a entrada (spec §5.7 "Sem login", cópia exata). Com usuário, delega para `perfil.montar(el, {})`, que T12 substitui;
  - `main.js` registra as telas `{ eu, numeros, 'e-agora': eAgora }`;
  - `ABA_DA_TELA = { mapa:'mapa', detalhe:'mapa', relatar:'mapa', numeros:'numeros', 'e-agora':'e-agora', eu:'eu', perfil:'numeros', admin:'eu', sobre:'eu', entrar:'eu', apelido:'eu' }`.

- [ ] **Step 1: Variáveis de tema em `estilo.css`.**
  - `:root` com as cores claras e `color-scheme: light dark`.
  - `@media (prefers-color-scheme: dark)` com as cores escuras.
  - `--aberto:#D32F2F; --aguardando:#757575; --resolvido:#2E7D32; --toque:48px`.
  - Texto base de 17px. Nada abaixo de 15px: revise `.abas a`, `.chip`, `.dica` e os rodapés.
- [ ] **Step 2: Topo e abas em `index.html`.**
  - Topo: só `<a class="marca" href="#/mapa">` com "Estamos de olho" (`white-space: nowrap`, sem `text-transform: uppercase`) e `<a id="btn-conta" class="btn-conta-icone" href="#/eu" aria-label="Minha conta">👤</a>`.
  - Remover `link-sobre`.
  - Abas: Mapa (`#/mapa`), Números (`#/numeros`), E agora? (`#/e-agora`) e Eu (`#/eu`), com `data-aba` igual ao id e rótulo de 15px.
  - Dois `meta name="theme-color"`, com `media="(prefers-color-scheme: light)"` (`#FFFFFF`) e `media="(prefers-color-scheme: dark)"` (`#141414`).
- [ ] **Step 3: `main.js`.**
  - `atualizarBotaoConta` só ajusta o `aria-label`: "Entrar" sem usuário, "Minha conta (<apelido>)" com usuário.
  - O `href` é sempre `#/eu`, exceto sem apelido, quando é `#/apelido`.
  - Registre `eu.js`, `numeros.js` e `e-agora.js`. Saem `ranking` do mapa de telas e `import * as ranking`.
- [ ] **Step 4: Telas provisórias.** `telas/numeros.js` e `telas/e-agora.js` mostram só um título ("Números da cidade" e "Relatou. E agora?") e "Em breve". T9 e T11 as substituem.
- [ ] **Step 5: `telas/eu.js`, sem login.**
  - Título "Entre para relatar".
  - O parágrafo da spec §5.7.
  - Botão "Entrar com Google", com a mesma chamada OAuth de `telas/entrar.js`. Extraia a função `entrarComGoogle()` de `entrar.js` e exporte-a; o comportamento não muda.
  - Link-botão "✉️ Entrar com e-mail" para `#/entrar`.
  - Linha "Sobre o Estamos de olho" para `#/sobre`.
- [ ] **Step 6: Verificação.**
  - Rode `npm test && npm run build`, que deve passar.
  - Abra `npm run dev` no navegador do painel, em tamanho de celular, e emule `colorScheme` light e dark.
  - Confira: o topo não quebra linha, as 4 abas aparecem e `#/eu` deslogado mostra a entrada.
- [ ] **Step 7:** Commit `feat(app-simples): tema claro/escuro, topo, abas e entrada pela aba Eu`.

### Task 3: Ícones e estilo dos pinos

**Files:**
- Create: `estamos-de-olho/web/public/icones/96/` (18 PNGs de 96×96, gerados uma vez a partir dos originais de 1024)
- Create: `estamos-de-olho/web/scripts/reduzir-icones.py` (Pillow; roda manualmente e não entra no build)
- Create: `estamos-de-olho/web/src/icones.js`, `estamos-de-olho/web/src/icones.test.js`
- Delete: `estamos-de-olho/web/src/marcadores.js`, `estamos-de-olho/web/src/marcadores.test.js` (substituídos)

**Interfaces:**
- Produces:
  - `urlPino(categoria: string): string` → `/icones/96/pino-<categoria>.png`;
  - `urlIcone(categoria: string): string` → `/icones/96/icone-<categoria>.png`;
  - categoria desconhecida → a de `outros`;
  - `estiloPino(p: { categoria, status, aproximado?, raio_m? })` → `{ tipo: 'area'|'pino', situacao: 'aguardando'|'aberto'|'resolvido', categoria, raio_m? }`;
  - `ROTULO_SITUACAO = { aguardando: 'Aguardando', aberto: 'Aberto', resolvido: 'Resolvido' }`.

- [ ] **Step 1:** Escreva `reduzir-icones.py`: lê `public/icones/*.png` e salva `public/icones/96/<mesmo nome>` com `Image.resize((96,96), Image.LANCZOS)`, preservando o alpha. Rode com `python scripts/reduzir-icones.py`. Devem existir 18 arquivos de 96×96.
- [ ] **Step 2: Write the failing tests** em `icones.test.js`:
  - `urlPino('buraco') === '/icones/96/pino-buraco.png'`;
  - `urlIcone('inexistente') === '/icones/96/icone-outros.png'`;
  - pendente aproximado → `{ tipo:'area', situacao:'aguardando', categoria:'buraco', raio_m:300 }`;
  - pendente exato → `tipo:'pino'` e `situacao:'aguardando'`;
  - aberto → `'aberto'`;
  - resolvido → `'resolvido'`.
- [ ] **Step 3:** Run `npx vitest run src/icones.test.js`. Expected: FAIL.
- [ ] **Step 4:** Implemente `icones.js`. Apague `marcadores.js` e o teste dele, e troque o import em `telas/mapa.js` (o uso real é em T4).
- [ ] **Step 5:** Rode `npm test && npm run build`. Expected: PASS.
- [ ] **Step 6:** Commit `feat(app-simples): ícones reduzidos e estilo dos pinos`. Inclua os PNGs de 96 px.

### Task 4: Mapa novo

**Files:**
- Modify: `estamos-de-olho/web/src/telas/mapa.js`
- Modify: `estamos-de-olho/web/src/estilo.css` (pinos, legenda, botões flutuantes, filtro escuro)

**Interfaces:**
- Consumes: `estiloPino`, `urlPino` e `urlIcone` (T3); `problemasNoMapa({ userLat, userLng, status })`, que já existe, com `status` `null`, `'abertos'` ou `'resolvidos'`; `obterPosicao` (geo.js).
- Produces: `mapa.js` chama `abrirCartao(raizDoMapa, problema, { pos })` de T6 ao tocar num pino. Até T6 existir, o toque navega para `#/p/<id>`, como hoje.

- [ ] **Step 1: Filtros.** Só "Todos", "Abertos" e "Resolvidos" (`aria-pressed`). Removem-se os filtros por categoria.
- [ ] **Step 2: Pinos com `L.marker` e `L.divIcon`.**
  - O ícone é um `<span class="pino pino-<situacao>">` com `<img alt="<rótulo da categoria>, <ROTULO_SITUACAO>">` e tamanho de 38px.
  - Aberto: a imagem é `urlPino`.
  - Aguardando e resolvido: um círculo com fundo `var(--aguardando)` ou `var(--resolvido)`, borda branca de 3px e `urlIcone` em branco (`filter: invert(1)`).
  - O resolvido ganha um `<span class="pino-check">✓</span>` no canto.
  - Área aproximada: o círculo `L.circle` atual, na cor `--aguardando`.
- [ ] **Step 3: Legenda fixa** (Aberto, Aguardando, Resolvido) num `div.mapa-legenda` sobre o mapa, no canto superior esquerdo.
- [ ] **Step 4: Botão "◎ Perto de mim".**
  - Centraliza o mapa na posição (zoom 16) e mostra o ponto azul.
  - Se a localização falhar, mostra no aviso do mapa "Ative a localização para relatar ou confirmar".
- [ ] **Step 5: Botão largo "＋ Relatar um problema"** fixo embaixo, sobre o mapa, com 60px de altura e `white-space: nowrap`. É um link para `#/relatar`.
- [ ] **Step 6: Mapa escuro.** Dentro de `@media (prefers-color-scheme: dark)`, aplique `.leaflet-tile-pane { filter: invert(1) hue-rotate(180deg) brightness(.9) contrast(.9) }`. Os pinos ficam no `marker-pane` e não são afetados.
- [ ] **Step 7: Verificação.**
  - `npm test && npm run build`.
  - No navegador, com o seed de dados local, nos dois temas: os pinos certos, a legenda, "Perto de mim" com localização negada (aviso, sem quebrar) e o pendente aproximado como área.
- [ ] **Step 8:** Commit `feat(app-simples): mapa com ícones, legenda, perto de mim e tema escuro`.

### Task 5: Textos de situação

**Files:**
- Create: `estamos-de-olho/web/src/situacao.js`, `estamos-de-olho/web/src/situacao.test.js`

**Interfaces:**
- Consumes: os campos de `detalhe_problema`: `status, dias_aberto, relatores_ciclo, vistos_total, limiar_publicacao, confirmacoes_pendentes, limiar_resolucao, publicado_em, resolvido_em, bairro`.
- Produces:
  - `pessoasViram(d): number` = `relatores_ciclo + vistos_total`, com nulos valendo 0.
  - `textoLugar(d): string` → `d.bairro ?? 'Jundiaí'`.
  - `blocoSituacao(d, agora = new Date()): { cor: 'aberto'|'aguardando'|'resolvido', titulo: string, detalhe: string }`, por caso:

| Situação | `cor` | `titulo` | `detalhe` |
|---|---|---|---|
| Pendente | `'aguardando'` | `'Esperando mais pessoas confirmarem'` | `` `${relatores_ciclo} de ${limiar_publicacao}` `` |
| Aberto com `confirmacoes_pendentes >= 1` | `'aguardando'` | `'Alguém disse que foi consertado'` | `` `${confirmacoes_pendentes} de ${limiar_resolucao} confirmações` `` |
| Aberto | `'aberto'` | `` `Aberto há ${dias_aberto} dias` `` (1 → `'Aberto há 1 dia'`; 0 → `'Aberto desde hoje'`) | `` `${n} pessoas já viram este problema` `` (1 → `'1 pessoa já viu este problema'`) |
| Resolvido | `'resolvido'` | `'✓ Resolvido'` | `` `Ficou ${dias} dias aberto · consertado em ${data}` `` |

  No resolvido, `dias = ceil((resolvido_em - publicado_em) / 1 dia)` e `data` vem de `toLocaleDateString('pt-BR', { day:'numeric', month:'short' })`.

- [ ] **Step 1: Write the failing tests:** um para cada linha da tabela, mais os singulares (1 dia, 1 pessoa), mais `textoLugar({ bairro: null }) === 'Jundiaí'`.
- [ ] **Step 2:** Run `npx vitest run src/situacao.test.js`. Expected: FAIL.
- [ ] **Step 3:** Implemente.
- [ ] **Step 4:** Rode e confira que passa.
- [ ] **Step 5:** Commit `feat(app-simples): textos de situação do problema`.

### Task 6: Cartão do pino

**Files:**
- Create: `estamos-de-olho/web/src/telas/cartao.js`
- Create: `estamos-de-olho/web/src/cartao-estado.js`, `estamos-de-olho/web/src/cartao-estado.test.js`
- Modify: `estamos-de-olho/web/src/telas/mapa.js` (abre o cartão)
- Modify: `estamos-de-olho/web/src/estilo.css` (`.folha`: caixa que sobe de baixo)

**Interfaces:**
- Consumes: `detalheProblema(id, pos)` (api.js), `blocoSituacao`, `pessoasViram` e `textoLugar` (T5), `urlIcone` (T3), `categoria(id).rotulo`.
- Produces:
  - `abrirCartao(raiz: HTMLElement, p: { id, categoria }, { pos }): () => void`, que devolve a função de fechar;
  - `estadoCartao({ carregando, erro, detalhe }) → 'carregando'|'erro'|'pronto'`.

- [ ] **Step 1: Write the failing test** de `estadoCartao`:
  - `{ carregando: true }` → `'carregando'`;
  - `{ erro: new Error() }` → `'erro'`;
  - `{ detalhe: {...} }` → `'pronto'`.
- [ ] **Step 2:** Run it. Expected: FAIL. Implemente e rode de novo; deve passar.
- [ ] **Step 3: `cartao.js`.** É uma `section.folha` com `role="dialog"`, `aria-label` igual ao rótulo da categoria e uma alça visual.
  - **Carregando:** ícone, rótulo e "Carregando…".
  - **Erro:** "Não foi possível abrir este problema." e o botão "Fechar".
  - **Pronto:**
    - ícone e rótulo (h2);
    - o bloco de situação na cor (`titulo` e `detalhe`);
    - `textoLugar`;
    - o botão principal: "👁 Eu também vi" (`euTambemVi`) se `status` for `aberto` ou `pendente`; nos outros casos, nenhum;
    - o botão "Ver tudo sobre o problema" (`#/p/<id>`).
  - **Fecha** com o botão ✕ (`aria-label="Fechar"`), com Escape, tocando fora, ou arrastando a alça mais de 60px para baixo.
  - **Sem login,** o botão principal vira o link "Entre na sua conta para ajudar" para `#/eu`.
- [ ] **Step 4: Verificação.** `npm test && npm run build`. No navegador, nos dois temas: tocar num pino aberto, num resolvido e num pendente; fechar pelas 4 formas; e forçar um erro com um id inexistente.
- [ ] **Step 5:** Commit `feat(app-simples): cartão do problema no mapa`.

---

## Etapa 2: relatar em 3 passos

### Task 7: Relatar em 3 passos

**Files:**
- Modify: `estamos-de-olho/web/src/categorias.js` (novos campos)
- Modify: `estamos-de-olho/web/src/categorias.test.js`
- Modify: `estamos-de-olho/web/src/telas/relatar.js` (fluxo novo; `limitarAoRaio` continua exportado)
- Modify: `estamos-de-olho/web/src/relatar.test.js`

**Interfaces:**
- Consumes: `problemasProximos`, `relatar`, `comprimirImagem`, `limitarAoRaio`, `lerRaioPresenca`, `urlIcone` e `mensagemDeSucesso`, que já existem.
- Produces:
  - cada item de `CATEGORIAS` ganha `curto` e `comArtigo`, com estes valores exatos:

| `id` | `curto` | `comArtigo` |
|---|---|---|
| `buraco` | `'Buraco'` | `'um buraco'` |
| `iluminacao` | `'Luz apagada'` | `'uma luz apagada'` |
| `mato_alto` | `'Mato alto'` | `'mato alto'` |
| `lixo_entulho` | `'Lixo / entulho'` | `'lixo ou entulho'` |
| `calcada` | `'Calçada'` | `'uma calçada danificada'` |
| `sinalizacao` | `'Sinalização'` | `'um problema de sinalização'` |
| `arvore` | `'Árvore'` | `'uma árvore com risco'` |
| `vazamento_esgoto` | `'Vazamento / esgoto'` | `'um vazamento ou esgoto'` |
| `outros` | `'Outro'` | `'um problema'` |

  - `textoParecido(cat, distanciaM)` → `` `Já tem ${comArtigo} relatado a ${Math.round(distanciaM)} m. É o mesmo?` ``. Mantenha a concordância simples: use sempre "relatado".
  - `passoOnde({ pos, erroPos })` → `{ podeSeguir: boolean, aviso: string|null }`. Sem posição: `podeSeguir: false` e aviso `'Ative a localização para relatar ou confirmar'`.

- [ ] **Step 1: Write the failing tests:**
  - os 9 `curto` e `comArtigo` exatos;
  - `textoParecido('buraco', 19.6) === 'Já tem um buraco relatado a 20 m. É o mesmo?'`;
  - `passoOnde({ pos: null, erroPos: new Error() })` → `{ podeSeguir:false, aviso:'Ative a localização para relatar ou confirmar' }`;
  - com posição → `{ podeSeguir:true, aviso:null }`.
- [ ] **Step 2:** Run `npx vitest run src/categorias.test.js src/relatar.test.js`. Expected: FAIL.
- [ ] **Step 3: Implemente os campos e os helpers.**
- [ ] **Step 4: Reescreva o fluxo em `telas/relatar.js`** conforme spec §5.3:
  1. **A caixa** `.folha` "O que você quer relatar?": grade de 3 colunas com `urlIcone` (`alt=""`, porque o rótulo vem do texto) e `curto`, mais "Cancelar", que volta a `#/mapa`.
  2. **"Onde?"**
     - O mapa centraliza na posição, com o `📍` fixo no centro em CSS e a dica fixa.
     - O ponto escolhido é `limitarAoRaio(posição, centroDoMapa, raio)`.
     - Ao parar de arrastar (`moveend`), chame `problemasProximos` com a categoria. Se houver resultado, a `.folha` mostra `textoParecido`, com "Sim, é esse" (relata em `problemaId` desse problema, como o passo 3 atual) e "Não, é aqui ✓". Senão, só "É aqui ✓".
  3. **Foto e texto:**
     - um resumo com ícone, `curto` e o bairro, quando a resposta de proximidade trouxer;
     - "📷 Tirar foto" (`input type=file accept=image/* capture=environment`);
     - um textarea opcional de 500 caracteres;
     - "Enviar relato" e "Enviar sem foto".

  **Com `params.problema` fixo** (vindo da página do problema), pule os passos 1 e 2.

  **Depois de enviar:**
  - mostre a mensagem de sucesso atual;
  - para relato somado, use "Obrigado! Seu relato foi somado a este problema.";
  - mostre o botão "📞 Quer avisar a prefeitura também?" para `#/e-agora/<id>`.
- [ ] **Step 5: Verificação.** `npm test && npm run build`. No navegador, logado com a conta de teste: um relato novo, um "Sim, é esse", e o caminho com a localização negada, que deve mostrar o aviso e não avançar.
- [ ] **Step 6:** Commit `feat(app-simples): relatar em 3 passos`.

---

## Etapa 3: página do problema e E agora?

### Task 8: Página do problema

**Files:**
- Modify: `estamos-de-olho/web/src/acoes.js`, `estamos-de-olho/web/src/acoes.test.js`
- Modify: `estamos-de-olho/web/src/telas/detalhe.js`

**Interfaces:**
- Consumes: `blocoSituacao`, `textoLugar` (T5) e `urlPino`/`urlIcone` (T3).
- Produces: `botoesDoProblema(d, { logado, distanciaM, raioPresencaM = 150 })` → `Array<{ acao: 'vi'|'resolvido'|'sim_consertado'|'nao_consertado'|'voltou', ativo: boolean, motivo: string|null }>`.
  - Pendente → `[vi]`.
  - Aberto sem confirmações pendentes → `[vi, resolvido]`.
  - Aberto com `confirmacoes_pendentes >= 1` → `[sim_consertado, nao_consertado]`.
  - Resolvido → `[voltou]`.
  - Expirado → `[]`.

  O botão fica inativo, com um destes motivos exatos:

| Condição | Motivo |
|---|---|
| Deslogado (todos) | `'Entre na sua conta para ajudar.'` |
| `resolvido`/`sim_consertado` com `ja_confirmei` | `'Você já confirmou este conserto.'` |
| `resolvido`/`sim_consertado`/`nao_consertado`/`voltou` longe ou sem posição | `'Chegue mais perto do local para confirmar.'` |
| `nao_consertado` com `!pode_contestar_hoje` | `'Você já respondeu hoje. Volte amanhã.'` |

  `vi` não depende de distância. "Já viu hoje" não vem no detalhe: o botão fica ativo, e o retorno `ja_viu_hoje` já é tratado como sucesso (`ehSucessoEquivalente`).
  - `sim_consertado` → `confirmarResolucao`.
  - `nao_consertado` → `contestarResolucao`.
  - `voltou` → `#/relatar?problema=<id>`.

- [ ] **Step 1: Write the failing tests:** uma por linha das duas listas acima, com os textos exatos. Mantenha os testes de `acoesVisiveis`, ou remova a função se `detalhe.js` deixar de usá-la e nada mais a usar.
- [ ] **Step 2:** Run `npx vitest run src/acoes.test.js`. Expected: FAIL. Implemente e rode de novo; deve passar.
- [ ] **Step 3: Reescreva `telas/detalhe.js`** conforme spec §5.4:
  - "← Voltar ao mapa";
  - cabeçalho com o pino, `curto` e `textoLugar`;
  - bloco de situação na cor;
  - fotos;
  - para "Alguém disse que foi consertado", a pergunta "Você passou por lá? Está consertado?";
  - os botões de `botoesDoProblema`, com `motivo` em texto abaixo do botão inativo (`aria-describedby`);
  - "📞 Quero avisar a prefeitura" para `#/e-agora/<id>`, menos no resolvido;
  - "Ver histórico e comentários" (`<details>`), com a linha do tempo, as descrições e um "Denunciar" por item, como hoje;
  - o compartilhar atual vira um link pequeno ao lado de "Voltar".
- [ ] **Step 4: Verificação.** `npm test && npm run build`. No navegador, as 4 situações nos dois temas, logado e deslogado.
- [ ] **Step 5:** Commit `feat(app-simples): página do problema por situação`.

### Task 9: Canais, mensagem pronta e aba E agora?

**Files:**
- Create: `estamos-de-olho/web/src/canais.js`
- Create: `estamos-de-olho/web/src/mensagem.js`, `estamos-de-olho/web/src/mensagem.test.js`
- Modify: `estamos-de-olho/web/src/telas/e-agora.js` (substitui a provisória)

**Interfaces:**
- Produces:
  - `CANAIS`:

```js
export const CANAIS = {
  telefone156: { rotulo: 'Ligar para o 156', href: 'tel:156', horario: 'seg a sex, 7h às 19h' },
  whatsapp: { rotulo: 'WhatsApp da prefeitura', numero: '551145898900', horario: '24h' },
  e156: { rotulo: 'Abrir pelo site (e-156)', href: 'https://jundiai.sp.gov.br/' },
  ouvidoria: { rotulo: 'Escrever para a Ouvidoria', email: 'ouvidoria@jundiai.sp.gov.br' },
  dae: { rotulo: 'Água e esgoto: DAE', telefone: '0800 0133 155', horario: '24h' },
  cpfl: { rotulo: 'Poste e fiação: CPFL', telefone: '0800 055 7878' },
  conferidoEm: '2026-12-11',
}
```

  - `montarMensagem(d, { urlProblema })` → `{ assunto, corpo }`, com o texto exato do modelo em spec §5.6:
    - `<Tipo>` = `curto`;
    - `<tipo em minúsculas>` = `comArtigo`;
    - com bairro: "no bairro X";
    - sem bairro: "em Jundiaí";
    - o link do mapa é `https://www.google.com/maps?q=<lat>,<lng>`;
    - N é `dias_aberto` e M é `pessoasViram(d)`.
  - `linkEmail({ assunto, corpo })` → `mailto:ouvidoria@jundiai.sp.gov.br?subject=…&body=…`, com `encodeURIComponent`.
  - `linkWhatsApp(texto)` → `https://wa.me/551145898900?text=…`.

- [ ] **Step 1: Write the failing tests:**
  - a mensagem exata para um buraco aberto há 12 dias, com 5 pessoas, no bairro "Centro", com lat e lng;
  - o assunto sem bairro: `'Buraco em Jundiaí'`; o corpo sem bairro: "…de um buraco em Jundiaí.";
  - `linkEmail` codifica acentos e quebras de linha;
  - `linkWhatsApp` começa com `https://wa.me/551145898900?text=`.
- [ ] **Step 2:** Run `npx vitest run src/mensagem.test.js`. Expected: FAIL. Implemente e rode de novo; deve passar.
- [ ] **Step 3: `telas/e-agora.js`** conforme spec §5.6:
  - sem `params.id`: o título, a frase, o passo 1 com 3 botões, o passo 2 com o botão da Ouvidoria (`linkEmail` com assunto e corpo vazios) e o rodapé DAE/CPFL;
  - com `params.id`: carrega `detalheProblema`, mostra "Mensagem pronta" num `<pre>` editável (`textarea`) e os botões "✉️ Abrir no meu e-mail", "📋 Copiar a mensagem" (`navigator.clipboard`, com o aviso "Mensagem copiada.") e "💬 Mandar pelo WhatsApp". Os links usam o texto atual do textarea. Abaixo, os passos 1 e 2.
  - `urlProblema` é `location.origin + '/#/p/' + id`.
- [ ] **Step 4: Verificação.** `npm test && npm run build`. No navegador, os dois modos e os três botões; o mailto deve abrir com o texto.
- [ ] **Step 5:** Commit `feat(app-simples): aba E agora? com canais oficiais e mensagem pronta`.

---

## Etapa 4: Números

### Task 10: RPC `estatisticas`

**Files:**
- Create: `estamos-de-olho/supabase/migrations/20261211000100_estatisticas.sql`
- Create: `estamos-de-olho/supabase/tests/18_estatisticas.test.sql`

**Interfaces:**
- Produces: `public.estatisticas(p_periodo text) returns jsonb`.
  - `security definer`, `stable`, `set search_path = public, app, extensions, pg_temp`;
  - `revoke all … from public`, `grant execute … to anon, authenticated`;
  - `p_periodo` aceita `'30d'`, `'12m'` e `'tudo'`. Outro valor levanta `periodo_invalido`.
  - A janela começa em `app.agora() - interval '30 days'`, ou `'12 months'`, ou sem limite.
  - Formato do retorno:

```json
{ "relatados": int, "consertados": int, "abertos": int, "tempo_medio_dias": numeric|null,
  "por_categoria": [ { "categoria": text, "relatados": int, "consertados": int, "abertos": int, "tempo_medio_dias": numeric|null } ],
  "bairros": [ { "bairro": text, "abertos": int } ] }
```

  - Definições, conforme spec §7.5:
    - `relatados`: problemas com `publicado_em` na janela;
    - `consertados`: ciclos com `fim` na janela;
    - `abertos`: `status = 'aberto'` agora;
    - `tempo_medio_dias`: média de `fim - inicio` em dias, com 1 casa, dos ciclos com `fim` na janela, e `null` se não houver nenhum;
    - `por_categoria`: todas as 9 categorias do enum, mesmo zeradas, ordenadas por `relatados` desc e depois `categoria`;
    - `bairros`: os 5 com mais abertos, `coalesce(nome, 'Sem bairro')`, só com abertos > 0, ordenados por abertos desc e depois nome.

- [ ] **Step 1: Write the failing pgTAP**, usando `tests.criar_usuario`, `tests.como`, `tests.em` e `relatar` com o limiar padrão, como os testes existentes. Casos:
  1. banco vazio → todos os contadores 0, `tempo_medio_dias` null e 9 categorias;
  2. um problema publicado há 10 dias e consertado há 2 dias, com ciclo de 8 dias → em `'30d'`, `relatados=1`, `consertados=1`, `tempo_medio_dias=8.0`;
  3. um problema publicado há 40 dias e consertado há 5 → em `'30d'`, `relatados=0` e `consertados=1`; em `'12m'`, `relatados=1`;
  4. um pendente → não conta em nada;
  5. `abertos` ignora a janela;
  6. `estatisticas('x')` levanta `periodo_invalido`;
  7. anon pode executar.
- [ ] **Step 2:** Run `cd estamos-de-olho && npx supabase db reset && npx supabase test db`. Expected: FAIL no arquivo 18.
- [ ] **Step 3:** Implemente a migração. Siga os padrões de `20261210000900_rankings.sql`.
- [ ] **Step 4:** Rode de novo. Expected: `Result: PASS`, com todos os arquivos.
- [ ] **Step 5:** Commit `feat(app-simples): RPC estatisticas para a aba Números`.

### Task 11: Tela Números

**Files:**
- Modify: `estamos-de-olho/web/src/api.js` (acrescenta `estatisticas`)
- Create: `estamos-de-olho/web/src/numeros.js`, `estamos-de-olho/web/src/numeros.test.js`
- Modify: `estamos-de-olho/web/src/telas/numeros.js` (substitui a provisória)
- Delete: `estamos-de-olho/web/src/telas/ranking.js` e o CSS exclusivo dele

**Interfaces:**
- Consumes:
  - `estatisticas(periodo)` → `rpc('estatisticas', { p_periodo: periodo })`, a partir de T10;
  - `rankingCidadaos()`, que já existe; use as 10 primeiras linhas;
  - `urlIcone` e `curto`.
- Produces:
  - `porcentagem(n, m)`: `m === 0` → `null`; senão `Math.round(100 * n / m)`;
  - `textoPorcentagem(p)`: `null` → `'—'`; senão `` `${p}%` ``;
  - `textoConsertados(c)` → `` `${c.consertados} de ${c.consertados + c.abertos} consertados · em média ${dias} dias` ``. Se `tempo_medio_dias` for null, termina em `consertados`, sem a média;
  - `textoTempo(d)`: `null` → `'—'`; senão `` `${num} dias` ``, com `num` em `toLocaleString('pt-BR', { maximumFractionDigits: 1 })`.

- [ ] **Step 1: Write the failing tests:**
  - `porcentagem(0, 0) === null`;
  - `porcentagem(24, 28) === 86`;
  - `textoPorcentagem(null) === '—'`;
  - `textoConsertados({ consertados:24, abertos:4, tempo_medio_dias:3 }) === '24 de 28 consertados · em média 3 dias'`;
  - `textoTempo(null) === '—'`;
  - `textoTempo(8.5) === '8,5 dias'`.
- [ ] **Step 2:** Run `npx vitest run src/numeros.test.js`. Expected: FAIL. Implemente e rode de novo; deve passar.
- [ ] **Step 3: `telas/numeros.js`** conforme spec §5.5:
  - os 3 botões de período (`aria-pressed`), com padrão "Últimos 30 dias";
  - os 4 números grandes;
  - "O que mais é relatado": os 3 primeiros com barra vermelha proporcional ao maior, e "Ver todos os tipos" que expande;
  - "O que a prefeitura mais conserta": só as categorias com `consertados + abertos > 0`, ordenadas por porcentagem desc, com barra verde e `textoConsertados`;
  - "Bairros com mais problemas abertos";
  - "🏅 Quem mais ajuda a cidade": top 10, com apelido e pontos, cada linha levando a `#/u/<id>`;
  - o rodapé exato da spec;
  - sem dados no período: "Ainda não há problemas neste período." no lugar das listas;
  - proteção de corrida com `seq`/`ativo`, como em `telas/ranking.js`.
- [ ] **Step 4:** Apague `telas/ranking.js` e confira que nada mais o importa (`grep -r "ranking.js" src`).
- [ ] **Step 5: Verificação.** `npm test && npm run build`. No navegador, os três períodos, nos dois temas.
- [ ] **Step 6:** Commit `feat(app-simples): aba Números com ranking`.

---

## Etapa 5: Eu com login

### Task 12: Aba Eu com login e acabamento de acessibilidade

**Files:**
- Modify: `estamos-de-olho/web/src/telas/eu.js` (versão logada)
- Modify: `estamos-de-olho/web/src/telas/perfil.js` (fica só o perfil público `#/u/<id>`)
- Modify: `estamos-de-olho/web/src/estilo.css` (pente fino de tamanhos e contraste)

**Interfaces:**
- Consumes: `meuPerfil`, `meusRelatos`, `selosDe`, `definirApelido`, `excluirMinhaConta`, `adminResumo`, `blocoSituacao` (para o texto da situação de cada relato, usando `titulo`) e `urlPino`.

- [ ] **Step 1: Versão logada de `telas/eu.js`**, conforme spec §5.7:
  - "Olá, <apelido>";
  - o cartão com pontos, "Você ajudou a mostrar N problemas da cidade" (N é o número de `meusRelatos`) e os selos;
  - "Meus relatos", com pino, `curto` e situação por extenso, cada um com link para `#/p/<id>`;
  - a linha "Mudar meu apelido", que abre o formulário atual de apelido no lugar;
  - "Administração (N)" se `adminResumo` não for nulo;
  - "Sobre o Estamos de olho";
  - "Sair";
  - "Excluir minha conta" pequeno, com a confirmação atual.

  Mova para cá o código logado de `perfil.js`. `perfil.js` fica só com o perfil público.
- [ ] **Step 2: Pente fino de acessibilidade, nos dois temas.**
  - Nenhum `font-size` abaixo de 15px: `grep -n "font-size" src/estilo.css` e confira cada um.
  - Todos os botões e links com no mínimo 48px de altura (`--toque`).
  - Contraste do texto secundário sobre a superfície ≥ 4,5:1. `#4D4D4D` sobre `#F4F4F0` e `#C0C0C0` sobre `#232323` passam; confira com uma calculadora de contraste.
- [ ] **Step 3: Verificação final.**
  - `cd estamos-de-olho/web && npm test && npm run build`;
  - `cd .. && npx supabase test db`.
  - No navegador, percorra todas as abas nos dois temas, logado e deslogado.
- [ ] **Step 4:** Commit `feat(app-simples): aba Eu com login e acabamento de acessibilidade`.
