# Conferência de contratos na Imprensa Oficial

A pesquisa produz pistas para revisão. Nenhum vínculo automático recebe selo de confirmação. Uma publicação pode autorizar a contratação sem comprovar empenho, liquidação, entrega ou pagamento.

## Rodar localmente

Com Python 3.11+ e SQLite com FTS5, na raiz do projeto, use um diretório de saída fora da pasta pública.

```powershell
python scripts/cruzar_imprensa.py "CAMINHO/fiscaliza.db" "PASTA_LOCAL/relatorio"
python -m unittest discover -s scripts -p "test_cruzar_imprensa.py"
```

O primeiro comando lê o esquema do fiscaliza-leve em modo somente leitura. Não baixa PDFs nem consulta serviços externos. Acrescente `--frontend` para atualizar o índice estático em `frontend/imprensa.js`. A opção `--previa "ARQUIVO.html"` atualiza a prévia local com o bloco pressMatches já instalado. O comando substitui apenas os arquivos gerados com esses nomes. Use outra pasta de relatório para preservar o histórico.

Na rotina existente, `conferir_registros.py DIRETORIO PREVIA --daily --imprensa CAMINHO_DO_BANCO` coloca os relatórios em uma subpasta imprensa de cada execução. A coleta de novas edições é separada e depende da atualização do banco de origem. Verifique sempre a data da última edição no acervo. Em falha do cruzamento, consulte erro-imprensa.txt na pasta da execução.

## Revisão

1. O índice FTS5 localiza páginas pelo número e ano do processo, considerando zeros e pontos. Uma expressão exige contexto de processo. A busca termina na próxima identificação, em determinados títulos de atos ou no limite de 1.800 caracteres. Menções internas explícitas a credenciamentos não iniciam outro trecho.
2. O programa compara valores em centavos com o valor original do contrato. Busca o nome do fornecedor como sequência de palavras com limites, primeiro normalizado e depois com equivalências. Uma indicação conflitante de número ou ano do contrato impede a sugestão.
3. Um trecho que corresponde a mais de um contrato fica separado. O índice público leva apenas sugestões de 2025 e 2026, com chave ano, tipo e número. A consulta no painel verifica esses campos no endereço oficial. A página é a do PDF. Dados pessoais, texto integral e relatórios internos não são copiados para esse índice.
4. Antes de confirmar manualmente, conferir órgão, processo, fornecedor e CNPJ quando disponível, objeto, tipo do ato, valor, datas, retificações e aditivos. Um trecho pode mencionar mais de um fornecedor ou valor. Valores por extenso, textos digitalizados com erro e atos em mais de uma página podem escapar à busca.

## Arquivos de auditoria

- `resumo.json` registra versões, impressão digital do dicionário, período do acervo e contagens por contrato. A contagem triple inclui vínculos ambíguos. A contagem candidates exclui contratos sem nenhum trecho exclusivo.
- `candidatos.csv` contém uma linha por trecho ou por contrato sem resultado. Não some as linhas como se fossem contratos. Use a chave contrato e confira também o hash do PDF original registrado na coleta.
- `sem_processo_no_cadastro` inclui números sem ano ou em formato não reconhecido. `nao_localizado` indica ausência de correspondência pelo método atual. `revisar` inclui sinais parciais ou conflitantes. `trecho_compartilhado` exige desambiguação. `candidato` indica os três sinais em trecho exclusivo, ainda sujeito à leitura da publicação.

## Ampliar a biblioteca

Edite `scripts/equivalencias.json` somente no contexto pertinente, incremente a versão e adicione um exemplo positivo e um negativo em `scripts/test_cruzar_imprensa.py`. O grupo fornecedor participa da comparação. O grupo documento reconhece rótulos numerados e fornece pistas ao relatório. O vocabulário de órgão está disponível para consultas e não serve para identificar fornecedores. O programa rejeita equivalências contraditórias dentro do mesmo contexto quando usadas.

## Revisão local de nomes de órgãos

A rotina diária com --imprensa gera fila.html e fila.json em %LOCALAPPDATA%\FiscalizaJundiai\imprensa\revisao. Para gerar separadamente, execute `python scripts/fila_equivalencias.py CAMINHO_DO_BANCO PASTA_PRIVADA`. Mantenha os arquivos fora do site.

A consulta lê os nomes distintos de despesas.secretaria. Para Secretarias Municipais e Unidades de Gestão com abreviações pontuadas, procura a grafia abreviada e possíveis expansões no índice de páginas processadas da Imprensa Oficial. Preserva a ordem e exige pelo menos duas letras adicionais nos termos expandidos. Guarda um exemplo por grafia normalizada, incluindo edição, página, URL e hash disponível. Pode perder variantes por erros de extração, pontuação, limites do trecho ou mudanças de nome. Uma coincidência textual não comprova identidade institucional, vigência ou pagamento.

Confira ambas as páginas e a época de cada uso. Em caso de dúvida mantenha a sugestão pendente. As decisões ficam no navegador por par de nomes e versão do arquivo de equivalências. Exporte antes de trocar de navegador, caminho ou biblioteca. O JSON exportado registra a revisão e não executa alterações. Para incorporar uma aprovação, revise o arquivo exportado, acrescente apenas o nome completo abreviado como variante do nome completo normalizado em orgao no arquivo scripts/equivalencias.json, aumente versao e execute `python -m unittest discover -s scripts`. Preserve o registro da decisão junto à auditoria privada. Não cadastre palavras isoladas nem misture órgãos de períodos diferentes.

## Outras categorias da fila

- Fornecedores. A primeira seleção cobre nomes com LTDA e abreviações pontuadas no cadastro de contratos. O índice da Imprensa deve conter a sequência de palavras com expansão dos prefixos e preservação dos demais termos. A busca usa trechos e pode não mostrar o nome completo. Confira o PDF e o CNPJ antes de avaliar a identidade. Nunca trate o par de grafias como prova de que duas empresas são a mesma.
- Contratos e empenhos. Uma sigla numerada deve coincidir com número e ano do campo correspondente no registro vinculado. O lado do cadastro é construído a partir dos campos estruturados. Expressões como EMP. ESTIM. exigem também uma observação com a expressão completa no mesmo contrato. O link do Portal é o do contrato e pode abrir outro empenho vinculado. Use os números indicados para localizar os registros.
- Administrativos. A busca usa uma lista delimitada de expressões com iniciais entre parênteses na própria edição ou referências numeradas ao processo ou modalidade do contrato. A sigla pode ter outros sentidos fora daquele contexto.

A fila guarda um exemplo por par normalizado. O total mede grafias, não transações. O campo domain indica o contexto. Revise os pares de fornecedor como nomes completos. Para documentos, não incorpore termos descritivos como EMPENHO ESTIMADO ao reconhecimento de identificadores numéricos sem testar o contexto. Não há importação automática. A revisão não afeta os cálculos públicos.
