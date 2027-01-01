# Entidades no Fiscaliza Jundiaí

Na aba Entidades, a DAE, a CIJUN e o acervo histórico da FUMAS possuem interfaces próprias. Os dados carregados aqui não são adicionados aos totais da Prefeitura. As outras sete entidades usam a série mensal de pagamentos do TCESP desde 2025.

## Pagamentos mensais

A conferência diária chama pagamentos_tce.py. O programa procura arquivos ausentes até o mês atual e revisita os já baixados, alternando as consultas para respeitar o limite de acesso. Uma resposta vazia ou uma falha não substitui o último arquivo válido. O registro privado consultas.json distingue falhas, limitação, ausência de dados e sucesso. A data mostrada é a da coleta válida mais recente no ano selecionado.

O total usa os meses com registros de Valor Pago para o órgão. A variação nominal usa apenas os meses presentes nos dois exercícios. Um pagamento zero continua na série. Não há comparação quando falta o ano anterior. Para gerar novamente a série a partir dos arquivos locais, execute `python scripts/pagamentos_tce.py PREVIA_HTML`. Acrescente `--refresh` para tentar novas consultas.

## FUMAS

A [Lei nº 10.366/2025, art. 20](https://imprensaoficial.jundiai.sp.gov.br/wp-content/uploads/2025/08/0a5291e4-8a4d-42e8-bfa4-addaf397116e_Edicao-5679-22-08-2025.pdf#page=19) extinguiu a fundação a partir de 1º de janeiro de 2026. Desde então, a política habitacional está na Secretaria Municipal de Habitação Social. O serviço funerário, os velórios e os cemitérios passaram à Secretaria Municipal de Infraestrutura e Serviços Públicos. Os totais dessas secretarias incluem outras atribuições.

Os arquivos mensais de Jundiaí estão disponíveis na [API do TCESP](https://transparencia.tce.sp.gov.br/apis). O resumo usa somente as linhas com órgão FUNDAÇÃO MUNICIPAL DE AÇÃO SOCIAL - FUMAS e evento Valor Pago. A competência é a do arquivo. Os valores são somados em centavos com os sinais originais. A quantidade representa lançamentos e pode incluir vários pagamentos do mesmo empenho. A parcela com CNPJ usa o identificador do Tribunal e a validação dos dígitos. Não equivale a gasto com empresas privadas. O CSV permite conferir mês, quantidade, valores, fonte e hash SHA-256 do arquivo consultado.

A busca de publicações lê páginas de 2025 da Imprensa Oficial com FUMAS e identificadores de processo FMS ou marcas de extrato contratual da fundação. Uma página pode citar atos de entidades diferentes. O índice remete à página e não contabiliza contratos nem aprova vínculos financeiros.

## CIJUN

As [demonstrações financeiras](https://cijun.sp.gov.br/transparencia/demonstracoes-financeiras/) de 2025 apresentam o exercício anterior na segunda coluna. Os valores da demonstração do resultado são em reais. A receita líquida é conferida contra a receita bruta menos as deduções. O resultado também deve coincidir com a linha inicial do fluxo de caixa. A variação percentual compara a receita líquida de 2025 à de 2024, com arredondamento apenas na exibição. A próxima demonstração anual exige revisão das colunas e do período.

A busca de [compras](https://cijun.sp.gov.br/transparencia/compras-e-licitacoes/) cobre dispensas, inexigibilidades e RCE eletrônico e presencial com processo e objeto identificados. Um processo pode estar em ambas as modalidades. A contagem distinta usa o número CIJ e o exercício. Os documentos são mantidos por registro para preservar versões. A seção Contratos seleciona os anexos rotulados com CTO ou Contrato. Os painéis de despesas com fornecedores e de receitas de clientes continuam no portal da CIJUN.

## Atualização

A rotina diária de conferência tenta atualizar os índices a cada sete dias. Ela usa o banco da Imprensa em modo de leitura e reaproveita os 12 arquivos históricos do TCESP armazenados em %LOCALAPPDATA%/FiscalizaJundiai/tce. Não há nova consulta ao Tribunal a cada visita. A CIJUN é consultada diretamente pelo coletor. Falhas de leitura ou de validação impedem a substituição dos dados e ficam em erro-entidades.txt na pasta da execução.

Para atualizar um mês histórico, execute `python scripts/coletar_tce.py 2025 1`, substituindo 1 pelo mês desejado. Respeite os limites de requisições. Para gerar o índice, execute `python scripts/coletar_entidades.py BANCO PREVIA_HTML`. Com `--offline`, o coletor usa o cache local da CIJUN. A prévia deve conter os índices da DAE e de administração indireta. A interface é mantida em scripts/indireta.js. Execute os testes em `python -m unittest discover -s scripts`.
