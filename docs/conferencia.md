# Conferência das contas

## Auditoria automática e histórico

Na coleta completa, o painel confronta os campos publicados com as respostas guardadas de cada fonte. A preparação do pacote refaz os cálculos e verifica os arquivos de evidência. Se uma conferência obrigatória falhar, o pacote não segue para publicação. Quando o portal ainda não divulgou um exercício ou uma consulta permite usar a última resposta, o painel identifica o período disponível e a pendência.

Nas consultas da Imprensa Oficial sem novidades, a rotina confere a cópia armazenada sem publicar outra versão. Isso não significa que as outras fontes foram consultadas de novo.

Depois de cada execução, inclusive quando a coleta falha, a rotina compara o [manifesto público](https://fiscalizajundiai.com.br/conferencia.json) com o da versão no GitHub e verifica o SHA-256 de cada arquivo listado contra o que o domínio entrega. Ela sinaliza divergências e conferências financeiras ou documentais com mais de 48 horas. Uma falha nessa etapa aparece no GitHub Actions. Ela não reverte uma implantação já concluída. A comparação confirma a integridade dos arquivos, mas a fonte oficial pode conter erros ou ter sido atualizada depois da coleta.

Para repetir a verificação do site, use `python scripts/auditar_publicado.py` com Git e curl instalados. Os testes locais rodam com `python -m unittest discover -s scripts`.

Em [Fontes](https://fiscalizajundiai.com.br/#fontes), abra **O que mudou nos dados?** para comparar os valores anteriores e atuais e ver quantos registros entraram, mudaram ou saíram do catálogo. O histórico cobre até 90 execuções por rotina. Uma redução na quantidade de registros pode refletir uma mudança na consulta.

Na virada do ano, a consulta de receitas da Prefeitura passou a retornar apenas rubricas com arrecadação e todas as previsões vieram zeradas. Nesse caso, a rotina confere os três totais e só permite retirar rubricas sem arrecadação e com previsão anterior positiva. O painel indica que a previsão está indisponível. A ausência de uma rubrica que tinha arrecadação interrompe a atualização.

## Obras públicas

A [amostra de obras](https://fiscalizajundiai.com.br/#obras) acompanha as UBSs Tamoio e Centenário/Corrupira. O [Portal da Transparência](https://web21.cijun.sp.gov.br/PMJ/YC/Despesas/Contrato) fornece o contrato, o valor reservado e a data de término, incluindo prorrogações. O painel verifica a consistência desses campos e conta o contrato uma só vez. O [Observatório de Jundiaí](https://observatorio.jundiai.sp.gov.br/detalhes_entrega.php?setor=smps) informa o andamento e a previsão do projeto. O vínculo usa o número e o ano do contrato, o código do projeto e o nome da unidade.

Nos arquivos mensais do TCESP, procuramos os empenhos da Prefeitura pelo número e exercício. Conferimos a data e o valor inicial e verificamos os dígitos e a consistência do CNPJ entre os lançamentos do Tribunal. Somamos em centavos apenas eventos de pagamento. Cada referência inclui mês e posição na resposta arquivada. A ordem pode mudar em consultas futuras. O portal de contratos não informa o CNPJ nessa consulta. Se o nome do fornecedor difere, mostramos um vínculo possível, sujeito a confirmação.

O recorte pode ter meses ausentes. A falta de correspondência mantém o pagamento em aberto. Um pagamento ou um indicador de andamento não comprova a entrega da obra.

## Produção e execução local

O painel publicado recebe dados após a conferência em ambiente privado. Contas da Prefeitura e da Câmara têm exercícios independentes. A cada ano, a rotina consulta as duas fontes e preserva o último exercício válido enquanto o novo ainda não tem execução verificável. O histórico registra até 90 verificações.

Para conferir uma cópia de trabalho com a base e as evidências configuradas, execute `python scripts/conferir_portal.py PASTA_DE_EVIDENCIAS --daily --preview CAMINHO_DO_HTML`. O comando altera as referências financeiras da interface local e o HTML indicado. Ele não publica o site. Para apenas explorar a interface, use a [prévia](../README.pt-br.md#testar-o-código-atual-com-dados-públicos).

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

O catálogo do Portal da Transparência cobre 2025 e 2026. Linhas oficiais repetidas nos campos comparados contam uma vez. Um contrato pode ter vários empenhos. O relatório distingue linhas da fonte e registros do catálogo. A rotina pode incorporar licitações novas e atualizar despesas por secretaria compatíveis com a referência financeira. Confira anteriores.json na pasta da coleta para revisar alterações. O banco online permanece independente.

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

## Edições e sessões em Fontes

A rotina com `--imprensa` também gera `frontend/acervo.js` a partir das edições processadas e sessões completas no SQLite local. O índice inclui títulos, datas e links oficiais. Para edições, guarda também a data de coleta e o SHA-256 do PDF. A busca não percorre o texto integral dos PDFs. A atualização do índice depende da coleta do banco e não consulta automaticamente novas edições.

A preparação da versão estática verifica as duas fontes, os domínios, a presença das referências dos PDFs e a unicidade das URLs. O relatório separa essas contagens das linhas conferidas diretamente no Portal. As sessões do acervo podem incluir outros anos e tipos de reunião além das chamadas de abertura usadas nos perfis.

## Histórico das contas da Prefeitura

De 2003 a 2024, a Prefeitura e a série de Gestão compartilham um arquivo carregado na primeira consulta histórica. O seletor da Câmara usa apenas os anos da Câmara. Os totais de 2025 e 2026 continuam na referência atual do painel.

Para reprocessar os anos antigos, rode `python scripts/historico.py <pasta>` com a pasta de evidências `historico/2003-2024`. Para cada ano guardamos as respostas da receita, das despesas por secretaria e das despesas por ação. Conferimos o período e os códigos, usamos a linha TOTAL RECEITA ORÇAMENTÁRIA e somamos em centavos as etapas da despesa separadamente. O gráfico de pagamentos usa a soma por secretaria. Se a consulta por ação divergir, o painel informa a diferença. São dois agrupamentos do mesmo portal, sem conciliação independente com o balanço anual.

A aba Prefeitura apresenta os valores originais. Em Gestão, a série corrigida usa o quociente entre a média mensal dos números-índice do IPCA de 2025 e a média do ano escolhido (IBGE, tabela 1737, variável 2266). É uma aproximação anual. Os dados parciais de 2026 aparecem somente no modo original.

Para gerar uma nova referência, execute `python scripts/historico.py PASTA_PRIVADA` com uma pasta vazia. Para reproduzir a leitura, use a pasta com as respostas guardadas. Confira as diferenças antes de montar o pacote. Os exercícios de 2025 e 2026 vêm da conferência financeira regular. A série considera 2026 parcial e precisa de revisão no fechamento do exercício. A diferença entre anos encerrados é (B ÷ A − 1) × 100, em valores nominais, com arredondamento apenas na apresentação. Revise os anos e os textos ao mudar a cobertura.

## Recuperar arquivos das novas conferências diárias

Depois de cada execução diária bem-sucedida, os JSONs da raiz da nova pasta de conferência passam por compactação. O manifesto `evidencias.json` registra nome, SHA-256 e horário original. O conteúdo comprimido em gzip é compartilhado entre datas em `objetos` na pasta superior. Antes de liberar cada cópia temporária, o programa descompacta o objeto e compara os bytes. Falhas de coleta preservam a pasta de diagnóstico. Os diretórios antigos permanecem como estavam.

Para recuperar os JSONs, execute `python scripts/evidencias.py PASTA_DA_EXECUCAO NOVA_PASTA`. Use o destino recuperado nos comandos de reprodução. Mantenha nos backups a árvore inteira de cada rotina, inclusive objetos, manifestos e subpastas de relatórios. O mesmo objeto pode ser necessário para várias datas.

### Retratos dos prefeitos

A [Galeria de Prefeitos](https://galeriadeprefeitos.jundiai.sp.gov.br/) identifica [Pedro Bigardi](https://galeriadeprefeitos.jundiai.sp.gov.br/prefeitos/mini27.jpg) e [Luiz Fernando Machado](https://galeriadeprefeitos.jundiai.sp.gov.br/prefeitos/mini28.jpg). O perfil da [Casa Civil](https://jundiai.sp.gov.br/casa-civil/prefeito/) fornece o retrato de [Gustavo Martinelli](https://jundiai.sp.gov.br/casa-civil/wp-content/uploads/sites/6/2025/05/visc_reuniao_prefeito_palacio_bandeirantes-80-1-300x378.jpg). As miniaturas ficam em `frontend/prefeitos`. A interface aplica tons de cinza aos mandatos encerrados. Revise o vínculo entre prefeito e mandato em caso de sucessão.

## Ações e secretarias

Para Prefeitura e Câmara em 2025 e 2026, a rotina compara dotação, empenho, liquidação e pagamento por dois agrupamentos do Portal. Uma diferença de um centavo bloqueia o lote. Ações sem movimentação permanecem no controle da dotação. Se não houve empenho, liquidação ou pagamento, a interface explica o orçamento autorizado separadamente do gráfico de pagamentos. Os dois agrupamentos vêm do mesmo portal e não substituem um balanço independente.

## Contas históricas da Câmara

Para 2021 e 2022, usamos as [demonstrações contábeis](https://transparencia.jundiai.sp.leg.br/prestacao-de-contas/demonstracoes-contabeis/). Na página 1, lemos as transferências recebidas do exercício atual. Na página 2, comparamos as somas de pessoal e encargos, outras despesas correntes e investimentos com o total do balanço orçamentário. A consulta por classificação de 2022 não reproduziu o total de pagamentos do balanço, por isso não foi usada para aquele ano.

Em 2023 e 2024, conferimos a soma por ação com o total da Câmara e usamos o total geral de receitas. A série comum compara somente pagamentos. Os números originais e os corrigidos usam os mesmos critérios de período do histórico da Prefeitura.

Execute `python scripts/camara_historico.py` para obter as fontes que faltam e depois regenere o histórico com `scripts/historico.py`. A verificação da publicação reprocessa os PDFs com PyMuPDF e as respostas JSON locais. Os originais ficam na pasta privada `historico/camara`. O arquivo público contém somente os agregados e suas referências.

## Legislaturas encerradas

A galeria histórica usa os identificadores da [Câmara](https://sapl.jundiai.sp.leg.br/consultas/parlamentar). Para cada legislatura de 1 a 18, comparamos a galeria pública com os registros de mandato do SAPL. Cada pessoa entra uma vez por período. Havendo dois tipos de vínculo, fica em Titulares com uma indicação de suplência. Não inferimos cadeiras simultâneas, filiações da época ou presença a partir da lista.

O comando `python scripts/legislaturas.py` coleta arquivos ausentes em `historico/legislaturas` no cache privado e gera miniaturas WebP com Pillow. A publicação recompõe os registros e confere os identificadores SHA-256 das respostas, imagens de origem e miniaturas. Os retratos são do cadastro atual da Câmara e podem ter sido tirados fora do período selecionado.
