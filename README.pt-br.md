# Fiscaliza Jundiaí

*[Read in English](README.md)*

[![Python](https://img.shields.io/badge/Python-3.11-3776AB?style=flat-square&logo=python&logoColor=white)](https://www.python.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-0.110.0-009688?style=flat-square&logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![Docker](https://img.shields.io/badge/Docker-compose-2496ED?style=flat-square&logo=docker&logoColor=white)](https://www.docker.com/)
[![SQLite](https://img.shields.io/badge/SQLite-FTS5-003B57?style=flat-square&logo=sqlite&logoColor=white)](https://www.sqlite.org/)
[![License MIT](https://img.shields.io/badge/License-MIT-green?style=flat-square)](LICENSE)
[![CI](https://img.shields.io/github/actions/workflow/status/aj1no/fiscaliza-jundiai/ci.yml?branch=main&label=CI&style=flat-square)](https://github.com/aj1no/fiscaliza-jundiai/actions)

[**Metodologia de análise**](docs/metodologia.md) · [Conferência das contas](docs/conferencia.md) · [Como preparar a versão estática](docs/pre-publicacao.md)

Quanto de cada R$ 100 pagos pela Prefeitura vai para a saúde? Como dois vereadores votaram nos mesmos projetos? O Fiscaliza Jundiaí reúne registros públicos para responder a essas perguntas e mostrar onde conferir cada resposta. É uma iniciativa independente, sem vínculo com a Prefeitura ou a Câmara.

![Fiscaliza Jundiaí com as abas Prefeitura, Entidades, Gestão e Câmara](docs/assets/painel.png)

| Destino de cada R$ 100 | Gestão em modo escuro | Conferência das fontes |
| --- | --- | --- |
| ![Pagamentos por área e percentuais](docs/assets/pagamentos.png) | ![Promessas, planejamento e emendas](docs/assets/gestao.png) | ![Datas de consulta e cobertura](docs/assets/fontes.png) |

*Capturas da prévia local de 27/12/2026. Cada fonte cobre um período próprio. Consulte **Fontes** no rodapé para ver as datas e os documentos oficiais.*

## Como ler os resultados

- **Prefeitura** · O gráfico divide o que foi pago a cada área pelo total pago no período. [Como refazer o cálculo](docs/metodologia.md#para-onde-foi-o-dinheiro)
- **Entidades** · Os pagamentos da administração indireta ficam separados das contas da Prefeitura. [Cobertura e meses disponíveis](docs/entidades.md)
- **Gestão** · Acompanhe o plano de governo, as metas do orçamento e o caminho das emendas. O crédito em conta, por si só, não comprova a entrega. [Critérios de análise](docs/metodologia.md#como-seguimos-emendas-e-repasses)
- **Câmara** · Compare projetos em que os dois vereadores votaram Sim ou Não e confira as fichas oficiais. [Autoria, comissões e votação](docs/vereadores.md)

## Duas formas de consultar os dados

A [API e o painel local](docs/arquitetura.md) usam o banco SQLite gerado pela coleta. A [prévia estática](docs/pre-publicacao.md) das imagens exige também um HTML de trabalho com os dados da consulta. O banco, o HTML local e as respostas brutas ficam fora do repositório. Clonar o código não reproduz automaticamente os valores históricos das capturas.

Para testar as regras de análise na raiz do repositório, use Python 3.11 ou superior.

```bash
python -m pip install -r backend/requirements.txt
python -m unittest discover -s scripts
```

## Tecnologias Utilizadas

- **Coleta e tratamento**: Python 3.11, linha de comando (`app.cli`), execução manual no GitHub Actions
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

A licença do código não abrange automaticamente as fotos da Câmara e o plano da candidatura obtido no TSE. Consulte as condições das fontes antes de reutilizar esses materiais.
