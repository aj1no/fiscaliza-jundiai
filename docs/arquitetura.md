# Arquitetura do Fiscaliza Jundiaí

O backend local coleta e organiza os registros em SQLite. A API permite consultar esse banco. O site público recebe uma versão estática validada, sem acesso direto ao SQLite. O [guia de desenvolvimento](../README.pt-br.md#para-quem-desenvolve) mostra como testar a interface com os dados publicados.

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
- **Câmara (SAPL)**: sessões plenárias. O site usa proteção contra robôs e pode recusar o acesso; nesse caso a fonte aparece como `bloqueado` no relatório. O projeto não contorna essa proteção.

## Decisões

- **PDF não é guardado.** Ficam texto por página, SHA-256, tamanho, número de páginas e link oficial. PDF escaneado fica com `tem_texto = 0`.
- **O texto existe uma vez só**, em `documento_paginas`. O índice de busca lê dessa tabela.
- **A folha de pagamento não entra na busca textual**: ela já vira linhas em `servidores_remuneracao`.
- **Dados pessoais.** O exemplo de configuração local define `COLETAR_REMUNERACAO=0`. Mantenha os bancos, as respostas originais e as credenciais fora do repositório.
- **Respostas do Portal**: cada versão diferente é guardada na Bronze; a Prata usa só a mais recente de cada consulta.
- **Contratos**: o Portal repete o contrato a cada termo aditivo. Guardamos um documento por contrato, com a lista `termos`.
- **Sem Alembic**: a tabela `schema_versao` impede o código de abrir um banco de versão diferente. Ao mudar tabelas, aumente `SCHEMA_VERSAO` e escreva a migração.
- **Mandato** é calculado pela data nas views `vw_documentos_mandato` e `vw_indicadores_mandato`.
