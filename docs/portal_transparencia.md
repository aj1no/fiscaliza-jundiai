# Coletor do Portal da Transparencia

Este documento descreve o estado atual do coletor real do Portal da Transparencia de Jundiai.

## Catalogo oficial de fontes

Consulte o catalogo estruturado em:

- `docs/fontes_portal_transparencia.md`

Ele registra modulo, URL visual, endpoint real, formato, parametros, capacidade de soma e status de descoberta.

## Estado atual do coletor

- Endpoint principal usado no MVP robusto de licitacoes: `https://web21.cijun.sp.gov.br/PMJ/YC/Despesas/GetDespesaPorLicitacao`
- Categoria robusta no MVP: `licitacao`
- Outras categorias reais ativas: `despesa_secretaria`, `contrato`, `receita_classificacao`, `remuneracao_servidores`
- Tipo de documento salvo em `documentos_brutos`: conforme categoria real coletada
- Campos normalizados: `fonte`, `tipo_documento`, `titulo`, `ano`, `objeto`, `secretaria`, `fornecedor`, `cnpj`, `valor_*`, `url_origem`, `hash_arquivo`, `status_processamento`
- Campos ausentes no endpoint permanecem `null` (ex.: valor, orgao e datas por item quando nao fornecidos)
- Regra de paginacao (licitacoes): `page` + `per_page` fixo por execucao (`PORTAL_TRANSPARENCIA_PAGE_SIZE`)
- Regra de deduplicacao principal: `hash_arquivo`
- Regra de deduplicacao fallback: `fonte + tipo_documento + url_origem + titulo + data_publicacao`
- Dados financeiros vivos (despesas/contratos/receitas/remuneracao) usam atualizacao por chave natural quando o hash muda
- Snapshot de coleta: tabela `coleta_snapshots` com completude, limite aplicado, endpoint, parametros, status_code e hash do lote
- Camada RAW/Bronze ativa: respostas salvas em `raw_portal_responses` antes da normalizacao
- Camadas Silver/Gold preparadas no schema (`despesas_normalizadas`, `receitas_normalizadas`, `indicadores_financeiros_mensais`, `reconciliacao_financeira`)
- Job Silver minimo ativo: normaliza apenas RAW validado para `despesas_normalizadas` e `receitas_normalizadas`
- Job Gold mensal ativo: gera `indicadores_financeiros_mensais` a partir do Silver validado
- Job de reconciliacao ativo: gera `reconciliacao_financeira` comparando Gold mensal e total oficial quando disponivel
- Limitacoes conhecidas:
  - endpoints podem retornar dados agregados por hierarquia
  - quando limite de coleta e atingido, confiabilidade sai como parcial
  - sem linha consolidada confiavel, analiticos marcam `inseguro_para_soma`
  - os primeiros ~100 registros historicos podem ter deduplicado por chave composta (coletas anteriores); os registros novos ja seguem hash estavel com atualizacao controlada

## Fonte oficial

- Portal publico: `https://transparencia.jundiai.sp.gov.br/`
- Sistema de consultas: `https://web21.cijun.sp.gov.br/PMJ/YC/`

O coletor investiga HTML, links e endpoints publicos antes da coleta. Quando existe exportacao CSV oficial, ela e priorizada. Quando nao existe CSV adequado, o coletor usa endpoints JSON/XHR publicos.

## Categorias coletadas

| Tipo de documento | Origem | Formato salvo |
| --- | --- | --- |
| `licitacao` | `Despesas/GetDespesaPorLicitacao` | JSON |
| `despesa_secretaria` | `Despesas/ClassificacaoOrcamentaria` com `tipo_download=CSV` | CSV |
| `contrato` | `Despesas/GetDespesaPorContrato` | JSON |
| `receita_classificacao` | `Receitas/GetReceitasPorClassificacao` | JSON |

## Endpoints principais

### Licitacoes

```text
https://web21.cijun.sp.gov.br/PMJ/YC/Despesas/GetDespesaPorLicitacao
```

Parametros usados:

- `ano`
- `licitacao`
- `modalidade`
- `objeto`
- `data_inicial`
- `data_final`
- `page`
- `per_page`

### Despesas por secretaria

O coletor prioriza o CSV oficial da tela "Por Classificacao Orcamentaria":

```text
https://web21.cijun.sp.gov.br/PMJ/YC/Despesas/ClassificacaoOrcamentaria
```

Parametros usados para CSV:

- `ano`
- `data_inicial` e `data_final` (mensal: mesmo mes; anual: `1..12`)
- `tipo=1`
- `executaConsulta=true`
- `per_page=1000000`
- `tipo_download=CSV`
- `page=1`

Se o CSV falhar, o coletor tenta o endpoint JSON:

```text
https://web21.cijun.sp.gov.br/PMJ/YC/Despesas/GetDespesasPorClassificacao
```

### Contratos

```text
https://web21.cijun.sp.gov.br/PMJ/YC/Despesas/GetDespesaPorContrato
```

### Receitas por classificacao

```text
https://web21.cijun.sp.gov.br/PMJ/YC/Receitas/GetReceitasPorClassificacao
```

Parametros usados:

- `ano`
- `mes_inicial` e `mes_final` (mensal: mesmo mes; anual: `1..12`)

URL visual oficial da consulta:

```text
https://web21.cijun.sp.gov.br/PMJ/YC/Receitas/ClassificacaoOrcamentaria#barra-superior
```

Regra de consolidacao de arrecadacao (CSV oficial):

- quando o CSV traz `tipo=3`, o sistema reconhece as linhas oficiais:
  - `TOTAL RECEITA ORCAMENTARIA`
  - `TOTAL RECEITA EXTRA - ORCAMENTARIA`
  - `TOTAL GERAL DAS RECEITAS`
- o indicador principal de arrecadacao usa somente `TOTAL RECEITA ORCAMENTARIA`
- `TOTAL RECEITA EXTRA - ORCAMENTARIA` e `TOTAL GERAL DAS RECEITAS` sao reconhecidos e guardados em observacoes/metadados
- nunca somar todas as rubricas hierarquicas para gerar total de arrecadacao
- se nao houver linha `tipo=3` de `TOTAL RECEITA ORCAMENTARIA`, a receita permanece `inseguro_para_soma` e `total_arrecadado` fica `null`

## Campos normalizados

O JSON bruto salvo no storage preserva:

- `fonte`
- `categoria`
- `rastreabilidade`
  - endpoint acessado
  - URL final
  - parametros enviados
  - status code
- `registro_bruto`
- `normalizado`

Campos normalizados variam por categoria, mas seguem a ideia:

- `fonte`
- `tipo_documento`
- `titulo`
- `ano`
- `secretaria`
- `fornecedor`
- `cnpj`
- `objeto`
- `valor_empenhado`
- `valor_liquidado`
- `valor_pago`
- `valor_orcado`
- `valor_arrecadado`
- `url_origem`
- `hash_arquivo`
- `status_processamento`

Quando o endpoint nao retorna um campo, o valor fica `null`. O coletor nao inventa dados.

## Hash e deduplicacao

A deduplicacao principal e por `hash_arquivo`.

Como fallback, o coletor tambem evita duplicidade por:

```text
fonte + tipo_documento + url_origem + titulo + data_publicacao
```

Tambem ha protecao pratica por `url_origem`, importante para registros financeiros que podem ter sido coletados antes por JSON e depois por CSV.

Para dados financeiros vivos, a URL sozinha nao congela o registro: quando o conteudo muda (hash diferente), o documento e atualizado e reprocessado.

No payload bruto usado para hash, `data_coleta` fica `null` de proposito para manter o hash estavel entre execucoes. A data real da coleta fica salva em `documentos_brutos.data_coleta`.

## Variaveis de ambiente

| Variavel | Padrao | Teto interno | Uso |
| --- | --- | --- | --- |
| `PORTAL_TRANSPARENCIA_ANO` | ano atual | 2100 | Exercicio consultado |
| `PORTAL_TRANSPARENCIA_ANO_INICIAL` | `PORTAL_TRANSPARENCIA_ANO` | 2100 | Inicio da janela de anos |
| `PORTAL_TRANSPARENCIA_ANO_FINAL` | `PORTAL_TRANSPARENCIA_ANO` | 2100 | Fim da janela de anos |
| `PORTAL_TRANSPARENCIA_MAX_ANOS_COLETA` | 10 | 15 | Teto de seguranca para backfill |
| `PORTAL_TRANSPARENCIA_LIMIT` | 100 | 1000 | Licitacoes |
| `PORTAL_TRANSPARENCIA_PAGE_SIZE` | 100 | 100 | Tamanho fixo da pagina |
| `PORTAL_TRANSPARENCIA_DESPESAS_SECRETARIA_LIMIT` | 150 | 500 | Despesas por secretaria |
| `PORTAL_TRANSPARENCIA_CONTRATOS_LIMIT` | 150 | 500 | Contratos |
| `PORTAL_TRANSPARENCIA_RECEITAS_LIMIT` | 150 | 500 | Receitas |
| `PORTAL_TRANSPARENCIA_MES` | mes de referencia | 12 | Mes unico para remuneracao (modo fixo) |
| `PORTAL_TRANSPARENCIA_MES_INICIAL` | `PORTAL_TRANSPARENCIA_MES` | 12 | Inicio do intervalo de meses |
| `PORTAL_TRANSPARENCIA_MES_FINAL` | `PORTAL_TRANSPARENCIA_MES` | 12 | Fim do intervalo de meses |
| `PORTAL_TRANSPARENCIA_REMUNERACAO_LIMIT` | 10000 | 20000 | Limite CSV remuneracao por consulta |

### Recorte temporal recomendado

Para fiscalizacao da gestao iniciada em 01/01/2025:

```env
PORTAL_TRANSPARENCIA_ANO_INICIAL=2025
PORTAL_TRANSPARENCIA_ANO_FINAL=2026
PORTAL_TRANSPARENCIA_MAX_ANOS_COLETA=10
```

Comportamento da remuneracao sem override de mes:

- ano passado: coleta `1..12`;
- ano atual: coleta `1..mes de referencia` (mes atual - 1).

Se quiser forcar um intervalo fixo para todos os anos, defina `PORTAL_TRANSPARENCIA_MES_INICIAL` e `PORTAL_TRANSPARENCIA_MES_FINAL`.

## Execucao manual

Com Docker Compose rodando:

```bash
curl -X POST http://localhost:8000/collect/manual -H "X-Admin-Token: SEU_TOKEN"
```

Consultar documentos do portal:

```bash
curl "http://localhost:8000/documents?fonte=portal_transparencia&limit=5"
```

Consultar gastos por secretaria:

```bash
curl "http://localhost:8000/analytics/gastos/secretarias?ano=2026"
```

Consultar receitas:

```bash
curl "http://localhost:8000/analytics/receitas?ano=2026"
```

Exemplo com metadados de completude:

```bash
curl "http://localhost:8000/analytics/receitas?ano=2026" | jq '.metadados'
```

## Job de normalizacao Silver

Executar via CLI:

```bash
docker compose run --rm backend python -m app.analytics.silver_normalizer
```

Executar via endpoint administrativo protegido:

```bash
curl -X POST "http://localhost:8000/admin/normalizar/silver?limit=500" -H "X-Admin-Token: SEU_TOKEN"
```

Regras atuais do job:

- processa apenas RAW com `passou_validacao=true`
- exige `status_http` 2xx
- bloqueia HTML/template
- nao normaliza RAW com `motivo_rejeicao`
- nao duplica Silver ao rodar duas vezes (idempotente por `hash_registro`)

## Gold / Indicadores Mensais

O job Gold consolida apenas o que ja foi validado no Silver.

- fonte: `despesas_normalizadas` e `receitas_normalizadas`
- destino: `indicadores_financeiros_mensais`
- granularidade: mensal (`ano` + `mes`)
- chave natural de upsert: `ano + mes + modulo + secretaria`

Regras de confiabilidade:

- valores parciais ficam em `*_coletado`
- `total_*` so e preenchido quando o grupo esta consolidado com seguranca
- receita sem `Total Geral` oficial permanece `inseguro_para_soma`
- o Gold nunca melhora artificialmente a confiabilidade vinda do Silver

Executar via CLI:

```bash
docker compose run --rm backend python -m app.analytics.gold_indicators --ano 2026 --mes 1
```

Executar via endpoint administrativo:

```bash
curl -X POST "http://localhost:8000/admin/gerar/gold-mensal?ano=2026&mes=1" -H "X-Admin-Token: SEU_TOKEN"
```

## Reconciliacao mensal/anual

A reconciliacao usa `indicadores_financeiros_mensais` para comparar:

- valor mensal coletado;
- soma anual por acumulacao mensal;
- total oficial anual (somente quando consolidado).

Regras:

- nao inventa total oficial;
- sem total oficial consolidado -> `sem_total_oficial`;
- origem parcial -> `parcial`;
- origem insegura -> `inseguro_para_soma`;
- diferenca ate `0.01` -> `reconciliado`;
- acima da tolerancia -> `divergente`.

CLI:

```bash
docker compose run --rm backend python -m app.analytics.reconciliation --ano 2026 --mes 1 --modulo despesa_secretaria
```

Endpoint administrativo:

```bash
curl -X POST "http://localhost:8000/admin/gerar/reconciliacao?ano=2026&mes=1&modulo=despesa_secretaria" -H "X-Admin-Token: SEU_TOKEN"
```

## Dashboard com Gold/Reconciliacao

O dashboard principal da Prefeitura agora prioriza o endpoint:

```text
GET /analytics/gold/financeiro?ano=2026&mes=1
```

Regras aplicadas no payload e no frontend:

- `null` monetario nunca vira `R$ 0,00`; a exibicao correta e `Sem dado`
- quando `totais_consolidados=false`, o card exibe `Valor coletado`
- quando `totais_consolidados=true`, o card pode exibir `Total consolidado`
- status de reconciliacao fica explicito (`reconciliado`, `divergente`, `parcial`, `sem_total_oficial`, `inseguro_para_soma`)
- se nao houver Gold no periodo, a API pode retornar fallback legado marcado como:
  - `metadados.fonte = "legacy"`
  - `metadados.aviso = "Dados obtidos do fluxo antigo; usar com cautela."`

## Checklist rapido: como validar se o valor do painel e real

Use este checklist sempre que quiser auditar um numero exibido no dashboard.

Importante:

- rode os comandos a partir da pasta que contem `docker-compose.yml`
- se voce estiver em outra pasta, use:
  - `docker compose -f "C:\\caminho\\para\\fiscaliza-jundiai\\docker-compose.yml" ...`

### 1) Ler o payload usado pelo card do painel

PowerShell:

```powershell
Invoke-RestMethod -Uri "http://localhost:8000/analytics/gold/financeiro?ano=2026" | ConvertTo-Json -Depth 12
```

Conferir no JSON:

- `receitas.valor_arrecadado_coletado`
- `receitas.total_arrecadado`
- `despesas.valor_pago_coletado`
- `despesas.total_pago`
- `receitas.nivel_confiabilidade`
- `despesas.nivel_confiabilidade`
- `receitas.status_reconciliacao`
- `despesas.status_reconciliacao`

### 2) Confirmar se o Gold tem os mesmos valores do painel

```powershell
docker compose exec db psql -U fiscaliza -d fiscaliza_jundiai -c "SELECT ano, mes, modulo, valor_arrecadado_coletado, total_arrecadado, valor_pago_coletado, total_pago, nivel_confiabilidade, totais_consolidados FROM indicadores_financeiros_mensais WHERE ano = 2026 ORDER BY mes DESC, modulo;"
```

Regra:

- se o card mostra um valor, ele precisa existir no Gold para o mesmo periodo/modulo

### 3) Validar que a fonte RAW foi aceita e nao e template HTML

```powershell
docker compose exec db psql -U fiscaliza -d fiscaliza_jundiai -c "SELECT id, modulo, ano, mes, status_http, content_type, passou_validacao, seguro_para_indicador, tem_template_html, tem_dados_tabulares, tem_total_geral FROM raw_portal_responses WHERE ano = 2026 AND modulo IN ('receita_classificacao','despesa_secretaria') ORDER BY id DESC LIMIT 10;"
```

Regra:

- `status_http` deve ser 2xx
- `passou_validacao` deve ser `true`
- `tem_template_html` deve ser `false`

### 4) Confirmar linha oficial de receita (sem soma de rubricas)

```powershell
docker compose exec db psql -U fiscaliza -d fiscaliza_jundiai -c "SELECT ano, mes, descricao, valor_arrecadado, possui_total_geral, nivel_confiabilidade, observacoes FROM receitas_normalizadas WHERE ano = 2026 AND descricao ILIKE 'TOTAL RECEITA ORCAMENTARIA%' ORDER BY mes DESC;"
```

Regra:

- arrecadacao principal deve vir de `TOTAL RECEITA ORCAMENTARIA`
- nao usar soma de todas as rubricas hierarquicas

### 5) Conclusao auditavel (check final)

Considere o dado como "apresentavel como total oficial" apenas quando:

- `totais_consolidados = true`
- `nivel_confiabilidade = consolidado`
- `status_reconciliacao = reconciliado`

Se qualquer item acima falhar:

- tratar como `valor coletado` (nao total oficial)
- manter aviso de parcial/inseguro no painel

## Logs esperados

O coletor registra:

- URL acessada;
- status code;
- quantidade de links encontrados;
- endpoints/exportacoes encontrados;
- categoria coletada;
- quantidade de registros encontrados;
- quantidade de registros salvos;
- duplicados por hash;
- duplicados por chave composta;
- erros completos com stack trace.

## Limitacoes conhecidas

- Os valores dependem do que os endpoints publicos retornam.
- Alguns endpoints nao retornam data especifica por item.
- Dados anonimizados ou mascarados pela fonte oficial sao preservados.
- O CSV de despesas por secretaria e agregado, nao uma lista individual de cada pagamento.
- O painel financeiro usa esses agregados por secretaria para facilitar leitura publica.

## Como adicionar um novo ano ao dashboard

1. Exporte o CSV oficial de Receita por Classificacao Orcamentaria no portal visual:
   `https://web21.cijun.sp.gov.br/PMJ/YC/Receitas/ClassificacaoOrcamentaria#barra-superior`

2. Importe na RAW/Bronze:

```bash
curl -X POST "http://localhost:8000/admin/importar/receita-classificacao-csv?ano=2025&mes_inicial=1&mes_final=12&granularidade=anual" \
  -H "X-Admin-Token: SEU_TOKEN" \
  -F "file=@caminho/para/receitas-2025.csv"
```

3. Processe Silver -> Gold -> Reconciliacao no mesmo periodo:

```bash
curl -X POST "http://localhost:8000/admin/processar/ano?ano=2025&mes_inicial=1&mes_final=12&granularidade=anual" \
  -H "X-Admin-Token: SEU_TOKEN"
```

4. Confirme os anos disponiveis no frontend:

```bash
curl "http://localhost:8000/analytics/gold/anos-disponiveis"
```

Regra de exibicao: um ano so aparece no seletor quando existir Gold com valor financeiro valido (nao nulo) para aquele ano.
