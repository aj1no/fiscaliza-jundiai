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

O [site publicado](https://github.com/aj1no/fiscaliza-jundiai/tree/deploy/website/public) é estático. A rotina de coleta e conferência roda separadamente. O [manifesto da publicação](https://fiscalizajundiai.com.br/conferencia.json) informa as consultas, a cobertura e os hashes dos arquivos.

| Referência | Conteúdo |
| --- | --- |
| [deploy/website](https://github.com/aj1no/fiscaliza-jundiai/tree/deploy/website) | Pacote validado servido pelo Railway. Pode ser atualizado automaticamente. |
| [fiscaliza/niagara-rosada](https://github.com/aj1no/fiscaliza-jundiai/tree/fiscaliza/niagara-rosada) | Versão de referência do código Niagara, com rotinas de coleta e testes. Pode diferir da publicação atual. |
| [main](https://github.com/aj1no/fiscaliza-jundiai/tree/main) | Apresentação do projeto e código da arquitetura original. As [instruções de execução da versão original](https://github.com/aj1no/fiscaliza-jundiai/blob/83b64512442a7a4999f1ad9f05ef7ebb3d87881d/README.pt-br.md#como-rodar) se aplicam a esse código. |

### Abrir uma cópia do painel publicado

Com Git e Python 3 instalados, execute em uma pasta de trabalho. A cópia usa os dados já publicados, sem exigir credenciais de coleta.

```sh
git clone --depth 1 --single-branch --branch deploy/website https://github.com/aj1no/fiscaliza-jundiai.git fiscaliza-painel
cd fiscaliza-painel
python -m http.server 8080 --bind 127.0.0.1 --directory public
```

Abra [localhost na porta 8080](http://127.0.0.1:8080/). Para encerrar, pressione Ctrl+C.

[Contribuições](CONTRIBUTING.md) · [Segurança](SECURITY.md) · [Licença MIT](LICENSE)
