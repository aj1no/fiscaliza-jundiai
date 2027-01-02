# v5 final — diferenças entre a referência aprovada e o app real

Data: 18/12/2026. Referência: kit do dono indicado pela variável `$KIT` (fora do repositório; `$KIT/LEIA-PRIMEIRO-CLAUDE.md` é vinculante, `$KIT/referencia/` é a especificação visual executável, `$KIT/capturas/` são as capturas aprovadas). App: `estamos-de-olho`, ramo `feat/app-simples`, HEAD `4a43102`.

Escopo deste documento: pesquisa. Nenhum fonte do app foi alterado. Caminhos de código são relativos a `estamos-de-olho/web/` salvo indicação.

## 0. Como foi medido

- Referência servida de `$KIT/referencia` com `vite preview` na porta 47838 (Range em PMTiles respondeu 206). App real com `vite` (dev) na porta 47842, apontando para o Supabase local.
- Playwright (Chrome local) em 390×844 escuro e 1440×960 claro, `reducedMotion: reduce`, geolocalização concedida em um ponto do Centro. Referência percorrida com o mesmo roteiro de `$KIT/validar.mjs`; app com visitante e depois logado com a conta de teste `ana_teste` (que é admin no banco local).
- Pares e textos extraídos ficaram numa pasta de rascunho da sessão (`final-diff/ref`, `final-diff/app`, `lado-*.png`, `notas-*.json`); não fazem parte do repositório.
- Dados: a referência usa números de exemplo (24 / 9 / 16 / 4,2 dias / 38) e o perfil fictício Rodolfo; o app usa o banco local (7 / 4 / 6 / 14,2 dias / 6). Diferenças só de valor não são listadas.
- Telas 10 e 11 (comemoração e prévia do Story) e 08/09 (ficha e coleção) não existem no app: não há par.

## 1. Resumo

| Área | Estado do app | Tamanho da lacuna |
|---|---|---|
| Home (01) e Números (02) | Base v5 pronta; faltam ícone do perfil, CTA com seta, expansão no lugar, mascotes e barras sem contagem | Médio, só cliente |
| Sobre (03/04) | Página pronta; falta marca clicável, Licenças e créditos e assinatura | Médio, cliente + script de build |
| Mapa (05) | Paridade de estrutura; GPS a cada abertura já existe; limiares de zoom iguais | Pequeno |
| Relatar (06) | Já é MapLibre (não Leaflet); mascotes em grade; presença diverge (precisão e idade não são checadas no fluxo real) | Médio, cliente + servidor |
| Eu, coleção, público (07/08/09/12) | Tela antiga (selos binários, lista inteira, filtros em pílulas) | Grande, cliente + servidor |
| Comemoração e Stories (10/11) | Inexistentes | Grande, cliente + servidor |
| Secundárias (13–18) | Paridade quase total; só a aba "Números" no topo do computador | Pequeno |

## 2. Identidade visual e navegação (MD §2)

| Item | Referência | App agora | Lacuna | Servidor/BD |
|---|---|---|---|---|
| Barra de abas no celular | Oculta (`previa.css`, `@media(max-width:899px) #app>.abas{display:none}`) | Oculta (`src/v5/ajustes-previa.css:38-47`) | Nenhuma | — |
| Abas no computador (telas antigas) | Só "Mapa" e "E agora?" (Eu oculto ≥ 900 px; não existe aba Números) | "Mapa", "Números", "E agora?" (`index.html:25-28`; `src/main.js:30-37` marca `numeros` e `perfil: 'numeros'`) | Remover a aba Números e o mapeamento `perfil → numeros` | — |
| Cabeçalho antigo `.topo` | Marca + ícone redondo da conta; o "≡" da referência é o menu da prévia (`abrePrevia`) e **não entra** | Marca + ícone (`index.html:16-17`); rótulo dinâmico "Entrar"/"Minha conta (apelido)" (`src/main.js:53-66`) | Nenhuma visual; nada de menu de testes | — |
| Chip "Prévia · GPS simulado", aviso "Acesso de demonstração", `?caso=`, `?celebrar=` | Só na prévia | Ausentes | Manter ausentes | — |
| Tokens e fontes | League Spartan + Manrope, floresta/menta/papel/noite | Mesmos (CSS v5 escopado em `src/v5/escopo/*.css`) | Nenhuma | — |

## 3. Home e números (MD §3)

| Item | Referência | App agora | Lacuna | Servidor/BD |
|---|---|---|---|---|
| Cabeçalho da capa | À direita, `div.acoesHome` com "Perto de mim" (uma linha, `white-space:nowrap`) e `a#eu-home.eu-home` redondo 46 px, `aria-label="Eu — Meu perfil"`, só o ícone de pessoa, `href="#/eu"`; fundo `#e5f1e7`, hover menta, ativo floresta (`$KIT/referencia/expandir.css`, bloco `#capa #eu-home`) | Só "Perto de mim" (`index.html:51-53`); sem ícone do perfil | Criar o ícone na marcação do template (não por JS injetado) com retorno ao destino após login (já existe `decidirRetorno` em `src/rotas.js`) | — |
| Ação principal | `#relatar-capa` "Relatar um problema" com seta em círculo menta à direita (`svg` 38 px, `padding 9px 10px 9px 24px`, `min-height 58px`); sem link lateral | "+" à esquerda (`index.html:66-68`) e link "Ver ocorrências" (`index.html:69-71`) | Trocar ícone/posição e remover `#explorar-mapa` | — |
| Acesso à conta no rodapé | Não existe | Link "Minha conta" injetado no rodapé (`src/telas/inicio.js:32-35`) | Remover | — |
| Período | "Últimos 30 dias · Dados de exemplo" | "Últimos 30 dias" (`index.html:95`) | Manter o do app ("Dados de exemplo" é texto da prévia) | — |
| Resumo | 4 valores com divisórias finas, 2 colunas no celular, 4 no computador; linha dos moradores | Igual (`src/v5/resumo-cidade.js:138-146`, `src/v5/ajustes-previa.css`) | Nenhuma | `estatisticas('30d')` já devolve `publicados`, `consertos`, `abertos`, `tempo_medio_dias`, `moradores`, `publicados_resolvidos`, `por_categoria`, `bairros` |
| "Ver detalhes" | `button#ver-numeros` com `aria-controls="detalhes-cidade"`, `aria-expanded`, chevron que gira; expande `#detalhes-cidade` **na própria página** sem mudar URL; rótulo vira "Recolher detalhes"; `#fim-detalhes` "Recolher detalhes ↑" no fim; Escape fecha e devolve o foco; rolagem só se o botão estiver abaixo de 50 % da janela; `smooth` só sem movimento reduzido (`$KIT/referencia/expandir.js`) | `a#ver-numeros href="#/numeros"` com ícone de link (`index.html:98`); abre a tela antiga `src/telas/numeros.js` com cartões e barra de abas | Trocar por expansor; montar o conteúdo uma vez com o **mesmo** resultado de `estatisticas('30d')` já carregado pelo resumo (sem nova chamada nem resumo duplicado); onda superior e inferior com fundo papel/noite (`expandir.css`, `--fundo-dados`) | — |
| Texto dos resolvidos | "**8 de 24** problemas publicados no período já foram resolvidos." | "Dos publicados nos últimos 30 dias, resolvidos hoje: **2 de 7**" (`src/telas/numeros.js:95`) | Trocar o texto; a métrica (`publicados_resolvidos` de `publicados`) é a mesma | — |
| "O que mais é relatado" | Mascote 52 px (`/conta/emblemas/{codigo}.svg`) + nome + barra relativa ao maior; **sem número à direita**; 3 primeiros + "Ver todos os tipos"/"Ver só os 3 primeiros" | Ícone Lucide em círculo (`simboloCategoria`, `src/telas/numeros.js:25`) e contagem `strong` à direita (`:34-37`) | Mascotes (já em `public/juntos/emblemas/`, 9 de 9 idênticos ao kit) e sem contagem | — |
| "O que mais foi consertado" | Mascote + nome + barra proporcional aos publicados do tipo; sem "X de Y" | "1 de 2 resolvidos hoje" à direita (`src/telas/numeros.js:141-152`) | Remover texto por item; manter a escala | — |
| "Bairros com mais problemas abertos" | Até 5, barra relativa ao maior, sem número; ressalva da divisa | Até 5 com número (`src/telas/numeros.js:154-162`) | Remover número | — |
| Rodapé dos detalhes | "Os números contam só problemas confirmados por várias pessoas." | Igual (bloco comunidade da tela Números) | Nenhuma | — |
| Equivalente acessível | Barras com texto acessível | Barras `aria-hidden` com texto visível do número | Ao tirar o número visível, dar o valor em texto só para leitor de tela | — |
| Estados | Carregando, erro com repetição, listas vazias | Resumo trata carregando/erro (`src/v5/resumo-cidade.js`); tela Números trata vazio | Portar os estados para dentro do expansor | — |
| Rota antiga `#/numeros` e `#/ranking` | Não há caminho visível | Tela própria (`src/router.js` caso `numeros`/`ranking`; `src/main.js:21,30`) | Redirecionar para a home com os detalhes abertos (sem novo caminho visível) — ver conflito C6 | — |
| Fundo da faixa no escuro (390 escuro) | Capa clara e faixa menta continuam claras; os detalhes ficam em noite `#0b302b` | Capa e faixa iguais | Detalhes ainda não existem | — |

Renderizador compartilhado: hoje `src/telas/numeros.js` (168 linhas) mistura carga, layout de tela e itens. O MD pede extrair o renderizador (ex.: `src/numeros-detalhes.js`) usado pela home e, se a rota antiga ficar, por ela.

## 4. Mapa, localização e fiscalização (MD §4)

| Item | Referência | App agora | Lacuna | Servidor/BD |
|---|---|---|---|---|
| Motor e dados | MapLibre + PMTiles | MapLibre + PMTiles; `jundiai.pmtiles`, `locais.json`, `busca.json`, `paradas.json`, `linhas.json`, `creditos.txt`, `olho.svg`, `bairro.svg` com SHA-256 **idênticos** ao kit | Nenhuma | — |
| Busca / painel de lugares | Sem busca; painel só com marca, estrela "Locais salvos" e "Relatar um problema" | Igual; nenhum campo de busca visível (`index.html:207-232`) | Nenhuma. `busca.json` ainda é carregado por `src/v5/cartografia.js:26` para o índice; confirmar se ainda serve a algo | — |
| Botão do painel | "Relatar um problema" com **seta** à direita | Com "+" à esquerda (`index.html:226-228`) | Trocar para a seta (a barra móvel `#relatar-mapa` segue com "+ Relatar problema", igual à referência) | — |
| Limiares de zoom | `paradas 15,6`, `outros 14,6`, `publicos 13,6`, `destaque 12,5` (bundle da referência, objeto `Ve`) | Idênticos (`src/v5/lugares.js:265-268`) | Nenhuma | — |
| GPS a cada abertura | Leitura nova, centraliza na primeira, depois não puxa o centro | `gps.localizar()` na montagem (`src/telas/mapa.js:930-932`); centraliza só na primeira leitura (`:635`); suspende/retoma na visibilidade (`src/v5/gps.js:152-164`); `OPCOES_GPS` `maximumAge: 0`, `timeout: 15000` (`src/v5/gps.js:12`); fora do recorte tratado (`gps.js` `recebeu`) | Paridade. O evento `expirou` ainda não atualiza "Confirme o local" (`src/telas/mapa.js:640-641`, TODO etapa 3) | — |
| Pinos | 27 `pino-{estado}-{categoria}.svg` | 27 idênticos ao kit em `public/juntos/pinos/` | Nenhuma | — |
| Diálogo "Dados do mapa", "Sua localização" | Termina em "Desative a localização em Camadas do mapa." | Acrescenta que a posição é enviada ao servidor durante a navegação para ponto exato e sorteio de perguntas (`index.html:402-405`) | Manter o texto do app (descreve a operação real; MD §5 manda ajustar textos à operação). Ver C5 | — |
| Relatar (06): motor | MapLibre (`.maplibregl-canvas`), sem Leaflet | MapLibre: `src/telas/relatar.js` abre `src/v5/marcacao.js` (`:638`); nenhum `import 'leaflet'` em `src/`. `leaflet` continua em `package.json` e restos de CSS em `src/estilo.css:180-229,425-426` | Remover a dependência morta (afeta o inventário de licenças) | — |
| Escolha do tipo | 9 mascotes em grade de 3 | Igual (9 `.mascote-categoria`) | Nenhuma | — |
| Confirmar o local | "Mova o mapa até a mira…", "Confirme o local", "Confirmar este ponto", "Trocar o tipo" | Mesmo fluxo e textos (o app diz "O ponto no centro da mira ficará no relato." onde a prévia fala do GPS simulado) | Nenhuma visual | — |

### 4.1 Parâmetros de presença: servidor × cliente × MD

| Parâmetro | MD | Servidor (fonte) | Cliente v5 (`src/v5/presenca.js`) | Cliente do fluxo real de relatar (`src/telas/relatar.js`) |
|---|---|---|---|---|
| Distância máxima pessoa ↔ ponto | 150 m | `public.config.raio_presenca_m = 150` (semente em `supabase/migrations/20261210000100_base.sql:23`; lido por `app.cfg` em todas as versões de `relatar`, `problemas_proximos`, confirmação, reabertura e sorteio, por ex. `20261217000500_fotos_privadas.sql:152,164`). Valor vivo no banco local: 150 | `raio = 150` fixo (`:4`) | Lê `raio_presenca_m` da config (`src/config-db.js:23-25`), padrão 150 (`:3`) |
| Erro máximo do GPS | 100 m | **Não existe.** As RPCs recebem só `p_user_lat`, `p_user_lng` (`public.relatar`, `20261217000500_fotos_privadas.sql:74-84`) | `precisaoMaxima = 100` fixo (`:5`) | **Não verifica.** `obterPosicao()` (`src/geo.js:13-20`) devolve `precisao` mas `relatar.js` não a usa |
| Idade máxima da leitura | 30 s | **Não existe** | `validade = 30000` fixo (`:6`); `gps.js` emite `expirou` | **Não verifica.** Uma leitura única (`relatar.js:175`), sem expiração |
| Outros raios (não confundir) | — | `raio_agrupamento_m = 40` (duplicatas), `raio_ponto_exato_m = 300` (quem vê o ponto exato de pendente), `raio_area_pendente_m = 200` (área aproximada) | — | — |

Limite de 30 m: **não encontrado** em migrações, cliente ou documentação. As únicas ocorrências de "30 m" são distâncias de cenário em `supabase/tests/27_relatar_intencao.test.sql:124,152,189`, não limites. Também não há confusão de 30 s com distância no código.

Conclusão: a distância tem fonte única no servidor (config) e é a única coisa que o servidor confere. Precisão e idade são só do cliente v5, com constantes fixas, e o fluxo de relatar que está no ar (`relatar.js`) não aplica nenhuma das duas. A presença não usa a mesma fonte nos dois caminhos do cliente. Ver C1 e C2.

## 5. Sobre o projeto, créditos e assinatura (MD §5)

| Item | Referência | App agora | Lacuna | Servidor/BD |
|---|---|---|---|---|
| Marca no cabeçalho | `a.assinatura href="#inicio-site"`, `aria-label="Fiscaliza Jundiaí — voltar ao início"` | `div.assinatura` não clicável (`index.html:114-117`) | Tornar link | — |
| "Voltar ao início" | Não existe | `a.retorno` (`index.html:118-120`) | Remover | — |
| Como funciona / O que já dá para fazer? / Ver ocorrências | Presentes | Presentes, com o texto do serviço conectado (trocado em `src/v5/textos-servico.js`; o template em `index.html:182-187` ainda tem o texto da prévia) | Nenhuma visível; considerar pôr o texto real direto no template | — |
| Licenças e créditos | `details#licencas-app` fechado; grupo fixo "Dados da cidade e transporte" (GeoJundiaí, SITU, OSM/ODbL, Geofabrik) + lista carregada de `/lista-licencas.html` ao abrir (45 itens em 6 grupos: Dados da cidade e transporte, Mapa e navegação, Fontes e ícones, Serviços da aplicação, Outras dependências, Desenvolvimento e testes); cada item abre nome, versão, licença, avisos e texto; erro com nova tentativa ao reabrir; nota; "Baixar licenças e créditos (TXT)" para `/licencas.txt` | Não existe | Criar seção, gerador de inventário a partir do `package-lock.json` final (com transitivas, licenças duplas e avisos), arquivos gerados no build (não copiar os do kit: o kit tem 45 itens de outra árvore e inclui ferramentas da prévia), carga com `fetch` mesma origem (CSP `default-src 'self'` já permite) | — |
| Assinatura | `small.autor-app`: "by: **Aj1no** · <span lang=en>since 2026</span>", Manrope 11 px, centrada, último elemento, visível com créditos fechados | Não existe | Criar só nesta página | — |
| Ativos de licença | `conta/marca/LICENSE-{league-spartan,manrope,lucide,maplibre-gl}.txt` | Não estão em `public/` | Entram via gerador (os textos vêm dos pacotes instalados) | — |

## 6. Eu, histórico e perfil público (MD §6, capturas 07, 08, 09, 12)

| Item | Referência (`$KIT/referencia/conta/perfil.{html,js,css}`) | App agora | Lacuna | Servidor/BD |
|---|---|---|---|---|
| Cabeçalho | Faixa menta ilustrada (`conta/marca/bairro.svg`, diferente do `juntos/bairro.svg`), "Olá, <apelido>" + selo de verificada, "N relatos enviados │ M resolvidos" | Título solto e cartão menta com "Você ajudou a mostrar 8 problemas…", "2 deles já foram consertados" e a lista de selos (`src/telas/eu.js:76-90`) | Refazer com a marcação da referência; copiar `marca/bairro.svg` | Contagens: dedupe por problema sobre `meus_relatos()` (spec de 17/12) |
| Meus relatos | Cartão com `select` Todos/Em validação/Em aberto/Resolvidos; 3 itens no celular e 4 no computador; pino de estado + tipo + tempo + etiqueta de estado + seta; "Ver histórico (N)", depois "Mostrar mais (n)" de 8 em 8 e "Recolher"; vazio "Nenhum relato nesta situação."; item abre a ocorrência | Filtro em pílulas, lista inteira, ícone Lucide, texto da situação em linha (`src/telas/eu.js:50-75`) | Refazer; abrir `#/p/<problema_id>` (o real, não a ficha fictícia) | `meus_relatos()` basta |
| Meus emblemas | "X de 13", três destaques, "Próxima conquista" com barra, "Ver todos os emblemas" | Lista de selos binários (`src/telas/perfil.js:9-24` via `eu.js:89`) | Inexistente | Precisa de `meus_emblemas()` (níveis, totais, variedade, metas) |
| Minha conta | `details` recolhido: mudar apelido, sobre, sair, excluir conta | Linhas soltas: mudar apelido, Administração (com pendências), sobre, sair, excluir (`src/telas/eu.js:113-150,199-245`) | Pôr dentro do `details`, preservando os fluxos reais e o acesso de admin | — |
| Links finais | "Ver perfil público" e "Sobre o projeto" | Não há "Ver perfil público" | Criar, apontando para `#/u/<uid>` | — |
| Coleção (`#/eu?emblemas`) | "Meus emblemas", filtros Todos/Conquistados/A conquistar com contagem, 13 cartões (arte por nível, etiqueta "Nível II · Prata"/"Conquista única"/"A conquistar", cadeado, barras de progresso por critério), retorno ao perfil | Inexistente | Criar (rota de consulta dentro de `eu`; `src/router.js` já ignora a consulta de `#/eu?…`) | `meus_emblemas()` |
| Ficha (08) | `dialog`: arte, ação, 3 degraus com estado (Seu nível/Conquistado/Próxima meta/Bloqueado), "Faltam …", barras, nota das semanas alternadas; "Compartilhar conquista" só se ganho | Inexistente | Criar | idem |
| Perfil público (12) | Faixa com apelido, verificada e "Jundiaí, SP"; "Emblemas conquistados" só com nível ≥ 1, sem progresso, sem compartilhar | `h1` + "Selos" em lista (`src/telas/perfil.js:37-58`) | Refazer | `perfil_publico` precisa de `emblemas` (código, nível); hoje só `selos text[]` |
| Ativos | 13 `emblemas/{codigo}.svg` + 36 `emblemas/niveis/{codigo}-{1,2,3}.svg` | 9 dos 13 (idênticos); faltam `primeiro_relato`, `confirmador`, `fiscal_do_bairro`, `pioneiro` e os 36 níveis | Copiar; incluir `niveis` em `PASTAS_DESENHOS` (`vite.config.js`) para o precache do SW | — |
| Catálogo | 13 especialidades (`conta/colecao.js`, `conta/regras.js`) | 6 códigos com ícones Lucide (`src/selos.js:3-10`); `public.selos` com as mesmas 6 linhas | Ampliar sem apagar os 6 | Nova semente para 7 códigos |

## 7. Catálogo e regras dos emblemas (MD §7)

| Item | MD / `regras.js` | Servidor agora | Lacuna |
|---|---|---|---|
| Cálculo | 3 níveis, quantidade **e** semanas distintas (ou categorias no mesmo bairro) | `app.selos_usuario` (`supabase/migrations/20261210000900_rankings.sql:9-41`): selo binário com `count(*) >= 10` para buracos, mato, fiscal (10 no mesmo bairro), confirmador (confirmações − estornos) e pioneiro; `primeiro_relato` com 1 lançamento `relato` | Tudo: tabela de metas, contribuições distintas por problema, semanas, nível, preservação de quem já tinha |
| Exposição | Titular recebe código, nível, totais, diversidade, metas e lacunas; público só emblema e nível | `perfil_publico.selos` (`20261215000200_perfil_sem_pontos.sql:8-18`) | `meus_emblemas()` e `perfil_publico.emblemas` |
| Desenho já escrito | — | `docs/superpowers/specs/2026-12-17-v5-eu-emblemas-design.md` cobre metas ajustáveis em tabela, `app.contribuicoes`, `meus_emblemas`, `admin_distribuicao_emblemas`, preservação e o pgTAP `34_emblemas` | O MD final é compatível; acrescenta a comemoração (§8), os Stories (§9) e troca "Marina" por "Rodolfo" como fictício |

## 8. Comemoração automática (MD §8, capturas 10)

| Item | Referência | App agora | Lacuna | Servidor/BD |
|---|---|---|---|---|
| Disparo | `celebrar()`/`novasConquistas()` em `conta/perfil.js`; a prévia usa `localStorage` `jdo:previa:marina:niveis` e `?celebrar=` | Nada | Disparar quando o servidor confirmar nível novo; na próxima abertura autenticada se o app estava fechado; enfileirar durante envio de relato ou com outro diálogo aberto | Fila persistida por (titular, código, nível) com chave única, reserva e confirmação de exibição; carga histórica marcando os níveis atuais como já exibidos |
| Visual | `dialog.festa`: palco menta com 26 confetes, mascote, faixa do nível, "Nova conquista!" / "Você chegou à prata!" / "Você chegou ao ouro!", nome, motivo ligado à meta, "Compartilhar nos Stories", "Continuar"; sem temporizador; sem movimento com `prefers-reduced-motion` | Nada | Portar markup e CSS de `perfil.css` | — |
| Segurança | — | — | Nunca aceitar `?celebrar=`/`?caso=`; simulação só em dev e sem crédito | Consumo só por `auth.uid()` |

## 9. Stories (MD §9, capturas 11 e `story-*.png`)

| Item | Referência (`conta/story.js`) | App agora | Lacuna |
|---|---|---|---|
| Arte | Canvas 1080×1920; fundo menta, onda clara no topo, raios, círculo papel r=354 em (540,724), estrelas, emblema de 648 px, faixa do nível, "Conquistei o emblema", nome com escala até 953 px, "De olho em Jundiaí", "Viu um problema na sua rua?", "Relate com a gente!", estrela ouro; logo `marca/olho.svg` + "Juntos de Olho" desenhados por último | Nada | Portar a geometria; carregar fontes (`Spartan` no canvas da referência, no app a família é `League Spartan Variable` — ajustar o nome) e SVG em alta resolução |
| Prévia | `dialog.story-preview` "Sua conquista", fechar, "Salvar imagem" (`a download`), "Compartilhar" só com `navigator.canShare({files})`; `AbortError` não é erro; revoga URL | Nada | Portar; testar CSP (`blob:` em `img-src` — conferir `src/csp.js`) |
| Privacidade | Sem apelido, e-mail, coordenadas, ids ou protocolo | — | Manter |

## 10. Integração e acabamento; telas secundárias 13–18 (MD §10)

| Tela | Referência | App agora | Lacuna |
|---|---|---|---|
| 13 Ocorrência | Mesma tela antiga: voltar, compartilhar, pino, estado, "Eu também vi", "Foi consertado", "Quero avisar a prefeitura", "Ver ponto no mapa", histórico | Igual (`src/telas/detalhe.js`); com GPS longe mostra "Chegue mais perto do local para confirmar." | Nenhuma de layout |
| 14 E agora? | Igual | Igual (`src/telas/e-agora.js`) | No computador, a aba "Números" no topo (ver §2) |
| 15 Entrar | Igual, sem a faixa "Acesso de demonstração" | Igual | Nenhuma |
| 16 Apelido | Tela "Escolha seu apelido" | Igual para conta sem apelido; conta com apelido é redirecionada para `#/eu` (`src/rotas.js:20-21`), correto | Nenhuma |
| 17 Moderação | Admin com observação, análise, denúncias, perguntas | `src/telas/admin.js`; com a conta de teste sem segundo fator abre a inscrição TOTP (`src/telas/segunda-etapa.js:12-24`) | Nenhuma de layout; não foi possível comparar a tela de moderação sem um admin com segundo fator verificado |
| 18 MFA | "Abra seu aplicativo autenticador…" | Tela de inscrição/verificação existente | Nenhuma |
| PWA/SW | `sw.js` da prévia (não copiar) | `public/sw.js` com versão e lista sob demanda (`vite.config.js`) | Acrescentar `emblemas/niveis`, `licencas.txt`, `lista-licencas.html` à lista; não cachear Range nem respostas privadas (já é a regra atual; conferir) |

## 11. Pacotes de trabalho (ordem proposta)

Cada pacote fecha com `npm test`, `npm run build`, pgTAP quando houver migração e captura do par 390 escuro / 1440 claro contra `$KIT/capturas`.

1. **P1 — Navegação e cabeçalhos** (cliente). `index.html` (aba Números, ícone `#eu-home` no template da capa, CTA com seta, sem `#explorar-mapa`, botão do painel do mapa com seta), `src/main.js:30-37,53-66`, `src/telas/inicio.js:32-35`, CSS de `expandir.css` (blocos `#eu-home`, `#relatar-capa`) escopado em `src/v5/ajustes-previa.css`. Teste: Vitest dos rótulos/rotas; captura 01 e 05.
2. **P2 — Números no lugar** (cliente). Extrair `src/numeros-detalhes.js` de `src/telas/numeros.js`; expansor em `index.html` + `src/telas/inicio.js` + `src/v5/resumo-cidade.js` reaproveitando o mesmo resultado; mascotes, barras sem contagem, texto dos resolvidos; `#/numeros` e `#/ranking` passam a abrir a home expandida (`src/router.js`, `src/main.js`). Teste: escala, divisão por zero, listas vazias, erro e repetição, teclado/Escape/foco, URL inalterada; captura 02.
3. **P3 — Sobre, licenças e assinatura** (cliente + script). `index.html` template do projeto, `src/telas/projeto.js`, `src/v5/projeto.css`; novo `scripts/v5/licencas.mjs` gerando `licencas.txt` e `lista-licencas.html` no build a partir do lockfile; remover `leaflet` de `package.json` e CSS morto em `src/estilo.css` se aprovado (C7). Teste: contagem de itens = pacotes do lockfile, TXT íntegro, falha com nova tentativa; captura 03/04.
4. **P4 — Presença com fonte única** (servidor + cliente). Migração nova (ex.: `20261218000100_presenca_parametros.sql`) com `precisao_max_m = 100` e `validade_posicao_s = 30` em `public.config`, legíveis pela política; se C1 for aprovado, `p_user_precisao` nas RPCs de presença (`relatar`, `problemas_proximos`, `confirmar_resolucao`, `contestar_resolucao`, reabertura) com erro `gps_impreciso`. Cliente: `src/config-db.js` lê as três chaves; `src/v5/presenca.js` deixa as constantes; `src/telas/relatar.js` aplica precisão e idade e pede nova leitura sem perder o formulário; `src/telas/mapa.js:640` trata `expirou`. Teste: pgTAP na borda (150/150,1 m; 100/100,1 m), Vitest da expiração, `teste:mapa`.
5. **P5 — Emblemas no servidor** (BD). Conforme a spec de 17/12: `app.metas_especialidades`, `app.contribuicoes`, `public.meus_emblemas()`, `perfil_publico.emblemas`, `admin_distribuicao_emblemas()`, `app.selos_usuario` derivado de nível ≥ 1, 7 códigos novos em `public.selos`, pgTAP `34_emblemas.test.sql` (abaixo/na meta/acima de cada linha, semanas, preservação, RLS).
6. **P6 — Eu, coleção, ficha e perfil público** (cliente; depende de P5). Ativos (4 emblemas, 36 níveis, `marca/bairro.svg`) em `public/juntos/`, `perfil.css` escopado em `src/v5/`, `src/selos.js` com 13, `src/telas/eu.js` e `src/telas/perfil.js` refeitos, `vite.config.js` (`PASTAS_DESENHOS`). Teste: Vitest de destaques, próxima conquista, textos do que falta, filtros, 3/4 itens, blocos de 8; captura 07, 09, 12 com dados sintéticos que reproduzam Rodolfo.
7. **P7 — Comemoração** (servidor + cliente; depende de P5/P6). Migração com fila (ex.: `public.conquistas_exibicao` ou `app.conquistas_eventos` com `unique (usuario_id, codigo, nivel)`), função `minhas_conquistas_novas()` que materializa níveis novos com `on conflict do nothing` e reserva temporária, `marcar_conquista_exibida(id)`; carga histórica sem festa. Cliente: componente `src/comemoracao.js`, fila, momento seguro. Teste: pgTAP de deduplicação e isolamento entre contas; Playwright com duas abas; captura 10.
8. **P8 — Stories** (cliente; depende de P6). `src/story.js` portado, CSS da prévia e do diálogo, botão na ficha e na comemoração, CSP. Teste: Playwright confere PNG 1080×1920 e compara com `story-*.png`; compartilhamento suportado/indisponível/cancelado simulado; teste em aparelho real à parte; captura 11.
9. **P9 — Verificação final**. Script `scripts/v5/comparar-final.mjs` (app × `$KIT/capturas`, temas invertidos, larguras 320/360/430/768/1280), axe, relatório aprovado/pendente por requisito.

P1, P3 e P5 são independentes entre si; P2 depende só de P1 (cabeçalho da capa) para a captura; P4 é independente.

## 12. Conflitos que pedem decisão do dono

- **C1 — Precisão e idade só no cliente.** O MD fixa 100 m e 30 s; o servidor só confere 150 m. Opções: (a) manter no cliente, lendo da config; (b) o cliente envia a precisão e o servidor rejeita acima do limite (continua sendo um valor informado pelo aparelho, não uma prova); a idade não é verificável no servidor. Recomendo (a) + (b) para a precisão.
- **C2 — Fluxo de relatar sem precisão/idade hoje.** `relatar.js` aceita qualquer precisão e uma leitura sem prazo. Aplicar 100 m pode barrar relatos que hoje passam. Confirmar que os limites valem já.
- **C3 — Regras dos emblemas × selos atuais.** Hoje o selo exige 10 e não há níveis; nível I do MD é 3 (2 para árvore/água, 5 para fiscal). Quem tem o selo antigo mantém nível ≥ 1 (spec de 17/12). Confirmar a convenção de semana (segunda 00:00, America/Sao_Paulo) e o que é "Outro após revisão" em `olhar_atento` (o banco não tem revisão específica de categoria `outros`; usar a categoria atual na publicação?).
- **C4 — Comemoração do histórico.** O MD manda não disparar conquistas antigas em massa. Confirmar que, na entrega, todos os níveis já atingidos ficam marcados como exibidos (ninguém vê festa na primeira abertura).
- **C5 — Texto "Sua localização".** A referência omite que o mapa envia a posição ao servidor durante a navegação (ponto exato e perguntas); o app informa (`index.html:402-405`). Manter o do app (operação real).
- **C6 — `#/numeros` e `#/ranking`.** Redirecionar para a home com os detalhes abertos ou manter a tela antiga sem link visível.
- **C7 — Leaflet.** Não é importado em `src/`, mas está em `package.json` e entraria no inventário de licenças. Remover?
- **C8 — Período "Dados de exemplo" e "Jundiaí, SP".** Assumido: "Dados de exemplo" não entra; "Jundiaí, SP" no perfil público entra como texto fixo (não é dado da conta).

## 13. Observações e bloqueios

- O kit só foi lido. Nenhum arquivo do app foi alterado.
- A conta de teste local `ana_teste` é admin; abrir `#/admin` com ela iniciou a inscrição TOTP (a tela troca o fator pendente a cada abertura), deixando no máximo um fator não verificado no banco **local**. Por isso as telas 17 (moderação) e 18 (código) do app não puderam ser capturadas no estado da referência.
- O ponto de GPS usado no app ficou longe dos problemas de teste; a captura 05 do app não mostra pinos (a da referência mostra os pinos de exemplo do Centro). Não afeta as conclusões de estrutura.

## Decisões do dono (18/12/2026)

O dono aprovou todas as recomendações:

- C1: o app envia a precisão (`p_precisao_m`) nas RPCs de relatar e confirmar, e o servidor recusa precisão acima de `precisao_max_m` (100). A idade máxima de 30 s (`idade_max_s`) é conferida só no cliente. Os dois valores ficam em `public.config` e o cliente os lê do servidor: uma única fonte de verdade.
- C2: os limites valem desde já.
- C3: a semana começa na segunda-feira, no horário de `America/Sao_Paulo`. `olhar_atento` conta os problemas que estão em `outros` no momento do cálculo; uma reclassificação move o crédito.
- C4: na estreia, todos os níveis já alcançados ficam marcados como comemorados, sem festa em massa.
- C5: fica o texto do app sobre "Sua localização".
- C6: `#/numeros` e `#/ranking` levam à home com os detalhes abertos.
- C7: a dependência `leaflet` sai do projeto.
- C8: "Dados de exemplo" sai; "Jundiaí, SP" fica como texto fixo no perfil público.
