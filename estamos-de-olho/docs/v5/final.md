# Juntos de Olho v5 · Relatório final da integração da referência de 18/12

Este relatório compara o app real com as capturas aprovadas da referência final (18/12) e lista o que está
aprovado, o que ficou pendente e o que ainda depende de uma decisão sua.

Um aviso antes: o build passar não prova paridade. Cada item abaixo diz qual prova o sustenta. Quando a prova é
só automática e precisa de um aparelho de verdade ou de uma conferência à mão, o item fica **pendente**.

## Resumo

- **Telas.** As 18 telas das capturas, em 390 × 844 escuro e 1440 × 960 claro, mais as 3 artes dos Stories,
  foram comparadas pixel a pixel. 8 das 18 telas ficaram **idênticas** (0,000%) nas duas larguras: 01, 06, 12, 13,
  14, 15, 16 e 18. As 3 artes dos Stories (PNG 1080 × 1920) também ficaram idênticas. As outras têm a diferença explicada logo abaixo: dados vivos do banco de teste, um estado de
  ponteiro na captura do kit ou um desvio que você já aceitou.
- **Larguras e temas.** Em 320, 360, 390, 430, 768, 1280 e 1440, nos dois temas, foram conferidas 210 telas: nenhuma
  tem rolagem horizontal, e os controles principais (botões, links-botão, campos e seletores) não se sobrepõem.
- **Acessibilidade.** O axe rodou em 60 telas (15 telas × 4 combinações de largura e tema) sem violação séria ou
  crítica. O Tab leva o foco a um controle com contorno visível em todas elas.
- **Testes.** Os do banco, de unidade, de HTTP e do navegador passaram. Os números estão em "Comandos e resultados".
- **Decisões abertas.** 8 textos ou comportamentos esperam a sua decisão (seção "Decisões pendentes com o dono").
- **Conferências manuais.** 5 itens dependem de aparelho real ou de conferência à mão
  ([pendencias.md](v5/final/pendencias.md)).

## Provas visuais por tela

Para cada par há três imagens em `docs/v5/final/`:

- `app/`: a captura do app já mascarada;
- `lado/`: o kit à esquerda e o app à direita;
- `diff/`: os pixels diferentes em vermelho.

O nome do arquivo é `<largura>-<par>.png`. A % é a fração de pixels que diferem mais que a tolerância de 16 por
canal.

Os pares 08, 10 e 11 são diálogos. Neles a % mede só o interior do diálogo, com teto de 3%. O kit fotografa a prévia
dentro de um iframe abaixo do próprio cabeçalho, e por isso a página inteira não se compara. Esse é o método de
geometria dos diálogos descrito em "Desvios aceitos".

| Par | Tela | 390 escuro | 1440 claro | Leitura |
|---|---|---|---|---|
| 01 | Home | 0,000% | 0,000% | idêntico (os Números da cidade ficam de fora: dados do banco) |
| 02 | Home com os detalhes dos números | 8,828% | 6,544% | dados do banco local: outros tipos, 7 consertados em vez de 5 e outros bairros. A página fica ~107 px mais alta e desloca o resto. Ondas, cores, letras e mascotes coincidem |
| 03 | Sobre o projeto | 0,136% | 0,044% | idêntico a olho; a diferença é antisserrilhado de texto |
| 04 | Sobre com Licenças e créditos | 0,145% | 0,070% | idêntico a olho; antisserrilhado |
| 05 | Mapa (controles) | 1,280% | 0,676% | o mapa vivo aparece nos cantos arredondados dos painéis, que a máscara retangular não cobre |
| 06 | Relatar: escolha do problema | 0,000% | 0,000% | idêntico |
| 07 | Eu (Rodolfo) | 3,088% | 0,831% | desvio aceito: a ordem dos destaques segue os dados (rua limpa, caçador, olho no mato) |
| 08 | Ficha do emblema | 0,169% | 2,889% | diálogo dentro do teto de 3% |
| 09 | Meus emblemas | 0,639% | 0,161% | a captura do kit tem o cartão "Olho no mato" sob o ponteiro (borda menta) |
| 10 | Festa: primeiro relato | 0,131% | 2,646% | diálogo dentro do teto |
| 10 | Festa: caçador de buracos | 0,127% | 2,584% | diálogo dentro do teto |
| 10 | Festa: rua limpa | 0,262% | 2,219% | diálogo dentro do teto |
| 11 | Prévia do Story: primeiro relato | 0,033% | 1,220% | diálogo dentro do teto |
| 11 | Prévia do Story: caçador de buracos | 0,033% | 1,220% | diálogo dentro do teto |
| 11 | Prévia do Story: rua limpa | 0,033% | 1,220% | diálogo dentro do teto |
| 12 | Perfil público | 0,000% | 0,000% | idêntico |
| 13 | Ocorrência | 0,000% | 0,000% | idêntico (situação, bairro e histórico mascarados: dados do banco) |
| 14 | E agora? | 0,000% | 0,000% | idêntico |
| 15 | Entrar | 0,000% | 0,000% | idêntico |
| 16 | Escolha do apelido | 0,000% | 0,000% | idêntico |
| 17 | Administração | 6,862% | 7,343% | listas vivas: mais problemas em análise, nenhuma denúncia e a seção "Perguntas (30 dias)" do app. O conteúdo das listas é mascarado, mas a altura dos cartões muda |
| 18 | Verificação em duas etapas | 0,000% | 0,000% | idêntico |

**Arte dos Stories (PNG 1080 × 1920):** 0,000% contra `story-primeiro_relato.png`, `story-cacador_buracos.png` e
`story-rua_limpa.png`. As imagens estão em `docs/v5/final/story/`.

**Como os pares foram montados:**

- **Máscaras.** O que é só da prévia (o menu Explorar, o aviso de GPS simulado e a faixa "Acesso de demonstração"
  das telas 15 e 16) e o que é dado vivo (tempos, contagens, bairros e listas) sai das duas imagens. Nas telas 15 e
  16 a prova aplica ao app a mesma regra de CSS da faixa da prévia, para o formulário ficar na mesma altura, e depois
  mascara a faixa.
- **Contas sintéticas.** As telas 16, 17 e 18 usam contas criadas e apagadas pela própria prova
  (`scripts/teste/admin-mfa.mjs`):
  - 16: uma conta sem apelido;
  - 17 e 18: um admin com o autenticador TOTP confirmado pela API do Supabase local, em aal2 na tela 17 e em aal1
    (pede o código) na tela 18.
- **Explicações.** Toda diferença acima de 0,5% fora dos diálogos tem explicação e teto em
  `scripts/v5/comparar-final-explicacoes.json`. O `v5:final` falha se um par passar do teto.

**Temas invertidos (390 claro e 1440 escuro).** O kit não tem essas capturas. As imagens estão em
`docs/v5/final/invertido/` para conferência a olho. Nas 210 combinações de tela, largura e tema não houve rolagem
horizontal nem controles sobrepostos.

## Quadro aprovado/pendente (lista de aceite do §11 do MD)

| Requisito do §11 | Situação | Prova |
|---|---|---|
| Comparar 390 escuro e 1440 claro com as capturas, temas invertidos, larguras 320 a 1280, lado a lado e diferença | **Aprovado** | Os 18 pares e os 3 Stories acima. Temas invertidos e 7 larguras: 210 telas sem rolagem horizontal nem sobreposição dos controles principais |
| Home sem duplicações, ícone do perfil, Perto de mim, relato direto, retorno pelo logo | **Aprovado** | Par 01 0,000%; `v5:comparar` (ícone do perfil, rodapé sem "Números"); logo do Sobre para `#inicio-site` |
| Estatísticas: expandir, recolher, teclado e estados | **Aprovado** | `v5:final` par 02: abre, fecha, Escape devolve o foco, "Ver todos os tipos", rede bloqueada com "Tentar novamente" (agora conferindo o estado real depois da nova tentativa), `#/numeros` e `#/ranking`, 320 px. Vitest do `ligarExpansor` |
| Sobre completo, licença legível, download íntegro, assinatura única | **Aprovado** | Pares 03 e 04; teclado abre grupo e item; o texto mais longo a 320 px não rola; o TXT baixado tem o mesmo SHA-256 de `dist/licencas.txt`; "Aj1no" só no Sobre |
| Arquivos efetivos do build e atribuições cartográficas | **Aprovado** | Inventário de licenças gerado no build (falha se um item de produção ficar sem texto); `v5:comparar-mapa` |
| Mapa claro e escuro, zoom reversível, transições, 27 pinos, 9 mascotes | **Aprovado** | `v5:comparar-mapa` (camadas por zoom iguais à tabela, troca de tema mantém posição e zoom). `v5:final`: 27 pinos e 9 mascotes respondem 200; PMTiles responde 206 a `Range: bytes=0-15` |
| Cruzamentos do mapa e dados contra a fonte oficial | **Pendente (manual)** | Precisa comparar à mão com o GeoJundiaí ([pendencias.md](v5/final/pendencias.md)). Ainda não há uma tabela de cruzamentos com capturas em zoom 13, 15 e 17 |
| GPS concedido, negado, impreciso, expirado, fora da cidade, dentro e fora do raio, suspensão, tentativa remota recusada | **Aprovado** | `v5:final` (presença: concedido, 150 m impreciso, negado, fora da cidade, aba oculta e de volta, relógio +31 s mantendo descrição e foto); `teste:presenca` (o servidor recusa precisão ausente ou ruim e longe do raio; nada é gravado nas recusas) |
| Visitante e autenticado, sem e com foto, duplicata, outra conta valida, protocolo, resolução e reabertura, Meus relatos e números, nenhum canal real | **Parcial** | O lado do servidor está provado: pgTAP (`npx supabase test db`, 1431 testes), `teste:mapa`, `teste:fotos`, `teste:presenca` e `teste:emblemas`, e `teste:criar` monta os estados com 6 contas. O fluxo pela interface com várias contas (visitante barrado, duplicata com "Eu também vi", validação por outra conta, resolução e reabertura, atualização de Meus relatos e dos números, "Quero avisar a prefeitura") **não foi provado de novo nesta rodada**. Ficou em [pendencias.md](v5/final/pendencias.md) |
| Perfil do titular e público, histórico, filtros, 13 especialidades, 37 artes, limites das metas, Primeiro relato único, estados de progresso | **Aprovado** | Pares 07, 08, 09 e 12; provas da Eu e da coleção no `v5:final`; pgTAP das metas e dos níveis; `teste:emblemas` |
| Comemoração após confirmação, fila, reconexão, deduplicação, isolamento entre contas, nada ao recarregar | **Aprovado** | `v5:final`: festa nas 3 conquistas, Escape, duas abas, app fechado, enviando, pergunta aberta, movimento reduzido, `?celebrar=` ignorado, ponta a ponta. pgTAP da reserva e do isolamento; `teste:emblemas-concorrencia` |
| Stories com a arte certa, marca acima dos raios, dimensões, compartilhar com suporte, sem suporte e cancelado; bloqueados e visitantes sem ação | **Aprovado (automático)** | PNG 1080 × 1920 a 0,000%; share simulado (ok, sem suporte, cancelado, falha); bloqueado e visitante sem botão; CSP sem violação |
| Stories em aparelho real | **Pendente (manual)** | [pendencias.md](v5/final/pendencias.md) |
| Login, apelido, ocorrência, E agora?, admin e MFA sem regressão; zero atalhos | **Parcial** | Aprovado: pares 13 a 18 (13, 14, 15, 16 e 18 idênticos; o par 17 se apoia no título, nos cartões e nos títulos das seções, porque as listas estão mascaradas); `teste:admin-mfa` (aal1 pede o código e aal2 abre a administração); busca no `dist/` abaixo. **Não provados nesta rodada** (estados difíceis, em [pendencias.md](v5/final/pendencias.md)): rotas antigas `#/mapa/lista-aberto` e `#/acompanhar` (só testes de unidade), mapa a 400 kbps, offline de verdade, área segura, número grande (1.234) e apelido longo com acentos fora da página Eu |
| Teclado virtual do celular | **Pendente (manual)** | [pendencias.md](v5/final/pendencias.md) |
| Relatório com arquivos, migrações, comandos, capturas e quadro | **Aprovado** | Este documento |

## Decisões C1 a C8

| Decisão | Situação | Como foi conferida |
|---|---|---|
| C1. O app envia a precisão e o servidor recusa acima de 100 m; a idade de 30 s fica no cliente; os dois valores vêm de `public.config` | **Aprovado** | Migração `20261218000100`, pgTAP, `teste:presenca`, prova do relógio +31 s |
| C2. Os limites valem já | **Aprovado**, com uma pendência | A assinatura antiga de `relatar` saiu. Os clientes antigos em cache são recusados até atualizar ([pendencias.md](v5/final/pendencias.md)) |
| C3. A semana começa na segunda às 00:00 de São Paulo; `olhar_atento` conta a categoria atual | **Aprovado** | `app.semana_local` e pgTAP das semanas e das metas ajustáveis |
| C4. Na estreia, os níveis já alcançados ficam comemorados | **Aprovado** | Migração `20261218000400`; recarregar não traz festa (`v5:final`) |
| C5. Fica o texto do app sobre "Sua localização" | **Aprovado** | O bloco "Sua localização" de `index.html` não mudou desde o início desta entrega (diff conferido) |
| C6. `#/numeros` e `#/ranking` levam à home com os detalhes abertos | **Aprovado** | `v5:final` par 02 |
| C7. A dependência `leaflet` sai | **Aprovado** | `leaflet` não está em `package.json` nem no lock. No `dist/`, "leaflet" aparece só dentro do código da `pmtiles` (nome de função e mensagem de erro: `leafletRasterLayer`); não é a biblioteca Leaflet |
| C8. Sem "Dados de exemplo"; "Jundiaí, SP" fixo no perfil público | **Aprovado** | Busca no `dist/` e prova do perfil público |

## Build final (busca de texto no `dist/`)

| Procurado | Resultado |
|---|---|
| `celebrar=`, `caso=`, `abrePrevia`, `menuPrevia`, `explorar-mapa`, `Alt+J` | nenhum |
| `dom-falso`, `NoFalso`, `teste/` (DOM falso e ajudas de teste) | nenhum |
| `Explorar` | só `aria-label="Explorar o mapa"` do painel do mapa; não existe o menu Explorar |
| `leaflet` | só dentro do código da `pmtiles` (nome de função e mensagem de erro, `leafletRasterLayer`); ver C7 |
| `Dados de exemplo` | nenhum |
| `Aj1no` | uma vez, em `.autor-app` do Sobre; a prova confere que nenhuma outra tela mostra |
| `sw.js` | requisições com Range e caminhos `auth/`, `rest/`, `storage/` e `functions/` nunca passam pelo cache |
| Fontes, ícones, pinos, mascotes e PMTiles | sem 404 |

## Desvios aceitos

1. **Ordem dos destaques de Rodolfo (pares 07 e 08).** A vitrine segue a regra real, das conquistas mais recentes
   para as mais antigas: rua limpa, caçador de buracos, olho no mato. A captura mostra o caçador primeiro. Os três
   emblemas, as contagens e os níveis são os da referência. A ordem é forçada pelos dados sintéticos e não se muda a
   regra por causa de uma fixture.
2. **Cor de erro no tema escuro: `#FF8A80`.** As mensagens de erro da página Eu (apelido, exclusão e o aviso com
   "Tentar de novo") usam o token `--erro` do app, que no tema escuro é `#FF8A80`, um vermelho claro, em vez de uma
   cor própria da referência.
3. **Geometria dos pares de diálogo (08, 10 e 11).** O kit fotografa o app dentro de um iframe que começa abaixo do
   cabeçalho da prévia (68 px a 390 e 84 px a 1440). A prova roda o app nessa mesma área (390 × 776 e 1440 × 876),
   corta o kit no mesmo ponto e mede só o interior do diálogo de cima, com teto de 3%. A página inteira sai só como
   informação.
4. **Seção "Perguntas (30 dias)" na administração (par 17).** O app mostra essa seção (métricas das perguntas
   sorteadas) depois de "Denúncias". Ela não existe na captura do kit. Faz parte do app real e fica.

## Decisões do dono (21/12)

O dono decidiu os oito itens. Os textos estão aplicados exatamente como foram aprovados.

| # | Onde | Decisão | Texto no app |
|---|---|---|---|
| 1 | Eu sem login (tela de entrada) | "Sobre o Juntos de Olho" continua como página própria (`#/sobre`) | sem mudança |
| 2 | Eu, próxima conquista (tudo no máximo) | Texto trocado | "Parabéns! Você alcançou o nível máximo em todos os emblemas!" |
| 3 | Eu, coleção e números | Singulares aprovados e concordância de número auditada em todo o app | "1 relato enviado", "1 resolvido", "1 emblema." |
| 4 | Eu, falha ao carregar | Aviso com o botão "Tentar de novo" mantido | sem mudança |
| 5 | Coleção, filtro sem resultado | Texto trocado | "Nenhum emblema nesta situação." |
| 6 | Perfil público sem emblemas | Texto trocado | "Nenhum emblema conquistado ainda." |
| 7 | Relatar, depois de renovar a localização | Aviso trocado quando a leitura nova é boa; não reenvia sozinho | "Localização atualizada. Toque em enviar." |
| 8 | Leitores de tela | Concordância também em `.sr` e `aria-label` | "1 de 1 resolvido" |

O nome "emblema" vale em todo o app: não há mais "selo" para emblemas em texto visível, `aria-label`, título ou aviso
(a política de privacidade agora diz "seus emblemas"). O que continua com "selo" é interno (colunas e tabelas, nomes de
módulo e de função, classes CSS) ou é o selo de conta verificada, que não é um emblema.

## Pendências manuais

Estão em [docs/v5/final/pendencias.md](v5/final/pendencias.md):

- compartilhar nos Stories e o teclado virtual em aparelho real;
- as condições de redistribuição dos dados municipais;
- as divergências do mapa contra a fonte oficial;
- o painel de estatísticas da administração (fora desta entrega);
- os clientes antigos em cache, recusados até atualizar (C2).

Outros pontos que ficaram para depois:

- `app.contribuicoes` conta, nas estatísticas de bairro do admin, contas excluídas que não foram banidas. Isso já era
  assim antes desta entrega.
- A fixture de Rodolfo fecha problemas sem 3 confirmações. Ela só existe no banco local.

## Migrações

- `20261218000100_presenca_precisao.sql`: precisão do GPS no servidor e limites em `public.config` (C1 e C2).
- `20261218000200_emblemas_calculo.sql`: níveis calculados no servidor com metas ajustáveis (C3).
- `20261218000300_emblemas_exposicao.sql`: perfil público com níveis e distribuição para o admin.
- `20261218000310_emblemas_nivel.sql`: níveis guardados (`app.emblemas_nivel`) com gatilhos e trava por pessoa.
- `20261218000320_meus_emblemas_metas.sql`: `meus_emblemas` devolve as metas dos degraus.
- `20261218000400_conquistas_fila.sql`: fila de comemorações com reserva e marcação (C4).

## Arquivos alterados

A entrega vai de `6f329e3` até o commit deste relatório. Ao todo são 350 arquivos em `estamos-de-olho/`, a maior parte
ativos do kit copiados byte a byte (36 níveis, mascotes, marca e fontes) e as imagens de prova. Por tarefa:

| Tarefa | Commits | O que mudou |
|---|---|---|
| 1. Home | `bf78f68`, `f882ebe` | ícone do perfil, chamada com seta, sem aba Números; `comparar-final.mjs` |
| 2. Números | `c1b6bda` | `numeros-detalhes.js`, expansor na home, C6 |
| 3. Sobre | `eb030f2`, `6ef824b` | licenças e créditos, assinatura, `licencas.mjs`, sem leaflet (C7) |
| 4. Presença | `937c124`, `e802998` | `src/presenca.js`, migração 100, `teste:presenca` |
| 5. Cálculo dos emblemas | `e03771e`, `b89ed5e` | migração 200, pgTAP |
| 6. Exposição dos emblemas | `32f6a79`, `b4d94c0`, `0194fc6` | migrações 300 e 310, `teste:rodolfo`, `teste:emblemas`, `teste:emblemas-concorrencia` |
| 7. Página Eu | `f88a446`, `6710602` | `telas/eu.js`, `v5/conta/`, `escopo/conta.css`, `ajustes-conta.css` |
| 8. Coleção e perfil público | `023bbc1`, `5acdc72` | coleção, ficha, perfil público, migração 320 |
| 9. Comemoração | `67f417d`, `65401c6` | `comemoracao.js`, migração 400 |
| 10. Stories | `3cc1ddc`, `358f596` | `story.js`, `teste/dom-falso.js` |
| 11. Prova final | `8015a24` e o commit deste relatório | pendências menores, pares 15 a 18, larguras, build e axe, `admin-mfa.mjs`, este relatório |

## Comandos e resultados

Rodados em 21/12/2026, nesta ordem e no Supabase local. Abaixo, a última linha real de cada comando.

**Nota:** os números deste relatório (as % dos pares e as linhas finais) foram copiados à mão da saída das
execuções de 21/12/2026 sobre o commit `ababc3e`; o relatório não é gerado pelo script.

| Comando | Resultado |
|---|---|
| `npx supabase db reset` | `Finished supabase db reset on branch feat/app-simples.` |
| `npx supabase test db` | `Files=40, Tests=1431` · `Result: PASS` |
| `npm run teste:criar` | `Contas de teste: 6`, `Problemas: 15 (pendente 4, aberto 6, resolvido 4, expirado 1)` |
| `npm run teste:rodolfo` | `Rodolfo: 71 relatos, 45 resolvidos, 8 de 13 emblemas, verificado` |
| `npm test` | `Test Files 57 passed (57)` · `Tests 696 passed (696)` |
| `npm run build` | `✓ built in 868ms` |
| `npm run v5:conferir` (com `V5_DIR`) | `17 arquivos conferidos` |
| `npm run v5:conferir-kit` | `87 arquivos conferidos` |
| `npm run v5:escopo` | `escopo/conta.css` (sem mudança nos arquivos versionados) |
| `npm run v5:comparar` | `Todas as verificações passaram` |
| `npm run v5:comparar-mapa` | `Todas as verificações passaram` |
| `npm run v5:final` | primeira rodada: código 1 por falta de explicações (ver abaixo); segunda: código 0 |
| `npm run teste:presenca` | `OK 7. limpeza: o problema do teste apagado` |
| `npm run teste:emblemas` | `OK 8. admin_distribuicao_emblemas: conta comum recebe sem_permissao; admin sem MFA, mfa_necessario` |
| `npm run teste:emblemas-concorrencia` | `OK 4. níveis guardados no fim: cacador_buracos 1, primeiro_relato 1` |
| `npm run teste:mapa` | `OK 7. limpeza: 1001 problema(s) sintético(s) apagados` |
| `npm run teste:fotos` | `OK 10. limpeza: 20 arquivo(s) e o problema do teste apagados` |
| `npm run teste:admin-mfa` | `admin-mfa: aal1 pede o código (precisa_mfa=true); aal2 abre a administração (precisa_mfa=false)` |

**`v5:final`.** Na primeira rodada da suíte, todas as provas de comportamento passaram (266 OK, 0 FALHA), mas o comando
saiu com código 1. O teto novo exige explicação para os pares 02, 05, 07, 09 e 17, que ainda não estavam escritas.
Depois que as explicações foram escritas, `v5:comparar`, `v5:comparar-mapa` e `v5:final` rodaram de novo, um atrás do
outro:

- `v5:comparar`: `Todas as verificações passaram` (código 0)
- `v5:comparar-mapa`: `Todas as verificações passaram` (código 0)
- `v5:final`: código 0, 266 OK e 0 FALHA. O par 17 se apoia no título, nos cartões e nos títulos das seções: as listas estão mascaradas. Depois da rodada 1 de correção (tetos de 05 a 1440 em 0,8% e de 09 a 1440 no gatilho de 0,5%), `v5:final` rodou de novo: código 0, 266 OK, 0 FALHA, última linha `18 18-mfa 1440x960 light: 0.000%  (1440x960 kit, 1440x960 app)`. Última linha: `18 18-mfa 1440x960 light: 0.000%  (1440x960 kit, 1440x960 app)`. A tabela de provas visuais acima traz os números desta rodada.

Os scripts `teste:limpar` e `fotos:limpar` não foram rodados: eles apagam dados e não testam nada.
