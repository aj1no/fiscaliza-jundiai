# v5 · Etapa 1 · Identidade, home e página do projeto · Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** O app abre na home da v5, idêntica às capturas, com a página "Sobre o projeto" da v5, as rotas novas, o nome "Juntos de Olho" e os ativos da v5 no lugar, sem quebrar as telas que já existem.

**Architecture:**
- O markup estático da home e da página do projeto vem do `index.html` da v5. Ele é copiado como `<template>` no `web/index.html` e clonado pelas telas novas, preservando o DOM exato. O conteúdo dinâmico continua com `no()` e `textContent`.
- O CSS da v5 carrega na ordem original. A isolação acontece por uma classe na raiz.
- O roteador atual ganha as rotas da v5.

**Tech Stack:** Vite e JS puro, Vitest, Playwright e axe-core (só em desenvolvimento, para as capturas e a acessibilidade). Fontes `@fontsource-variable/league-spartan` e `manrope`. Ícones `lucide`.

**Spec:** `docs/superpowers/specs/2026-12-16-juntos-de-olho-v5-design.md`. A referência é `V5_DIR` (pasta do pacote da v5, `Juntos-de-Olho-v5-Claude-Code`), que contém o documento do dono `JUNTOS-DE-OLHO-CLAUDE-CODE.md` e `juntos-verde/`.

## Global Constraints

- **Git e escopo.**
  - Caminhos relativos a `estamos-de-olho/`.
  - Stage só por caminho explícito, dentro de `estamos-de-olho/` ou `docs/superpowers/`. Nunca usar `git add -A`, `git add .`, `commit -a` nem `git stash`.
  - Não tocar em `backend/`, `frontend/`, nos README da raiz, em `.env.example` nem no `.gitignore` da raiz.
  - Sem push. Sem banco remoto.
  - Trailer de commit: `Co-Authored-By: <nome do seu modelo> <noreply@anthropic.com>`.
- **Referência v5.** Nunca escrever nada dentro de V5. Ativos copiados ficam byte a byte iguais e são conferidos pelo `SHA256SUMS.txt` de V5.
- **Dependências.** Usar as versões exatas resolvidas no `juntos-verde/package-lock.json` para `maplibre-gl`, `pmtiles`, `lucide`, `@fontsource-variable/league-spartan`, `@fontsource-variable/manrope`, `playwright` e `axe-core`. Nenhuma outra dependência.
- **DOM e texto.**
  - DOM dinâmico só com `no()` e `textContent`. Markup estático só por `<template>` copiado da v5.
  - Nada de `innerHTML` com dados.
  - Textos exatamente os da v5, em pt-BR. Nome público "Juntos de Olho", subtítulo "A gente fiscaliza", assinatura "Fiscaliza Jundiaí".
- **Telas antigas.** Conta, entrar, apelido, perfil, números, "e agora", admin e detalhe continuam visualmente iguais às capturas de antes desta etapa.
- **Comandos.** Em `web/`, rodar `npm test` e `npm run build`. No Windows, usar `npm.cmd` se o PowerShell bloquear.

## Review Focus

- Entrada sem hash, com `#/` e com `#inicio-site` abre a home, sem pedir localização. Teste de rota e conferência no navegador de que `navigator.geolocation` não é chamado.
- Link antigo `#/p/<id>`, `#/relatar?problema=<id>`, `#/eu` ou `#/numeros` continua abrindo a mesma tela de antes. Teste de rota.
- `#mapa/relatar-xyz`, com categoria inválida, não abre relatar com categoria inventada; vai para o mapa. Teste de rota.
- Voltar e recarregar em `#sobre` mantêm a página do projeto, com foco no título. Teste no navegador da Tarefa 4.
- Uma tela antiga aberta depois da home não herda o estilo da v5, e o contrário também vale. Captura antes e depois na Tarefa 4.

---

### Task 1: Ativos, dependências e capturas de base

**Files:**
- Modify: `web/package.json` e `web/package-lock.json`
- Create:
  - `web/public/juntos/` com `jundiai.pmtiles`, `locais.json`, `paradas.json`, `linhas.json`, `busca.json`, `creditos.txt`, `olho.svg` e `bairro.svg`;
  - `web/src/v5/` com `estilo.css`, `verde.css`, `controles.css`, `fiscalizacao.css`, `projeto.css`, `base.js`, `lugares.js`, `presenca.js` e `fiscalizacao.js`, sem alteração nesta tarefa;
  - `scripts/v5/conferir-ativos.mjs`;
  - `scripts/v5/capturas.mjs`.
- Modify: `web/vite.config.js` e `.gitignore` do módulo, se precisar ignorar a pasta de capturas temporárias.

**Interfaces:**
- Produz `npm run v5:conferir`, que recalcula o SHA-256 de cada arquivo copiado e compara com a linha correspondente do `SHA256SUMS.txt` de V5. O caminho do pacote vem de `V5_DIR`, com o caminho acima como padrão. Termina com código diferente de zero em qualquer divergência e imprime "N arquivos conferidos".
- Produz `npm run v5:capturas -- --saida <pasta> [--telas a,b,...]`.
  - Sobe `vite preview` numa porta livre e abre o Chrome pelo Playwright, com escala 1.
  - Captura cada tela nomeada nos tamanhos 1440×900 (computador) e 390×844 (celular, página inteira).
  - Telas: `inicio`, `sobre`, `numeros`, `eu`, `entrar`, `mapa`, `detalhe`. `detalhe` usa o primeiro problema de `teste:criar`.
  - Espera `document.fonts.ready` antes de capturar.

- [ ] **Step 1:** instale as dependências com as versões exatas do lockfile da v5. `playwright` e `axe-core` entram em `devDependencies`. Não baixe browsers além do Chrome instalado: use `channel: 'chrome'`.
- [ ] **Step 2:** copie os ativos e os módulos para as pastas acima. Rode `npm run v5:conferir`; o resultado esperado é "16 arquivos conferidos" (8 de `public` e os 13 de `src`, contando só os que existem no SHA256SUMS). Use o número real.
- [ ] **Step 3:** escreva `capturas.mjs`. Rode `npm run build` e depois `npm run v5:capturas -- --saida ../docs/v5/antes`, com o Supabase local e `teste:criar` já rodados. Isso registra as telas antigas antes da mudança.
- [ ] **Step 4:** rode `npm test` e `npm run build`. Tudo passa, e o build não muda o comportamento: os módulos v5 ainda não são importados.
- [ ] **Step 5:** faça o commit `chore(v5): ativos da v5, dependências e capturas de base`. Inclua as capturas `docs/v5/antes/*.png`.

### Task 2: Rotas da v5

**Files:**
- Modify: `web/src/router.js`, `web/src/router.test.js`, `web/src/rotas.js`, `web/src/rotas.test.js`

**Interfaces:**
- `rotear(hash)` passa a devolver estas rotas novas:
  - `''`, `'#'`, `'#/'` e `'#inicio-site'` → `{ tela: 'inicio', params: {} }`.
  - `'#mapa'` e `'#/mapa'` → `{ tela: 'mapa', params: {} }`.
  - `'#mapa/relatar'` → `{ tela: 'relatar', params: {} }`.
  - `'#mapa/relatar-<cat>'` → `{ tela: 'relatar', params: { categoria: cat } }`, só com `cat` válida em `categorias.js`. Categoria inválida → `{ tela: 'mapa', params: {} }`.
  - `'#mapa/lista-<todos|pendente|aberto|resolvido>'` → `{ tela: 'acompanhar', params: { filtro } }`. Outro sufixo → mapa.
  - `'#sobre'` e `'#/sobre'` → `{ tela: 'sobre', params: {} }`.
- Rotas antigas mantêm o resultado de hoje: `#/p/<id>`, `#/u/<id>`, `#/relatar?problema=`, `#/eu`, `#/entrar`, `#/apelido`, `#/admin`, `#/numeros`, `#/ranking`, `#/e-agora[/id]`. O fallback de rota desconhecida continua sendo o mapa.
- `proximaRota` exige login para `acompanhar`. A intenção original é preservada no retorno do login. Hoje relatar sem sessão vai para `#/eu`; mantenha, mas registre a rota pedida para depois do login, se o módulo já tiver esse mecanismo. Se não tiver, crie-o na sessão, guardando só o hash, nunca coordenadas.

- [ ] **Step 1:** testes de tabela para cada entrada acima, incluindo as antigas.
- [ ] **Step 2:** confira que falham.
- [ ] **Step 3:** implemente.
- [ ] **Step 4:** rode `npm test`.
- [ ] **Step 5:** faça o commit `feat(rotas): entradas da v5 com home na abertura`.

### Task 3: Home, página do projeto e casca

**Files:**
- Modify: `web/index.html`, com `<template id="v5-inicio">` e `<template id="v5-projeto">` copiados de `juntos-verde/index.html`. Copie `main#capa` e `main#pagina-projeto`, com o SVG inline da onda. Só ajuste os caminhos de imagem para `juntos/…` via base e o atributo `hidden`.
- Create: `web/src/telas/inicio.js`, `web/src/telas/projeto.js` e `web/src/v5/inicio.js`, que traz os nove atalhos, os quatro destinos e os textos de categoria da v5.
- Modify:
  - `web/src/main.js` registra as telas `inicio`, `sobre` (agora `projeto.js`) e `acompanhar`. Nesta etapa, `acompanhar` abre a tela `eu` existente e repassa o filtro.
  - `web/src/telas/sobre.js` é removido ou passa a reexportar `projeto.js`. Preserve o texto de privacidade e de "Como funciona" que já existe, encaixado nas seções equivalentes da v5 e coerente com o serviço conectado.
  - `web/src/estilo.css` recebe a isolação.
- Test: `web/src/v5/inicio.test.js`

**Interfaces:**
- `v5/inicio.js` exporta:
  - `ATALHOS`: a lista ordenada de `{ id, rotulo }` com os 9 rótulos da tabela do documento (`Buraco na via` → `buraco`, …, `Outro problema` → `outros`);
  - `DESTINOS`: `[{ rotulo: 'Meus relatos', filtro: 'todos' }, { rotulo: 'Em validação', filtro: 'pendente' }, { rotulo: 'Em aberto', filtro: 'aberto' }, { rotulo: 'Resolvido', filtro: 'resolvido' }]`;
  - `hrefAtalho(id)` → `'#mapa/relatar-' + id`;
  - `hrefDestino(filtro)` → `'#mapa/lista-' + filtro`.
- **Home.**
  - Monta os atalhos e destinos dentro de `#tipos` e `#destinos` com o mesmo markup e as mesmas classes que o `main.js` da v5 gera; leia o `main.js` e o `fiscalizacao.js` da v5 para copiar a estrutura.
  - Os ícones Lucide vêm do mesmo mapeamento da v5.
  - "Perto de mim" e "Ver ocorrências" → `#mapa`; "Relatar um problema" → `#mapa/relatar`.
  - No rodapé, antes de "Sobre o projeto", entram os links "Minha conta" (`#/eu`) e "Números da cidade" (`#/numeros`), no estilo da linha de texto do rodapé. "Sobre o projeto" continua sendo o último link.
  - A home nunca chama geolocalização.
- **Página do projeto.**
  - "Voltar ao início" → home.
  - "Ver ocorrências" → `#mapa`.
  - Foco no título ao abrir.
  - Voltar e recarregar funcionam.
  - Remova qualquer outro acesso duplicado ao "Sobre" no cabeçalho ou em popup.
- **Casca.**
  - Nas telas v5 (`inicio`, `sobre`), a barra e o cabeçalho antigos não aparecem e a raiz recebe a classe `v5`.
  - O CSS da v5 (`v5/estilo.css` → `verde.css` → `controles.css` → `fiscalizacao.css` → `projeto.css`, nesta ordem) só afeta `.v5`. Restrinja os seletores globais da v5 (`:root`, `body`, `h1`, `button`, `a`…) para `.v5 …` com o mínimo de edição, mantendo os tokens.
  - O `estilo.css` antigo não vaza para `.v5`.
  - Fontes importadas do `@fontsource-variable`, como na v5.
  - Telas antigas ganham "Voltar ao início" se ainda não tiverem caminho de volta.

- [ ] **Step 1:** testes de `v5/inicio.js`:
  - 9 atalhos na ordem e com os ids de `categorias.js`;
  - 4 destinos;
  - os dois `href`;
  - contagem de 14 links para o mapa no markup da home montada, usando jsdom do Vitest se o projeto já usar; se não usar, esse teste vai para a Tarefa 4 no navegador.
- [ ] **Step 2:** implemente.
- [ ] **Step 3:** rode `npm test` e `npm run build`.
- [ ] **Step 4:** faça o commit `feat(v5): home e página do projeto da v5`.

### Task 4: Nome, manifesto, service worker e prova visual

**Files:**
- Modify:
  - `web/public/manifest.webmanifest`: nome "Juntos de Olho", `short_name` "Juntos de Olho" (ou o mais curto que a v5 usar), cores da v5, `start_url: "./"` e `scope: "./"`. Mantenha o `id` atual; se não existir, acrescente `"id": "/"` para preservar a identidade da instalação.
  - Os ícones `web/public/icons/*.png` são gerados a partir de `juntos/olho.svg` por `scripts/v5/icones.mjs` com Playwright, sem redesenhar.
  - `web/index.html`: `<title>` e meta.
  - `web/public/sw.js` e o registro em `main.js`: caminhos relativos à base, cache com versão injetada no build e limpeza só de caches com o prefixo do app. `*.pmtiles`, `/auth`, `/rest`, `/storage` e `/functions` não passam pelo cache.
- Create: `scripts/v5/icones.mjs`, `scripts/v5/comparar.mjs` e `docs/v5/etapa1.md`

**Interfaces:**
- `npm run v5:comparar` gera as capturas atuais em `docs/v5/depois/`.
  - Monta `docs/v5/comparacao-etapa1.html`, com a referência v5 e o app lado a lado: home em 1440×900 contra `previas/home-completa.png`, home no celular contra `home-celular-completa.png`, primeira dobra contra `abertura.png`, rodapé contra `rodape.png`, projeto contra `projeto.png` e `projeto-celular.png`.
  - Calcula no navegador a fração de pixels diferentes (tolerância de 16 por canal) e grava em `docs/v5/etapa1.md`.
  - Confere `#sobre` com voltar, recarregar e foco no título, os 14 links para o mapa e a ausência de chamada a `geolocation` na home.
  - Roda o axe na home e em `#sobre`.
  - Compara `antes/` e `depois/` das telas antigas com a mesma métrica.

- [ ] **Step 1:** gere os ícones e atualize o manifesto e o título.
- [ ] **Step 2:** ajuste o service worker.
- [ ] **Step 3:** escreva e rode `comparar.mjs`.
- [ ] **Step 4:** corrija divergências até que:
  - home e projeto fiquem visualmente iguais à referência, com diferença residual explicada (só texto antialiasing ou link do rodapé novo);
  - as telas antigas fiquem sem diferença além de dados que mudam (datas);
  - o axe fique sem violações sérias ou críticas.
- [ ] **Step 5:** `docs/v5/etapa1.md` lista as diferenças restantes, cada uma com o motivo.
- [ ] **Step 6:** rode `npm test` e `npm run build`.
- [ ] **Step 7:** faça o commit `feat(v5): nome Juntos de Olho, manifesto, service worker e prova visual da etapa 1`.
