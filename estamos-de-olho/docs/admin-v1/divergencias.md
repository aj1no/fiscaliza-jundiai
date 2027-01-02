# Admin V1 · Divergências entre os dados do kit e o banco real

A semente das provas (`scripts/admin-v1/semear.mjs`) roda o gerador do próprio kit (semente 2026, relógio do navegador em 22/12/2026 15h30, fuso `America/Sao_Paulo`). Depois traduz cada registro para linhas do esquema real, só na pilha descartável `jdo-admin-v1`.

Onde uma regra do servidor não aceita o dado do kit, vale a regra do servidor. Nenhuma regra foi afrouxada, e nenhum valor de `config` muda. Cada diferença está listada abaixo.

Os números são os da execução de 22/12/2026. O SHA-256 da semente é `0ead8c19…f952635` desde 25/12/2026, quando os bairros de teste passaram a dizer a fonte do contorno (`bairros.fonte`). Antes foi `daf504b3…9ea1d` (24/12), `ff992798…34dd9` (23/12, quando mudaram só os bairros de teste, item 5) e `3be454d9…0a17d9`. A troca de 24/12 pôs o caminho da foto nos relatos. Em todas elas, as contagens de ocorrências, relatos, contas e filas continuaram iguais.

## Igual ao kit

- **Registros:** 12.818 ocorrências, das quais 1.336 nos últimos 30 dias, como no Panorama.
- **Protocolos:** os mesmos do kit, de `JO-31000` a `JO-43817`, gravados em `problemas.protocolo`. A sequência continua em 43818.
- **Datas e horas:**
  - o dia vem de `i`;
  - a hora é a do kit, `(número × 17) mod 1440` minutos, ou mod 930 no dia de hoje, para nunca passar de 15h30;
  - os horários são gravados como instantes absolutos.
- **Categoria, bairro e ponto:** os do kit. O ponto é arredondado em 7 casas, cerca de 1 cm. Todos os 12.818 pontos ficam dentro da área atendida e dentro do contorno do seu bairro (conferido no banco: 0 fora).
- **Situações iniciais:** "Em aberto" vira `aberto`, "Em validação" vira `pendente` e "Resolvido" vira `resolvido`.
- **Quem tem foto:** 9.613 registros, os mesmos do kit (`número mod 4 ≠ 0`). As imagens são outras: nove desenhos sintéticos, um por categoria (`fotos-prova.mjs`), no bucket privado da pilha descartável. A folha ilustrativa do kit não entra no projeto.
- **Apoios ("Eu também vi"):** a contagem segue a fórmula do kit, `(número × 7 mod 13) + 1`, sem o +1 quando o registro nasceu em validação. Cada apoio é uma linha de `vistos`.

## Diferenças forçadas pelas regras reais

1. **Pendentes expiram em 60 dias** (`dias_expirar_pendente`, `app.expirar_pendentes()` às 06h20).
   - O kit mantém "Em validação" por até 364 dias. No banco, 515 dos 713 pendentes viram `expirado`, com o evento `expirado` na primeira execução das 06h20 depois do prazo.
   - A expiração também tira o problema da fila de análise. Por isso a fila "Validações" do kit tem 594 itens, e o banco só 87 (`em_analise = true`, motivo `publicacao`).
2. **Publicação.**
   - No kit, cada registro tem um relato só. No app real, a publicação exige `relatos_para_publicar` = 3 relatos ou, com `validacao_sorteio` ligado, as confirmações sorteadas.
   - A semente grava o estado final: problema `aberto`, evento `publicado` e os pontos de relato (10) e de pioneiro (5). Ela não inventa os relatos e as respostas de sorteio que publicaram o problema. `limiar_publicacao` fica nulo.
   - O kit não tem hora de publicação. A semente usa a hora do registro mais 30 a 119 minutos, conforme o número, sem passar da resolução nem de agora.
3. **Resolução.**
   - O ciclo resolvido guarda `limiar_resolucao` = 3 (`confirmacoes_para_resolver`).
   - As confirmações de resolução não são inventadas.
   - `resolvido_em` é a data do kit (registro + `days`), limitada a 22/12/2026 15h30.
4. **Apoios no tempo.**
   - Cada apoio fica 97 minutos depois do anterior, com uma conta diferente por problema. Isso respeita a regra real de um "Eu também vi" por conta, problema e dia.
   - Apoios que cairiam depois de agora, ou depois da expiração, não entram.
   - As contas dos apoios são escolhidas pelo número do protocolo entre as 1.850 do diretório do kit.
5. **Bairros (D4).**
   - Os 12 bairros do kit entram com o contorno de `bairros.json` (GeoJundiaí) e o centro de `busca.json`, os mesmos que o mapa do kit usa, como bairros de teste, com ids 9001 a 9012, só na pilha descartável.
   - Os outros 62 contornos de `bairros.json` entram com ids 9013 a 9074, sem ocorrências e sem centro (o kit também não tem centro nem nome no mapa para eles). O kit os pinta de "Sem dados".
   - Os 447 bairros OSM da carga normal continuam lá. Nomes como "Centro" aparecem duas vezes, mas as ocorrências da semente apontam só para os de teste.
6. **Contas (D9 e Identidade).**
   - As contas do kit viram perfis com apelido `conta_<número>`, sem os nomes fictícios do protótipo. As 1.850 do diretório e as 6 das penalidades de exemplo dão 1.856 perfis.
   - Esses perfis não têm login em `auth.users`, porque `perfis` não tem FK para o Auth.
   - O perfil é criado `(número mod 55) + 1` dias antes da primeira ação.
7. **Contas suspeitas.**
   - Os 3 motivos do kit (`user mod 3`) viram as regras reais `rajada`, `confirmacao_em_massa` e `grupinho` em `sinais_suspeita`.
   - A conta fica `em_observacao`, desde 2 h após o registro. São 29 sinais e 29 contas.
8. **Denúncias.**
   - Cada denúncia do kit vira uma linha de `denuncias` sobre o relato, feita por outra conta do diretório escolhida pelo número.
   - O motivo foi encurtado para caber no limite real de 300 caracteres: "Moradores indicaram que a descrição não corresponde ao local." São 34.
9. **Penalidades de exemplo.**
   - Os 2 banimentos (contas 2042 e 2105) viram `perfis.banido = true`.
   - As 4 suspensões ficam fora da semente base. As de prova estão no cenário à parte (`admin-v1:casos-moderacao`), com histórico em `app.penalidades`. Veja `pendencias.md`.

## O que o kit tem e a semente ainda não grava

Está em `pendencias.md`, com o lote responsável:
- duplicidades (33), que não têm estrutura no servidor;
- deslocamentos atípicos, suspensões, histórico de decisões e "Recusado": fora da semente base, num cenário à parte (`admin-v1:casos-moderacao`);
- a equipe fictícia, substituída pelas 8 contas de `contas.mjs`;
- notas e acompanhamento;
- versões de configuração.

## Telas: o que muda na imagem (lote 02)

`npm run admin-v1:comparar` compara cada captura do produto com a do kit, com tolerância zero fora das regiões de `divergencias.json`. As regras estão em `scripts/admin-v1/regioes.mjs`:

- **Toda região tem uma conferência.** Nenhuma aceita qualquer coisa:
  - `vazio`: saiu um rótulo do kit, e o lugar tem de ficar com uma cor só;
  - `texto`: o texto que a página mostra ali tem de ser o declarado, com o fundo e a tinta do kit;
  - `cor`: o mesmo desenho do kit com outra tinta;
  - `cores` (lote 09): um pedaço de um cartão que o kit não tem, num lugar onde o kit é liso. Só pode ter as cores declaradas e as que ficam entre elas, e todas têm de aparecer. Num texto dentro de um cartão assim, o fundo é declarado, com a tinta;
  - `do_kit`: o mesmo desenho em outro lugar, conferido pixel a pixel com o lugar de origem.
- **Tamanho:** fora as deslocadas, cada região ocupa no máximo 1,5% da tela, e a soma delas no máximo 6%.
- **Região sem diferença nenhuma:** reprova, para sair da lista.
- **Oscilação do navegador:** pintando pela placa de vídeo, o Edge muda pixels de uma abertura para outra, também no kit. No lote 03 (Visão geral e Mapa) eram até 20.000 pixels a 1/255, e essas telas passaram a ser pintadas pelo processador, dos dois lados. A conferência é a mesma para todas:
  - Cada lado é capturado 5 vezes, e a captura principal do produto é a mais típica.
  - Um pixel vale por uma repetição só se a cor exata apareceu nos dois lados, até 12 pixels por imagem.
  - As capturas do produto têm de concordar entre si (até 4/255 por canal, e o mesmo texto).
- **Curva deslocada:** só no fim do cartão da equipe, até 12 pixels podem ficar a 1/255 por canal. O kit com um texto de três linhas no mesmo cartão dá exatamente os pixels do produto (0 de 7.602 diferentes, nas quatro imagens).

| Captura | Fora das regiões | Total diferente | Oscilam | Curva | Regiões não deslocadas |
|---|---|---|---|---|---|
| 29 clara | 0% | 1,1471% | 0 px | 0 px | 1,86% da tela |
| 30 clara | 0% | 1,2216% | 0 px | 0 px | 2,03% da tela |
| 32 clara | 0% | 1,463% | 0 px | 0 px | 3,21% da tela |
| 38 escura | 0% | 1,4856% | 0 px | 0 px | 3,21% da tela |
| 29 inversa | 0% | 1,1457% | 0 px | 0 px | 1,86% da tela |
| 30 inversa | 0% | 1,2198% | 0 px | 0 px | 2,03% da tela |

Números de 01/01/2027, com o Edge 159.0.4402.78 dos dois lados (veja "Navegador", no lote 03).

O kit não traz 29 e 30 no tema escuro. A referência delas é o próprio kit, capturado com o botão de tema.

Diferenças explicadas:

- **Rótulos de simulação retirados:** "Dados simulados", "Exemplo", "Só ações locais", "Cadastro de demonstração" e os trechos do rodapé e da nota que falavam de dados locais.
- **Identidade real:** nome, papel e iniciais vêm da sessão, e os e-mails das provas são `@teste.local`.
- **Botão "Sair":** o kit não tem. Ele sobe "Abrir aplicativo" e o tema em 50 px.
- **O que chegou depois:** "Ver como" passou a funcionar no lote 10, e a região dele saiu. A contagem da Moderação no menu chegou no lote 05: mostra todas as pendências (150 na semente), e não só as do período (74 no kit). "Abrir ficha da ocorrência" e as setas verdes chegaram no lote 04.

O `comparar.py` do kit roda sem alteração, e a saída fica em `provas/comparar-kit.json`. Ele reprova por qualquer pixel e pelas 24 telas que ainda não existem.

## Telas: o que muda na imagem (lote 03)

Visão geral, Mapa e exportações, ao lado das capturas 01 a 06, 35 e 36. Os números dos cartões, da série, dos rankings, da matriz e das escalas são os do kit.

- **Intervalo parcial:** no agrupamento semanal ou de 30 dias, o servidor conta de trás para a frente, e o intervalo incompleto é o mais antigo. No kit é o mais novo. Quando existe, uma linha sob o gráfico diz as datas dele e "Intervalo parcial: 2 de 7 dias", o que aumenta a altura do cartão. O mesmo aviso está na dica do gráfico e na tabela.
- **"Ver em tabela":** o gráfico ganhou um botão, na linha da legenda, que abre os mesmos números em tabela. Fechado, o cartão tem a altura do kit.
- **Ocorrência, não relato (D24):** "Ocorrências recebidas" e "Evolução das ocorrências" no lugar de "Relatos recebidos" e "Evolução dos relatos". No Mapa, com bairro e categoria escolhidos, "Situação das ocorrências" no lugar de "Situação dos relatos".
- **Nota do rodapé:** sem "Base simulada". Diz os consertos do período, as expiradas (quando há), que as recusadas não entram e que a comparação usa a situação de hoje. Por isso ocupa duas linhas na Visão geral. No Mapa, sai o tempo médio, que é dado da Visão geral.
- **Categorias:** nomes do app cidadão ("Lixo/entulho", "Calçada danificada", "Árvore (queda/risco/poda)"…). Empates saem na ordem do catálogo, como no kit. O cabeçalho da matriz passa a duas linhas, e as colunas mudam de largura: o nome "Jardim Pacaembu" quebra em duas linhas na matriz, e a linha dele fica mais alta. Na tabela "Últimas ocorrências" da Visão geral, as colunas se deslocam até cerca de 24 px.
- **Bairros:** o cadastro real tem 447, e só os que têm contorno são desenhados, com o traço simplificado em 0,00005° (cerca de 5 m). Nas provas, são os 74 do kit e mais um do cadastro. Os que têm ocorrências e não têm contorno ficam na caixa "Sem contorno no mapa", com os números. Com contornos à mostra, o crédito inclui a fonte deles, que o servidor diz (`bairros.fonte`, `0555`): no cadastro real, "Bairros: © OpenStreetMap (ODbL)", como antes; na pilha descartável, "Bairros: GeoJundiaí e © OpenStreetMap (ODbL)". Bairro novo sem fonte, ou contorno trocado sem dizer a fonte, sai como "fonte não informada", e não como OpenStreetMap.
- **Sem bairro:** linha própria nos rankings, na matriz e na caixa "Sem contorno no mapa", sem filtro ao clicar. O minimapa diz quantas ocorrências ficaram fora dele.
- **Expiradas:** não existe pino para elas. O mapa usa o emblema da categoria, sem pino, e a legenda explica quando há alguma.
- **Posição das bolhas e enquadramento:** as bolhas do minimapa ficam no centro do cadastro, e o mapa grande é enquadrado pelos centros dos bairros. Com os centros do kit na semente, o resultado é o do kit.
- **Total da matriz:** com separador de milhar (1.336).
- **Ícones que o kit às vezes desenha no Mapa:** depois de um clique com o mapa já carregado, o kit põe a seta em "Ver lista" e o ícone de informação na nota do mapa. No produto eles não aparecem, nem depois do clique. Vale o estado das capturas oficiais, que não os têm (decisão R16 do lote 03b).

### Como estas telas são comparadas

Um texto trocado muda a quebra de linha e desloca tudo o que vem depois. Com retângulos, a região teria de cobrir painéis inteiros, o que as regras proíbem. Por isso a referência destas oito telas, e das 07 e 08 (lote 04), é o **kit ajustado**:

- cada diferença exigida é uma troca literal no código do kit (`ajustes`, em `divergencias.json`), com id, motivo e tipo, feita só na memória da página. Os arquivos do kit não mudam;
- a troca tem de achar o trecho exatamente uma vez, ou a captura falha;
- **nem todas trocam só texto.** O tipo diz o que muda: `texto` (só o que se lê), `layout` (entra, sai ou muda um elemento), `dado` (código que escolhe ou escreve um dado) ou `estado` (código que decide o estado da tela). `errosDosAjustes` lê o que a troca muda e recusa a que não tem tipo, a que muda código ou elementos sem dizer e a que diz mais do que muda. Entre `dado` e `estado` ele não distingue, porque os dois mudam código: essa escolha é da revisão. O texto de uma troca também não pode pôr, tirar nem mudar classe, estilo ou CSS, em tipo nenhum: a conferência procura os atributos `class` e `style` no HTML (com aspas duplas, simples ou sem aspas) e, no código, `className`, `classList`, `style`, `cssText`, folhas de estilo e `setAttribute` de classe ou estilo. É uma leitura do texto da troca, e só isso: um `dado` novo ainda pode fazer o código do kit escolher outra classe dele (a cor de uma situação, por exemplo), e um código que montasse o nome da classe em pedaços passaria. Isso fica para a revisão da troca. A única exceção é um `layout` que tira **um** elemento, da abertura ao fechamento dele, com o conteúdo e a classe: nada mais pode mudar no mesmo ajuste, e o que era o conteúdo não pode ficar;
- uma imagem do kit é trocada, e só uma: a folha de fotos (`exemplos.png`), pelas fotos sintéticas que estão no banco;
- a imagem inteira, com o mapa, os contornos, os grupos e a legenda, é comparada pixel a pixel, com tolerância zero. A única região é o botão "Ver em tabela", que o kit não tem.

**Ajustes que não são só texto** (17 de 28, nas telas 01 a 08, 35 e 36; os das 09 a 15 estão em "Lote 05, parte D2"):

| Ajuste | Tipo | Telas | O que muda no kit |
|---|---|---|---|
| `dados-simulados` | layout | 01 a 08, 35, 36 | no lugar da etiqueta entra um espaço vazio de 25 px, a altura que o cabeçalho do painel mantém |
| `sair` | layout | 01 a 08, 35, 36 | entra o botão "Sair" |
| `contagem-moderacao` | dado | 01 a 08, 35, 36 | a contagem do menu é a de todas as pendências da semente (150), por decisão do proprietário, e não a do período (74) |
| `filtro-de-categorias` | dado | 01 a 08, 35, 36 | as opções do seletor ficam com os nomes do kit, para ele ter a largura do kit. Por isso as opções do produto não são provadas pela imagem |
| `nota-mapa` | dado | 03, 04, 05, 06, 36 | além do texto, sai o cálculo do tempo médio |
| `total-da-matriz` | dado | 03, 04, 05, 06, 36 | o total passa a ser escrito com separador de milhar |
| `pontos-do-banco` | dado | 03, 04, 05, 06, 08, 19, 23, 36 | os pontos do kit são arredondados em 7 casas, como na semente |
| `credito-dos-bairros` | layout | 05, 06 | entra o crédito dos contornos à mostra: os de teste, do GeoJundiaí, e o do cadastro, do OpenStreetMap |
| `contornos-do-banco` | dado | 05, 06 | o kit busca os contornos que o servidor entrega |
| `contornos-no-mapa` | dado | 05, 06 | e os desenha no mapa |
| `contornos-no-enquadramento` | dado | 05, 06 | e enquadra o mapa por eles |
| `sem-icones-depois-do-clique` | estado | 06 | sai a chamada que desenha ícones depois do clique em "Taxa de resolução"; a referência fica no estado da imagem oficial |
| `aba-expiradas` | dado | 07, 08 | "Expiradas" entra na lista de abas do kit (D13) |
| `sem-rua` | dado e layout | 07, 08 | sai a linha da rua (D7) |
| `apoios-do-banco` | dado | 07, 08, 19 | nos registros mais novos, só os apoios que já aconteceram, como na semente (item 4) |
| `foto-da-semente` | dado | 08, 17, 19 | a folha de fotos do kit dá lugar às fotos sintéticas do banco |
| `localizacao-sem-rua` | dado | 08, 19 | sai a rua da linha de localização (D7) |

Os três ajustes de contornos fazem a referência ler o mesmo banco que o produto, então a imagem sozinha não provaria um contorno errado. Isso é provado à parte: `scripts/admin-v1/contornos.test.js` compara o que o servidor entrega com o `bairros.json` do kit, nos 74 bairros, com limite de 0,00005°.

**Navegador.** As imagens oficiais do kit foram feitas no Edge 159.0.4402.72, que se atualizou para 159.0.4402.78 durante o lote. O próprio kit já não repete as imagens oficiais nesta máquina. Quando a versão é outra, a referência é o kit capturado aqui, pelo mesmo navegador; `provas/resumo.json` guarda também as diferenças contra a imagem oficial.

**Mapa.** Os nomes do mapa surgem aos poucos (`fadeDuration` do MapLibre), e a captura pegava um instante qualquer; nas capturas a transição fica desligada nos dois lados. O Edge também entregava o mapa em branco em algumas capturas de página inteira e, quando a página crescia para a captura, reposicionava as bolhas no meio dela. O que se fotografa é uma cópia parada do mapa, conferida com o que a janela mostrava. A conferência olha o mapa inteiro, na janela e na captura, e reprova o mapa em branco mesmo com as bolhas e os botões por cima. Na 02, com o diálogo aberto, a captura é só da janela: o mapa inteiro é conferido antes, sem o diálogo, e na captura vale a parte que aparece. Na ficha, o mapa pode ficar abaixo da parte à vista: com menos de 40 px dele à mostra, a captura não é comparada com a janela, e a execução diz isso numa linha. Só vale para um mapa dentro de um diálogo, o mapa inteiro continua conferido antes, e a comparação com o kit não muda. Nenhuma das telas de hoje cai nesse caso (na 08 aparecem cerca de 168 px).

| Captura | Trocas no kit | Diferença antes (produto × kit) | Fora das regiões | Nas regiões | Maior região |
|---|---|---|---|---|---|
| 01 | 9 | 76.464 px | 0 px | 488 px | Ver em tabela, 0,06% da tela |
| 02 | 10 | 32.062 px | 0 px | 0 px | nenhuma |
| 03 | 10 | 489.529 px | 0 px | 0 px | nenhuma |
| 04 | 10 | 489.927 px | 0 px | 0 px | nenhuma |
| 05 | 15 | 508.171 px | 0 px | 0 px | nenhuma |
| 06 | 16 | 510.502 px | 0 px | 0 px | nenhuma |
| 35 | 9 | 77.124 px | 0 px | 493 px | Ver em tabela, 0,06% da tela |
| 36 | 10 | 491.367 px | 0 px | 0 px | nenhuma |

Cada lado foi capturado 5 vezes, e as repetições saíram idênticas.

### Decisões do proprietário

1. **Referência trocada: aprovada pelo proprietário em 24/12/2026.** A comparação não usa as imagens oficiais, e sim o kit capturado nesta máquina e, em oito telas, o kit ajustado. As telas 07 e 08 vieram depois da aprovação, com o mesmo método; os ajustes delas estão na tabela acima. O kit pede aprovação para trocar a base de comparação (`LEIA-ME-CLAUDE.md`, linha 221). "Igual ao kit" quer dizer igual a essas referências, não às imagens oficiais.
2. **Contornos do GeoJundiaí: em aberto, não aprovado.** A D4 fala dos 12 contornos do kit como dado de teste, e a semente usa os 74. A fonte deles é o GeoJundiaí, e desde o lote 05, parte C3, o crédito na tela diz isso; as imagens 05 e 06 guardadas são anteriores e ainda mostram o crédito errado. A permissão de redistribuir, citada na D4, está pendente. **As imagens 05 e 06 (`provas/produto` e `provas/diff`) não podem ser enviadas ao GitHub antes da decisão.** No cadastro real, o crédito continua igual, porque já era verdadeiro.

## Lote 04 (ocorrências e ficha)

O desenho é o do kit (`central.css`, com uma troca só: a foto real no lugar da folha de fotos ilustrativas). O que muda, e por quê:

**Lista (captura 07)**
- **Sem rua (D7):** a coluna Localização mostra só o bairro. O campo de busca diz "Protocolo, bairro ou descrição", que é o que o servidor procura. Sem a linha da rua, as colunas ficam com outra largura.
- **Aba "Expiradas" (D13):** o kit não tem.
- **Exportar dados:** os cinco conteúdos do kit, com a aba, a busca e "Mais filtros" da tela. No detalhado saem a via (D7), "Horário" (a hora vem com o registro) e "Sinalizada" (é da Moderação, e o arquivo pode ir para quem não a vê); entram "Em análise" e, só para quem lê o Mapa, latitude e longitude. Nos resumos entram "Recusados", "Expirados" (D13) e o tempo mediano. "Taxa de resolução" fica vazia quando a aba ou "Dias sem resolução" já escolhe a situação, porque daria sempre 0% ou 100%. Uma exportação feita no meio da digitação da busca não mostra o total no diálogo; o arquivo sai certo.
- **"Sinalizadas para revisão" em "Mais filtros":** só para quem vê a Moderação. Para os outros o servidor responderia sempre zero, e isso pareceria "não há nada para revisar".
- **Busca por protocolo sem limite de data (aprovada em 24/12/2026):** um protocolo exato acha a ocorrência de qualquer data. No kit, ele segue o período. Se ela está fora do período escolhido, o rodapé da lista diz o dia do registro e que está fora dele, e a exportação, o nome do arquivo e o JSON levam esse dia. Bairro, categoria, situação e "Mais filtros" continuam valendo, e as abas contam só essa ocorrência. Sem protocolo, a lista continua em até um ano. Exportar antes de a busca responder espera a resposta. Na aba de outra situação, a lista vem vazia, e o diálogo diz que a ocorrência não está nesta aba e o dia dela.
- **Protocolo não encontrado:** a tela diz que a busca olhou todas as datas e, com outros filtros escolhidos, que eles continuam valendo. O kit mostra o mesmo texto de qualquer busca vazia.
- **Nota do rodapé:** sai "Fotos, endereços e relatos são ilustrativos"; entram a recusa e a expiração no texto da duração.
- **Sem a letra de alterar**, o marcador de acompanhar não existe. O seletor de bairro existe para quem só tem Ocorrências.

**Ficha (capturas 08 e 33)**
- **Decisão em `#review-box` (lote 05):** o que ela diz está em "Lote 05, parte C". Sem a Moderação, a ficha só diz o que a situação garante: "Aguardando validação da comunidade" para o que a comunidade pode validar e "Aguardando análise da equipe" para o que espera a equipe, também quando já está no mapa. "Sem pendências de moderação" só aparece para quem vê a Moderação.
- **Vários relatos:** o kit tem um por ocorrência. Os outros vêm abaixo do primeiro, com apelido, número interno e hora. O autor do primeiro está na aba Histórico; conta excluída é só "conta excluída" (D9).
- **Fotos:** "Foto do relato" no lugar de "Foto ilustrativa · IA". "Sem foto anexada", "Foto indisponível" (com nova tentativa) e "Conta excluída: fotos não são exibidas" são três avisos. Ampliada, a foto aparece inteira.
- **Possíveis duplicatas (D17):** lista abaixo do mapa, só quando há, com o aviso de que proximidade não é prova.
- **Notas:** "Só a equipe vê. Uma nota salva não pode ser editada nem apagada." no lugar de "Salvas apenas neste navegador". O texto não salvo fica com a ficha até salvar ou sair da conta.
- **Histórico da ocorrência:** eventos e decisões reais, na ordem em que aconteceram. Cada relato depois do original entra como "Novo relato", com autor e hora.
- **Localização sem a rua (D7):** o kit mostra "Rua Luiz Piovesan · Ponte São João"; a ficha mostra só o bairro.
- **"Ponto simulado" saiu do crédito do mapa:** o ponto é o do relato. Fica "GeoJundiaí · © OpenStreetMap".
- **Apoios e foto diferentes das imagens oficiais:** são dados. A semente não grava apoio que ainda não aconteceu e tem fotos sintéticas no lugar das ilustrativas.
- **Avisos dentro da ficha:** o kit nunca falha ao salvar. Aqui, a falha ao salvar uma nota ou acompanhar aparece no topo da ficha aberta e diz o protocolo quando é de outra ocorrência. Se só a posição na lista não chega, o rodapé diz "Posição indisponível" e oferece nova tentativa.

**Capturas 32 e 38:** as setas verdes e o botão "Abrir ficha da ocorrência" ficaram iguais aos do kit, e as cinco regiões que explicavam a falta deles saíram de `divergencias.json`. Os protocolos dos exemplos do kit não existem no banco: só para essas capturas, `equipe-kit.mjs` liga a aprovação e a recusa à ocorrência mais antiga da semente.

### Como as telas 07 e 08 são comparadas

O método é o das telas do lote 03: kit ajustado, tolerância zero fora das regiões e, além do tema claro, o tema inverso.

| Captura | Trocas no kit | Diferença antes (produto × kit) | Fora das regiões | Nas regiões | Maior região |
|---|---|---|---|---|---|
| 07 clara | 11 | 70.707 px | 0 px | 60 px | bolinha de "Expiradas", 0,0085% da tela |
| 08 clara | 15 | 137.632 px | 0 px | 0 px | nenhuma |
| 07 inversa | 11 | 71.655 px | 0 px | 60 px | bolinha de "Expiradas", 0,0085% da tela |
| 08 inversa | 15 | 138.458 px | 0 px | 0 px | nenhuma |

Contra as imagens oficiais, sem explicar nada, a 07 difere em 109.080 pixels e a 08 em 184.525. O próprio kit, nesta máquina, já difere delas em 71.979 e 142.574.

- **Única região:** a bolinha da aba "Expiradas". O desenho é o do kit, e a cor é a de texto apagado; sem cor própria, o kit a pintaria como "Em aberto". A cor declarada é uma para cada tema.
- **Foto da ficha:** comparada pixel a pixel, sem região. As fotos sintéticas são barras cinzentas que não mudam na vertical, porque o navegador arredonda de um jeito o corte de uma imagem e de outro o de um fundo. Por isso a captura não prova o corte em cima e embaixo; quem prova é o E4, com uma foto de três faixas.
- **Mapa da ficha:** é pequeno e tem ruas espaçadas. Com mapa, de 72% a 97% dos blocos têm desenho; em branco, só com o pino e os botões, de 13% a 17%. Na ficha a captura exige 50%; nas outras telas, continua 90%.
- **Conferência de cor:** mede quanto de tinta há em cada pixel pelo canal de maior contraste, e os outros canais têm de confirmar. A folga é a mesma de antes. A conta antiga, canal por canal, reprovava por arredondamento quando a tinta e o fundo quase não diferem num canal.

## Lote 05, parte A (fila e decisões, só servidor)

### Decisão do proprietário

**Pendência nunca some por ser antiga: aprovada pelo proprietário em 24/12/2026.** No kit, a fila, os cartões e a contagem do menu seguem o período. Aqui, não: toda pendência aparece e conta, de qualquer idade. Bairro, categoria e busca continuam valendo na fila e nos cartões; a contagem do menu ignora todos os filtros. O histórico das decisões continua seguindo o período.

### Decisões do coordenador, ainda sem confirmação do proprietário

Nenhuma das duas foi aprovada pelo proprietário. As duas valem até ele confirmar ou mudar.

1. **Liberar uma conta reavalia as ocorrências dela, como já acontecia.** A decisão humana muda só a conta. Depois dela, a regra automática que já existia pode publicar ou resolver ocorrências em que a conta participou. A resposta e a auditoria dizem quantas mudaram (`problemas_mudaram`), e o texto do efeito vem do servidor. "Manter em observação" nunca muda uma ocorrência.
2. **Conta que não está em observação tem outros rótulos e outros efeitos.** O item de fraude e o de deslocamento podem citar contas sem restrição.
   - "Sinal revisado, sem restrição": só marca os sinais escolhidos como revisados.
   - "Colocar em observação" (nunca "Manter"): uma pessoa põe a conta em observação, pela mesma função das regras automáticas. As ações dela deixam de contar até a equipe liberar. A D16 proíbe só a restrição automática. A auditoria diz "Conta colocada em observação", com o estado antes e depois.
   - Um membro ativo da equipe não pode ser posto em observação por essa decisão (`alvo_da_equipe`), por causa da D10. As regras automáticas continuam valendo para ele como antes, e ele ainda pode liberar a si mesmo.

### O que ficou diferente do plano

- **Número do sinal:** é `uuid`, não `bigint`, porque é assim em `sinais_suspeita`.
- **Estado esperado nas três decisões:** o plano só o previa na ocorrência, com quatro campos. Agora cobre o que a tela mostrou, e qualquer mudança devolve `estado_mudou`. O detalhe e a ficha já o trazem pronto para devolver.
   - Ocorrência: também o número da última decisão da equipe, as horas da última recusa e do último "continua", e as contribuições do ciclo, com quem ainda vale. Um relato que chega ou é ocultado durante a análise, ou um autor posto em observação, pede nova leitura.
   - Relato: as denúncias abertas (`p_estado_esperado` em `admin_decidir_relato`).
   - Conta: se está em observação e desde quando, o total de sinais e o número da última decisão da equipe (`p_estado_esperado` em `admin_decidir_conta`). Vale mesmo que a conta tenha voltado ao mesmo ponto. Consultar a conta não conta como decisão. Os sinais decididos são sempre os que a tela mostra.
- **Verificação na auditoria:** a ação é `decisao`, não `status`, com um rótulo para cada resultado: "Verificação: continua aberto", "Verificação: resolvido pela equipe" e "Verificação: marcado como falso".
- **Fraudes e duplicidades (D17):** só saem dos sinais de grupo, de contas em sequência e de problema falso. O item sai da fila quando todos os sinais dele foram revisados.
- **Grupo com conta excluída (D9):** o sinal deixa de citar as ocorrências, porque a lista delas mostraria o que a conta excluída fez. Vale para a fila e para a função antiga `admin_listar_observacao`, que também deixou de listar contas excluídas.
- **Quem só lê Ocorrências:** vê `sinalizada` falso, e o filtro "Sinalizadas" vem vazio, sem erro e sem dizer que existe uma fila.
- **Aprovar não força:** o servidor confere as regras de novo. Se as contribuições não bastarem mais, a ocorrência sai da análise sem ser publicada nem resolvida, e a auditoria diz "sem atingir o mínimo".
- **Data da denúncia na fila:** é a da denúncia aberta mais antiga, que é quando o relato entrou na fila, e não a de registro do relato, como no kit. Outra denúncia não muda o lugar dele. Nas análises continua a de registro, porque a entrada delas não é gravada.
- **Contas mantidas ou colocadas em observação:** saem da fila, mas ficam numa leitura à parte (`admin_contas_em_observacao`), e o detalhe delas abre para a equipe liberar. Não contam como pendência.
- **Conserto em análise de problema que voltou a pendente:** aparece na fila para ser encerrado. Aprovar não resolve, porque o problema não está publicado.
- **Painel antigo:** a contagem de contas em observação (`admin_resumo`) também deixou de fora as excluídas, e o motivo novo aparece como "Colocada em observação pela equipe".

## Lote 05, parte B (penalidades e deslocamentos, só servidor)

### Decisões do coordenador, ainda sem confirmação do proprietário

Nenhuma das cinco foi aprovada pelo proprietário. Valem até ele confirmar ou mudar. As duas últimas foram acréscimos de quem implementou, sem ninguém pedir.

1. **O banimento deixa de apagar todos os pontos da conta, mas a regra de sempre continua.** A função antiga apagava todos os pontos de quem era banido. Agora só saem os pontos das ocorrências que perdem a publicação ou o conserto por causa do banimento, como já acontecia com as outras pessoas dela. A conta banida continua sem níveis e fora do perfil público.
2. **A reversão devolve os pontos de todos os que perderam por causa daquele banimento**, não só os da conta banida.
3. **A reversão devolve também a ocorrência.** Quando um banimento derruba uma publicação ou um conserto, o servidor guarda o estado (datas, mínimos, dados do sorteio, fim do ciclo, eventos) em `app.penalidade_quedas` e os pontos em `app.penalidade_pontos`, sem nenhum ponto do mapa. Na reversão, tudo volta como era, com as datas e os números de antes, se as contribuições que valem hoje ainda atingem o mínimo **guardado**. Não importa se o mínimo em vigor subiu, se o sorteio foi ligado depois ou se a ocorrência venceu por idade enquanto estava caída.
4. **Pontos do que aconteceu durante o banimento (acréscimo).** Quem relatou enquanto a ocorrência estava caída pontua, se a conta não estava em observação naquela hora. A conta revertida pontua no que foi publicado ou resolvido sem ela, menos pela resposta à pergunta "continua aí?".
5. **Índice `eventos_problema` em `eventos (problema_id)` (acréscimo).** Não muda nenhum resultado. Sem ele, banir uma conta com 2.020 ocorrências levava 7,9 s, perto do limite de 8 s.

As regras que decorrem delas:

- Os pontos voltam se, e só se, a publicação ou o conserto a que pertencem voltou, ou já tinha sido refeito no meio. Ninguém recebe em dobro, e os pontos que outras pessoas ganharam no meio não são tocados.
- Só fica guardado o que caiu por causa do banimento, decidido na hora da queda: a regra se sustentaria se as contas banidas valessem? Se outra causa derrubaria a ocorrência mesmo sem o banimento, na hora ou depois, o guardado é descartado.
- Com duas contas banidas na mesma ocorrência, o guardado espera até as que restarem não a derrubarem sozinhas, em qualquer ordem.
- **Relato novo vale mais do que conserto antigo.** Se alguém relatou de novo enquanto o conserto estava caído, a reversão devolve o conserto e reabre a ocorrência na data desse relato, como teria acontecido sem o banimento: ciclo novo, com esse relato e tudo o que veio depois dele, e estorno dos pontos do conserto dentro de 30 dias. Conta o relato visível de uma conta que não estava em observação quando relatou, mesmo que tenha sido punida ou observada depois.
- O conserto que se completou durante o banimento, contando com a conta banida, leva a data da confirmação que o completou.
- Confirmação ou resposta que só coube porque a ocorrência estava caída fica registrada, mas não pontua: sem o banimento, teria sido recusada. Se a ocorrência era publicada por relatos e voltou pelas respostas, a reversão tira os pontos dessas respostas.
- A verificação que o banimento cancelou volta à fila.
- Um nível que só voltou não faz festa de novo.

**O que ainda não volta com a reversão.** Nenhum texto da tela pode prometer o contrário:

- A ocorrência que outra causa encerrou no meio, com os pontos dela: os "não" dos cidadãos, a equipe (falsa, recusada ou "continua"), a contestação do conserto, ou outra conta posta em observação. Também a que hoje não atinge mais o mínimo guardado.
- O conserto que a equipe decidiu, ou que já foi reaberto: fica como a equipe ou os cidadãos deixaram, com a data nova. Os pontos voltam, a menos que a reabertura os tenha estornado.
- O ponto de relato ocultado no meio. Ele também não reabre um conserto. Sem o banimento, teria reaberto antes de ser ocultado, e ocultar não fecha de novo.
- "Eu também vi" ou resposta "sim, continua" numa ocorrência cujo conserto caiu, sem nenhum relato novo: ficam registrados, mas o conserto volta. Pela regra de sempre, só um relato reabre. **A confirmar com o proprietário.**
- Quem já tinha relatado no ciclo não consegue relatar de novo enquanto o conserto está caído: o servidor responde "já relatou" e não grava nada. Por isso esse relato também não reabre a ocorrência depois da reversão. Sem o banimento, conseguiria e reabriria. **A confirmar com o proprietário**, junto com a pergunta do "Eu também vi".
- Relato novo no lugar de uma ocorrência vencida por idade abre outra ocorrência. A reversão traz a antiga de volta, e as duas ficam separadas.
- O ponto de quem excluiu a conta.
- O título de pioneiro que outra pessoa ganhou no meio não sai: as duas ficam com ele.
- A suspensão que o banimento substituiu.
- Os pontos e as ocorrências que caíram com banimentos anteriores a esta migração.

### O que ficou diferente do plano

- **Observação:** banir encerra a observação, como antes. A reversão a devolve, com a data original. Senão, banir e reverter seria um jeito de liberar a conta.
- **Banimento sobre suspensão:** a suspensão fica como "substituída" numa linha só de auditoria, a do banimento. Suspender quem já está suspenso ou banido é recusado (`ja_penalizada`).
- **Quem foi punido e depois entrou na equipe:** a conta suspensa pode ser vinculada e usa o painel, mas continua sem agir no aplicativo. Ela não reverte a própria penalidade. A banida não entra no painel até outra pessoa reverter.
- **Trocar o apelido:** a conta suspensa pode, a banida não.
- **Pergunta sorteada:** a conta suspensa não é sorteada, e responder ou enviar foto também é recusado. Essas duas ações não conferiam nem o banimento.
- **Deslocamento:** conta relatos e confirmações de conserto, nunca "Eu também vi" nem perguntas sorteadas. "Eu também vi" aparece na atividade da conta, com hora e sem ponto. A conta é a do contrato (metros × 0,06 ÷ (minutos + 1), acima de 120), sobre os horários sem segundos.
- **Trecho que cruza a meia-noite:** aparece no dia em que termina, com o evento da véspera marcado (`do_dia` falso).
- **Consulta sem ponto na auditoria:** abrir a atividade ou um trecho fica registrado com a conta, o grupo ou o dia, sem nenhuma coordenada.

### Limites conhecidos da reversão, para o proprietário ver

Achados na última revisão do servidor. São raros, e nada foi feito para fechá-los.

- **Conta observada duas vezes em torno do mesmo banimento.** O perfil guarda só a última observação. Se a conta estava em observação, foi liberada depois de relatar e voltou a ser posta em observação antes da reversão, o servidor não sabe mais que ela estava em observação quando relatou. O relato dela conta como novo e reabre um conserto que era verdadeiro: a ocorrência volta a "Em aberto" num ciclo novo, cada pessoa que confirmou o conserto perde os 5 pontos, e quem relatou ganha 10 indevidos. Se o que caiu foi uma publicação, o erro é só o dos 10 pontos. Fechar isso exige guardar o histórico das observações.
- **Conserto que esperava a equipe não continua na fila.** Se o conserto estava em análise quando a ocorrência caiu, a reversão encerra essa análise e avalia de novo com a idade que as contas têm hoje. Depois de 7 dias elas deixam de ser novas, e o conserto pode ser aceito sem a equipe decidir. Pela leitura do código, liberar uma conta em observação pode ter o mesmo efeito, porque usa a mesma avaliação.

## Lote 05, parte C1 (telas da Moderação)

O desenho é o do kit (capturas 09, 10 e 11). O que muda, e por quê:

**Fila e histórico**
- **O período não vale para a fila** (decisão do proprietário, acima). A linha de informação do rodapé, que o kit já tem, diz isso e de quando é cada data. Saem "Alertas simulados" e "As decisões ficam apenas neste navegador".
- **Coluna "Registro":** o nome é o do kit. Contas e fraudes mostram a data do último alerta, e denúncias, a da primeira em aberto; a linha do rodapé explica.
- **Contas em observação sem pendência:** o kit não tem esse caso. Ficam em "Contas suspeitas", num segundo botão de texto ao lado da ordem, com o desenho dele. O botão troca a tabela e só aparece quando há alguma. A coluna com a data chama-se "Última revisão" (aprovado em 31/12/2026), porque suspensão e banimento não entram nela. Nada novo no menu, nos cartões ou nas abas.
- **Conta sem ocorrência ligada:** no lugar do emblema fica o ícone de conta, que o kit usa na atividade. "Analisar" abre o mesmo painel lateral, com o alerta e a decisão. O servidor não tem fotos para esse caso.
- **Decisão sobre uma conta, no histórico:** não tem ocorrência, então "Ver histórico" abre um diálogo com o que a auditoria guardou. Conta excluída aparece só como "Conta excluída" (D9).
- **"Exportar dados":** faltava no lote 05, com a aprovação do proprietário. Existe desde o lote 08, no lugar do kit: ver o lote 08, parte C.
- **O que a observação faz:** na ficha, a caixa de cada conta em observação diz, abaixo de "Em observação desde", "As contribuições desta conta não contam para publicar ou resolver ocorrências." (texto aprovado pelo proprietário em 25/12/2026). Vale para toda conta em observação (`app.conta_valida`). Conta fora de observação não traz a frase.
- **Motivo da revisão nas validações:** o kit diz "Só contas novas". A linha diz isso quando foi essa a causa e "Respostas divididas" quando o sorteio dividiu as respostas. Análise aberta antes de o servidor guardar a causa continua "Publicação em análise", com as duas possibilidades na explicação (parte C2A).
- **"Penalidades" ao lado das abas, "Suspender" e "Banir":** ver a parte C2B, abaixo.
- **Linha de deslocamento e atalho da conta:** ver a parte C2A, abaixo.

**Decisão na ficha**
- **Rótulos e efeitos vêm do servidor.** "Manter relato" do kit é "Dispensar denúncia"; "Recusar", numa denúncia, é "Ocultar relato". Na análise de publicação, o título do formulário é o do kit, "Aprovar relato" e "Recusar relato"; nos outros casos, o rótulo do servidor. "Alterar status" só existe na verificação, com "Resolvido" e "Falso", ao lado do botão "Continua aberto" (D14).
- **"A situação do relato não muda" saiu** da decisão sobre uma conta: liberar reavalia as ocorrências dela. Depois da decisão, a ficha diz quantas mudaram.
- **Todos os itens da ocorrência aparecem**, um embaixo do outro, com um formulário aberto por vez. O kit mostra um.
- **Motivo até 500 caracteres, com contador.** Se o envio falha, ou se o caso mudou no meio, o motivo continua na tela.
- **Caso que mudou durante a decisão:** no lugar de "Esta ficha já foi analisada em outra aba. Atualize a página.", a tela diz "Este caso mudou enquanto você decidia. Confira a ficha atualizada antes de decidir.". O servidor recusa também quando chega um relato, uma confirmação ou um alerta novo, sem ninguém ter analisado, e a ficha já foi relida quando o texto aparece.
- **Resposta que não chegou:** a decisão pode ter sido gravada. A tela diz que não foi possível confirmar, relê a fila e a contagem, e a nova tentativa não grava duas vezes. "Não foi registrada" fica só para a recusa do servidor. O kit não tem esse caso.
- **Resultado com a pessoa em outra aba da ficha:** aparece na linha de aviso da ficha, sem tirar o foco de quem escreve uma nota.
- **Depois de cada decisão** a ficha, a fila e a contagem do menu são lidas de novo. Reler a ficha registra outra consulta.
- **Aba Histórico:** o alerta pendente entra como "Sinalizado para revisão", só para quem vê a Moderação.

## Lote 05, parte C2A (causa da análise, deslocamento e atividade da conta)

O desenho é o do kit (capturas 11 e 12). O que muda, e por quê:

**Fila, histórico e ficha**
- **Motivo de uma conta:** com um deslocamento por revisar, é ele que a linha mostra, como no kit, e os outros sinais vêm em "Também · …". Sem deslocamento, vale o sinal mais recente. O histórico guarda o motivo que valia na hora da decisão. A lista de contas em observação, e o detalhe aberto por ela, mostram o que a última decisão (manter ou colocar) gravou, igual ao histórico. Numa decisão antiga, sem motivo gravado, vale o sinal mais recente que a equipe não descartou. Só conta o que é da observação atual: nada de antes de uma liberação volta como motivo.
- **Decisão tomada pela linha de "Fraudes e duplicidades":** "Colocar em observação" revisa todos os sinais por revisar da conta. Com a conta já em observação, "Liberar conta" e "Manter em observação" também. Se um deles é um deslocamento, o histórico diz "Deslocamento atípico"; sem deslocamento, diz o sinal mais recente da conta. Nos dois casos, pode não ser o motivo da linha por onde a pessoa entrou. O servidor não recebe qual linha foi; dizer isso pede um parâmetro novo na decisão. "Sinal revisado, sem restrição" vale só para os sinais da linha e grava o motivo certo.
- **Histórico:** mostra o motivo que a pessoa viu ao decidir, inclusive "Só contas novas". Decisões anteriores a esta parte continuam com o texto geral. A linha do histórico não traz distância nem "Ver trecho": o servidor não os guarda na decisão.
- **Conta excluída** é só texto, sem botão.
- **Número da conta:** "#" e 8 caracteres, porque é o identificador real. O kit usa números de três algarismos.
- **Só leitura:** quem tem a Moderação só para ler também abre a conta e o trecho. São consultas, e não decisões.

**Atividade da conta**
- **"Eu também vi" fica fora do mapa,** da legenda e dos trechos: só aparece na lista. A pessoa pode marcar de longe, então o ponto não diz onde ela estava. As perguntas sorteadas também não entram.
- **O mapa mostra um dia por vez,** sem "Todos os dias": cada dia é uma consulta registrada na auditoria.
- **Trecho que cruza a meia-noite:** o evento do dia anterior aparece marcado com a data e "Véspera", ou "Atividade anterior" se for mais antigo.
- **Item aberto da lista:** situação, descrição e data de registro da ocorrência, como no kit. Fica o bairro, sem rua, e entra o protocolo, que some da linha no celular. Sem descrição, a tela diz "Sem descrição.".
- **De quem é a descrição:** o kit usa um texto genérico por categoria. Aqui o texto é real. Em "Relato enviado", é o que a conta escreveu. Em "Eu também vi" e "Conserto confirmado", é o do primeiro relato que não está oculto, e a tela avisa antes dele: "Descrição da ocorrência, do primeiro relato à vista. Pode ser de outra pessoa.".
- **Relato que a moderação ocultou:** aparece com a mesma frase da ficha, "Oculto no aplicativo pela moderação.".
- **Trecho que não existe mais:** um relato que chegou depois ou o prazo de 365 dias podem desfazer o trecho de um alerta. A tela diz "O trecho deste alerta não está mais entre os alertas da conta.", sem a distância antiga, e não abre outro dia sozinha. O kit não tem esse caso.
- **Critério:** o texto diz a regra do servidor, com o minuto de margem e sem "Eu também vi".
- **Aviso sob o mapa:** é o texto aprovado pelo proprietário (D3), com a distância calculada pelo servidor.
- **"Com margem":** a medida extra aparece só no trecho em alerta. É ela que passa do limite. As velocidades têm uma casa, como no kit, menos quando a casa única esconderia que o limite foi passado: 120,04 aparece assim, e não como 120.
- **Motivo no alto:** alertas sem deslocamento abertos pela fila mostram o motivo e a data, sem a evidência, que só o detalhe traz.
- **Sem "Dados simulados" e "Confirmações ilustrativas":** os dados são reais. No lugar fica o apelido.
- **Celular:** no kit, a lista de pontos cobre os rótulos "Atividade A" e "Atividade B". Aqui a grade não encolhe, e os rótulos aparecem.
- **Limite de 500 atividades** na lista, com o total dito no rodapé. O período é de 365 dias.

## Lote 05, parte C2B (suspender, banir e Penalidades)

O desenho é o do kit (capturas 13, 14 e 15). O que muda, e por quê:

**Suspender e banir, na ficha**
- **Só aparecem depois de conferir a penalidade em vigor.** Conta suspensa mostra até quando e só oferece "Banir conta"; banida não oferece nada. Se a conferência falha, a tela diz isso e oferece nova tentativa. Pessoa da equipe não recebe os botões, e a tela explica por quê. O kit não tem esses casos.
- **Quem só tem Penalidades com Alterar** vê os dois botões, mesmo sem poder decidir na Moderação. Quem só lê Penalidades vê a situação da conta.
- **Texto do banimento:** o kit diz "A conta perde o acesso". Não é verdade: ela continua entrando e vendo o mapa. A tela diz "O banimento não tem prazo. A conta não pode mais relatar, confirmar nem responder perguntas, e não será reativada automaticamente." (texto aprovado pelo proprietário em 25/12/2026). Com uma suspensão em vigor, diz também "A suspensão atual termina e não volta se o banimento for revertido." (aprovada na mesma data).
- **Confirmação do banimento:** o texto aprovado pelo proprietário (D6), no lugar de "Os relatos existentes permanecem inalterados.", que na suspensão é verdade e ficou.
- **De quem é a conta:** as duas confirmações, de suspender e de banir, mostram o número e o apelido na mesma linha, abaixo do título (proprietário, 25/12/2026). A pergunta dentro da caixa repete o número só no banimento. Com duas contas na mesma ficha, cada uma mostra a sua.
- **Término:** antes de confirmar, é "previsto" ("Suspender por 7 dias, com término previsto em …?"). Depois, é o que o servidor gravou.
- **Depois do banimento,** a ficha diz quantas ocorrências mudaram de situação.
- **Motivo:** até 500 caracteres, com contador, como nas outras decisões. "Simulação local" deu lugar ao apelido.
- **Resposta que não chegou, caso que mudou, troca de conta:** como na parte C1. Sem resposta certa, a ficha confere de novo a penalidade em vigor, porque a sanção pode ter valido.
- **Um gesto não atravessa as duas etapas:** "Revisar decisão" e "Confirmar" são o mesmo botão. Por 0,7 segundo depois da troca, ele aparece desligado, com a aparência que o kit já tem, e religa sozinho. Depois disso, todo clique ou tecla vale. O gesto que começou antes e o Enter segurado não confirmam. Ao voltar da revisão, "Cancelar" espera do mesmo jeito, porque apaga o que foi escrito. Vale também para as decisões da parte C1 e para a reversão, que abrem assim quando o motivo já estava escrito. No kit, o clique duplo confirma.

**Tela Penalidades**
- **As contagens seguem a busca,** nos cartões e nas abas: é assim que o servidor conta. No kit, a busca muda só a tabela. Trocar de aba ou de cartão limpa a busca, como no kit.
- **"Substituída por banimento":** encerramento que o kit não tem.
- **Atualização a cada 60 segundos que falha:** a lista continua, o tempo anda, e a linha do rodapé diz o dia e a hora dela.
- **"Exportar dados":** faltava no lote 05, com a aprovação do proprietário. Existe desde o lote 08, no lugar do kit: ver o lote 08, parte C.
- **Sem período:** como no kit. Bairro e categoria também não valem aqui.
- **Só leitura:** o botão da linha é "Histórico". No kit, "Reverter" aparece e recusa depois.
- **Autor da decisão:** o nome guardado na auditoria. Sem ele, "Autor não identificado".

**Reversão**
- **O que a tela promete:** a conta volta a agir na hora, e o histórico é preservado. No banimento, diz também que as ocorrências são reavaliadas, mas nem tudo volta ao que era. Só quando o banimento substituiu uma suspensão, diz que ela não retorna. O texto foi aprovado pelo proprietário em 25/12/2026 e está num lugar só, em `EFEITO` (`telas/penalidades.js`). A lista completa está em "O que ainda não volta com a reversão", acima.
- **Própria penalidade:** a tela diz que outra pessoa da equipe precisa reverter.
- **"Confirmar reversão" legível:** no kit, o texto do botão sai verde sobre verde, ligado ou desligado, por uma regra geral de `.row>button`. Aqui, nos dois estados, é branco, ou verde-escuro no tema escuro, como nos outros botões principais.
- **Resultado com outra penalidade aberta:** aparece dentro do diálogo que está à vista. O aviso comum ficaria atrás dele. A falha também fica na penalidade, com o motivo, até a pessoa escrever, repetir ou cancelar.
- **Aviso no fim:** se a conta ficou em observação, o aviso diz isso no lugar de "Veja em Encerradas".

**Endereço antigo do painel (aprovado pelo proprietário em 25/12/2026)**
- **`#/admin` abre o painel novo,** com a mesma sessão. Sem sessão, abre a entrada do painel. Se o app guardado no aparelho ainda for o anterior e o novo não assumir em 8 segundos, ou se faltar rede, a tela diz "Não foi possível abrir a administração. Confira a conexão e tente de novo.", com o botão "Tentar de novo". São textos que o app já tinha. Se a segunda tentativa também falhar, a frase passa a ser "Não foi possível abrir a administração. Se a conexão está boa, use uma janela anônima ou outro navegador." (lote 08, parte D; aprovada em 01/01/2027). Se o navegador recusa a consulta e a página não veio de um app guardado, ela segue direto para o painel. Nada recarrega sozinho.
- **A tela anterior saiu no lote 09, parte C,** com o link temporário das Configurações. `#/admin?antigo` leva ao painel novo. As métricas das perguntas estão em Configurações, no bloco "Como as perguntas estão funcionando" (D21).

**Permissão retirada no meio:** a tela é desmontada, como antes, e agora um aviso diz por quê. Só fala em ação recusada quando a pessoa pediu uma.

**App cidadão:** a frase de privacidade aprovada (D3) está em "Dados do mapa", no fim do parágrafo sobre o que fica registrado.

## Lote 05, parte C3 (devolução às outras pessoas)

O kit não tem este caso: a conta foi banida por engano e a pessoa a excluiu. A reversão de sempre não a encontra (D9), e as outras pessoas ficariam sem os pontos e sem a ocorrência.

- **O que volta:** o mesmo que na reversão, para quem ainda tem conta: a publicação e o conserto que caíram com aquele banimento, com as datas e os eventos de antes, e os pontos das outras pessoas. Vale para todas as ocorrências do banimento, uma vez só. A publicação ou o conserto volta se, com a contribuição daquela conta contando de novo, houver o mínimo exigido.
- **O que não volta:** nada para a conta excluída, nem pontos, nem emblemas, nem apelido. Ela continua excluída. Se outra pessoa da mesma ocorrência também excluiu a conta, ela também não recebe pontos. As fotos dela continuam sem aparecer, e os relatos, sem identificação.
- **O que veio depois vale:** recusa ou "continua" da equipe, relato novo, outra conta banida, relato ocultado. É a mesma lógica da reversão.
- **Quem era não aparece (D9):** nem a conta, nem a penalidade, nem o dia do banimento, nem o motivo dele, que pode citar a pessoa. O dia e uma lista das ocorrências à espera permitiriam juntar as da mesma conta: por isso a leitura não traz o dia, e a lista não existe. A leitura diz se há outras ocorrências, sem dizer quais nem quantas. O código e o estado do caso são outros em cada ocorrência, para elas não se ligarem.
- **Auditoria:** uma linha, na ocorrência em que a pessoa da equipe estava, com o motivo, quantas ocorrências mudaram, quantas pessoas receberam e quantos pontos. As outras ocorrências não ganham linha: isso as ligaria à mesma conta.
- **Nada novo é guardado de quem se excluiu:** o que caiu já ficava guardado, sem os pontos da própria conta.
- **Se outra conta banida também contava,** a ocorrência pode continuar aguardando validação, ou sem o conserto, até o outro banimento ser desfeito. Os pontos que dependem dele continuam guardados.
- **Tela, na ficha (não existe no kit; aprovada pelo proprietário em 25/12/2026):** abaixo da revisão, no Resumo, uma caixa `.signal` e o botão "Devolver aos moradores", só quando há algo a devolver e para quem lê Penalidades. O formulário e o resultado são os da sanção: motivo, revisão, confirmação. Diz o que houve com a ocorrência, e a situação atual, se ela mudou depois da queda (e aí os pontos perdidos também são ditos "na época"); o que volta, se houver o mínimo exigido, e o que não volta. Se outra conta banida também participou, diz que só esta devolução pode não bastar. Se a publicação caiu e a ocorrência já voltou ao mapa (Em aberto ou Resolvido), "O que não volta" diz também "Se a ocorrência voltou pelas respostas dos moradores e agora passar a valer pelos relatos, os pontos dessas respostas saem." (texto aprovado pelo proprietário em 25/12/2026, no lugar do anterior). Vale nos dois casos: se a devolução basta, a ocorrência passa a valer pelos relatos e esses pontos saem; se não basta, porque outra conta banida também relatou, ela continua valendo pelas respostas e eles ficam. Para quem lê Penalidades, abrir a ficha faz uma leitura a mais, que não registra consulta.

## Lote 05, parte D2 (como as telas 09 a 15 são comparadas)

O método é o das telas 07 e 08: kit ajustado, tolerância zero fora das regiões, no tema claro e no inverso.

- **Dados do servidor (10 a 15):** o cenário da Moderação não existe no kit. O código do kit desenha a fila, as contas e as penalidades que o servidor entrega (`scripts/admin-v1/moderacao-kit.mjs`). Estes pares provam o desenho, e não os dados: um dado errado no servidor sairia igual dos dois lados. Os dados são provados pelo pgTAP e pelas provas `admin-v1:e2` e `admin-v1:e3`.
- **Período:** a fila mostra todas as pendências, de qualquer data (decisão do proprietário, 24/12/2026). O kit ajustado também, e a contagem do menu é a do cenário.
- **Caminho da 09:** o painel não tem `?revisar=1`. Os dois lados vão pela lista, com 25 por página, abrem a JO-43799 e escolhem "Recusar".
- **O que a 13 não mostra:** a caixa do alerta fica rolada para fora da imagem. A do painel, aprovada, é mais alta. No kit ajustado entra um espaço vazio que completa a altura (medido: 105,734375 px, e a caixa fica com 228,703125 px dos dois lados), para o formulário cair na mesma fração de pixel. O texto da caixa é provado à parte, pela parte `alerta` do `admin-v1:e3`: inteiro, em observação, sem observação e em grupo.
- **Pintura:** nas telas com kit ajustado, o Edge roda sem repinte parcial (`--disable-partial-raster`), dos dois lados. Com ele, a borda de uma curva mudava até 4/255 conforme o pedaço repintado antes da foto, com as mesmas medidas.
- **Ordem:** primeiro as telas com o cenário, com a equipe de teste; depois as outras, com a equipe do kit. No fim o banco volta ao que era, também com erro, e a execução reprova se não voltou.

**Regiões:** só três, cada uma com o texto e as cores conferidos. O resto são ajustes no kit, cada um com motivo em `divergencias.json`.

- "Em observação sem pendência", na 11 ("Contas em observação", aprovado).
- O contador "0/500", na 09 e na 13, nos dois temas.
- "Confirmar reversão", na 15, só no tema claro. No inverso não há região: ali o texto do kit já é legível, e a diferença é de 0 px.

### Aprovado pelo proprietário em 25/12/2026

| Diferença | Telas | O que ainda é comparado |
|---|---|---|
| Contador "0/500" no motivo | 09 e 13 | O texto, a cor e o fundo. Em volta, 0 px |
| Rótulo "Publicação em análise", no lugar de "Só contas novas", quando o servidor não guardou a causa | 09 e 10 | Tudo, a 0 px, com o texto novo |
| A explicação embaixo desse rótulo | 09 | Tudo, a 0 px, com o texto novo |
| Caixa do alerta, mais alta, com "As contribuições desta conta não contam para publicar ou resolver ocorrências." só para conta em observação | 13, fora da imagem | O texto inteiro e a condição, no `admin-v1:e3`. Na imagem, o resto a 0 px |
| "Confirmar reversão" com letras brancas | 15, no tema claro | O texto, a cor que sai, a cor que entra e o fundo. Em volta, 0 px |

### Diferenças sem decisão do proprietário

Nas telas 09 a 23, nenhuma. Os textos da Comunidade e das Estatísticas, que esperavam nas telas 16 a 18 e 20 a 23, foram aprovados em 31/12/2026 (lotes 06 e 07, parte C). Nas telas 24 a 28 e 37, também nenhuma: os textos dos lotes 08 e 09 foram aprovados em 01/01/2027.

Uma diferença nova sem decisão entra em `pendentes`, em `divergencias.json`. Não é região e não está aceita: o par sai como "ESPERA O PROPRIETÁRIO", a comparação termina com erro, e o resultado não é gravado. Enquanto uma tela tiver pendência, o par reprova, mesmo que a diferença suma: aí a comparação ainda diz "pendência sem diferença", com o nome. Quem encerra uma pendência é a decisão, que vira um ajuste ou uma região com conferência.

Uma pendência com `texto` também confere a frase, o fundo e a tinta ali dentro. Assim uma diferença nova não se esconde embaixo da que espera resposta: o par passa de "ESPERA O PROPRIETÁRIO" a "REPROVOU".

Uma pendência pode pedir a captura do kit sem um elemento (pasta `sem/`, na área temporária). Essa captura é auxiliar: serve só para conferir o que foi para o lugar do elemento, e não é referência aprovada.

## Lote 06, parte B (telas da Comunidade)

As telas seguem as capturas 16 a 19. A comparação ponto a ponto com o kit está em "Lote 06, parte C". **Os textos novos abaixo foram aprovados pelo proprietário em 31/12/2026, como estão escritos.**

### O que muda na imagem

- **"Participação por bairro" não aparece no perfil** (D8), nem o bairro mais frequente. O filtro por bairro e o quadro "Por bairro" ficam.
- **Mapa do perfil:** é o mapa por dia e por trecho já usado na Moderação, com a autoria só dos trechos (D3). Só aparece para quem lê Moderação.
- **Situação "Em análise":** só com caso aberto na fila da Moderação (decisão do proprietário, 31/12/2026). Conta também o caso da ocorrência que um alerta da própria conta cita: esse detalhe é decisão do coordenador (R105), porque é o critério que o perfil já usava, e não foi pedido ao proprietário. O alerta que não abriu caso continua no perfil, que diz isso, e a conta fica "Regular".
- **Apelido:** quem não tem aparece só como "Conta #número". Sem bairro, "Sem bairro".
- **Conta banida:** emblemas com "—", porque o servidor não os calcula durante o banimento.
- **Ficha aberta pelo perfil:** sem a caixa de revisão, com "Voltar ao perfil". Anterior e Próxima seguem as atividades filtradas, também de uma página para a outra.
- **Exportar:** um conteúdo só, o diretório com os filtros da tela. Vai o número da conta; não vão bairro, e-mail nem telefone.
- **Sem os textos de demonstração do kit.**
- **Atividades do perfil em páginas de 20,** com rodapé e setas. O kit mostra todas de uma vez.
- **"Sem atividade", no diretório, numa linha só.** O kit escreve "Sem bairro" embaixo.
- **Alerta, na aba Moderação:** linhas separadas, com a data do alerta, a explicação e a última revisão da conta com o motivo. No kit é uma linha só.
- **Penalidade encerrada** ganha a linha que diz quando e como acabou.
- **Sem o atalho "Mapa" no Resumo:** saiu com "Participação por bairro". A aba Mapa continua.
- **O filtro de bairro é só por relato.** No kit, vale qualquer atividade.
- **O JSON leva o bairro, a situação e a busca** usados. O do kit não leva filtros. Se o nome do bairro não for conhecido, vai o número dele, no campo `bairro_id`.
- **Enquanto uma lista nova é lida,** as linhas da anterior não abrem o perfil, porque a posição delas já não vale. O leitor de tela recebe os botões como indisponíveis, e o foco fica onde está.
- **Celular:** o botão de fechar o perfil fica ao lado do nome. No kit ele cai para outra linha.

### Textos novos

| Onde | Texto |
|---|---|
| Busca | "Buscar apelido ou número da conta" |
| Embaixo do diretório | "Relatos, consertos e apoios dos últimos 365 dias, incluindo relatos ocultos, ações em ocorrências recusadas e confirmações anuladas. O filtro de bairro inclui quem relatou na região nesse período. A tabela mostra o bairro da última atividade, de qualquer data. “Com emblemas” não conta as contas banidas." |
| "Por bairro" | "Autores de relatos nos últimos 365 dias, incluindo relatos ocultos e em ocorrências recusadas. Selecione um bairro para ver essas contas."; vazio: "Nenhum relato das contas cadastradas nos últimos 365 dias." |
| Perfil, Resumo | "Contagens dos últimos 365 dias, incluindo relatos ocultos, ações em ocorrências recusadas e confirmações anuladas. Emblemas têm regras próprias." |
| Perfil, sem acesso a Ocorrências | "A ficha de cada ocorrência só abre para quem tem acesso a Ocorrências." |
| Perfil, Emblemas | "Progresso desde o cadastro da conta, com as mesmas regras do aplicativo." |
| Perfil de conta banida | "Os emblemas não são calculados enquanto a conta está banida. Se o banimento for revertido, eles voltam a ser calculados." |
| Perfil, Resumo, sem acesso a Penalidades | "Sem revisão pendente" |
| Perfil, Resumo, com alerta sem revisão e sem item na fila | "Alerta ainda sem revisão" |
| Perfil, Moderação, alerta sem caso na fila | "Alerta ainda sem revisão. Não há caso aberto na fila para este alerta." |
| Perfil, Moderação, e revisão da conta na ficha (também no lote 05) | "Última revisão da conta: <decisão>, em <data>. Motivo: <motivo>". Antes, "Última decisão": suspensão e banimento não entram nessa leitura. Nenhum par visual aprovado mostra a frase |
| Perfil, Moderação | "Nenhuma penalidade registrada."; sem acesso a Penalidades, "Penalidades só aparecem para quem tem acesso a Penalidades." |
| Perfil, Mapa, e histórico da conta na Moderação: tipo com atividade só fora das N mais recentes | "Nenhuma atividade deste tipo entre as N mais recentes." |
| Exportar | "N perfis de todas as páginas do filtro atual. Inclui contagens de participação e situação da conta." (o do kit, sem "simulados"); sem o total, "Perfis de todas as páginas do filtro atual. …" |
| Exportar | "Inclui apelido e número da conta, sem e-mail nem telefone. CSV em UTF-8 separado por ponto e vírgula." |
| Filtro de bairro, quando o nome do escolhido não está na lista (só na tela) | "Bairro selecionado" |
| Perfil, Mapa, em Tudo, com a lista cortada (mais de 500 atividades) | "A lista de datas vem das N atividades mais recentes de M e dos alertas. Apoios não têm ponto no mapa." |
| Perfil, Mapa, em Relatos e Consertos, com a lista cortada | "A lista de datas vem das N atividades mais recentes de M, de todos os tipos." |
| Mapa do perfil e do histórico da conta, com a lista cortada e sem nenhuma com local | "Nenhuma atividade com local entre as N mais recentes." |
| Exportar, no diálogo e no campo `nota` do JSON | "Relatos, consertos e apoios dos últimos 365 dias, incluindo relatos ocultos, ações em ocorrências recusadas e confirmações anuladas. Emblemas contam desde o cadastro, e penalidades são de qualquer data, incluindo as encerradas e as revertidas." |

## Lote 06, parte C (pares 16 a 19)

**Mesmas contas dos dois lados.** O kit ajustado desenha as dez contas que o servidor entrega na primeira página, com a semente, lidas no relógio fixo e numa transação desfeita (`comunidade-kit.mjs`). Quem desenha continua sendo o código do kit. Continuam do kit, e por isso comparados: a ocorrência de cada atividade (achada pelo protocolo), as metas, os nomes e a ordem dos emblemas, as contagens somadas das atividades e os textos.

| Ajuste no kit | Tipo | Telas | Por quê |
|---|---|---|---|
| `dados-da-comunidade`, `contas-do-servidor`, `ordem-da-comunidade` | dado | 16 a 19 | contas, atividades, progresso e ordem do servidor |
| `indicadores-do-servidor` | dado | 16 a 19 | os quatro números do topo |
| `avatar-da-conta` | dado | 16 a 19 | cor pelo número da conta, com a conta do kit (resto por 5), e inicial do apelido (D9) |
| `rodape-do-perfil`, `sem-foto-ia` | dado | 17 a 19 | saem "Dados simulados" e "Foto IA", rótulos de simulação |
| `sem-participacao-por-bairro` | layout e dado | 17 a 19 | D8 |
| `autor-do-relato`, `ponto-do-relato` | dado, texto | 19 | número da conta do servidor; sai "Ponto simulado" |
| `nota-do-diretorio` | texto | 16 | a nota sob o diretório, aprovada em 31/12/2026 |
| `busca-da-comunidade` | layout | 16 | "apelido" no lugar de "nome", nos dois atributos do campo, aprovado em 31/12/2026 |
| `texto-do-livro` | texto | 18 | a frase do livro de emblemas, aprovada em 31/12/2026 |
| `lugar-da-nota-do-resumo` | layout | 17 | espaço vazio com a altura da nota do Resumo, que o kit não tem. A frase é conferida na região |

Valem também os ajustes já usados nas outras telas (menu, contagem, apoios, pontos, fotos, ficha e rua).

**Regiões:** só uma, na 17: a nota sob as contagens, aprovada em 31/12/2026. O kit não tem frase ali, nem um estilo igual para ela. São conferidos o texto, a cor e o fundo; em volta, 0 px.

**Resultado:** os quatro pares passam nos dois temas, com cinco capturas de cada lado: 0 px fora da região da 17. As imagens 16, 17 e 18 estão em `provas/`. A 19 mostra o mapa da Prefeitura e fica só no computador.

**O que as imagens não mostram:** as atividades em páginas de 20 (o rodapé da lista fica abaixo da dobra), a aba Mapa, a aba Moderação e os outros 22 textos da lista. São provados pelos testes e pelo `admin-v1:e4`, e não por estes pares. Toda a amostra tem 0 consertos, situação "Regular" e nenhuma penalidade: os pares também não provam um número de consertos maior que zero, as outras etiquetas de situação nem a linha "N penalidades".

**Consertado:** a miniatura da foto, na lista de atividades, não tinha o contorno de 1 px do kit, e o recorte dela mudava a suavização das letras da lista inteira. Agora a foto é o fundo do quadro, como no kit.

**Livro de emblemas e página Eu:** o `admin-v1:e4` (parte `emblemas`) abre as duas telas da mesma conta e compara nível e progresso dos 13 emblemas.

## Lote 07, parte B (telas das Estatísticas e das recorrências)

A comparação ponto a ponto das telas 20 a 23 com o kit está na parte C, no fim. **Os textos novos abaixo foram aprovados pelo proprietário, como estão escritos:** "ocorrências" no lugar de "relatos" (D24), "Expiradas" (D13) e "Nenhum par até R m; mostrando todos até 100 m." (D15) em 22/12/2026, e os outros em 31/12/2026.

### O que muda na imagem

| Onde | O que muda | Por quê |
|---|---|---|
| 20 a 23 | "Ocorrências recebidas", "Evolução das ocorrências", "Ver ocorrências", "Quando chegam as ocorrências?" no lugar de "relatos" | D24 |
| 20 a 23 | saem "Dados simulados" e "Pontos simulados" | seriam falsos |
| 20, 21 | a fatia e a linha "Expiradas" só aparecem quando há alguma num dos períodos | D13; sem elas a soma das situações não fecharia |
| 20 | em 7 e 30 dias, os intervalos contam do fim do período; no kit, do começo | é a regra da Visão geral: o intervalo incompleto é o mais antigo, e uma linha fixa sob o gráfico diz qual é e quantos dias tem |
| 20 a 22 | a nota do rodapé diz o que são participantes, que contas excluídas não entram e que recusadas ficam fora | é o que o servidor conta |
| 20, 21 | quando falta uma variação, uma linha sob a lista ou a tabela diz por quê; com comparação em tudo, nada muda | o kit não explica, e a dica do mouse não chega ao toque nem ao teclado |
| 20 | com a referência fora do histórico, os cartões dizem "Sem comparação"; o kit diz "Período selecionado", que aqui fica só para a comparação desligada | a pessoa pediu a comparação, e ela não existe |
| 23 | com outro conserto escolhido, "A lista, os totais e a exportação usam o par automático." aparece sob o par; no kit, só dentro de "Como os pontos são comparados?" | o que está à vista não é o que o arquivo leva |
| 23 | 622, 580 e 1.202 pares; no kit, 621, 584 e 1.205 | o kit também junta por nome de rua e mede numa esfera; aqui só a distância geodésica forma par (D15) |
| 23 | os lados do par mostram só o bairro, e sai "Repetições por rua" | D7 e D15: nenhum nome de rua |
| 23 | sem acesso a Mapa, uma frase no lugar do mapa; sem acesso a Ocorrências, os lados do par não são botões | permissões |

### O que o comportamento tem de diferente

- **Período anterior sem registros:** o kit impede "Aplicar". Aqui a análise abre com "Sem comparação" e o motivo do servidor.
- **Nenhum par no raio:** a tela passa sozinha para "Todos os pares" e avisa. A escolha da pessoa continua "Dentro", e trocar o raio volta a ela. A troca acontece ao abrir, ao mudar a ordem e também ao mudar o raio; no kit, mudar o raio não troca.
- **Trocar raio, escopo ou filtro** mantém o par escolhido só se ele estiver no primeiro bloco da lista nova.
- **Arquivo:** leva sempre o par automático, como no kit. Com outro conserto na tela, o diálogo diz isso, só para esse arquivo. "Pares e prazos" (no kit, "Pontos e prazos · filtro atual") só é oferecido na aba Recorrências, onde o raio, o escopo e a ordem estão à vista. "Ocorrências detalhadas" leva só o período principal, e o diálogo e o JSON não falam da referência.
- **Conteúdos do arquivo:** sai "Recorrências" (as repetições por rua do kit), por D7 e D15.
- **CSV:** a variação ("+30,9%", "-1 d") sai sem o apóstrofo que protege as outras células que começam por sinal. Só esse formato exato passa.

### Textos novos

| Onde | Texto | Por que não é o do kit |
|---|---|---|
| Cartões, tabelas e listas, quando falta a variação | "Sem comparação" | o kit diz "Sem base" ou "—" e, nos cartões com a referência que não vale, "Período selecionado"; é a expressão que a Visão geral já usa |
| Indicadores, cartões e títulos do gráfico | "Ocorrências recebidas", "Evolução das ocorrências", "Ocorrências em aberto", "Ocorrências em validação", "Ocorrências resolvidas" | o kit diz "relatos" (D24) |
| Indicador, fatia do anel e título do gráfico | "Expiradas", "Ocorrências expiradas" | o kit não tem expiradas (D13) |
| Dias e horários; gráfico e anel | "Quando chegam as ocorrências?", "Ver ocorrências ↗", "N ocorrências" (também na leitura em voz alta de cada casa da grade) | o kit diz "relatos" (D24) |
| Rodapé das quatro abas | "A taxa usa a situação atual das ocorrências recebidas. As mais recentes tiveram menos tempo para resolução." | o kit diz "dos relatos recebidos. Os mais recentes" (D24) |
| Rodapé das quatro abas | "Participantes são as contas diferentes que relataram nessas ocorrências. Contas excluídas não entram nesse número. Recusadas não entram." | o kit diz só "Participantes são autores distintos." |
| Sob o gráfico, sempre à vista quando o primeiro intervalo é menor que os outros (em 7 e 30 dias) | "23 nov – 24 nov · Intervalo parcial: 2 de 7 dias" (datas e números variam) | o kit não diz; é a frase que a Visão geral já usa |
| Sob "Por bairro", "Por categoria" e a tabela dos grupos, só quando falta a variação de algum grupo | "“Sem comparação” aparece onde este indicador é zero na referência." e "“Sem comparação” aparece onde este indicador não tem valor em pelo menos um dos períodos." (uma, ou as duas quando a lista tem os dois casos) | o kit não explica |
| Sob "Comparação de períodos", só quando falta uma variação | "Sem comparação · Tempo mediano. Este indicador não tem valor em pelo menos um dos períodos." ou "Sem comparação · Participantes. Este indicador é zero na referência." (o nome varia) | o kit não explica |
| O mesmo lugar, com mais de um indicador | "Sem comparação · Tempo mediano, Tempo médio. Estes indicadores não têm valor em pelo menos um dos períodos." ou "Sem comparação · Em aberto, Resolvidos. Estes indicadores são zero na referência." (os nomes variam) | o kit não explica |
| Dica do mouse sobre "Sem comparação" | "Este indicador é zero na referência." e "Este indicador não tem valor em pelo menos um dos períodos." | o kit não explica |
| Rodapé, quando o período anterior não vale | "O período anterior começa antes do primeiro registro (data)." | o motivo é do servidor |
| Diálogo "Comparar períodos", o mesmo caso | "O período anterior começa antes do primeiro registro (data). A análise fica sem comparação." | o kit impede "Aplicar" |
| Rodapé, quando a data escolhida não vale | "A referência começa antes do primeiro registro (data)." | o motivo é do servidor |
| Diálogo "Comparar períodos", o mesmo caso | "A referência começa antes do primeiro registro (data). Escolha outra data ou selecione “Sem comparação”." | o motivo é do servidor |
| Rodapé, quando o servidor recusa a referência | "A referência precisa terminar antes do período principal." | versão curta da frase do kit; aparece quando o período cresce em outra tela e alcança a referência |
| O mesmo lugar | "A referência precisa ter a mesma duração do período principal." | texto novo: o kit não fala em duração; a tela evita pedir esse caso |
| Recorrências, troca automática | "Nenhum par até R m; mostrando todos até 100 m." | o kit troca sem dizer |
| Recorrências, sem par nenhum até 100 m | "Nenhum par neste recorte. Tente outro período." | o kit sugere "outro raio ou período", e outro raio não ajudaria |
| Recorrências, sem par nenhum até 100 m | "Isso não quer dizer que nenhum problema voltou: um relato perto de um conserto recente costuma reabrir a mesma ocorrência, e aí não há par." | sem ela, o vazio pareceria prova |
| Recorrências, sob o par, só com outro conserto escolhido | "A lista, os totais e a exportação usam o par automático." | a frase é do kit, mas lá só aparece dentro de "Como os pontos são comparados?" |
| "Como os pontos são comparados?" | "Para cada ocorrência nova do período e dos filtros atuais, buscamos o conserto mais recente da mesma categoria dentro do raio. Em caso de empate, usamos o mais próximo. A busca inclui consertos de qualquer data e pode atravessar limites de bairros. Sem conserto no raio, mostramos o mais próximo até 100 m, para conferência. O intervalo usa dias de calendário e exclui registros no dia do conserto. Cada ocorrência nova conta uma vez. Uma ocorrência reaberta não forma par com ela mesma. Recusadas não entram. Escolher outro conserto muda a comparação mostrada. A lista, os totais e a exportação usam o par automático. A posição aproximada e a categoria não comprovam que o defeito voltou." | o do kit fala em "365 dias simulados", em ruas e em "relato"; as frases sobre reaberta e recusadas são novas |
| Recorrências, sem acesso a Mapa (também se o acesso cair com a tela aberta) | "O mapa das recorrências só aparece para quem tem acesso a Mapa." | permissão, que o kit não tem |
| Recorrências, falha ao buscar os outros consertos | "Os outros consertos não carregaram." e a mensagem do erro | o kit não falha |
| Ficha de uma possível duplicata, aberta de dentro da ficha do par | "Fora do par" | caso que o kit não tem |
| Botão de voltar da ficha, sem acesso a Mapa | "Voltar às recorrências" | "Voltar ao mapa" seria falso |
| Exportar, na lista de conteúdos | "Pares e prazos" | o kit diz "Pontos e prazos · filtro atual"; o arquivo não leva coordenadas e inclui os pares da referência |
| Exportar, só com "Pares e prazos" e outro conserto escolhido na tela | "O arquivo leva o par automático de cada ocorrência, e não o outro conserto escolhido na tela." | o kit não avisa |
| Aviso ao tocar em "Exportar dados" antes da hora | "Espere a análise carregar para exportar." | o kit não espera resposta |
| Aviso ao tocar em "Exportar dados" depois de uma falha | "A análise não carregou. Tente de novo antes de exportar." | o kit não falha |
| Erro de tempo esgotado, em todo o painel | "O servidor demorou demais para responder. Tente de novo." | antes caía no erro genérico |
| Já usado em outras telas. Nome do grupo e lado do par sem bairro | "Sem bairro" | no kit toda ocorrência tem bairro |
| Já usado em outras telas. Dica do mouse no grupo "Sem bairro" | "Ocorrências fora dos bairros cadastrados" | idem |
| Já usado em outras telas. Rodapé, com o banco vazio | "Ainda não há registros." | o kit sempre tem dados |
| Já usado em outras telas. Recorrências, sem acesso a Ocorrências | "A ficha de cada ocorrência só abre para quem tem acesso a Ocorrências." | permissão, que o kit não tem |

**Provas no navegador:** `admin-v1:e5` (os números contra as tabelas, a comparação, o par, os atrasos e as permissões), e as partes novas do `admin-v1:e1` e do `admin-v1:e7`.

## Lote 07, parte C (pares 20 a 23)

O kit roda com a própria semente, e o painel com a mesma semente no servidor. **Os números não são copiados de um lado para o outro:** o kit ajustado calcula os indicadores, o gráfico, os horários e os pares com o código dele, e chega aos mesmos números do servidor.

**Ajustes no kit** (`ajustes` de `divergencias.json`):

| Ajuste | Tipo | Telas | Motivo |
|---|---|---|---|
| `nota-d24` | texto | 20 a 23 | D24, só na parte do rodapé que troca "relatos" |
| `ocorrencias-recebidas-na-analise` | texto | 20, 21 | D24 |
| `evolucao-na-analise`, `ver-ocorrencias-do-ponto`, `ver-ocorrencias-da-situacao`, `ocorrencias-do-anel` | texto (o último, dado) | 20 | D24 |
| `quando-chegam`, `ocorrencias-da-celula` | texto (o último, dado) | 22 | D24 |
| `sem-rua-nas-recorrencias`, `so-ate-100-m` | dado | 23 | D15: nome de rua não forma par |
| `distancia-geodesica`, `circulo-geodesico` | dado | 23 | a distância e o círculo no elipsoide WGS84, como no servidor; o kit usa uma esfera |
| `lados-sem-rua` | dado | 23 | D7 |
| `sem-pontos-simulados` | texto | 23 | rótulo de simulação |
| `sem-repeticoes-por-rua` | dado e layout | 23 | D15: sai o quadro inteiro |
| `nota-dos-participantes` | texto | 20 a 23 | a frase do rodapé sobre participantes, contas excluídas e recusadas, aprovada em 31/12/2026 |

Valem também os ajustes já usados nas outras telas (menu, contagem e, na 23, pontos).

**Regiões:** nenhuma.

**Resultado:** os quatro pares passam nos dois temas, com cinco capturas de cada lado e 0 px de diferença. As imagens 20, 21 e 22 estão em `provas/`. A 23 mostra o mapa da Prefeitura e fica só no computador.

**Mapa da 23:** ele abre em duas pontas a poucos metros, e só 49% dos blocos têm desenho no tema claro, e 46% no inverso. Nessa tela a captura aceita a partir de 40%; nas outras, 90%. Um mapa pela metade pode passar nesse limite: quem o pega é a comparação a 0 px com o kit.

**O que as imagens não mostram:** os outros textos da tabela da parte B, os outros indicadores, a comparação com outra data, as linhas de "Sem comparação", outro raio, outro escopo e a ficha do par. São provados pelos testes e pelo `admin-v1:e5`, e não por estes pares.

## Lote 08, parte B (editor de relatórios, PDF e Excel)

A tela segue a do kit: quatro modelos, sete seções, quatro mapas, prévia ao vivo, ampliar, páginas e Redefinir. A prévia, o PDF e as folhas do Excel são a mesma imagem. Nada é contado no navegador: os números vêm de `admin_relatorio_dados` e as ocorrências, de `admin_exportar`. O kit não oferece CSV nem JSON neste editor, e o painel também não.

### O que é diferente, e por quê

| Onde | O que mudou | Motivo |
|---|---|---|
| Folha | sai a etiqueta "DADOS SIMULADOS" | rótulo de simulação |
| Rodapé de cada folha, e uma linha no fim das planilhas de totais | dizem o período, quando foi gerado e que as recusadas não entram | R99 e R100 |
| Tabela de bairros | continua na folha seguinte quando não cabe; no kit ela passa do fim | D23 |
| Título, recorte e observação longos | quebram em linhas e empurram o resto; o kit espreme as letras | com muitos bairros o texto ficava ilegível |
| Tabelas e planilhas | coluna "Expiradas", só quando há alguma | para a soma fechar |
| Tabelas | linha "Sem bairro", fora das cores do mapa, e a quantidade dita embaixo dele | R99 |
| Embaixo do mapa de bairros | uma linha com o crédito dos contornos | a fonte deles não é a do mapa de fundo |
| Mapa de resolução | não pode ser escolhido com uma situação só | a taxa precisa de todas as situações |
| Mapa que não veio inteiro | "Mapa indisponível." e nada se baixa | o kit podia entregar um mapa pela metade |
| Sem acesso ao Mapa, também se ele cair com a tela aberta | a tabela de bairros entra no lugar dele, com uma frase | R103 |
| Sem acesso a Ocorrências | o Excel vai sem a planilha delas, e a tela diz | R103 |
| Excel, latitude e longitude | sete casas, como no banco, e só para quem tem o Mapa | o kit escreve a conta inteira |
| Excel, taxa e tempo médio | arredondados pelo servidor, com uma casa | os mesmos números da folha |
| Excel, textos que parecem fórmula | saem como foram digitados: a célula é de texto, e o Excel não a calcula. O apóstrofo continua só no CSV | no kit também não há apóstrofo |
| Excel, datas | formato `dd/mm/aaaa`, fixo; o kit usa o formato 14, que muda com o idioma do Excel | a data sai igual para todo mundo |
| Comparação sem base | some o "Anterior · Histórico insuficiente" do canto; a frase de baixo diz o motivo | a mesma coisa dita duas vezes, e sem o motivo verdadeiro |
| Período de um dia | uma data só, e "1 dia" no singular | no kit sai "22/12/2026 a 22/12/2026" e "1 dias" |
| Folhas sem os indicadores | quando há expiradas, uma linha no pé diz quantas são | sem ela, "Recebidas" incluiria expiradas sem avisar |
| Observação com mais de doze linhas | vira texto corrido, inteira | passava do fim da folha |
| Mapa que não veio | a folha diz "Mapa indisponível."; no kit continua "Preparando mapa…" | o texto seria falso |
| Ao gerar | os números são lidos outra vez; se as ocorrências não fecharem com os totais em quatro leituras, nada é entregue | R99 |
| Categorias | os nomes do aplicativo ("Árvore (queda/risco/poda)", "Outros") | os do kit são outros |

### Textos novos

Aprovados pelo proprietário em 01/01/2027.

| Onde | Texto novo | No kit |
|---|---|---|
| Seção da folha | "Evolução das ocorrências" | "Evolução dos relatos" (D24) |
| Legendas e mapa | "N ocorrências", "Ocorrências recebidas", "Situação atual das ocorrências" | "relatos" (D24) |
| Recorte vazio | "Nenhuma ocorrência encontrada. Tente outros filtros." | "Nenhum relato encontrado. Tente outros filtros." (D24) |
| Rodapé da folha | "Gerado em 22/12/2026 às 15:30 · Recusadas não entram" | "Dados simulados" |
| Planilhas de totais | "Período: … · Gerado em … · Recusadas não entram." | não tem |
| Planilha Resumo, Fonte | "Juntos de Olho · Sem ocorrências recusadas" | "Juntos de Olho · Dados simulados · Sem relatos recusados" |
| Planilha Resumo | linhas "Gerado em" e, quando há, "Expiradas" | não tem |
| Comparação sem base | "Sem comparação." e o motivo | "Não há um período anterior completo para comparar." |
| Indicadores, pé das outras folhas e planilhas, com expiradas | "Recebidas inclui N expiradas sem confirmação." e, na comparação, "No período anterior, N." ou, só com as de antes, "No período anterior, recebidas inclui N expiradas sem confirmação." | não tem expiradas |
| Já usado em outras telas. Com uma situação escolhida | "A taxa inclui todas as situações." | não avisa |
| Embaixo do mapa | "N ocorrências sem bairro ficaram fora do mapa." ou "… de bairro sem contorno …" | no kit toda ocorrência tem bairro |
| Embaixo do mapa | "Bairros: " e o crédito dos contornos | não tem |
| Evolução | "O primeiro intervalo tem N de M dias." | não avisa |
| Tabela longa | "Análise por bairro (continuação)" | a tabela não continua |
| Editor, sem o Mapa | "Seu acesso não inclui o Mapa: a tabela de bairros entra no lugar dele." | não tem permissões |
| Editor, sem Ocorrências | "Seu acesso não inclui Ocorrências: o Excel sai sem a planilha com a lista delas." | não tem permissões |
| Ao baixar, se as ocorrências não fecharem com os totais | "Os totais e a lista de ocorrências não fecharam entre si. Nada foi baixado. Tente de novo." | não confere |
| Ao baixar, se a lista mudou entre uma página e outra (o texto é o das outras exportações) | "Os dados mudaram enquanto o arquivo era preparado. Nada foi baixado. Tente de novo." | não confere |
| Ao baixar, se o mapa falhar | "O mapa não pôde ser desenhado. Nada foi baixado. Tente de novo." | não falha |
| Ao carregar | "Carregando…", "Não foi possível carregar os bairros." | não espera resposta |
| Recorte com bairro que saiu da lista | "Bairro selecionado" | não acontece |

**Provas no navegador:** as partes novas do `admin-v1:e1` e do `admin-v1:e7`. Os pares 24 e 25 estão na parte C.

## Lote 08, parte C (exportar a Moderação e as Penalidades, conferência dos arquivos e pares 24 e 25)

### Exportar dados, na Moderação e nas Penalidades

O botão fica no lugar do kit e abre o mesmo diálogo, sem a escolha do conteúdo, também como no kit. O arquivo leva tudo o que o filtro da tela mostra, em todas as páginas.

| Onde | O que mudou | Motivo |
|---|---|---|
| Quem vê o botão | só quem tem a letra de Exportar da área; na Moderação, também a de ler Ocorrências | a fila leva protocolos |
| Moderação, pendências | sem período, no texto, no nome do arquivo e no JSON | a fila é de qualquer data (decisão de 24/12/2026); o kit diz um período |
| Moderação, "Em observação sem pendência" | o botão diz que essa lista não tem exportação | o servidor não tem esse tipo; baixar a fila no lugar dela seria falso |
| Conta | número e apelido, sem e-mail nem telefone | D9 |
| CSV | todo texto que parece fórmula leva o apóstrofo, também "+30%" num motivo | só a coluna da variação, nas Estatísticas, fica sem ele |
| Nome do arquivo e JSON | sem "simulado" | rótulo de simulação |

**Textos novos.** Aprovados pelo proprietário em 01/01/2027.

| Onde | Texto novo | No kit |
|---|---|---|
| Moderação, pendências | "N pendências de qualquer data. Todos os filtros ativos serão aplicados, incluindo os registros das outras páginas." | "N ocorrências de … a …. Todos os filtros ativos…" |
| Moderação, pendências, sem o número (a lista ainda não carregou) | "Pendências de qualquer data. Todos os filtros ativos…" | idem |
| Moderação, histórico | "N decisões de … a …. Todos os filtros ativos…" | idem |
| Moderação, histórico, sem o número | "Decisões de … a …. Todos os filtros ativos…" | idem |
| Moderação, nota | "Inclui apelido e número da conta, sem e-mail nem telefone. CSV em UTF-8…" | "Base fictícia, sem dados pessoais. CSV em UTF-8…" |
| Penalidades, nota | "Inclui apelido, número da conta e os motivos escritos pela equipe. CSV em UTF-8…" | idem |
| Penalidades, sem o número | "Penalidades do filtro atual, em todas as páginas. Inclui motivos e reversões." | sempre com o número |
| Moderação, lista sem exportação | "Esta lista não tem exportação. Volte às pendências para exportar." | não tem essa lista |
| Colunas do arquivo | "Data do alerta ou do registro", "Apelido", "Decisão da equipe" | não tem |

A frase das Penalidades ("N penalidades do filtro atual, em todas as páginas. Inclui motivos e reversões.") é a do kit.

**Bairro no JSON:** o arquivo diz o nome. Se os nomes não carregaram, o número vai no campo `bairro_id`, e não no lugar do nome. Vale para todas as áreas, como já era na Comunidade.

### Mapa de fundo que não voltava

Se a leitura do mapa de fundo falhasse, os Mapas do painel ficavam em branco até recarregar a página, mesmo com a rede de volta. Agora o painel lê de novo na abertura seguinte, também para quem saiu da tela no meio da carga. O app dos moradores tinha o mesmo defeito, no Mapa e no mapa de relatar, e o proprietário aprovou o conserto em 01/01/2027 (lote 08, parte D). O conserto é um só, em `web/src/v5/base.js`, e vale para os mapas do app e do painel: o leitor é trocado quando uma leitura falha e quando o último mapa que esperava pelo começo do arquivo sai da tela sem ele ter chegado (no relatório, também quando vence o prazo da captura). Nada tenta sozinho. Sem falha, o começo do arquivo, já lido, não é lido de novo; depois de uma falha, mesmo com o mapa já na tela, ele é lido mais uma vez. Não há texto novo na tela. Com o mapa aberto, a volta da rede não o redesenha: é preciso sair e voltar à tela, ou recarregar.

### Pares 24 e 25

O método é o dos outros pares: kit ajustado, tolerância zero, nos dois temas, com cinco capturas de cada lado. Não há região nenhuma. A folha é um canvas, e o texto dele não pode ser lido: cada frase nova é escrita pelo código do kit, e a imagem inteira é comparada.

| Ajuste no kit | Tipo | Telas | Por quê |
|---|---|---|---|
| `sem-etiqueta-na-folha` | dado | 24 | sai "DADOS SIMULADOS" |
| `contornos-no-relatorio` | dado | 24 | os contornos que o servidor entrega, como nas telas 05 e 06 |
| `mapa-ja-enquadrado` | estado | 24 | o kit abre o mapa noutro lugar e um nome de bairro às vezes fica com o espaçamento de antes. Aprovado pelo proprietário em 01/01/2027 |
| `secao-da-evolucao`, `evolucao-na-folha`, `maior-bairro-da-folha`, `tipos-na-folha`, `bairros-na-folha` | texto, e dado numa palavra solta | 24 e 25 | D24, aprovado em 01/01/2027 |
| `rodape-da-folha` | texto | 24 e 25 | no lugar de "Dados simulados", aprovado em 01/01/2027 |
| `credito-na-folha` | dado | 24 | a linha com o crédito dos contornos, aprovada em 01/01/2027 |

Valem também os ajustes já usados nas outras telas (menu, contagem, pontos e bairros).

**Gravados em 01/01/2027,** nos dois temas, com 0 px de diferença e nenhuma pendência. A 24 mostra o mapa da Prefeitura: a imagem fica só no computador. A 25 não o mostra e está no repositório.

**Consertado:** na folha, "Árvore (queda/risco/poda)" era espremida em menos de um pixel, sem precisar.

### Conferência independente dos arquivos

`npm run admin-v1:arquivos` baixa o PDF e o Excel pela tela em nove casos e passa cada par por `conferir-arquivos.py`, que os lê sem o ExcelJS nem o código do painel. Ele compara tudo com a resposta do servidor e conta de novo, a partir das linhas, os totais por bairro, categoria, situação, intervalo e horário. Com `KIT`, compara também a estrutura com a do `Panorama.xlsx` do kit: as planilhas e a ordem delas, cabeçalhos, larguras, painel congelado e formatos. As diferenças aceitas são as da parte B. As planilhas das seções pedidas e a Ocorrências são exigidas: a falta de uma delas só é aceita quando o caso diz (`--sem-bairros`, `--sem-ocorrencias`). Os filtros do Resumo são conferidos pelo nome, e cada página do PDF tem de ser a mesma imagem do Excel, ponto a ponto.

## Lote 09, parte B (tela de Configurações e pares 26, 27, 28 e 37)

A tela segue a do kit: as três abas, as 13 regras, os 13 emblemas, o rascunho com descartar, os erros que levam ao campo, a revisão com antes e depois e o histórico. As regras, as faixas, as metas e as versões vêm do servidor, e só "Salvar alterações", na revisão, grava.

### O que é diferente, e por quê

| Onde | O que mudou | Motivo |
|---|---|---|
| Limites dos campos | os que o servidor entrega (por exemplo, raio de 1 a 500 e conserto a partir de 2) | no kit quase tudo vai até 2.147.483.647 |
| Simulador, decisões | a conta é a do servidor: a chance de 100% ao fim da espera, o dobro só para contas antigas com relato pontuado, e o que vai antes para análise | a conta do kit é outra |
| Simulador, sorteio desligado | diz que não há perguntas e com quantos relatos o caso é publicado | no kit o sorteio está sempre ligado |
| Revisão | quantas pessoas ganham e perdem nível e, se muda a confirmação de conserto, quantas ocorrências são resolvidas ou vão para análise. Se a conta não fica pronta, a tela diz e deixa salvar | salvar tem efeito real |
| Depois de salvar metas | uma linha com o andamento do recálculo, até acabar | o kit recalcula na hora, no navegador |
| As configurações mudaram no servidor | um aviso fica na tela, com "Recarregar", que traz os valores novos e mantém o que a pessoa mudou, restaurou ou recuperou. Descartar também traz os valores novos | no kit é só um aviso, e recarregar perde o rascunho |
| "Recuperar versão anterior" | carrega os valores com que aquela versão ficou, e não aparece na versão em vigor | no kit carrega os de antes dela; a versão inicial, que aqui está na lista, não teria o que recuperar |
| Histórico | a versão inicial entra na lista depois do primeiro salvamento; cada versão diz quem salvou | há equipe de verdade |
| Salvamento sem resposta | a tela relê o servidor antes de dizer o que está em vigor | no kit salvar não depende da rede |
| Unidades | concordam com o número: "1 voto" | no kit sai "1 votos" |
| Sem permissão de alterar | campos parados, sem os botões, e a tela diz por quê. O simulador continua | o kit não tem permissões |
| Trocar de emblema | redesenha só o lado direito | o foco do teclado não se perde |
| Embaixo do simulador | bloco "Como as perguntas estão funcionando", lido só ao abrir (D21) | vem da tela anterior |
| Emblemas | linha "Pessoas em cada nível" (D21), só para quem vê a Comunidade | o servidor já fazia essa conta, e nenhuma tela mostrava |

O link para a tela anterior e a própria tela saíram na parte C: ver "Endereço antigo do painel".

### Textos novos

Aprovados pelo proprietário em 01/01/2027, com os limites das 10 regras e o comportamento de "Recuperar versão anterior" descritos acima.

| Onde | Texto novo | No kit |
|---|---|---|
| Canto, sem mudanças | "Salvo no servidor" | "Somente neste navegador" |
| Canto, sem resposta certa | "Salvando…", "Conferindo o que está em vigor…" e, num conflito depois de descartar, "Valores desatualizados" | não acontece |
| Canto, sem permissão | "Seu acesso não inclui alterar as Configurações." | não tem permissões |
| Ajuda de Chance ampliada | "Teto da chance dobrada: contas com mais de 30 dias e relato que já deu pontos." | "Teto para a chance dobrada nos casos antigos." |
| Ajuda de Ampliar após | "Espera para a pendência ter 100% de chance e para perguntar de novo à mesma pessoa sobre um caso no mapa." | "Tempo de espera para aumentar a chance." |
| Erro de faixa | "Use um inteiro de 1 a 500.", com os limites de cada campo | "Informe um inteiro positivo válido." |
| Sorteio desligado, na seção | "O sorteio está desligado. Estas regras só valem quando ele for ligado, e isso não é feito pelo painel." | não acontece |
| Simulador, publicação | "Sem respostas negativas, o caso seria publicado. Se só contas novas relataram, pode ir antes para análise." | "Votos suficientes para publicação." |
| Simulador, chance | "Chance de sorteio de 50%, ou de 75% para contas com mais de 30 dias e relato que já deu pontos." | "Chance de sorteio de 50%." |
| Simulador, conserto | "Conserto confirmado. Se só contas novas confirmaram, pode ir antes para análise." | "Conserto confirmado." |
| Simulador, sorteio desligado | "O sorteio está desligado: o caso é publicado com N relatos. Se só contas novas relataram, pode ir antes para análise." e "O sorteio está desligado: não há perguntas nem votos." | não acontece |
| Perguntas | "Como as perguntas estão funcionando", "Sorteio ligado. Perguntas dos últimos 30 dias.", "Geradas", "Exibidas", "Respondidas", "Dispensadas", "Vencidas" | não tem; os nomes são os da tela anterior |
| Emblemas | "Pessoas em cada nível: N sem nível, N no nível 1, N no nível 2 e N no nível 3."; no de etapa única, "N sem a conquista e N com ela."; "carregando…" e "indisponível agora." | não tem |
| Revisão | "As regras passam a valer ao salvar." ou, só com metas, "As metas passam a valer ao salvar."; com raio, precisão ou validade da localização, "Quem já está com o app aberto pode seguir com a regra antiga por um tempo."; com metas, "Os níveis dos emblemas são recalculados aos poucos." | "As regras valem apenas nesta prévia. Os níveis dos perfis serão recalculados ao abrir a Comunidade." |
| Revisão, botão | "Salvar alterações" | "Salvar neste navegador" |
| Revisão, regras de voto | "A regra de votos não reavalia os casos de hoje ao salvar: entra na próxima avaliação de cada um." | não avisa |
| Revisão, impacto | "Calculando o impacto…", "12 pessoas ganham · 1 pessoa perde", "Ninguém ganha nem perde nível agora.", "Impacto indisponível: a conta demorou demais. Você pode salvar mesmo assim." | não tem |
| Revisão, conserto | "Contando os consertos…", "Ao salvar, 1 ocorrência é resolvida e 2 vão para análise.", "Ao salvar, nenhuma ocorrência de hoje muda de situação.", "Prévia do conserto indisponível: a conta demorou demais. Você pode salvar mesmo assim." | não tem |
| Salvar sem resposta certa | "Não foi possível confirmar se as alterações foram salvas.", o botão "Conferir agora" e, quando o servidor mostra que não salvou, "As alterações não foram salvas. Tente de novo.", sem a segunda frase se a pessoa já descartou tudo. Com outra alteração já em andamento, ou se o que foi enviado saiu do rascunho e há outra alteração, "As alterações anteriores foram salvas." ou "As alterações anteriores não foram salvas." | não acontece |
| Depois de salvar | "Configurações salvas" e, com consertos, "2 ocorrências resolvidas e 1 enviada para análise."; se outra alteração ficou pendente, "As alterações anteriores foram salvas." no lugar da primeira frase | "Configurações salvas neste navegador" |
| Recálculo | "Os níveis dos emblemas começam a ser recalculados em até 1 minuto.", "Recalculando os níveis dos emblemas: 110 de 320 contas conferidas.", "O recálculo dos níveis parou em 110 de 320 contas. O servidor tenta de novo a cada minuto.", "Níveis dos emblemas recalculados: 320 contas conferidas.", "Andamento do recálculo indisponível agora. O painel continua tentando." | não tem |
| Conflito | "As configurações mudaram enquanto você editava. Recarregue antes de salvar." e o botão "Recarregar" | "Outra aba salvou alterações. Recarregue antes de editar." |
| Histórico, versão com uma regra que o painel não muda | "A recuperação não inclui "Relatos para publicar sem sorteio": o painel não muda essa regra." | não acontece |
| Histórico | "Últimas 30 versões salvas." e "Valores iniciais" | "Últimas 30 versões salvas neste navegador." |
| Recusas do servidor | "Uma destas regras não pode ser mudada pelo painel. Recarregue a página.", "Um dos valores está fora do limite. Confira os campos e tente de novo.", "As metas de um dos emblemas não valem. Confira os níveis e tente de novo.", "Escreva o motivo com até 180 caracteres.", "Estes valores já estão em vigor. Nada foi salvo." | não tem |

### Pares 26, 27, 28 e 37

O método é o dos outros pares: kit ajustado, tolerância zero, nos dois temas, com cinco capturas de cada lado.

| Ajuste no kit | Tipo | Telas | Por quê |
|---|---|---|---|
| `salvo-no-servidor` | texto | 26, 27 e 37 | não é mais "neste navegador" |
| `ajuda-chance-ampliada`, `ajuda-ampliar-apos` | texto | 26 e, atrás do diálogo, 28 | a regra do servidor é outra |
| `pessoas-em-cada-nivel` | layout | 27 e 37 | D21: uma linha a mais, com os números da semente |
| `consequencia-de-salvar`, `salvar-no-servidor` | texto | 28 | salvar vale para o app de verdade |

Valem também o menu e a contagem das outras telas. Fora disso só há o quadro "Como as perguntas estão funcionando" (D21), que o kit não tem:

- **Na 26, fechado, em sete regiões:** a borda de cima, os lados e o fim são, pixel a pixel, os dos outros cartões do kit, com até 12 pixels por região a 1/255 nas curvas. Os dois cantos de cima só podem ter as cores da página, da borda e do cartão. O título é conferido pelo texto, pela tinta e pelo fundo.
- **Na 28, em uma região:** a borda de cima dele, desfocada atrás do diálogo, no fim da janela. Ali só se confere a faixa das cores.

O resto das quatro telas tem 0 px de diferença nos dois temas.

**Gravados em 01/01/2027,** nos dois temas, sem nenhuma pendência. Nenhuma das quatro imagens mostra o mapa da Prefeitura: o desenho do simulador é um esquema.

**Provas no navegador:** `admin-v1:e6` (editar, simular, cancelar, salvar, recuperar, restaurar, duas abas, resposta perdida, recálculo até o fim, o raio valendo no relato do morador e as permissões) e as partes novas do `admin-v1:e1`.

## Lote 10, parte B (histórico, "Ver como" e pares 31 a 34 e 38)

### Histórico de atividades

- **De onde vem:** a posição da ficha e a própria ficha vêm de `admin_auditoria_decisoes` e `admin_auditoria_ficha`. Abrir a ficha grava uma consulta só, pelo servidor.
- **Faixa da decisão:** mostra o que foi gravado (decisão, quem, quando e motivo), mesmo que a situação da ocorrência hoje seja outra. Por ali não se decide nem se pune. Acompanhar e anotar continuam, como no kit: ele só esconde o marcador nos exemplos dele.
- **Conta excluída:** quando é o objeto da linha, aparece só "Conta excluída", sem número nem nada que ligue uma linha à outra. Quem era da equipe e excluiu a conta continua como autor, com o nome gravado.
- **Campos:** cada campo e cada valor que o servidor grava tem nome. Ids internos não aparecem. Um campo que o painel não conhece não mostra o nome cru: a tela diz que há mais.
- **Campo gravado de um lado só:** aparece como mudança quando a coisa nasceu ou acabou ali (a decisão, o efeito dela, a penalidade, o cadastro novo). Quando o outro lado apenas não foi gravado, não aparece: por exemplo, "Em observação" ao punir e ao reverter, e "Término" na suspensão que chega ao fim.
- **Exportações:** a linha e o detalhe dizem a tela, o conteúdo e o formato com os nomes do painel. O servidor grava os códigos ("lista · all · CSV"), e um código sem nome não aparece. A busca do histórico continua olhando o texto gravado: procurar por "Ocorrências detalhadas" não acha a linha.

### "Ver como"

A prévia usa o rascunho do editor, mesmo sem salvar. Quem está na sessão continua sendo o proprietário: o servidor responde a ele, e as consultas que o servidor registra sozinho ficam no nome dele. Nada fica no nome da outra pessoa.

- **Nada é escrito:** toda chamada passa por uma guarda só (`dados.js` e `previa.js`), que nega por padrão. Só passam as leituras de uma lista, e um teste confere a lista com as migrações.
- **Áreas:** uma leitura de área que a pessoa não tem é recusada no navegador com a mesma mensagem do servidor.
- **O que o servidor esconderia, a prévia esconde:**

| Onde | O que some, e sem qual permissão |
|---|---|
| Ocorrências, lista | a marca de sinalizada e o motivo, sem Moderação; o filtro "Sinalizadas" é recusado |
| Ocorrências, lista e ficha | o marcador de acompanhar, sempre: as marcas são do proprietário, e a prévia não sabe as da pessoa. A tabela fica como a de quem só lê. O filtro "só as que acompanho" diz que a prévia não sabe |
| Ficha | o bloco da Moderação, sem ver Moderação; os botões de decidir, sem alterar |
| Moderação, detalhe do sinal | as fotos, sem Ocorrências |
| Penalidades | reverter e devolver, sem alterar |
| Comunidade, perfil | os blocos de Moderação e de Penalidades, sem a área de cada um; as fotos, sem Ocorrências |
| Estatísticas, recorrências | latitude e longitude, sem Mapa |
| Relatórios | os pontos do mapa, sem Mapa |
| Equipe, histórico e exportações | sempre recusados |

- **Limite conhecido:** numa penalidade aplicada à própria conta da pessoa testada, o servidor não a deixaria reverter. A prévia não sabe qual é a conta dela e mostra o botão.
- **Saídas:** endereço direto e Voltar ficam na prévia, e uma área que a pessoa não tem leva à primeira dela. Recarregar sai da prévia e perde o rascunho, como em qualquer recarga. Sair da conta, trocar de conta ou perder o acesso desmonta tudo. Com uma alteração ainda sendo salva, a prévia não abre.
- **Volta:** o rascunho, a busca, o filtro, a rolagem e o foco voltam como estavam. Se alguém mudou o cadastro nesse meio-tempo, salvar diz que houve mudança, em vez de desfazê-la.

### Textos novos

**Aprovados pelo proprietário em 01/01/2027, como estão escritos.** Nenhum aparece nas imagens dos pares.

| Onde | Aqui | No kit |
|---|---|---|
| Prévia, salvar | "A prévia não salva alterações.", depois da frase de falha de cada tela | "A prévia não salva alterações" |
| Prévia, exportar | "A prévia não gera arquivos." | gera o arquivo, sem registrar |
| Prévia, filtro "só as que acompanho" | "A prévia não sabe quais ocorrências esta pessoa acompanha." | não acontece |
| "Ver como", com uma alteração em andamento | "Uma alteração ainda está sendo salva. Espere terminar para abrir a prévia." | não acontece |
| Histórico, pessoa sem nenhuma atividade | "Nenhuma atividade ligada a este cadastro. Se a pessoa excluiu a conta, o que ela fez pode estar em Toda a equipe, com o nome dela." | "Nenhuma atividade com esses filtros." |
| Histórico, campo desconhecido | "Há outra mudança registrada que o painel ainda não sabe nomear." e "Valor sem nome no painel" | não acontece |
| Histórico, ficha sem permissão | "Você não tem permissão para ver esta ficha." | não acontece |
| Histórico, atividade que não é decisão | "Esta atividade não é uma aprovação nem uma recusa de ocorrência." | não acontece |
| Histórico, nomes dos campos | "Regra", "Em análise", "Motivo da análise", "Ciclo", "Decisão", "Oculto no aplicativo", "Denúncias abertas", "Em observação", "Sinais revisados", "Ocorrências que mudaram de situação", "Conta banida", "Penalidade", "Duração", "Término", "Ocorrências em que a conta participou", "Pessoas que receberam pontos", "Pontos recebidos", "Proprietário", "Acesso", "Primeiro acesso", "Acompanhando" | não tem |
| Histórico, valores de Acesso e de Primeiro acesso | "Ativo" e "Desativado"; "Aguardando" e "Feito" | não tem |
| Histórico, as duas regras das funções antigas | "Relatos para publicar sem sorteio" e "Confirmar conserto" | não tem |
| Histórico, valores de Decisão | "Aprovar", "Recusar", "Continua aberto", "Resolvido", "Falso", "Relato ocultado", "Denúncia dispensada", "Conta liberada", "Observação mantida", "Sinal revisado, sem restrição" e "Conta colocada em observação" | não tem |
| Histórico, valores de Motivo da análise | "Publicação", "Conserto" e "Verificação" | não tem |
| Histórico, valores de Penalidade | "Suspensão" e "Banimento" | não tem |
| Histórico, conta excluída | "Conta excluída" | não acontece |
| Histórico, alvo de uma exportação | o título da tela, o conteúdo e o formato: "Central de ocorrências · Ocorrências detalhadas · CSV". Os conteúdos são os do diálogo de exportar. Do relatório, "Central de Relatórios · PDF", "Central de Relatórios · Excel" e "Central de Relatórios · Ocorrências · Excel" (o relatório completo com a planilha de ocorrências a mais) | um nome de exemplo |

### Pares 31, 32, 33, 34 e 38

O método é o dos outros pares: tolerância zero, nos dois temas, com cinco capturas de cada lado. A 32 e a 38 continuam com as regiões do lote 02. As outras usam o kit ajustado, com o menu, a contagem e os ajustes da ficha, e mais estes:

| Ajuste no kit | Tipo | Telas | Por quê |
|---|---|---|---|
| `sem-atalho-para-estatisticas` | dado | 31 | quem não vê as Estatísticas não tem "Ver todas" e "Ver todos" para elas; no kit eles levam a "Área indisponível" |
| `sem-acoes-locais`, `filtro-sem-acoes-locais`, `sem-etiqueta-exemplo`, `decisao-sem-exemplo` | layout e dado | 33 e 34 | rótulos de simulação |
| `ocorrencia-da-decisao`, `protocolo-…`, `autor-da-decisao` | dado | 33 e 34 | cada decisão abre uma ocorrência que existe na semente (JO-43638, JO-43747 e JO-43326). As três do kit só existem no histórico dele |
| `nome-do-dono` | texto | 33 e 34 | o nome da conta de teste |
| `ponto-do-relato` | texto | 33 e 34 | sai "Ponto simulado": rótulo de simulação |
| `seta-de-voltar` | estado | 33 e 34 | o kit escreve o botão depois de desenhar os ícones, e a seta some. Nas outras fichas dele ela aparece |
| `acompanhar-na-decisao` | estado | 33 e 34 | o marcador que o kit esconde só nos exemplos |
| `autor-no-historico`, `sem-validacao-na-recusada`, `decisao-na-linha-do-tempo` | texto e dado | 34 | a aba Histórico com eventos de verdade (lote 04) |

- **Aprovados pelo proprietário em 01/01/2027:** `seta-de-voltar` e `acompanhar-na-decisao`. As imagens 33 e 34 do kit não têm a seta nem o marcador, e o painel tem.
- **Regiões:** só uma, na 31: "Ver em tabela", a mesma da 01.
- **A recusada da 34** só é recusada durante a captura: a semente não tem nenhuma, e o banco volta ao que era no fim.
- **29 e 30:** "Ver como" está ativo, e a região dele saiu. Continuam a 0 px.
- **Mapa:** a 31, a 33 e a 34 mostram o mapa da Prefeitura, e as imagens ficam fora do repositório. Os números estão nos resumos.

**Provas no navegador:** a parte `historico` do `admin-v1:e4` e a parte `verComo` do `admin-v1:e1`.
