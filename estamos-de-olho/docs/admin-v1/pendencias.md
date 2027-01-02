# Admin V1 · Pendências

Itens abertos que um lote seguinte precisa fechar. Cada item diz de onde veio e quem fecha.

## Lote 01 (ambiente de prova)

### Relógio do banco: fechado no lote 02

- **O que foi provado em 22/12/2026, na pilha descartável:**
  - `alter database postgres set app.agora_teste = '2026-12-22 15:30:00-03'` é negado ao papel `postgres` ("permission denied to set parameter"). Com `supabase_admin` funciona. `relogio.mjs` tenta os dois, nessa ordem.
  - Depois de reiniciar o container `rest`:
    - uma sessão nova de psql vê `app.agora() = 2026-12-22T18:30:00Z`;
    - uma chamada pelo PostgREST com a chave anônima também vê `18:30:00Z`.
  - Depois de `soltar`, as duas voltam à hora real.
  - A chamada usa uma função de sonda criada só durante a prova e apagada no fim.
- **Feito (lote 02):** `npm run admin-v1:relogio -- provar` confere também `admin_sessao().agora`, com a sessão em aal2 de `dono_teste`. Com o relógio fixo, psql, PostgREST e `admin_sessao()` dão `2026-12-22T18:30:00Z`; depois de `soltar`, os três voltam à hora real. O plano B (datas absolutas) não foi necessário.
- **Atenção:** o `pg_cron` da pilha descartável também lê `app.agora()`. Com o relógio fixo, a varredura de suspeitas (a cada 15 min) e a expiração (06h20) trabalham na hora fixa. A semente é determinística, mas o banco depois de algumas horas de pé pode ganhar sinais da varredura.

### Contas de teste

- `contas.mjs` cria as 8 contas, inscreve o TOTP (aal2 conferido) e grava equipe e permissões pelos perfis de `fixtures/permissoes.json`.
- **Feito (lote 02):** `tornarProprietario()` em `scripts/admin-v1/contas.mjs` torna `dono_teste` proprietário por `app.definir_proprietario`, o mesmo comando da implantação (D10). Ele nunca marca proprietário por fora da função. Para recriar as contas, `apagar()` liga `app.manutencao_equipe` na própria transação, porque a trava de "ao menos um dono" recusaria apagar o único dono.
- A equipe e as permissões das contas de teste são gravadas por SQL direto, como dado de prova. Quando as RPCs de equipe existirem (lote 02), vale trocar pelo caminho oficial, para a auditoria registrar a criação.

### Semente: o que ainda não é gravado

O kit tem estes dados, e a semente base não. Os da Moderação e das Penalidades existem desde o lote 05 num **cenário à parte**, `npm run admin-v1:casos-moderacao -- criar|apagar` (só na pilha descartável), para as telas já aprovadas não mudarem de número. Ele é feito pelas funções de verdade, com o relógio fixo, dá sempre o mesmo resultado, e `apagar` devolve o banco como estava, com a hora real.

| Dado do kit | Quantidade | Falta | Lote do plano |
|---|---|---|---|
| Suspensões de exemplo | 4 | feito no cenário à parte: suspensas, banidas, vencendo em 24 h, encerradas e revertidas | 05 |
| Fila "Fraudes e duplicidades" | 33 | fraude com ocorrência: feito no cenário à parte. Duplicidade continua sem estrutura no servidor | 05 |
| Deslocamentos atípicos | 6 | feito no cenário à parte: dois alertas | 05 |
| Histórico de decisões e "Recusado" | 0 no estado inicial | feito no cenário à parte | 05 |
| Notas e "Acompanhar" | 0 no estado inicial | nada: as tabelas existem desde o lote 04 e começam vazias, como no kit | 04 |
| Equipe e histórico de auditoria do kit | 4 membros e 17 atividades | feito só para as capturas, por `equipe-kit.mjs`; no uso normal valem as 8 contas de teste | 02 |
| Versões de configuração | as do kit | nada: o servidor versiona desde o lote 09, e a semente começa só com a versão inicial | 09 |

As fotos entraram no lote 04: `admin-v1:semear -- --aplicar` envia nove desenhos sintéticos ao bucket privado da pilha descartável, antes dos dados: se o envio falhar, basta repetir o comando.

As diferenças que já existem estão em `divergencias.md`.

## Lote 02 (acesso, equipe e histórico)

- **E1:** cobre o acesso e a negação das 9 áreas. As áreas ainda em preparação são conferidas só por isso, não pelo conteúdo. Cada lote que entregar uma tela acrescenta o conteúdo dela.
- **Capturas:** existem 01 a 08, 29, 30, 32, 35, 36 e 38. As outras 24 são listadas como ausentes por `admin-v1:capturar`, com o motivo.
- **Regiões que têm de sair de `divergencias.json`: fechado no lote 10.** "Ver como" foi a última. Quando a diferença some, a comparação reprova a região que ficou sem uso.

## Lote 03 (recorte comum, visão geral, mapa e exportações)

- **Decisão do proprietário, aprovada em 24/12/2026:** usar como referência das telas o kit capturado nesta máquina e, em oito delas (dez, com a 07 e a 08 do lote 04), o kit ajustado, no lugar das imagens oficiais. O kit exige aprovação para isso (`LEIA-ME-CLAUDE.md`, linha 221). Detalhes em `divergencias.md`, "Decisões do proprietário".
- **Decisão do proprietário (24 e 25/12/2026):** nada do GeoJundiaí vai ao repositório público sem permissão por escrito da Prefeitura. A semente usa 74 contornos do kit, e a D4 falava de 12. A fonte é o GeoJundiaí, e o crédito na tela agora diz isso (`0555`), mas a permissão de redistribuir da D4 está pendente. Por isso ficaram fora do repositório, inclusive do histórico, os quatro arquivos do mapa-base (`web/public/juntos/`) e as imagens em que ele aparece: em `provas/produto` e `provas/diff`, as de 01 a 06, 08, 12, 13, 35 e 36, com os inversos. A lista está em `estamos-de-olho/.gitignore`.
- **Índices: fechado no lote 11A.** `problemas (criado_em)` e `ciclos (fim)` não entraram. Depois das reescritas da `1110`, a Visão geral de 30 dias leva 0,4 s com 100 mil ocorrências. O primeiro pouparia mais uns 0,2 s só nessa tela, e as outras ficaram iguais com ele; o segundo não mudou nenhuma. Os que entraram e o que custam estão em "Lote 11, parte A".
- **Mapa de pontos de um ano com 100 mil ocorrências: medido no lote 11A, à espera de decisão.** 98 mil pontos, 15,8 MB, 1,7 s no servidor (antes, 2,7 s). Com 30 dias, 1,6 MB e 0,2 s. As opções estão em "Lote 11, parte A".
- **Recusa anterior à auditoria:** `analise_recusada_em` não diz se a recusa foi da publicação ou da resolução. Sem linha na auditoria, valem as confirmações de resolução do ciclo que contavam na hora da recusa. Fica ambíguo só o problema que voltou a pendente com confirmações e então teve a publicação recusada: ele conta como "em validação".
- **Exportação recomeça se o recorte mudar:** cada página de `admin_exportar` traz `impressao`. Medido no lote 11A com 98 mil linhas: 98 páginas de mil, 1,9 s por página, 136 s o arquivo inteiro. Nesse tempo, um relato novo ou uma ocorrência resolvida no período faz a exportação recomeçar. As opções estão em "Lote 11, parte A".
- **Autor posto em observação depois:** um problema que estava na fila de publicação e expirou pode aparecer como "recusado" se quem o registrou for posto em observação mais tarde. Nesse caso ele sai das contagens.
- **Custo da `impressao` da exportação detalhada:** cobre também os valores das linhas e é calculada em cada página, sobre o recorte inteiro. É o que mantém o tempo por página do item acima.
- **E1 e E7:** cobrem a Visão geral, o Mapa e Ocorrências (conteúdo, exportação e o membro sem o Mapa). Cada lote que entregar uma tela tira a área dela da espera por "Área em preparação" no E1 (`PRONTAS`) e acrescenta os tipos de exportação dela no E7.

## Lote 04 (ocorrências, ficha, notas e fotos)

- **Período:** a lista usa os filtros do recorte, com 30 dias por padrão e no máximo 365. A ficha abre qualquer uma pelo id.
- **Ocorrência com mais de 365 dias (decidido em 24/12/2026):** a busca por protocolo exato acha a ocorrência de qualquer data (`0550`); a lista normal continua em até um ano. Na auditoria da exportação, `de` e `ate` são o dia dela, e `periodo_escolhido` guarda o período da tela.
- **Ordem por categoria:** alfabética, como no protótipo e em "Últimas ocorrências" da Visão geral. A ordem do catálogo fica só para desempatar contagens iguais nos gráficos.
- **Ordem por duração:** usa os segundos; os minutos servem só para mostrar. Assim, a passagem do tempo não troca de lugar duas ocorrências abertas entre uma página e outra.
- **Sinalizadas:** a lista, a ficha e "Mais filtros" usam os campos do servidor desde o lote 05, só para quem vê a Moderação.
- **Notas são só de acréscimo:** o banco recusa apagar um membro ou uma ocorrência que tenha nota. Na pilha descartável, `contas.mjs` e `equipe-kit.mjs` apagam antes as notas de quem sai. Na pilha local, `teste:criar`, `teste:limpar`, `teste:rodolfo` e `v5:fluxo` apagam antes as notas das ocorrências de teste que vão remover.
- **Tempos: fechado no lote 11A.** Um ano com 100 mil ocorrências, página de 50, p95: 0,4 s; por duração, 0,9 s; por apoios, 1,5 s; busca por texto, 1,9 s (30 dias, 0,3 s). Antes, de 4,7 s a 5,5 s, e a busca passava dos 8 s.
- **Histórico com milhares de decisões: fechado no lote 10 e medido no 11A.** A tela usa `admin_auditoria_decisoes`, que entrega a sequência inteira em uma chamada: 20 mil decisões, com as 10 mil que têm ficha, em 0,2 s num histórico de 100 mil linhas. A busca por texto no histórico inteiro leva 0,8 s (antes, 2,6 s).
- **Detalhe das decisões no histórico: fechado no lote 10.** Todo campo e todo valor que o servidor grava tem nome na tela. Uma função nova que grave outro campo precisa pôr o nome em `CAMPOS` (`telas/historico.js`); até lá, a tela diz que há uma mudança sem nome.
- **Casos de prova da ficha:** `npm run admin-v1:casos-ficha` cria fotos sintéticas, dois relatos, relato oculto, conta excluída, recusada, expirada, nota e acompanhamento, só na pilha descartável. Ele muda as contagens das abas; para voltar, `admin-v1:ambiente -- recriar`, `admin-v1:semear -- --aplicar` e `admin-v1:contas`.
- **Capturas 33 e 34: fechado no lote 10.** Têm par com o kit, a 0 px.
- **Captura 23 do kit:** `capturar --alvo=kit` ainda diz "o mapa está em branco na janela" nessa tela. Quem entregar a tela 23 resolve isso na captura.
- **Provas no navegador:** `admin-v1:e4` cobre a lista, a ficha, notas, acompanhamento, a ficha pelo histórico e a saída da conta; `admin-v1:e8`, os estados vazios, de erro, sem conexão, de sessão expirada e das fotos. As duas desfazem o que mudam na pilha descartável, menos a auditoria, que só acrescenta. O estado original fica num arquivo da pasta de trabalho da pilha, fora do repositório: depois de um Ctrl+C ou de uma prova morta, ele volta na hora ou no começo da execução seguinte, que avisa. Se a pilha foi recriada no meio, o arquivo é descartado, e ela também avisa. O lote 05 acrescenta a decisão na ficha ao E4.
- **Ordem das provas:** as capturas 09 a 15 ligam o cenário, e as outras trocam a equipe e a auditoria pelas do kit. No fim tudo volta, também com erro ou Ctrl+C; depois de uma captura morta, na execução seguinte. `casos-ficha` muda as contagens das abas: rode as capturas antes dele.

## Lote 05, parte A (fila e decisões, só servidor)

- **Confirmação do proprietário, em aberto:** duas decisões do coordenador, em `divergencias.md`, "Lote 05": o que muda ao liberar uma conta e o que "Manter" faz numa conta que não está em observação.
- **Acesso às contas em observação, antes de redirecionar `#/admin` (parte C2):** a tela nova já dá esse acesso, em "Contas suspeitas", botão "Em observação sem pendência". O redirecionamento foi feito na parte C2B: ver no fim.
- **"Sinalizadas" na lista segue o período:** a lista de ocorrências é do recorte. Uma pendência antiga aparece na fila, mas só entra na lista com um período que a alcance.
- **Marcador da conta:** toda sanção nova sobre uma conta precisa gravar a auditoria com `objeto_tipo` conta e área `penalidades`, com a linha da conta travada. É o que avisa uma tela antiga da Moderação (`app.conta_marcador`). Só contam as ações `decisao`, `suspensao`, `banimento`, `reversao` e `expiracao`. Outra ação precisa entrar nessa lista, na função.
- **Provas da Moderação no navegador:** feitas na parte D1: `admin-v1:e1` (todas as funções, cada papel, e a permissão tirada com o formulário aberto), `admin-v1:e2` (as decisões) e a parte `decisao` do `admin-v1:e4` (o que cada papel vê). Os pares 09 a 15 foram feitos na parte D2, nos dois temas, sem diferença à espera de decisão: ver o fim de `divergencias.md`.
- **Exportação da Moderação e de Penalidades: feita no lote 08.** O botão está nas duas telas, o ajuste `sem-exportar` saiu de `divergencias.json`, e o E1 e o E7 conferem os dois tipos.
- **Sair da conta:** a tela some no clique, e a sessão deste navegador é apagada mesmo que o servidor não responda ou falhe. A saída em todos os aparelhos é pedida, mas, sem resposta do servidor, os outros aparelhos podem continuar com a conta aberta até a sessão deles acabar. Desde o fecho do lote 06, o aplicativo do morador faz o mesmo, no "Sair" e depois de excluir a conta.
- **Recarregar depois de cada decisão:** feito na parte C1. Vale para as telas seguintes: a mesma conta pode aparecer em dois itens da mesma ficha, e ocultar um relato muda o estado esperado da ocorrência dele. Suspender, banir e reverter também chamam `aoDecidir` (parte C2B).
- **Conta excluída depois da decisão:** a fila e o histórico dela não mostram o número. A linha de auditoria guarda o id interno, porque não se apaga, mas desde o lote 10, parte A, o servidor não o entrega: no Histórico de atividades, a linha vem com a marca `excluida`, sem o id nem o alvo, e a busca não a acha por eles. Falta a tela dizer "Conta excluída" (parte B).
- **Quem era da equipe e excluiu a conta:** continua como autor do que fez, com o nome gravado. O filtro "Pessoa" acha o que ela fez se ela entrou pelo convite, porque o primeiro acesso ficou gravado. Para quem já era da equipe antes do painel, ou foi definido como proprietário pelo comando de implantação, não há esse vínculo: o filtro vem vazio, e a tela não pode dizer que a pessoa nunca fez nada (parte B).
- **Motivo é texto livre:** se a equipe escrever o nome ou o número de um morador no motivo, isso fica no histórico mesmo depois de ele excluir a conta.
- **Busca digitada na exportação da Lista:** os filtros da exportação ficam na auditoria, e a busca da Lista vai como foi digitada. Se alguém escrever ali um apelido ou o número de uma conta, ele fica no registro. Na Comunidade, na Moderação e em Penalidades fica só que houve busca.
- **Sinais anteriores a uma liberação:** não entram na fila. A varredura automática também ignora o que veio antes dela.
- **Prova de concorrência:** `npm run admin-v1:decisao-concorrencia`, com a pilha descartável de pé. Cobre também a varredura do cron e uma contribuição que chega no meio. A varredura é a do sistema inteiro.
- **Custo da fila: fechado no lote 11A.** A fila inteira continua sendo calculada em cada página da lista, da Comunidade e da exportação do diretório, em cada ficha e no perfil, mas custa 0,2 s com 9 mil pendências (antes, 2,6 s). Com 100 mil ocorrências e 12 mil contas, p95: fila e contagem 0,2 s; ficha até 0,3 s (antes, 4,8 s); lista só com as sinalizadas 0,5 s (antes, 7,2 s); lista da Comunidade 0,7 s (antes, 5,2 s); página da exportação do diretório 0,7 s (antes, 5,9 s); perfil 0,7 s (antes, passava dos 8 s).
- **Semente sem fraude:** continua assim na semente base. O cenário à parte tem os casos (ver "Semente", no lote 01).
- **Semear logo depois dos testes do banco:** `35_emblemas_calculo` faz `analyze` com linhas que depois desfaz, e as estatísticas ficam erradas. Semear em seguida, sem recriar a pilha, pode levar muitos minutos. Rode antes `vacuum analyze` na pilha descartável ou `admin-v1:ambiente -- recriar`.

## Lote 05, parte B (penalidades e deslocamentos, só servidor)

- **Confirmação do proprietário, em aberto:** as decisões do coordenador sobre pontos, ocorrências e reversão, e os dois acréscimos de quem implementou, em `divergencias.md`, "Lote 05, parte B".
- **Banida por engano que excluiu a conta (aprovado em 24/12/2026):** pronto (`0560`): `admin_devolucao_ocorrencia` (o caso, na ocorrência) e `admin_devolver_banimento`. A tela fica na ficha da ocorrência, aprovada em 25/12/2026. O que a ação faz e o que não mostra está em `divergencias.md`, "Lote 05, parte C3".
- **Devolução, o que falta saber:** (1) nada diz em quais ocorrências há algo a devolver: a equipe precisa abrir a ocorrência. A lista em Penalidades foi descartada em 25/12/2026: permitiria juntar as da mesma conta excluída (D9). (2) A leitura parte do que caiu. Um banimento que não derrubou nenhuma publicação nem conserto, mas só impediu uma ocorrência de completar o mínimo, não aparece; quando há outra queda do mesmo banimento, essa também é reavaliada. (3) Banimento sem linha em `app.penalidades` (os da semente) não aparece. (4) A regra de sempre, fora da devolução, ainda pode gravar pontos para uma conta excluída e não banida, quando a ocorrência em que ela contribuiu é publicada ou resolvida depois, inclusive numa reversão comum. Ninguém vê esses pontos. A devolução os retira; mudar a regra mudaria a reversão, e nada foi feito.
- **Decisão do proprietário, voltar com o mesmo e-mail:** quem exclui a conta punida pode criar outra com o mesmo e-mail e começar limpo. O que a conta banida fez continua sem contar. Impedir exigiria guardar uma marca do e-mail depois da exclusão, e o texto aprovado da exclusão diz que o e-mail é apagado. Nada foi feito.
- **Decisão do proprietário, relato ocultado:** ocultar um relato não tira o ponto dele hoje. Só não volta o ponto de relato ocultado entre o banimento e a reversão. E, se a ocorrência for publicada de novo, a regra de sempre pode pontuar o autor do relato ocultado.
- **Telas (parte C):** `admin_penalidades_listar`, `admin_penalidade_detalhe`, `admin_penalidade_aplicar`, `admin_penalidade_reverter`, `admin_conta_atividade` e `admin_conta_trechos` estão prontas. O detalhe registra uma consulta na auditoria a cada abertura: a tela o pede uma vez só. As telas e os textos de erro estão feitos (partes C2A e C2B). O que a reversão não devolve está em `divergencias.md`.
- **Alerta desfeito por um evento atrasado:** o sinal sem revisão sai na avaliação seguinte (até 5 minutos). O já revisado fica como registro.
- **Histórico anterior à migração:** o deslocamento de uma conta só é avaliado quando ela agir de novo, sempre no último ano.
- **Ação em andamento:** uma ação que já passou pela checagem quando a sanção é gravada ainda termina. É no máximo uma por pedido aberto. No banimento, o cron `revisar-banimentos` refaz, um minuto depois, as ocorrências da conta que foram publicadas, resolvidas ou postas em análise desde então. Até lá, ela pode contar.
- **E1:** desde a parte D1, o catálogo tem todas as funções do lote 05, com `admin_devolucao_ocorrencia` e `admin_devolver_banimento`.
- **Prova de concorrência:** `npm run admin-v1:penalidade-concorrencia`, com a pilha descartável de pé.
- **Banimento grande: cabe no limite desde o lote 11A, mas trava moradores enquanto roda.** Com 100 mil ocorrências, o banimento que derruba 2.020 consertos levava 23 s, mais 52 s para refazer os emblemas de 3.794 contas: não cabia nos 8 s. Agora leva 4,3 s e 5,5 s (a maior medida, 4,6 s e 5,9 s), cada parte com o seu limite de 8 s. O que acontece com quem relata nesse meio tempo está em "Lote 11, parte A", "Morador que relata durante um banimento grande".
- **Reverter com relatos novos: no limite, não fechado.** Com 2.020 consertos caídos, a ação e os emblemas levam, na mediana: nenhum relato novo, 2,4 s e 5,5 s; 200, 2,7 s e 5,8 s; 950, 3,8 s e 5,0 s; 2.020, 5,0 s e 5,8 s. Mas uma das medidas com 950 deu 7,1 s e 7,4 s, e cada parte tem limite de 8 s: faltaram 0,6 s. Outras três, depois, ficaram em até 4,0 s e 5,2 s. Não achei a causa da medida alta. Numa máquina mais lenta, ou com o banco ocupado, a reversão pode passar do limite: aí é desfeita inteira, sem gravar nada, e dá para tentar de novo. Antes do lote 11A, com 950, eram 15 s e 46 s. A decisão está em "Lote 11, parte A".
- **Tempos (12.818 ocorrências; conta com 20 ocorrências):** banir 0,04 s, reverter 0,02 s, lista e detalhe de penalidades, atividade e trechos até 0,01 s. Avaliar 500 contas no cron de deslocamentos: 0,4 s. Com uma conta artificial de 2.020 ocorrências, numa transação desfeita: banir 2,3 s, reverter 1,0 s (2,5 s com as estatísticas do banco desatualizadas, logo depois de semear), atividade 0,3 s. No pior caso, em que o banimento derruba as 2.020 ocorrências: banir de 5,0 a 5,2 s, reverter 3,6 s; numa pilha recém-criada, uma medida de banir chegou a 6,3 s. O lote 11A mediu de novo com 100 mil (itens acima).
- **Semente:** as duas contas banidas da semente base são gravadas direto no perfil, sem linha em `app.penalidades`: não aparecem na lista e não se revertem. As penalidades de prova estão no cenário à parte.
- **pgTAP 53 numa pilha semeada:** falha, porque a fila de avaliação já tem as contas da semente. Rode os testes na pilha recém-criada, como `admin-v1:reversao` faz.

## Lote 05, parte C1 (telas da Moderação)

- **Imagens 05 e 06 de `provas/`:** não foram regravadas, porque não podem ser enviadas antes da resposta sobre os contornos. Ainda mostram o menu sem a contagem. Os dois pares passaram com 0 px fora das regiões.
- **Tema inverso de 01, 05, 06 e 35:** nunca foram pares aprovados e hoje reprovam por falta de ajuste na prova. Em 01 e 35 falta declarar a cor de "Ver em tabela" para o tema trocado; em 05 e 06 a captura acha que o mapa escuro está em branco.

## Lote 05, parte C2B (suspender, banir e Penalidades)

- **Redirecionamento de `#/admin`, feito (aprovado pelo proprietário em 25/12/2026):** `#/admin` leva ao painel novo. A troca espera o service worker novo assumir; se ele não assume a tempo, a tela avisa e oferece "Tentar de novo".
- **Tela anterior, tirada no lote 09, parte C:** saíram a tela, o `?antigo`, que agora leva ao painel, e o link temporário de Configurações. Os pares 17 e 18 de `v5:final`, que a fotografavam, não rodam mais; as imagens deles ficam em `docs/v5`. As funções do banco que só ela chamava continuam lá, sem uso: tirar pede uma migração, a decidir.
- **Na publicação: o `sw.js` não pode ficar em cache.** A hospedagem precisa servi-lo com `Cache-Control: no-cache`, e a rede de entrega não pode guardar cópia dele. Um `sw.js` velho faria a página achar que já está em dia, e o service worker anterior poderia responder a `admin.html` com o app do cidadão. `web/public/_headers` pede isso desde o lote 11D: conferir no endereço publicado.
- **`da_equipe` na ficha:** é o que o servidor diz na hora da leitura. Se a pessoa entrar na equipe depois, a sanção é recusada com o texto próprio.
- **Banimentos sem linha em `app.penalidades`** (os da semente, gravados direto no perfil): a ficha não os vê e ofereceria a sanção, que o servidor recusa. Contas banidas não entram na fila, então o caso é raro.
- **Suspensão que outra pessoa aplicou no meio:** quem está banindo não é avisado de que ela será substituída. `admin_penalidade_aplicar` não recebe o estado que a pessoa viu; avisar com certeza pede uma mudança no servidor.
- **Textos da reversão de banimento e do aviso "O banimento não tem prazo…":** aprovados pelo proprietário em 25/12/2026. A frase que a tela acrescenta quando já há uma suspensão, "A suspensão atual termina e não volta se o banimento for revertido.", foi aprovada na mesma data.
- **E3:** `admin-v1:e3`, da parte D1, cobre suspender, expirar, banir e reverter na tela, os bloqueios do morador no app, dias inválidos e a devolução, pela API e pela ficha. **E2, E3 e a parte `decisao` do E4 fixam o relógio da pilha, e E1 a E4 e E8 partem da hora real e devolvem o relógio como estava, também com erro ou Ctrl+C.** Se o cenário foi ligado à mão, todas elas param e pedem `casos-moderacao -- apagar`, também o E8: na hora real, o cron encerraria as suspensões dele. As provas do navegador e as capturas não rodam ao mesmo tempo: a segunda para e diz por quê. `admin-v1:limpeza` prova essa limpeza com falhas provocadas e com o que uma prova morta deixa. Interrompida ou morta, qualquer uma delas é desfeita no começo da seguinte (E1 a E4, E8 ou a própria `admin-v1:limpeza`), sem recriar a pilha.

## Lotes 06 e 07 (Comunidade e Estatísticas)

- **Decisões do proprietário, 31/12/2026:** aprovados os textos novos das duas telas, a coluna "Última revisão" na Moderação, "Em análise" só com caso aberto na fila e o conserto do "Sair". Nenhum texto dessas telas espera resposta.
- **Imagens 19 e 23 de `provas/`:** mostram o mapa da Prefeitura. Ficam só no computador, como as outras com o mapa.

## Lote 08 (exportações e Central de Relatórios)

- **Textos novos:** aprovados pelo proprietário em 01/01/2027, como estão nas tabelas "Textos novos" do lote 08, partes B e C, em `divergencias.md`. As duas frases de exportação que faltavam na primeira lista foram aprovadas no mesmo dia, com as do lote 09. O ajuste `mapa-ja-enquadrado`, da tela 24, também. Os pares 24 e 25 foram gravados nos dois temas. A imagem da 24 mostra o mapa da Prefeitura e continua fora do repositório.
- **Mapa do app dos moradores que não voltava depois de uma falha: feito em 01/01/2027,** com a aprovação do proprietário. Ao sair da tela e voltar, o mapa é lido de novo (`web/src/v5/base.js`), no Mapa e no mapa de relatar. O E7 prova os dois.
- **Mapa aberto por cima de outro que está preso (menor, não consertado):** o de cima herda a leitura presa do de baixo (`web/src/v5/base.js`). Medido no Chrome, com a rede presa por interceptação: mapa A preso, B aberto e fechado por cima, rede de volta, C aberto: nenhuma leitura. Só libera quando A também sai. No painel, o candidato é a atividade da conta, que abre por cima da ficha, e as duas podem ter mapa; esse caminho não foi provado na tela. Ali seria preciso fechar também a ficha, e não só a atividade. No app dos moradores não acontece ao trocar de tela, porque uma sai antes de a outra entrar. Se for consertar: trocar o leitor também quando sai um mapa que esperava.
- **Arrastar o mapa com a rede lenta depois de uma falha (menor, não consertado):** o leitor novo ainda não leu o começo do arquivo, e cada vez que todos os pedaços pedidos são cancelados ele é trocado e lê o começo outra vez (`web/src/v5/base.js`). Medido: seis saltos com 1,5 s por resposta deram seis leituras do começo, de poucos KB cada uma, e no fim o mapa carregou. Para quando a pessoa para de arrastar.
- **Função `montarRelatorios` grande** (`telas/relatorios.js`): dividir não muda o que ela faz. Fica para quando a tela mudar de novo.
- **Licenças do que vem dentro do ExcelJS (lote 11):** a lista de licenças do app mostra o ExcelJS e o JSZip. O `exceljs.min.js` embute outros pacotes, que não estão nela. Achar a versão e a licença de cada um e acrescentar. Os nomes foram tirados dos `require` do próprio arquivo, que não diz as versões:
  - planilhas: `dayjs`, `fast-csv`, `@fast-csv/format`, `@fast-csv/parse`, `saxes`, `xmlchars`, `uuid`, `lodash.escaperegexp`, `lodash.groupby`, `lodash.isboolean`, `lodash.isequal`, `lodash.isfunction`, `lodash.isnil`, `lodash.isundefined`, `lodash.uniq`;
  - compactação, junto do JSZip: `pako`, `lie`, `immediate`, `setimmediate`;
  - compatibilidade: `core-js`, `regenerator-runtime`;
  - módulos do Node para o navegador: `readable-stream`, `string_decoder`, `safe-buffer`, `safer-buffer`, `buffer`, `base64-js`, `ieee754`, `inherits`, `isarray`, `core-util-is`, `process`, `process-nextick-args`, `util-deprecate`, e os que atendem por `crypto`, `stream`, `events`, `timers` e `util`;
  - criptografia: `asn1.js`, `bn.js`, `brorand`, `browserify-aes`, `browserify-cipher`, `browserify-des`, `browserify-rsa`, `browserify-sign`, `buffer-xor`, `cipher-base`, `create-ecdh`, `create-hash`, `create-hmac`, `des.js`, `diffie-hellman`, `elliptic`, `evp_bytestokey`, `hash-base`, `hash.js`, `hmac-drbg`, `md5.js`, `miller-rabin`, `minimalistic-assert`, `minimalistic-crypto-utils`, `parse-asn1`, `pbkdf2`, `public-encrypt`, `randombytes`, `randomfill`, `ripemd160`, `sha.js`.

## Lote 09 (Configurações)

- **Decisões do proprietário, 01/01/2027:** aprovados os textos novos da tabela do lote 09, parte B, em `divergencias.md`, os limites das 10 regras, como estão no servidor, e "Recuperar versão anterior" com os valores da versão clicada. Os pares 26, 27, 28 e 37 foram gravados nos dois temas, e nenhum texto dessas telas espera resposta.
- **Mudar um limite:** a tela lê os do servidor, e mudar um deles não mexe nela.
- **Prévia do conserto na semente:** a base de prova não tem confirmação de conserto em aberto, e por isso o `admin-v1:e6` só vê a prévia com zero. Os outros casos estão no pgTAP do servidor e no teste da tela.

## Lançamento

- No lançamento do Juntos de Olho, pôr no site principal o link para ele.

## Lote 10, parte B (histórico e "Ver como")

- **Textos novos e os dois ajustes do kit (`seta-de-voltar` e `acompanhar-na-decisao`): aprovados pelo proprietário em 01/01/2027.** A tabela está em `divergencias.md`, "Lote 10, parte B".
- **O histórico não conta tudo de um banimento:** banir também desliga a observação e encerra a suspensão da conta, e reverter as religa. A linha do histórico não diz isso. O que ela mostra continua certo.
- **Leitura nova no servidor:** uma função que o painel passe a ler precisa entrar em `LEITURAS` (`previa.js`), com a área e o que o servidor esconde. Sem isso, a prévia a recusa. O teste `previa.test.js` reprova se uma função passar a olhar a permissão de quem pede e não estiver na lista dele.
- **Filtro do tipo de ação:** o servidor também grava `expiracao` (suspensão que chegou ao fim). Ela aparece na lista, mas não há opção para filtrar só por ela: o kit não tem.

## Lote 11, parte A (volume e desempenho)

- **Como medir de novo:** na pilha descartável semeada, `admin-v1:volume` carrega as 100 mil ocorrências; `admin-v1:desempenho` mede as leituras e compara respostas; `admin-v1:escritas` mede as escritas. Os tempos, antes e depois, estão em `provas/explain/resumo.md`. São do computador de desenvolvimento: numa máquina menor, serão maiores.
- **Índices:** entrou `confirmacoes_resolucao (problema_id, ciclo)`. Sem ele, o banimento do pior caso leva 26,9 s; com ele, 4,3 s (`provas/explain/indice-volume-depois.json`). Custa 3 MB e 0,006 ms por confirmação. Saiu `relatos_usuario_criado_idx`, cópia exata de `relatos_usuario_criado_em`. O relato de um morador não mudou por causa dos índices; com as funções novas, caiu de 17 para 5 ms.
- **Busca por texto:** a letra com acento da busca é aceita por `app.padrao_busca`. Quem mudar `app.sem_acento` precisa mudar as duas; o teste 70 as compara.
- **Nível dos emblemas em três lugares:** `app.emblemas_de` (com as datas), `app.niveis_de` (só o nível, para o recálculo) e `admin_config_impacto` (todas as contas de uma vez). Uma regra nova de emblema muda os três. O teste 70 compara as duas primeiras.
- **Regras copiadas por desempenho:** `app.publicacao_recusada` repete a parte de publicação de `app.contribuicao_apos_recusa` e a regra de `app.conta_valida` (conta não banida e fora de observação). A regra de `app.admin_tem_foto` (foto de relato não oculto, de conta não excluída) está também em `app.admin_lista_posicoes` (filtro "com foto") e em `app.admin_lista_exportar`. Quem mudar uma muda as cópias.
- **Busca do histórico:** um texto com mais de mil letras não acha nada, sem procurar. O maior campo pesquisado, o motivo, tem até 500. Se algum campo pesquisado puder ficar maior, mude o número em `app.auditoria_recorte`.
- **Leituras de um ano que continuam acima de 2 s com 100 mil ocorrências:** Recorrências, 2,2 s em 50 m e 3,9 s em 100 m; Relatórios com todas as seções, 3,1 s; Estatísticas, 2,0 s. Com 30 dias: 1,3 s, 1,6 s, 0,6 s e 0,6 s. Na semente, de 12.818 ocorrências, todas ficam em até 0,3 s. O limite é 8 s. Cada uma lê o período inteiro. Baixar mais exigiria guardar os totais do dia prontos, com risco de eles ficarem desatualizados. Recomendação: deixar assim, e medir de novo quando a base passar de 50 mil ocorrências.
- **Impacto das metas:** com 12 mil contas, a prévia dos 12 emblemas de uma vez leva de 3 a 3,9 s, e a de um emblema, até 1,8 s. O limite é 5 s; antes, os 12 passavam dele. Acima disso a tela mostra "Impacto indisponível". Medir de novo quando passar de 12 mil contas. Se faltar tempo, a saída é pedir um emblema por vez.
- **Decisão, mapa de pontos de um ano:** (1) o mesmo mapa com uma resposta compacta, em listas e sem repetir o nome de cada campo: nada muda na tela; (2) só a área à vista, com um pedido a cada movimento do mapa; (3) um limite de pontos, com aviso. Recomendação: a (1), quando um ano passar de uns 30 mil pontos. A (3) esconderia ocorrências. Adiado até a base crescer.
- **Exportações longas: feito no lote 11B.** Ocorrências detalhadas em páginas de 10 mil linhas, no lugar de mil. Com mil, um ano em CSV levava 230 s em 100 páginas. O tempo novo não foi medido com 100 mil ocorrências; os Relatórios, que já usavam 10 mil, levam 12 s.
- **Decisão, morador que relata durante um banimento grande:** medido com o papel e o limite da API (`provas/explain/espera-volume-depois.json`). Quem relata logo no começo numa das ocorrências da conta espera a ação terminar; se ela passa de 8 s, o relato dele falha aos 8 s (`57014`). No banimento que derruba 2.020 consertos, falhou nas três medidas; na reversão dele, em uma de três sem relato novo e em todas com 200 ou mais. Com a conta de 2.020 publicações, passou, depois de 4 a 6 s. E a fila é por categoria: enquanto esse primeiro espera, quem relata outra ocorrência da mesma categoria também espera: até 7,3 s foi o que o teste mediu, e não um teto; com mais gente na fila, o segundo relato também pode falhar aos 8 s (concluído pelo código, sem medir). Quem confirma o conserto de uma ocorrência travada também espera e pode falhar aos 8 s, mas não segura a categoria. Pelo código do app, quem falha vê "Algo deu errado. Tente novamente."; nada do relato fica gravado, e tentar depois funciona. Opções: (1) deixar assim, porque só acontece com uma conta de umas 2 mil ocorrências e dura uns 10 s; (2) refazer os emblemas em lotes depois da ação, o que corta perto de metade da espera e tira da reversão uma das duas partes que encostam no limite, mas o nível leva alguns minutos para se ajustar; (3) fazer banimentos grandes em horário de pouco uso. Recomendação: a (1) por ora, e a (2) antes de uma conta passar de mil ocorrências.
- **Banimento e regras no limite:** os emblemas de quem ganhou ou perdeu ponto são refeitos no fim da mesma transação: até 6,3 s para 4,6 mil contas. Cada conta também ocupa uma trava, e o banco tem lugar para cerca de 6.400; o pior caso medido usou 5.040. Uma conta com mais de umas 2.500 ocorrências, ou uma regra de conserto que resolva mais de umas 4 mil de uma vez, pode falhar inteira, sem gravar nada. Hoje ninguém chega perto. Se chegar, a saída é refazer os emblemas em lotes depois da ação, como no recálculo das metas: muda o que se vê, porque o nível levaria alguns minutos para se ajustar.

## Lote 11, parte B (consertos pequenos)

- **Não feito, para economizar uso (não investigado):** A7, conserto caído por observação repetida que a reversão pode reabrir (05B, M1).
- **Não feito (não investigado):** A8, conferir as RPCs antigas sem uso (lista no relatório do 09C).
- **Não feito (não investigado):** B6, separar falha de rede de erro de código no `admin-carregador`.
- **`sw.js` sem cache: feito no lote 11D,** em `web/public/_headers`. Falta conferir no endereço publicado.
- **Não feito (não investigado):** B8, 09D M1 a M3, 08D N1 e N2, 08C M6.
- **Não feito (não investigado):** B9, a recuperação de `e2e/apoio.mjs` apaga um cenário ligado à mão depois de uma prova morta (05D2).
- **Não feito (não investigado):** B10, teste de que todo `data-icone` usado existe no mapa de ícones.
- **Não feito (não investigado):** B11, `projeto-html.test.js` falha num clone Windows com autocrlf.
- **Não feito (não investigado):** B12, conta de teste que lê Configurações e não altera, no fixture de permissões e no E1.
- **Pedido de exportação que nunca termina:** sem texto de busca, não vence; não guarda apelido nem atrapalha nada.

## Achados do axe que esperam o proprietário (lote 11C)

A prova `admin-v1:e8` aceita só estes; qualquer outro reprova.

- **"Desativado" na equipe e item desligado da legenda:** o `.off` geral do kit (opacidade 0,5 e, na equipe, texto riscado) dá contraste de 1,96 no tema claro e 1,06 no escuro na etiqueta "Desativado"; 3,89 na legenda. Proposta: `.tm-state.off{opacity:1;text-decoration:none}`; a legenda pode ficar como está.
- **Matriz bairro × categoria (Mapa):** número branco sobre o verde `#329a6f`, contraste 3,5 (a escala é a do kit). Proposta: trocar para texto escuro um degrau antes.
- **Nome falado diferente do escrito:** o botão do tema se chama "Alternar tema" e mostra "Modo claro/escuro"; o item "Moderação" se chama "Moderação, N pendências". Quem usa comando de voz pode não acertar o nome. Proposta: o botão sem `aria-label` (vale o texto) e o número lido como texto escondido dentro do item.

## Lote 11, partes C e D (provas finais)

- **Prova de penalidades que falhou uma vez, à meia-noite:** a varredura de suspeitas roda de 15 em 15 minutos e passou no meio de um caso. Pôs as contas sintéticas em observação, e os pontos delas saíram, pela regra. Era a prova, não o painel: agora ela desliga a varredura enquanto roda.
- **Capturas logo depois das provas de concorrência:** a conferência de que o banco voltou ao estado inicial reprovou; numa pilha recriada, passou. Causa não investigada. Recrie a pilha antes das capturas.
- **Referência da v5 (R106):** as imagens de 22/12 têm outra suavização de letra que a deste computador, e 15 pares do app passam do teto. Não é mudança do app: o código antigo dá as mesmas imagens. Refazer a referência pede a aprovação do proprietário.
- **Alvos de toque menores que 44 px** no painel: é a medida do kit, feito para computador.
- **Não testado:** leitor de tela e comando de voz reais; arquivos abertos no Microsoft Excel e num leitor de PDF instalado; prévia de conserto com número diferente de zero no navegador; qualquer coisa num servidor remoto.
- **Da revisão final, para a próxima migração** (sem risco hoje, porque a tela nunca faz isso):
  - `admin_perfil` com a conta nula devolve, desde a `1120`, alguém com hífen no apelido, em vez de `nao_encontrado`. Só quem já lê a Comunidade consegue chamar.
  - `admin_equipe_salvar` e `admin_equipe_ativar`, com uma operação repetida e outros dados, devolvem o resultado antigo em vez de `operacao_reutilizada`. Nada é gravado.
