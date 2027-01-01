# Fiscaliza Jundiaí

[**Abrir o painel**](https://fiscalizajundiai.com.br/) · [Fontes oficiais](https://fiscalizajundiai.com.br/#fontes) · [Metodologia](docs/metodologia.md) · [English](README.en.md)

**De cada R$ 100 pagos pela Prefeitura, quanto foi para a saúde? Como dois vereadores votaram sobre um mesmo projeto?** O Fiscaliza reúne dados públicos de Jundiaí (SP) para que você possa responder a essas perguntas e conferir os registros de origem.

[![Fiscaliza Jundiaí — página inicial com os mascotes, a Ponte Torta e o painel de contas](docs/assets/painel.png)](https://fiscalizajundiai.com.br/)

Iniciativa independente de fiscalização cidadã, sem vínculo com a Prefeitura ou a Câmara Municipal.

## Por onde começar

| Se você quer… | Abra |
| --- | --- |
| Entender quanto entrou e quanto foi pago | **[Prefeitura](https://fiscalizajundiai.com.br/)**. Escolha o ano e alterne entre o valor pago e a divisão de cada R$ 100. |
| Consultar a DAE, a TVTEC e outras entidades | **[Entidades](https://fiscalizajundiai.com.br/#entidades)**. Cada instituição tem contas e períodos próprios. |
| Acompanhar promessas, orçamento e emendas Pix | **[Gestão](https://fiscalizajundiai.com.br/#gestao)**. Veja também a evolução das contas da cidade desde 2003. |
| Comparar votações ou consultar os gastos do Legislativo | **[Câmara](https://fiscalizajundiai.com.br/#vereadores)**. Entre em Panorama ou abra a ficha de um vereador. |
| Encontrar um documento ou conferir um número | **[Fontes](https://fiscalizajundiai.com.br/#fontes)**, no rodapé. Filtre por fonte, ano e tipo de documento. |

| Pagamentos por área | Gestão municipal | Câmara Municipal |
| :---: | :---: | :---: |
| ![Gráfico do destino de cada R$ 100](docs/assets/pagamentos.png) | ![Planos, promessas e repasses no tema escuro](docs/assets/gestao.png) | ![Mesa Diretora e acesso aos perfis parlamentares](docs/assets/camara.png) |

*Capturas da [versão de 1º de janeiro de 2027](https://github.com/aj1no/fiscaliza-jundiai/tree/350bd6823f7635b6b81dd13746ad9984ea00bbba/public). Os valores e os períodos disponíveis podem mudar.*

## Como conferir os dados

1. Anote o órgão, o ano e a etapa da despesa. **Empenhado**, **liquidado** e **pago** são etapas diferentes da mesma despesa.
2. Abra **Conferir com o portal** e repita os filtros na fonte indicada. Um valor parcial pode cobrir apenas parte do ano.
3. Confira a data da consulta em **Fontes**. A data em que o painel consultou o portal pode ser posterior ao último mês publicado pelo órgão.

A [metodologia](docs/metodologia.md) explica os cálculos em centavos, a correção pelo IPCA, os critérios das comparações de votos e os limites do cruzamento com a Imprensa Oficial.

**Encontrou uma divergência?** [Informe o problema](https://github.com/aj1no/fiscaliza-jundiai/issues/new) com o órgão, o período, os filtros, o valor observado e o link oficial. O relato será público. Remova dados pessoais e credenciais.

## Para quem desenvolve

A branch **main** reúne o código do Fiscaliza Jundiaí, com a interface Niagara Rosada, os coletores, as verificações e a documentação. O painel usa HTML, CSS e JavaScript. O processamento dos dados usa Python e SQLite.

| Onde consultar | Conteúdo |
| --- | --- |
| [Interface](frontend/) | Gráficos, navegação, perfis, histórico e documentos. |
| [Backend](backend/) | API FastAPI, coleta e organização dos dados. |
| [Rotinas](scripts/) | Conferência, comparação de exercícios, cruzamento de registros e geração dos arquivos estáticos. |
| [Versão publicada](https://github.com/aj1no/fiscaliza-jundiai/tree/deploy/website/public) | Arquivos entregues pelo Railway. O [manifesto](https://fiscalizajundiai.com.br/conferencia.json) identifica a versão e a cobertura das consultas. |

### Testar o código atual com dados públicos

Com Git e Python 3.11 ou superior, execute na raiz do repositório clonado. O primeiro comando baixa apenas a versão publicada mais recente dessa branch. A prévia usa o código local e os dados da publicação, sem acesso ao banco privado. A geração da prévia não publica nada.

```sh
git fetch --depth=1 origin deploy/website:refs/remotes/origin/deploy/website
python scripts/previa.py
python -m http.server 8080 --bind 127.0.0.1 --directory build/previa
```

Abra [a prévia na porta 8080](http://127.0.0.1:8080/). Para encerrar, pressione Ctrl+C. Após alterar a interface, gere a prévia novamente.

### Executar os testes

Em um ambiente virtual, instale as dependências e rode as duas suítes.

```sh
python -m pip install -r backend/requirements.txt
python -m unittest discover -s scripts
cd backend
python -m unittest discover -s tests
```

### Publicação e histórico

A [automação de testes](.github/workflows/ci.yml) verifica o código. A coleta de produção roda separadamente em ambiente privado, com as evidências originais e as credenciais de publicação. Só o pacote validado segue para a branch de distribuição. Uma mudança na main precisa ser incorporada à rotina de publicação para aparecer no site.

- [Arquitetura e coleta local](docs/arquitetura.md) · [Conferência dos valores](docs/conferencia.md) · [Geração do pacote](docs/pre-publicacao.md)
- [Histórico anterior à integração](https://github.com/aj1no/fiscaliza-jundiai/tree/6e04b96261b4e1e91623a70fe09a2ee05e09f2cf) · [Primeira versão pública Niagara](https://github.com/aj1no/fiscaliza-jundiai/tree/6cf88654822d9e18bead76533b871e5a0b7475ef)

[Contribuições](CONTRIBUTING.md) · [Segurança](SECURITY.md) · [Licença MIT](LICENSE)
