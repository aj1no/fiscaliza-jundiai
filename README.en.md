# Fiscaliza Jundiaí

[Open the dashboard](https://fiscalizajundiai.com.br/) · [Português](README.md) · [Methodology in Portuguese](docs/metodologia.md)

Fiscaliza Jundiaí is an independent civic project covering public spending and legislative activity in Jundiaí, São Paulo, Brazil. It has no affiliation with the municipal government or city council.

[![The Fiscaliza dashboard and the four main sections](docs/assets/painel.png)](https://fiscalizajundiai.com.br/)

## Explore the city

- **[Prefeitura](https://fiscalizajundiai.com.br/)** shows city revenue, payments and how each R$100 was spent.
- **[Entidades](https://fiscalizajundiai.com.br/#entidades)** covers municipal entities separately. Reporting periods vary by source.
- **[Gestão](https://fiscalizajundiai.com.br/#gestao)** covers government commitments, budget plans, transfers and historical comparisons.
- **[Câmara](https://fiscalizajundiai.com.br/#vereadores)** shows council finances, bills, committees and comparable roll-call votes.
- **[Fontes](https://fiscalizajundiai.com.br/#fontes)** lists public records and verification dates. The last retrieval date may be later than the last month of available data.

## Repository guide

The **main** branch contains the current [frontend](frontend/), [backend](backend/) and [verification scripts](scripts/). Follow the [local preview instructions](README.md#testar-o-código-atual-com-dados-públicos) to use published data without a private database.

The [deployment branch](https://github.com/aj1no/fiscaliza-jundiai/tree/deploy/website) contains the static site and its [verification manifest](https://fiscalizajundiai.com.br/conferencia.json). Production collection runs separately. The [previous version](https://github.com/aj1no/fiscaliza-jundiai/tree/6e04b96261b4e1e91623a70fe09a2ee05e09f2cf) remains available in Git history.

To [report a discrepancy](https://github.com/aj1no/fiscaliza-jundiai/issues/new), include the organization, period, filters and official source. Please omit private information.

[MIT license](LICENSE)
