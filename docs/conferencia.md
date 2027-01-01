# Conferência das contas

## Rotina diária local

A tarefa do Windows `Fiscaliza Jundiai - Conferencia financeira` executa às 08h15 na sessão do usuário. Se o computador estiver indisponível, a tarefa está configurada para iniciar quando possível. A pasta de evidências é `%LOCALAPPDATA%\FiscalizaJundiai\evidencias`. A tarefa usa o caminho absoluto da cópia HTML e do projeto. Atualize os argumentos se mudar a pasta. Para interromper, desabilite essa tarefa no Agendador de Tarefas.

O comando equivalente é `python scripts/conferir_portal.py PASTA_DE_EVIDENCIAS --daily --preview "CAMINHO_DO_HTML"`. Cada execução cria uma pasta datada com as respostas consultadas e o resultado. A Central oferece as últimas 90 verificações e uma exportação com as referências. Os arquivos originais ficam na máquina. O histórico inicial registra apenas a mudança documentada dos pagamentos da Prefeitura em 2026.

A rotina atualiza as referências do frontend e a prévia HTML. Não atualiza o banco, o catálogo dos documentos, a atividade dos vereadores ou o GitHub. O túnel temporário serve uma cópia carregada na inicialização. Os anos cobertos estão definidos na referência inicial. Um novo exercício exige validação de escopo antes de entrar.

Em caso de falha de coleta, duplicidade, mudança na lista de áreas ou divergência entre ações e totais da Câmara, a referência anterior permanece. Compare os arquivos da tentativa com a última execução aceita antes de alterar a referência. Os cartões também verificam os dados recebidos pela API e deixam de exibir o exercício do órgão quando faltam dados ou os indicadores não coincidem. Não há validação independente da completude da fonte municipal. Rode `python scripts/test_conferir_portal.py` para simular uma indisponibilidade, uma secretaria ausente e um centavo divergente nas ações.

## Conferência com arquivos existentes

Use `python scripts/conferir_portal.py DIRETORIO_NOVO` na raiz do projeto. Escolha uma pasta de evidências vazia fora do repositório para nova coleta. A rotina reutiliza arquivos já presentes. Preserve a pasta de cada coleta, sem sobrescrevê-la. A data usada é a última gravação local do arquivo, não a data de atualização da CIJUN.

A rotina lê a classificação orçamentária de janeiro a dezembro de 2025 e 2026. Em ano aberto, os números continuam sujeitos a lançamentos. O arquivo gerado em `frontend/conferencia.js` contém URLs, horários, identificadores SHA-256 das respostas originais e valores de referência em centavos. O identificador permite checar se um arquivo arquivado foi alterado. Ele não prova a exatidão do conteúdo publicado.

- Prefeitura. Receita orçamentária, sem rubricas extraorçamentárias. Pagamentos pela soma das linhas de secretaria, sem total independente.
- Câmara. Total geral das receitas. Pagamentos da Câmara na consulta por secretaria, conferidos contra a soma das ações. Há uma ação sem movimentos nas três etapas em cada ano, omitida dos cartões da prévia.
- O botão compara o dado exibido com a referência salva. Abrir a resposta JSON consulta os valores atuais, que podem ter mudado. Não há atualização automática do banco nem dos registros históricos. Não comparar arrecadações entre órgãos sem considerar os diferentes critérios.
- Em divergência, verificar ano, meses, órgão, estágio, paginação, duplicidades e horário. Manter a divergência sinalizada até a identificação da causa. Não ajustar uma diferença artificialmente. Em nova coleta, validar os totais e cada linha antes de publicar e preservar as evidências anteriores.

Em 24/12/2026 a nova consulta de pagamentos municipais de 2026 totalizou R$ 3.151.994.655,33. A prévia de 23/12 mostrava R$ 3.142.853.572,27. A atualização da prévia substituiu as 18 linhas pelo recorte novo e recalculou os três estágios em centavos. O catálogo documental preserva a coleta anterior.

## Catálogo e vereadores

Execute `python scripts/conferir_registros.py PASTA_DE_EVIDENCIAS "CAMINHO_DA_PREVIA.html" --daily` depois da conferência financeira. Cada execução diária usa uma subpasta nova. Guarde as respostas brutas localmente, pois podem conter dados pessoais. O relatório público inclui URLs e SHA-256. Para reproduzir a conferência de uma coleta, use uma cópia isolada do projeto e da prévia correspondente e passe a subpasta daquela coleta sem --daily. Arquivos ausentes serão consultados novamente.

O catálogo local cobre 2025 e 2026. Linhas oficiais repetidas nos campos comparados contam uma vez. Um contrato pode ter vários empenhos. O relatório distingue linhas da fonte e registros do catálogo. A rotina pode incorporar licitações novas e atualizar despesas por secretaria compatíveis com a referência financeira. Confira anteriores.json na pasta da coleta para revisar alterações. O banco online permanece independente.

Os projetos, indicações e requerimentos têm recorte fixo de 01/01/2025 a 24/12/2026. Atualizar o recorte exige revisar os dados legislativos e a indicação de período na interface. Chamadas de abertura não comprovam permanência durante a sessão. Votações sem identificação individual ficam fora das contagens nominais. Resumos, classificações, composição da Mesa e das comissões e execução das leis exigem revisão separada.

## Mandatos e despesas identificadas

A rotina de registros também executa `conferir_mandato.py`. A chave `mandate` tem data própria e informa separadamente os resultados e as fontes com SHA-256. As respostas completas ficam na pasta local da coleta. Na folha, o campo `post` contém os filtros necessários para repetir a consulta.

- Em 24/12/2026, cada participação vigente foi cruzada com o cadastro do vereador e a classificação de comissões no SAPL. As permanentes são comparadas por nome, função e vaga. As demais incluem código e início.
- A Mesa de 2025–2026 usa o período 54 do SAPL. A de 2027–2028 usa a notícia da eleição e um mapeamento revisado dos sete nomes e cargos. Mudança na redação pode exigir revisão. A eleição por si só não comprova posse.
- A folha compara nome, competência, bruto e observação de novembro de 2026 para os filtros VEREADOR e PRESIDENTE. A rotina consulta os dois índices anuais de adiantamentos. Para os destinatários identificados como vereadores, compara cada documento e confere em centavos se o recebido corresponde ao utilizado mais o devolvido. Outros destinatários não entram nos totais individuais.
- Falhas deixam a seção afetada pendente. O relatório não estima custos de assessoria, veículos ou rateios. Ao mudar o período, revisar os filtros, a base e os rótulos na interface.

## Rastreio por registro

A rotina diária de `conferir_registros.py` grava a URL, o instante de coleta e o SHA-256 de cada resposta em `files`. O hash identifica os bytes salvos localmente. Uma nova consulta ao mesmo endereço pode ter ordem ou conteúdo diferentes. O relatório e o histórico podem ser baixados na central de conferência.

- `docTrace[id]` guarda arquivo, posições na resposta (começando em 1) e SHA-256 da ficha exibida. O navegador compara a ficha ao abrir o detalhe. Sem Web Crypto ou sem correspondência, não exibe confirmação. Linhas com os mesmos campos comparados ficam agrupadas e todas as posições são preservadas.
- `memberTrace` usa o par vereador e matéria nas chaves de `bills`, `co` e `requests`. Em `sessions`, usa o código da sessão e a chamada de abertura. Em `votes`, usa o código da votação, a posição e um indicador de informação individual ausente. `unreported` conta listas inteiramente sem informação, `partial` as incompletas e `unnamed` os registros sem lista. O placar nunca preenche votos individuais.
- Um erro bloqueia as confirmações do conjunto afetado (catálogo ou atividade legislativa). A conferência de autoria cobre 01/01/2025 a 24/12/2026. Temas, resumos editoriais, execução das leis e efeitos na cidade ficam fora dessa validação.
