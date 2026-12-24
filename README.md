# Fiscaliza Jundiaí

*[Ler em Português](README.pt-br.md)*

[![Python](https://img.shields.io/badge/Python-3.11-3776AB?style=flat-square&logo=python&logoColor=white)](https://www.python.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-0.110.0-009688?style=flat-square&logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![Docker](https://img.shields.io/badge/Docker-compose-2496ED?style=flat-square&logo=docker&logoColor=white)](https://www.docker.com/)
[![SQLite](https://img.shields.io/badge/SQLite-FTS5-003B57?style=flat-square&logo=sqlite&logoColor=white)](https://www.sqlite.org/)
[![License MIT](https://img.shields.io/badge/License-MIT-green?style=flat-square)](LICENSE)
[![CI](https://img.shields.io/github/actions/workflow/status/aj1no/fiscaliza-jundiai/ci.yml?branch=main&label=CI&style=flat-square)](https://github.com/aj1no/fiscaliza-jundiai/actions)

A public transparency dashboard and data pipeline to collect, organize, search, and analyze official data from Jundiaí/SP (Brazil).

> **Disclaimer**: This is an independent citizen-interest project with no official institutional ties to the City Hall or City Council.

---

## The Problem We Solve

Accessing public accounts and official publications at the municipal level is often a fragmented and tedious process:
- Official gazettes (Imprensa Oficial) are distributed as raw, unindexed PDFs.
- Financial figures from the Transparency Portal are divided into separate portals, paginated lists, or nested structures that make overall aggregation highly complex.
- Calculating simple totals (like total revenue vs. total department expenses) can lead to double-counting errors due to hierarchical budget classification codes.

**Fiscaliza Jundiaí** solves this by providing an automated pipeline that ingests, cleans, validates, and consolidates municipal documents and financial data, displaying them in a unified analytical dashboard.

---

## Core Features

- **Document Collection**: Automated and manual indexing of official gazettes, plenary session summaries, and transparency records.
- **Unified Text Search**: Full-text search engine across PDF, HTML, JSON, and CSV records.
- **Reliability Checks**: Strict data classification rules (`consolidado`, `parcial`, `inseguro_para_soma`) to prevent displaying partial collections as consolidated annual totals.
- **Financial Reconciliation**: Automated reconciliation job verifying monthly sum aggregates against official yearly balance statements.
- **Lightweight by Design**: A single SQLite file, no database server and no queues. PDFs are not stored: only per-page text, hash and official link are kept.
- **Comparison Across Mayoral Terms**: Every document and indicator is linked to its term of office by date.

---

## Dashboard Preview

Here are some screenshots of the dashboard interface (available in [docs/assets/](docs/assets/)):

| Financial Overview | Department Rankings | Data Reliability Status |
| :---: | :---: | :---: |
| ![Financial Dashboard](docs/assets/dashboard-financeiro.png) | ![Ranking Secretarias](docs/assets/ranking-secretarias.png) | ![Reliability Summary](docs/assets/resumo-confiabilidade.png) |

---

## Data Architecture

The system processes public records through a highly structured, auditable **Layered Data Architecture**:

```
[RAW / Bronze] ──► [Silver / Prata] ──► [Gold / Ouro] ──► [Reconciliation] ──► [Dashboard]
```

1. **RAW / Bronze Layer**: Stores raw API responses and downloaded documents in `raw_portal_responses` with metadata (HTTP status, hash, file path) before any modification. This ensures full auditing capabilities.
2. **Silver / Prata Layer**: Cleans, parses, and normalizes raw structures into normalized relational tables (`despesas_normalizadas`, `receitas_normalizadas`).
3. **Gold / Ouro Layer**: Computes monthly and annual financial metrics, keeping observed values separated from official total indicators.
4. **Reconciliation**: Automatically compares monthly aggregated sums against official annual totals, computing accuracy statuses (`reconciliado`, `divergente`, `parcial`).

---

## Tech Stack

- **Collection and processing**: Python 3.11 command line (`app.cli`), scheduled by GitHub Actions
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
- [ ] Database migration tracking using Alembic.
- [ ] Refined natural language query parsing.

---

## License

Distributed under the **MIT License**. See `LICENSE` for details.
Copyright (c) 2026 Rodolfo Vinicius Cima Takemoto.
