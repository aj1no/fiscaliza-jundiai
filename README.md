# Fiscaliza Jundiaí

[Open the dashboard](https://fiscalizajundiai.com.br/) · [Português](README.pt-br.md) · [Methodology in Portuguese](docs/metodologia.md)

Fiscaliza Jundiaí is an independent civic project covering public spending and legislative activity in Jundiaí, São Paulo, Brazil. It has no affiliation with the municipal government or city council.

[![The Fiscaliza dashboard and the four main sections](docs/assets/painel.png)](https://fiscalizajundiai.com.br/)

## Explore the city

- **[Prefeitura](https://fiscalizajundiai.com.br/)** shows city revenue, payments and how each R$ 100 was spent.
- **[Entidades](https://fiscalizajundiai.com.br/#entidades)** covers municipal entities separately. Reporting periods vary by source.
- **[Gestão](https://fiscalizajundiai.com.br/#gestao)** covers government commitments, budget plans, transfers and historical comparisons.
- **[Câmara](https://fiscalizajundiai.com.br/#vereadores)** shows council finances, bills, committees and comparable roll-call votes.
- **[Fontes](https://fiscalizajundiai.com.br/#fontes)** lists public records and verification dates. The last retrieval date may be later than the last month of available data.

| Payments by department | City planning | City council |
| :---: | :---: | :---: |
| ![Share of each R$ 100 paid by the city](docs/assets/pagamentos.png) | ![Plans and transfers in dark mode](docs/assets/gestao.png) | ![Council leadership and member profiles](docs/assets/camara.png) |

*Screenshots from the [January 1, 2027 release](https://github.com/aj1no/fiscaliza-jundiai/tree/350bd6823f7635b6b81dd13746ad9984ea00bbba/public). Coverage varies by source.*

## Automated checks

The [source panel](https://fiscalizajundiai.com.br/#fontes) shows coverage and recent changes. The [public works pilot](https://fiscalizajundiai.com.br/#obras) links two health projects to contracts and potential payments. See the [audit method and limitations](docs/conferencia.md). Run `python scripts/auditar_publicado.py` to compare the live files with the deployment manifest. This requires Git and curl.

## Verify a figure

1. Identify the agency, fiscal year and spending stage. A budget commitment, a verified liability and a payment represent different stages of a single expense.
2. Choose **Conferir com o portal** and apply the same filters to the official records.
3. Open **Fontes** in the footer to check the reporting period and retrieval date. The latest retrieval may include only part of the year.

The [methodology in Portuguese](docs/metodologia.md) explains how we reconcile amounts in cents, adjust historical values for inflation and compare council votes. To [report a discrepancy](https://github.com/aj1no/fiscaliza-jundiai/issues/new), include the agency, period, filters, observed value and source link. Remove personal information and credentials before posting.

## Repository guide

The **main** branch contains the [Niagara Rosada interface](frontend/), [Python and SQLite backend](backend/), [collectors and validation scripts](scripts/) and documentation. The [deployment branch](https://github.com/aj1no/fiscaliza-jundiai/tree/deploy/website) contains the static site served by Railway. Its [manifest](https://fiscalizajundiai.com.br/conferencia.json) records coverage, retrieval times and file hashes.

### Preview the dashboard

Run these commands at the root of a clone with Git and Python 3.11 or later. The preview combines your local interface with published data and requires no private credentials.

```sh
git fetch --depth=1 origin deploy/website:refs/remotes/origin/deploy/website
python scripts/previa.py
python -m http.server 8080 --bind 127.0.0.1 --directory build/previa
```

Open [the local preview](http://127.0.0.1:8080/). Press Ctrl+C to stop the server. Rebuild the preview after editing the interface.

### Run the tests

In a Python virtual environment, install the dependencies and run both test suites.

```sh
python -m pip install -r backend/requirements.txt
python -m unittest discover -s scripts
cd backend
python -m unittest discover -s tests
```

### Publication and history

[Continuous integration](.github/workflows/ci.yml) checks the code. Production collection runs separately in a private environment. Only validated files go to the deployment branch. Changes to main reach the public site through that publication process.

- [Architecture](docs/arquitetura.md) · [Reconciliation](docs/conferencia.md) · [Packaging](docs/pre-publicacao.md) (in Portuguese)
- [Before integration](https://github.com/aj1no/fiscaliza-jundiai/tree/6e04b96261b4e1e91623a70fe09a2ee05e09f2cf) · [Original Niagara release](https://github.com/aj1no/fiscaliza-jundiai/tree/6cf88654822d9e18bead76533b871e5a0b7475ef)

[Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [MIT license](LICENSE)
