# Arquitetura do Fiscaliza Jundiaí

Um programa de linha de comando coleta e trata os dados e grava tudo em um arquivo SQLite. Não há servidor de banco, fila nem processo ligado o tempo todo. A API e o painel só leem esse arquivo.

```text
fontes oficiais -> coletores -> Bronze -> Prata -> Ouro -> Reconciliação -> relatório
                             -> texto por página -> temas, bairros, busca
```

## Onde fica cada coisa (`backend/app`)

| Módulo | Função |
|---|---|
| `cli.py` | Comandos `atualizar`, `historico`, `coletar`, `processar`, `relatorio`, `buscar` |
| `pipeline.py` | Ordem das etapas, isolamento de falhas e retomada da carga histórica |
| `relatorio.py` | Relatório de qualidade e alertas, comparando com a rodada anterior |
| `collectors/` | Um coletor por fonte |
| `ingestion/http.py` | Sessão HTTP com pausa entre acessos e novas tentativas |
| `ingestion/conteudo_bruto.py` | Respostas originais do Portal, compactadas no banco |
| `processors/documentos.py` | Texto por página, tratamento e busca (FTS5) |
| `analytics/` | Prata, Ouro, Reconciliação e consultas do painel |
| `dados/mandatos.json` | Mandatos; edite aqui para corrigir ou acrescentar |

## Fontes

- **Portal da Transparência**: receitas, despesas, licitações, contratos e remuneração (JSON e CSV).
- **Imprensa Oficial**: API pública do WordPress do site, que permite consultar qualquer período.
- **Câmara (SAPL)**: vereadores, sessões, presenças, votações, votos e proposições, pelas consultas públicas em JSON do site (`collectors/camara.py`). O site pode recusar o acesso; nesse caso a fonte aparece como `bloqueado` no relatório. Os PDFs pedem um código contra robôs e não são baixados: o projeto não contorna essa proteção.
- **Leitura dos dados da Câmara**: "Ausente" em uma votação não é falta na sessão, e "Na Presid." é quem presidia e não vota. Indicação, moção e requerimento ficam separados de projeto de lei. O autor principal vem de uma consulta própria, porque o site lista os autores em ordem alfabética. Não montar ranking.

## Decisões

- **PDF não é guardado.** Ficam texto por página, SHA-256, tamanho, número de páginas e link oficial. PDF escaneado fica com `tem_texto = 0`.
- **O texto existe uma vez só**, em `documento_paginas`. O índice de busca lê dessa tabela.
- **A folha de pagamento não entra na busca textual**: ela já vira linhas em `servidores_remuneracao`.
- **Banco publicado sem salários**: no GitHub Actions, `COLETAR_REMUNERACAO=0` faz a folha nem ser baixada, e `app/publicacao.py` recusa a publicação se ela aparecer. No uso local a folha continua sendo coletada.
- **Respostas do Portal**: cada versão diferente é guardada na Bronze; a Prata usa só a mais recente de cada consulta.
- **Contratos**: o Portal repete o contrato inteiro a cada empenho, secretaria e termo aditivo. Os documentos seguem essa forma; `analytics/contratos.py` monta a partir deles `contratos`, `contratos_secretarias`, `contratos_aditivos`, `empenhos`, `licitacoes` e `fornecedores`, refeitas a cada rodada com os mesmos ids. A chave do contrato é ano + tipo + número, sem a secretaria.
- **Totais de contrato** são os campos oficiais, contados uma vez. Não some empenhos nem aditivos para chegar a eles: os números do Portal nem sempre fecham, e o valor atual costuma não incluir prorrogações.
- **Fornecedores** são separados pelo nome, porque o Portal não informa CNPJ.
- **Sem Alembic**: a tabela `schema_versao` impede o código de abrir um banco de versão diferente. Ao mudar tabelas, aumente `SCHEMA_VERSAO` e escreva a migração.
- **Mandato** é calculado pela data nas views `vw_documentos_mandato` e `vw_indicadores_mandato`.
