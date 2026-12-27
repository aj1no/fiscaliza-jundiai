# Fiscaliza Jundiaí

*[Ler em Português](README.pt-br.md)*

[![Python](https://img.shields.io/badge/Python-3.11-3776AB?style=flat-square&logo=python&logoColor=white)](https://www.python.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-0.110.0-009688?style=flat-square&logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![Docker](https://img.shields.io/badge/Docker-compose-2496ED?style=flat-square&logo=docker&logoColor=white)](https://www.docker.com/)
[![SQLite](https://img.shields.io/badge/SQLite-FTS5-003B57?style=flat-square&logo=sqlite&logoColor=white)](https://www.sqlite.org/)
[![License MIT](https://img.shields.io/badge/License-MIT-green?style=flat-square)](LICENSE)
[![CI](https://img.shields.io/github/actions/workflow/status/aj1no/fiscaliza-jundiai/ci.yml?branch=main&label=CI&style=flat-square)](https://github.com/aj1no/fiscaliza-jundiai/actions)

[**Metodologia de análise em português**](docs/metodologia.md) · [Financial checks](docs/conferencia.md) · [Static build guide](docs/pre-publicacao.md)

How much of every R$ 100 paid by Jundiaí goes to health care? How did two council members vote on the same bills? This independent civic project connects municipal records to their official sources. It has no institutional affiliation with City Hall or the City Council.

![Fiscaliza Jundiaí desktop dashboard with four sections](docs/assets/painel.png)

| Spending per R$ 100 | City plans in dark mode | Source checks |
| --- | --- | --- |
| ![Payments by department](docs/assets/pagamentos.png) | ![Campaign pledges, budgets and grants](docs/assets/gestao.png) | ![Check dates and coverage](docs/assets/fontes.png) |

*Local preview captured on December 27, 2026. Open **Fontes** in the footer for each source’s reporting period and original documents.*

## Reading the analysis

- **Prefeitura** · Each share divides payments to a department by total payments for the same period. [Worked example](docs/metodologia.md#para-onde-foi-o-dinheiro)
- **Entidades** · [Municipal entities](docs/entidades.md) have separate accounts to avoid double counting.
- **Gestão** · Track campaign pledges, budget targets and grants. A bank credit alone cannot establish project delivery. [Transfer checks](docs/metodologia.md#como-seguimos-emendas-e-repasses)
- **Câmara** · Comparisons include bills where both members cast a yes or no vote. [Council data and coverage](docs/vereadores.md)

## Reproducing the analysis

The [local API and dashboard](docs/arquitetura.md) use a locally collected SQLite database. The [static preview](docs/pre-publicacao.md) also needs a working HTML snapshot. The database, raw responses and working snapshot are excluded from Git. A fresh clone cannot recreate the historical screenshot values on its own.

Run the analysis tests from the repository root with Python 3.11 or later.

```bash
python -m pip install -r backend/requirements.txt
python -m unittest discover -s scripts
```

## Tech Stack

- **Collection and processing**: Python 3.11 command line (`app.cli`), manual GitHub Actions workflow
- **API**: FastAPI, SQLAlchemy
- **Database**: SQLite with FTS5 full-text search
- **Frontend**: Vanilla HTML5, CSS3, JavaScript

---

## Collecting and Querying Data

Only Python 3.11+ is required (`pip install -r backend/requirements.txt`):
```bash
cd backend
python -m app.cli atualizar                          # daily routine: collect, process, report
python -m app.cli historico --desde 2025 --ate 2026  # past years; resumes where it stopped
python -m app.cli buscar "merenda escolar"             # text search, accent-insensitive
python -m app.cli buscar '"frase exata"' --mandato 2021-2024
```

The database lives in `backend/data/fiscaliza.db` and the quality report in `backend/data/relatorio.md`. Exit code 2 means there is something to look at.

The [collection workflow](.github/workflows/coleta.yml) runs this on GitHub Actions and stores the database in the `dados-latest` Release. It is manual for now; the daily schedule is commented out in the file.

---

## Running the Dashboard

### 1. Environment Setup
Copy the environment template file:
- **PowerShell**:
  ```powershell
  Copy-Item .env.example .env
  ```
- **Bash**:
  ```bash
  cp .env.example .env
  ```
Configure the variables inside `.env` (such as `ADMIN_TOKEN`).

### 2. Start Services
Build and launch the containers:
```bash
docker compose up --build -d
```

### 3. Check Health
Verify if the API and database are running correctly:
```bash
curl http://localhost:8000/health
```

### 4. Port Access
- **Frontend**: [http://localhost:8080](http://localhost:8080)
- **Backend API**: [http://localhost:8000](http://localhost:8000)
- **Swagger Documentation**: [http://localhost:8000/docs](http://localhost:8000/docs)

---

## Running Tests

Unit tests are written using the standard `unittest` library and run on an in-memory SQLite database to avoid side-effects.

### Inside Docker (Recommended)
```bash
docker compose exec backend python -m compileall -q app tests
docker compose exec backend python -m unittest discover -s tests
```

### Locally (Backend folder)
```bash
python -m compileall -q app tests
python -m unittest discover -s tests
```

---

## Administrative Operations & Data Ingestion

Administrative endpoints require the `X-Admin-Token` header containing your configured `ADMIN_TOKEN`.

### 1. Silver Normalization
Run the normalization job to parse Bronze data into Silver tables:
```bash
curl -X POST "http://localhost:8000/admin/normalizar/silver?limit=500" -H "X-Admin-Token: YOUR_TOKEN"
```

### 2. Gold Indicators & Reconciliation
Compute Gold metrics and verify reconciliation status:
```bash
# Generate monthly indicators
curl -X POST "http://localhost:8000/admin/gerar/gold-mensal?ano=2026&mes=1" -H "X-Admin-Token: YOUR_TOKEN"

# Reconcile department expenses
curl -X POST "http://localhost:8000/admin/gerar/reconciliacao?ano=2026&mes=1&modulo=despesa_secretaria" -H "X-Admin-Token: YOUR_TOKEN"
```

### 3. Importing New Years via CSV Ingestion
If you have a downloaded classification CSV for a previous year (e.g. 2025):
```bash
# Ingest raw CSV
curl -X POST "http://localhost:8000/admin/importar/receita-classificacao-csv?ano=2025&mes_inicial=1&mes_final=12&granularidade=anual" \
  -H "X-Admin-Token: YOUR_TOKEN" \
  -F "file=@path/to/receitas-2025.csv"

# Batch process Silver -> Gold -> Reconciliation for that year
curl -X POST "http://localhost:8000/admin/processar/ano?ano=2025" -H "X-Admin-Token: YOUR_TOKEN"
```

---

## Data Reliability Levels

To prevent misinterpreting incomplete datasets:
- **`consolidado`**: Complete collection matching official yearly total.
- **`parcial`**: Ongoing collection. Totais are displayed as "coletado" values, warning the user it's an incomplete period.
- **`inseguro_para_soma`**: Data source uses classifications that cannot be safely summed without risking double counting.

*Null values are rendered as `Sem dado` in the interface, avoiding automatic fallback to `R$ 0,00`.*

---

## Roadmap

- [ ] Interactive councilor expenditure detail tracker (Câmara Municipal).
- [ ] Export query results directly to CSV format.
- [ ] Static dashboard publication on GitHub Pages.
- [ ] Inflation adjustment for comparisons across terms.

---

## License

Distributed under the **MIT License**. See `LICENSE` for details.
Copyright (c) 2026 Rodolfo Vinicius Cima Takemoto.

The code license does not automatically cover City Council photographs or the candidate platform sourced from the electoral court. Check the original sources before reuse.
