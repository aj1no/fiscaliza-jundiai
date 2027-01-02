# Etapa "Eu, relatos e emblemas" (v5) — desenho

Data: 17/12/2026. Fonte: pacote do dono `Juntos-de-Olho-Eu-Relatos-e-Emblemas` (pasta indicada pela variável `EU_DIR`, fora do repositório; nunca gravar o caminho local). Documentos vinculantes do pacote: `LEIA-ME.md`, `PERFIL.md`, `ESPECIALIDADES.md`; referências: `perfil.html`, `perfil.css`, `perfil.js`, `colecao.js`, `regras.js`, `niveis.*`, `previas/*.png`. Os pinos do pacote já entraram na etapa 2 (`d55f46b`).

## Intenção

O dono quer que a página **Eu** seja o lugar onde a pessoa vê o que já fez pela cidade: quantos relatos enviou, quantos foram resolvidos, os relatos recentes e os **emblemas** conquistados. Os emblemas viram **especialidades com níveis** (menta, prata, ouro) que recompensam contribuição constante e variada, sem premiar velocidade, repetição ou risco. O cálculo é do servidor; o cliente só mostra. O perfil público mostra apenas emblema e nível.

## Decisões do dono

- Fazer agora, como etapa própria, depois da etapa 2 e antes da etapa 3 (17/12, "Sim, nessa ordem").
- **Níveis valendo desde a entrega, com metas ajustáveis** (17/12): as metas ficam numa tabela do servidor, mudáveis sem publicar o app; o admin tem uma consulta de distribuição agregada para medir na produção.
- Regras herdadas do projeto: design exatamente como aprovado (cores, fontes, personagens, espaçamentos, interações); trocar só textos que ficariam incorretos e mecanismos de demonstração; dados sintéticos; sem push, sem alterar bancos remotos.

## Metas, não-metas, anti-metas

**Metas**
1. 13 especialidades: as 6 atuais (`primeiro_relato`, `cacador_buracos`, `olho_no_mato`, `fiscal_do_bairro`, `confirmador`, `pioneiro`) e 7 novas (`luz_na_rua`, `rua_limpa`, `passo_seguro`, `direcao_certa`, `guardiao_das_arvores`, `olho_na_agua`, `olhar_atento`).
2. Níveis 0–3 calculados no servidor pelas regras de `ESPECIALIDADES.md`; `primeiro_relato` é 0/1.
3. Página Eu nova (layout de `perfil.html#eu`), coleção pessoal (`#emblemas`) com ficha de cada emblema, e perfil público (`#publico`) na tela de perfil existente.
4. Compatibilidade: `perfil_publico.selos` continua sendo a lista de códigos conquistados (nível ≥ 1).

**Não-metas**: mudar pontos, ranking, verificação de conta, regras de publicação ou moderação; novas notificações de conquista; a etapa 3 (relatar/presença).

**Anti-metas** (falha mesmo que "funcione"): o cliente conseguir definir ou inflar o próprio nível; o perfil público vazar metas, contadores, bairro ou histórico; somar porcentagens de condições diferentes numa barra só; pendentes contarem no progresso; alguém perder um selo que já tinha.

## Abordagens consideradas

1. **Escolhida — servidor calcula agregados, cliente aplica a apresentação.** Uma função no servidor devolve, por especialidade, `nivel`, `total`, `variedade` e a próxima meta; as metas vêm da tabela. O cliente nunca calcula nível; só monta textos ("faltam 7 buracos e 2 semanas") a partir dos números devolvidos. Segue o padrão do projeto (RPCs `security definer`, visão pública mínima).
2. Cliente calcula o nível a partir dos totais (como `regras.js`). Rejeitada: o pacote proíbe ("o servidor deve determinar o nível") e abre a porta para nível forjado.
3. Tabela materializada de níveis atualizada por gatilho. Rejeitada por ora: o volume é de uma cidade; uma visão/função calculada na leitura é mais simples e não fica dessincronizada com estornos e reclassificações. Fica como evolução se a leitura ficar lenta (medir no teste com dados sintéticos grandes).

## Servidor

### Tabela de metas (`app.metas_especialidades`)
Uma linha por (código, nível 1..3): `quantidade int`, `variedade int` (semanas, ou categorias no fiscal do bairro). Semeada com a tabela de `ESPECIALIDADES.md`:

| código | I | II | III |
|---|---|---|---|
| cacador_buracos, olho_no_mato, luz_na_rua, rua_limpa, passo_seguro, direcao_certa, olhar_atento | 3+0 | 10+3 sem | 30+8 sem |
| guardiao_das_arvores, olho_na_agua | 2+0 | 6+3 sem | 15+8 sem |
| fiscal_do_bairro | 5+0 | 15+3 cat | 40+5 cat |
| confirmador | 3+0 | 10+3 sem | 25+8 sem |
| pioneiro | 2+0 | 8+3 sem | 20+6 sem |
| primeiro_relato | 1+0 (único) | — | — |

Sem acesso de anon/authenticated à tabela; só leitura por funções. Alteração de metas: admin via SQL (sem tela nesta etapa — chamada minha, ver Pendências).

### Contagem (`app.contribuicoes`)
Visão interna, uma linha por (usuário, especialidade, problema) com a **data da contribuição**:
- **Categorias** (9 especialidades): crédito `relato` em `pontos_lancamentos` de usuário não banido, juntado ao problema; a especialidade vem da categoria **atual** do problema (reclassificação move o crédito sozinha). Data = `min(relatos.criado_em)` daquele usuário naquele problema (o envio real, não a publicação em lote). Distinto por problema: reaberturas e ciclos não contam de novo.
- **Pioneiro**: crédito `pioneiro`; data = primeiro relato do usuário no problema.
- **Confirmador**: por (usuário, problema), `confirmacao` menos `estorno_confirmacao`; conta o problema se o saldo > 0. Data = `confirmacoes_resolucao.criado_em` mais recente ainda não zerada desse usuário/problema; se não houver, a data do lançamento.
- **Fiscal do bairro**: créditos `relato` com `bairro_id` conhecido; por bairro, `total` = problemas distintos e `variedade` = categorias distintas; vale o bairro com maior nível, desempate por maior total e depois maior variedade. Nunca devolve o bairro.
- **Primeiro relato**: existe ao menos um crédito `relato` (publicado). Pendente não conta.
- **Semanas**: `date_trunc('week', data at time zone 'America/Sao_Paulo')` (segunda-feira local), distintas por especialidade; uma contribuição invalidada some e leva a semana se ela ficar vazia.

### Nível
`nivel` = maior n tal que `total ≥ quantidade(n)` e `variedade ≥ variedade(n)` para todos os níveis até n (metas cumulativas; não pula degrau).
**Preservação** (pacote, item 3 da integração): se o usuário tinha o selo pela regra antiga (≥10 no critério antigo, calculado pela mesma visão antiga reescrita como função interna), o nível é no mínimo 1. Sem perda. Nesse caso (chamada minha): `conquistado_em` é a data da contribuição mais recente do usuário naquela especialidade, e `prox_*` aponta para a meta do nível 2 normalmente.

### Funções e visões expostas
- `public.meus_emblemas()` — `security definer`, só `authenticated`, usa `auth.uid()`. Devolve 13 linhas: `codigo, nivel, total, variedade, prox_quantidade, prox_variedade` (nulos no nível máximo ou em `primeiro_relato` conquistado) e `conquistado_em` (data da contribuição que fechou o nível atual, para "conquistas recentes"). Nunca devolve bairro.
- `public.perfil_publico` — recriada mantendo as colunas atuais (`id, apelido, criado_em, verificado, selos`) e acrescentando `emblemas jsonb`: lista de `{codigo, nivel}` com nível ≥ 1, ordenada pelo catálogo. Nada além disso.
- `public.admin_distribuicao_emblemas()` — só admin (mesma checagem das outras funções admin, incluindo segundo fator): por código e nível, quantas pessoas; mais, por bairro, quantas categorias distintas elegíveis existem (para conferir a meta de 5 categorias). Agregado, sem usuários.
- `app.selos_usuario` passa a derivar de `nivel ≥ 1` (mantém quem consome a lista).

### Resumo dos relatos
`meus_relatos()` devolve uma linha por relato (ciclos repetem o problema). O cabeçalho conta **problemas distintos** e **resolvidos** no cliente a partir dessa lista (dedupe por `problema_id`, situação = status atual). Sem RPC nova.

### Testes pgTAP (arquivo novo `34_emblemas.test.sql`)
Todos os itens das duas listas de verificação do pacote que tocam o servidor:
zero/um abaixo/exatamente/acima de cada meta; quantidade sem variedade suficiente; 23 buracos em 6 semanas = prata com faltam 7 e 2; 8 matos em 4 semanas = menta faltando 2; 2 iluminações = 0 faltando 1; primeiro relato único com 1, 4 e 25 relatos; semanas alternadas; virada do ano; segunda-feira 00:00 em São Paulo (e domingo 23:59); créditos duplicados; estorno de confirmação; problema reaberto; reclassificação de categoria; pendente não conta; 40 relatos em bairro de 2 categorias + 5 em bairro de 5 categorias não dá ouro; banido não aparece; preservação do selo antigo; metas alteradas na tabela mudam o nível; anon não executa `meus_emblemas`; `perfil_publico` não tem colunas de progresso; `has_function_privilege` e `prosecdef` das três funções; não-admin não executa a distribuição.

## Cliente

### Ativos
Cópia byte a byte para `web/public/juntos/emblemas/` (13 originais) e `web/public/juntos/emblemas/niveis/` (36), `marca/bairro.svg`, e o CSS `perfil.css` para `web/src/v5/` escopado por `:where(.v5)` como nas etapas anteriores (`npm run v5:escopo`, conferido por `v5:conferir` com a pasta `EU_DIR`). Não entram: `index.html`, `mapa.*`, `niveis.*`, `colecao.js` (vira dados em `selos.js`), `perfil.js` (dados fictícios), `regras.js` (as metas vivem no servidor; os casos viram testes), simulador, controles de tema e de alternar perfil.

### `web/src/selos.js`
Catálogo das 13 na ordem do pacote: `nome`, `descricao` (texto `acao` do pacote), `unidade` [singular, plural], `categoria` (ou nenhuma para as gerais), `unica` para `primeiro_relato`, arte original e por nível. `selosDe()` continua aceitando a lista antiga. Teste: cada categoria de `categorias.js` corresponde a exatamente um emblema; código desconhecido não vira `outros`.

### Página Eu (`#eu`, `telas/eu.js`)
Marcação dos templates copiada de `perfil.html#eu`, preenchida com `no()`/`textContent`.
- Cabeçalho: "Olá, <apelido>" + selo de verificada (se `verificado`), "N relatos enviados | M resolvidos" (distintos), ilustração `bairro.svg` decorativa.
- **Meus relatos**: 4 no computador, 3 até 760 px (relatos antes dos emblemas no estreito); seletor Todos/Em validação/Em aberto/Resolvidos; mais recente primeiro; pino da categoria + texto da situação (`situacao.js`, incluindo expirados no histórico); "Ver histórico (N)" expande de 8 em 8 e "Recolher"; estado vazio do filtro; cada item abre `#p/<problema_id>`; voltar preserva filtro, expansão e rolagem (estado na URL de busca `?f=&n=` + rolagem restaurada).
- **Meus emblemas**: contador "X de 13"; até 3 destaques (conquistados mais recentes por `conquistado_em`, desempate pela ordem do catálogo); "Próxima conquista": entre os de nível 0, o mais perto da primeira meta (menor falta relativa de quantidade; empate pelo catálogo); se todos têm nível ≥1, o próximo nível mais perto; se tudo no ouro, mensagem de conclusão; sem histórico, destaque para a bandeira de Primeiro relato. "Ver todos os emblemas" → `#eu/emblemas`.
- **Minha conta** (`<details>` recolhido): mudar apelido, sobre, sair, excluir conta, e o acesso de admin autorizado — os fluxos reais de hoje, com a marcação nova.
- Sem login: a tela sem login atual (texto e botão de entrar) dentro da casca v5.
- Erro de carregamento: aviso com "Tentar de novo"; não zera o que já está na tela. Ao trocar de conta, limpa os dados do titular anterior.

### Coleção (`#eu/emblemas`)
Filtros Todos / Conquistados (nível ≥ 1) / A conquistar (nível 0), preservados ao voltar da ficha; aviso `role="status"`. Conquistados em cor com nível escrito; a conquistar em cinza com cadeado e "A conquistar"; Primeiro relato sempre a bandeira, "Conquista única" quando ganho.
**Ficha** (`<dialog>`): níveis em ordem com estado, requisitos e o que falta; barra de quantidade e, se a próxima meta exige semanas/categorias, segunda barra separada, cada uma com o texto dos valores, preenchimento limitado a 100% e meta cumprida assinalada; se a quantidade já foi atingida, só o critério pendente ("Você já confirmou 25 resoluções. Falta contribuir em mais uma semana para chegar ao ouro."); no ouro, resumo da conquista máxima; foco volta ao emblema ao fechar.
Imagens: largura ≥ 48 px no perfil, 160 px na ficha, proporção 160×164, sem cortar estrelas; `alt=""` quando o texto ao lado já diz emblema e nível.

### Perfil público (`#u/<id>`, `telas/perfil.js`)
Layout de `perfil.html#publico`: nome, verificada, e os emblemas públicos (`emblemas` da visão) com nível; estado vazio se não houver; nada de relatos, metas ou contadores.

### Textos trocados
Só os que ficariam incorretos no app real: "Apelido na prévia" → "Apelido"; textos que mencionem demonstração/dados fictícios; números fixos do exemplo.

## Prova da etapa
- Vitest para `selos.js`, escolha de destaques/próxima conquista, textos do que falta, filtros e preservação ao voltar.
- pgTAP acima. Um teste HTTP sintético (como `teste:mapa`) cria usuários de teste com históricos que reproduzem os exemplos do pacote (Marina: 71 relatos, 45 resolvidos, 8 de 13) via funções de teste locais, e confere `meus_emblemas` e `perfil_publico` pela API.
- Prova visual `v5:comparar-eu`: capturas do app com os dados sintéticos de Marina contra `previas/` (Eu, Eu-celular, completas, escuro, Colecao, Perfil, Perfil-publico, Primeiro-relato, Perfil-progresso); tetos justos com explicação para cada diferença; axe sem violações; foco visível; 320 px sem rolagem lateral; texto a 200%.
- `docs/v5/etapa3-eu.md` (relatório gerado) com Limitações.

## O que fica para o construtor
Nomes internos, a forma exata da visão de contribuições (desde que os testes passem e a leitura de um perfil fique abaixo de 50 ms com 10 mil lançamentos sintéticos), a estratégia de estado na URL para preservar filtro/posição, e a divisão em tarefas.

## Pendências e riscos conhecidos
- As metas de árvores e água são hipótese do dono: a consulta de distribuição existe para ele medir na produção; ajustar é um `update` na tabela (sem tela de admin nesta etapa — chamada minha; uma tela pode vir depois).
- O guia do pacote pede medir antes de ativar; por decisão do dono os níveis entram valendo e a medição vem depois.
- Etapa 3 (relatar/presença) segue depois desta.
