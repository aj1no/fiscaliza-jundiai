# Fiscaliza Jundiaí

*[Read in English](README.md)*

[![Python](https://img.shields.io/badge/Python-3.11-3776AB?style=flat-square&logo=python&logoColor=white)](https://www.python.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-0.110.0-009688?style=flat-square&logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![Docker](https://img.shields.io/badge/Docker-compose-2496ED?style=flat-square&logo=docker&logoColor=white)](https://www.docker.com/)
[![SQLite](https://img.shields.io/badge/SQLite-FTS5-003B57?style=flat-square&logo=sqlite&logoColor=white)](https://www.sqlite.org/)
[![License MIT](https://img.shields.io/badge/License-MIT-green?style=flat-square)](LICENSE)
[![CI](https://img.shields.io/github/actions/workflow/status/aj1no/fiscaliza-jundiai/ci.yml?branch=main&label=CI&style=flat-square)](https://github.com/aj1no/fiscaliza-jundiai/actions)

Painel público de transparência e pipeline de dados para coletar, organizar, pesquisar e analisar dados oficiais de Jundiaí/SP (Brasil).

> **Aviso**: Este é um projeto independente de interesse cidadão, sem vínculo institucional oficial com a Prefeitura ou a Câmara Municipal.

---

## O Problema que Resolvemos

Acessar contas públicas e publicações oficiais a nível municipal costuma ser um processo fragmentado e complexo:
- Os diários oficiais (Imprensa Oficial) são distribuídos como PDFs brutos e não indexados para busca textual rápida.
- Os números financeiros do Portal da Transparência estão divididos em portais diferentes, listas paginadas ou estruturas aninhadas que tornam a visualização consolidada complexa.
- Calcular totais simples (como receita total arrecadada ou despesa total paga por secretaria) frequentemente induz a erros de dupla contagem devido a classificações orçamentárias hierárquicas.

O **Fiscaliza Jundiaí** resolve isso por meio de um pipeline automatizado que ingere, limpa, valida e consolida documentos e dados financeiros municipais, exibindo-os de maneira clara em um painel analítico único.

---

## Principais Funcionalidades

- **Coleta de Documentos**: Indexação automatizada e manual de diários oficiais, resumos de sessões plenárias da Câmara e registros do portal de transparência.
- **Busca Textual Unificada**: Mecanismo de busca textual completa em registros extraídos de PDF, HTML, JSON e CSV.
- **Níveis de Confiabilidade de Dados**: Regras estritas de classificação de dados (`consolidado`, `parcial`, `inseguro_para_soma`) para evitar exibir coletas parciais como se fossem totais consolidados oficiais.
- **Reconciliação Financeira**: Job automatizado que valida se as somas mensais batem com o balanço anual oficial fornecido pela prefeitura.
- **Leve por Projeto**: Um arquivo SQLite, sem servidor de banco e sem filas. PDFs não são guardados: ficam o texto por página, o hash e o link oficial.
- **Comparação entre Mandatos**: Cada documento e indicador é ligado ao mandato correspondente pela data.

---

## Demonstração do Painel

Aqui estão alguns exemplos de telas do dashboard (referenciados na pasta [docs/assets/](docs/assets/)):

| Visão Geral Financeira | Ranking de Secretarias | Status de Confiabilidade |
| :---: | :---: | :---: |
| ![Dashboard Financeiro](docs/assets/dashboard-financeiro.png) | ![Ranking Secretarias](docs/assets/ranking-secretarias.png) | ![Resumo de Confiabilidade](docs/assets/resumo-confiabilidade.png) |

---

## Arquitetura de Dados

O projeto organiza e audita o fluxo de dados em **camadas de dados estruturadas**:

```
[RAW / Bronze] ──► [Silver / Prata] ──► [Gold / Ouro] ──► [Reconciliação] ──► [Dashboard]
```

1. **Camada RAW / Bronze**: Armazena as respostas brutas das APIs oficiais e guarda o conteúdo original do Portal, compactado, com metadados (status HTTP, hash, parâmetros) em `raw_portal_responses`. Isso garante rastreabilidade e auditabilidade total.
2. **Camada Silver / Prata**: Realiza a limpeza, extração de texto e estruturação dos dados brutos em tabelas relacionais limpas (`despesas_normalizadas`, `receitas_normalizadas`).
3. **Camada Gold / Ouro**: Gera indicadores financeiros mensais e anuais em `indicadores_financeiros_mensais`, separando o valor coletado acumulado do total oficial.
4. **Camada de Reconciliação**: Job periódico que audita se os agregados mensais coincidem com os totais oficiais anuais, atribuindo status de reconciliação (`reconciliado`, `divergente`, `parcial`).

---

## Tecnologias Utilizadas

- **Coleta e tratamento**: Python 3.11, linha de comando (`app.cli`), agendada pelo GitHub Actions
- **API**: FastAPI, SQLAlchemy
- **Banco de Dados**: SQLite, com busca textual FTS5
- **Frontend**: HTML5, CSS3 e JavaScript puros

---

## Coletar e Consultar os Dados

Só precisa de Python 3.11+ (`pip install -r backend/requirements.txt`):
```bash
cd backend
python -m app.cli atualizar                          # rotina diária: coleta, trata e gera o relatório
python -m app.cli historico --desde 2025 --ate 2026  # anos anteriores; retoma de onde parou
python -m app.cli buscar "merenda escolar"             # busca no texto, ignora acentos
python -m app.cli buscar '"frase exata"' --mandato 2021-2024
```

O banco fica em `backend/data/fiscaliza.db` e o relatório de qualidade em `backend/data/relatorio.md`. O comando termina com código 2 quando há algo a avisar (fonte que falhou, reconciliação que piorou).

O workflow [Coleta](.github/workflows/coleta.yml) faz isso no GitHub Actions e guarda o banco na Release `dados-latest`. Por enquanto só roda manualmente; o agendamento diário está comentado no arquivo.

---

## Como Rodar o Painel

### 1. Criar Arquivo de Ambiente
Copie o arquivo de exemplo de ambiente:
- **PowerShell**:
  ```powershell
  Copy-Item .env.example .env
  ```
- **Bash**:
  ```bash
  cp .env.example .env
  ```
Configure as chaves necessárias dentro do `.env` (como o `ADMIN_TOKEN`).

### 2. Subir Containers
Compile e inicie os containers em segundo plano:
```bash
docker compose up --build -d
```

### 3. Verificar Saúde da API
Verifique se os serviços iniciaram corretamente:
```bash
curl http://localhost:8000/health
```

### 4. Portas de Acesso
- **Frontend**: [http://localhost:8080](http://localhost:8080)
- **Backend API**: [http://localhost:8000](http://localhost:8000)
- **Documentação Swagger**: [http://localhost:8000/docs](http://localhost:8000/docs)

---

## Executando os Testes

Os testes unitários utilizam a biblioteca padrão `unittest` do Python e rodam sobre um banco de dados SQLite em memória para garantir velocidade e independência de serviços externos.

### Via Docker (Recomendado)
```bash
docker compose exec backend python -m compileall -q app tests
docker compose exec backend python -m unittest discover -s tests
```

### Localmente (dentro da pasta backend)
```bash
python -m compileall -q app tests
python -m unittest discover -s tests
```

---

## Processamento de Dados & Operações Administrativas

Os endpoints de administração requerem a inclusão do header `X-Admin-Token` com o token correspondente à variável `ADMIN_TOKEN` do seu arquivo `.env`.

### 1. Normalização Silver
Processa os dados brutos da camada Bronze para a Silver:
```bash
curl -X POST "http://localhost:8000/admin/normalizar/silver?limit=500" -H "X-Admin-Token: SEU_TOKEN"
```

### 2. Geração Gold e Reconciliação
Gera os indicadores da camada Gold e executa a auditoria de consistência:
```bash
# Gerar indicadores Gold mensais
curl -X POST "http://localhost:8000/admin/gerar/gold-mensal?ano=2026&mes=1" -H "X-Admin-Token: SEU_TOKEN"

# Executar reconciliação das despesas por secretaria
curl -X POST "http://localhost:8000/admin/gerar/reconciliacao?ano=2026&mes=1&modulo=despesa_secretaria" -H "X-Admin-Token: SEU_TOKEN"
```

### 3. Processando Novos Exercícios via CSV Ingestão
Caso queira importar dados históricos por arquivo CSV (ex: receitas de 2025):
```bash
# Importar CSV para a camada Bronze
curl -X POST "http://localhost:8000/admin/importar/receita-classificacao-csv?ano=2025&mes_inicial=1&mes_final=12&granularidade=anual" \
  -H "X-Admin-Token: SEU_TOKEN" \
  -F "file=@caminho/para/receitas-2025.csv"

# Processar as camadas completas (Silver -> Gold -> Reconciliação) em lote
curl -X POST "http://localhost:8000/admin/processar/ano?ano=2025" -H "X-Admin-Token: SEU_TOKEN"
```

---

## Níveis de Confiabilidade de Dados

Para dar total segurança à exibição de dados e evitar falsas conclusões:
- **`consolidado`**: Indica que a coleta está completa e reconciliada com o balancete anual oficial.
- **`parcial`**: Indica que os dados ainda estão sendo coletados no mês corrente. Os valores são exibidos como "valores coletados" e não como totais finais.
- **`inseguro_para_soma`**: Atribuído a fontes onde a agregação simples geraria contagem dupla.

*Valores nulos são renderizados na interface como `Sem dado` para evitar confusões de interpretação com `R$ 0,00`.*

---

## Roadmap de Desenvolvimento

- [ ] Detalhamento de gastos da Câmara Municipal (SAPL) individualizado por vereador.
- [ ] Exportação direta dos resultados de consultas em planilhas CSV.
- [ ] Painel estático publicado no GitHub Pages.
- [ ] Correção pela inflação (IPCA) para comparar mandatos.

---

## Licença

Distribuído sob a licença **MIT**. Veja o arquivo `LICENSE` para mais detalhes.
Copyright (c) 2026 Rodolfo Vinicius Cima Takemoto.
