# Catalogo de Fontes - Fiscaliza Jundiai

Catalogo de governanca para qualidade dos dados oficiais.

Objetivo desta etapa: documentar papeis das fontes (primaria, reconciliacao, validacao, contexto), sem implementar coleta nova.

## Classificacao de papeis

- `fonte_primaria`: base principal para indicador.
- `fonte_de_reconciliacao`: usada para conferir consistencia de totais.
- `fonte_de_validacao`: usada para validar, enriquecer e explicar divergencias.
- `fonte_de_contexto`: usada para metas, linguagem cidada e interpretacao.
- `fonte_de_previsao`: usada para valores previstos/fixados (planejamento).
- `dicionario_de_dados`: usada para nomenclatura e definicoes tecnicas.

## Matriz de fontes

| modulo | url_visual | endpoint_real_usado | tipo_fonte | papel_na_qualidade | granularidade | periodicidade | formato | prioridade | seguro_para_indicador | seguro_para_reconciliacao | observacoes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Receita por Classificacao Orcamentaria | `https://web21.cijun.sp.gov.br/PMJ/YC/Receitas/ClassificacaoOrcamentaria#barra-superior` | `https://web21.cijun.sp.gov.br/PMJ/YC/Receitas/GetReceitasPorClassificacao` | portal_transparencia | fonte_primaria | mensal (filtro por periodo) | mensal / acumulado no periodo | CSV/JSON | alta | sim (com regra oficial) | sim (quando houver linha oficial) | Regra principal: usar exclusivamente a linha `TOTAL RECEITA ORCAMENTARIA` quando existir. Nao somar rubricas hierarquicas. Reconhecer `TOTAL RECEITA EXTRA - ORCAMENTARIA` e `TOTAL GERAL DAS RECEITAS` como metadados auxiliares. |
| Despesa Detalhada | `https://web21.cijun.sp.gov.br/PMJ/YC/Despesas/` | pendente_descoberta | portal_transparencia | fonte_primaria | transacional (registro a registro) | diaria/mensal (dependente do endpoint) | JSON/CSV | alta | sim | sim | Fonte alvo para pagamentos, empenhos, liquidacoes e credores. Endpoint detalhado ainda em descoberta controlada. |
| Despesa por Classificacao Orcamentaria | `https://web21.cijun.sp.gov.br/PMJ/YC/Despesas/ClassificacaoOrcamentaria` | `https://web21.cijun.sp.gov.br/PMJ/YC/Despesas/GetDespesasPorClassificacao` | portal_transparencia | fonte_primaria | agregada por classificacao e secretaria | mensal / acumulado no periodo | CSV/JSON | alta | sim (observado/coletado) | sim (com comparacao por periodo) | Fonte primaria agregada para funcao, subfuncao, programa e natureza de despesa. |
| Despesa por Contrato | `https://web21.cijun.sp.gov.br/PMJ/YC/Despesas/Contrato` | `https://web21.cijun.sp.gov.br/PMJ/YC/Despesas/GetDespesaPorContrato` | portal_transparencia | fonte_de_validacao | contrato | mensal / sob consulta | JSON | media | parcial | sim | Usada para validacao e enriquecimento: contrato, licitacao, fornecedor, valor original, valor atual, total empenhado e saldo a empenhar. |
| Ordem Cronologica | `https://transparencia.jundiai.sp.gov.br/` | pendente_descoberta | portal_transparencia | fonte_de_reconciliacao | pagamento efetivo | diaria/mensal | CSV/JSON/HTML | alta | parcial | sim | Fonte de reconciliacao para pagamentos efetivos (ordem de pagamento no tempo). |
| Publicidade | `https://transparencia.jundiai.sp.gov.br/` | pendente_descoberta | portal_transparencia | fonte_de_validacao | agregado por contrato/campanha | trimestral | PDF/CSV/HTML | media | nao (total primario) | parcial | Fonte de validacao trimestral para gastos de publicidade. |
| RREO | `https://transparencia.jundiai.sp.gov.br/` | pendente_descoberta | portal_transparencia | fonte_de_reconciliacao | macro fiscal | bimestral (publicacao oficial) | PDF | alta | nao (linha a linha) | sim | Fonte macro oficial para reconciliar receitas e despesas publicadas. |
| RGF | `https://transparencia.jundiai.sp.gov.br/` | pendente_descoberta | portal_transparencia | fonte_de_validacao | macro fiscal | quadrimestral | PDF | media | nao | parcial | Validacao fiscal de pessoal, divida, restos a pagar e disponibilidade de caixa. |
| LOA | `https://transparencia.jundiai.sp.gov.br/` | pendente_descoberta | portal_transparencia | fonte_de_previsao | anual | anual | PDF | media | nao (execucao) | sim (planejado vs executado) | Fonte de previsao para receita prevista e despesa fixada. |
| LDO/PPA | `https://transparencia.jundiai.sp.gov.br/` | pendente_descoberta | portal_transparencia | fonte_de_contexto | metas e diretrizes | anual/plurianual | PDF | media | nao | nao | Fonte de contexto para metas e planejamento de medio/longo prazo. |
| Audiencias Publicas | `https://transparencia.jundiai.sp.gov.br/` | pendente_descoberta | portal_transparencia | fonte_de_validacao | macro fiscal | quadrimestral | PDF/HTML | media | nao | sim | Validacao quadrimestral das metas fiscais em linguagem institucional. |
| Guia de Financas | `https://transparencia.jundiai.sp.gov.br/` | pendente_descoberta | portal_transparencia | fonte_de_contexto | explicativa | anual/periodica | PDF/HTML | baixa | nao | parcial | Fonte de contexto para linguagem cidada e totais anuais explicativos. |
| Glossario | `https://transparencia.jundiai.sp.gov.br/` | pendente_descoberta | portal_transparencia | dicionario_de_dados | conceitual | sob atualizacao | HTML/PDF | baixa | nao | nao | Dicionario de dados para nomes tecnicos e descricoes do dashboard. |
| Imprensa Oficial | `https://imprensaoficialmunicipal.com.br/jundiai` | coletor_documental_ativo | imprensa_oficial | fonte_de_contexto | edicao/documento | diaria | PDF/HTML | media | nao (total financeiro) | parcial | Fonte documental oficial para atos, decretos, contratos e contexto normativo. |
| Camara/SAPL | `https://sapl.jundiai.sp.leg.br/consultas/sessao_plenaria/sessao_plenaria_index_html?iframe=1` | coletor_documental_ativo | camara_sapl | fonte_de_contexto | sessao/documento | semanal/quinzenal | HTML | media | nao (total financeiro) | parcial | Fonte documental para pauta, resumo, debates e controle social legislativo. |

## Regras de qualidade (atuais)

1. Nunca tratar dado parcial como total consolidado.
2. Nunca somar estrutura hierarquica de receita como total final.
3. Priorizar linha oficial de total quando a propria exportacao trouxer esse total.
4. Separar claramente: dado primario, reconciliacao, validacao e contexto.
5. Quando endpoint estiver `pendente_descoberta`, nao inventar endpoint nem preencher indicador final.

## Status desta etapa

- Catalogo atualizado com papeis de qualidade.
- Nenhuma coleta nova implementada nesta etapa.
- Nenhuma mudanca de pipeline executada nesta etapa.
