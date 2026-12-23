# Admin V1 · Divergências entre os dados do kit e o banco real

A semente das provas (`scripts/admin-v1/semear.mjs`) roda o gerador do próprio kit (semente 2026, relógio do navegador em 22/12/2026 15h30, fuso `America/Sao_Paulo`). Depois traduz cada registro para linhas do esquema real, só na pilha descartável `jdo-admin-v1`.

Onde uma regra do servidor não aceita o dado do kit, vale a regra do servidor. Nenhuma regra foi afrouxada, e nenhum valor de `config` muda. Cada diferença está listada abaixo.

Os números são os da execução de 22/12/2026, com SHA-256 da semente `3be454d9…0a17d9`.

## Igual ao kit

- **Registros:** 12.818 ocorrências, das quais 1.336 nos últimos 30 dias, como no Panorama.
- **Protocolos:** os mesmos do kit, de `JO-31000` a `JO-43817`, gravados em `problemas.protocolo`. A sequência continua em 43818.
- **Datas e horas:**
  - o dia vem de `i`;
  - a hora é a do kit, `(número × 17) mod 1440` minutos, ou mod 930 no dia de hoje, para nunca passar de 15h30;
  - os horários são gravados como instantes absolutos.
- **Categoria, bairro e ponto:** os do kit. O ponto é arredondado em 7 casas, cerca de 1 cm. Todos os 12.818 pontos ficam dentro da área atendida e dentro do contorno do seu bairro (conferido no banco: 0 fora).
- **Situações iniciais:** "Em aberto" vira `aberto`, "Em validação" vira `pendente` e "Resolvido" vira `resolvido`.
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
   - Os 12 bairros do kit entram com o contorno de `bairros.json` (GeoJundiaí) como bairros de teste, com ids 9001 a 9012, só na pilha descartável.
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
   - As 4 suspensões não têm onde ficar até a tabela de penalidades do lote 05. Veja `pendencias.md`.

## O que o kit tem e a semente ainda não grava

Está em `pendencias.md`, com o lote responsável:
- duplicidades (33) e deslocamentos atípicos (6), que não têm estrutura no servidor;
- suspensões;
- a equipe fictícia, substituída pelas 8 contas de `contas.mjs`;
- notas e acompanhamento;
- histórico de decisões;
- versões de configuração;
- fotos (o kit marca ~75% dos registros com foto);
- "Recusado", que o gerador do kit não produz no estado inicial.

## Telas: o que muda na imagem (lote 02)

`npm run admin-v1:comparar` compara cada captura do produto com a do kit, com tolerância zero fora das regiões de `divergencias.json`. As regras estão em `scripts/admin-v1/regioes.mjs`:

- **Toda região tem uma conferência.** Nenhuma aceita qualquer coisa:
  - `vazio`: saiu um rótulo do kit, e o lugar tem de ficar com uma cor só;
  - `texto`: o texto que a página mostra ali tem de ser o declarado, com o fundo e a tinta do kit;
  - `cor`: o mesmo desenho do kit com outra tinta;
  - `do_kit`: o mesmo desenho em outro lugar, conferido pixel a pixel com o lugar de origem.
- **Tamanho:** fora as deslocadas, cada região ocupa no máximo 1,5% da tela, e a soma delas no máximo 6%.
- **Região sem diferença nenhuma:** reprova, para sair da lista.
- **Oscilação do navegador:** o Edge muda alguns pixels de curva de uma abertura para outra, também no kit.
  - Cada lado é capturado 5 vezes, e a captura principal do produto é a mais típica.
  - Um pixel vale por uma repetição só se a cor exata apareceu nos dois lados, até 12 pixels por imagem.
  - As capturas do produto têm de concordar entre si (até 4/255 por canal, e o mesmo texto).
- **Curva deslocada:** só no fim do cartão da equipe, até 12 pixels podem ficar a 1/255 por canal. O kit com um texto de três linhas no mesmo cartão dá exatamente os pixels do produto (0 de 7.602 diferentes, nas quatro imagens).

| Captura | Fora das regiões | Total diferente | Oscilam | Curva | Regiões não deslocadas |
|---|---|---|---|---|---|
| 29 clara | 0% | 1,2071% | 5 px | 2 px | 2,17% da tela |
| 30 clara | 0% | 1,2818% | 2 px | 2 px | 2,34% |
| 32 clara | 0% | 3,6642% | 0 | 0 | 3,21% |
| 38 escura | 0% | 3,6971% | 0 | 0 | 3,21% |
| 29 inversa | 0% | 1,2097% | 2 px | 10 px | 2,17% |
| 30 inversa | 0% | 1,2842% | 2 px | 10 px | 2,34% |

O kit não traz 29 e 30 no tema escuro. A referência delas é o próprio kit, capturado com o botão de tema.

Diferenças explicadas:

- **Rótulos de simulação retirados:** "Dados simulados", "Exemplo", "Só ações locais", "Cadastro de demonstração" e os trechos do rodapé e da nota que falavam de dados locais.
- **Identidade real:** nome, papel e iniciais vêm da sessão, e os e-mails das provas são `@teste.local`.
- **Botão "Sair":** o kit não tem. Ele sobe "Abrir aplicativo" e o tema em 50 px.
- **Ainda não existem:** contagem da Moderação no menu (lote 05), "Abrir ficha da ocorrência" e setas verdes (lote 04), "Ver como" ativo (lote 10).

O `comparar.py` do kit roda sem alteração, e a saída fica em `provas/comparar-kit.json`. Ele reprova por qualquer pixel e pelas 34 telas que ainda não existem.
