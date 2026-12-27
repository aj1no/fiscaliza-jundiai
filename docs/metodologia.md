# Como analisamos os dados de Jundiaí

O Fiscaliza é uma iniciativa independente. Nosso objetivo é permitir que qualquer pessoa refaça uma conta, encontre o documento de origem e entenda até onde a evidência permite concluir. As regras de cálculo e comparação são determinísticas e dispensam serviços de IA.

**Para conferir um número**, abra **Fontes** no rodapé do painel e consulte **Datas e critérios de conferência**. Anote o órgão, o exercício, o período coberto e a etapa da despesa. Abra o link da fonte e repita esses filtros. A data em que consultamos um portal pode ser bem posterior ao último mês disponível.

## Para onde foi o dinheiro?

Usamos o [Portal da Transparência da Prefeitura](https://transparencia.jundiai.sp.gov.br/) e o [portal da Câmara](https://transparencia.jundiai.sp.leg.br/). Comparamos as linhas de despesas por secretaria ou ação e os totais correspondentes em centavos. Na receita, separamos previsão de arrecadação. Somar uma classificação às suas subdivisões contaria o mesmo dinheiro duas vezes.

| Etapa | O que ela indica |
| --- | --- |
| Empenhado | O órgão reservou parte do orçamento para a despesa. |
| Liquidado | O órgão reconheceu o direito do credor após verificar a documentação. |
| Pago | O órgão registrou o pagamento. |

Essas etapas podem descrever a mesma despesa. Somá-las inflaria o gasto. O gráfico de destino do dinheiro usa os **pagamentos** do órgão e do período selecionados.

**Participação da área = valor pago à área ÷ total pago × 100.** Com total zero, a participação fica indefinida.

Por exemplo, se Saúde recebeu R$ 3.040 de um total de R$ 10.000, a divisão dá 0,304. Isso equivale a **30,4%** ou **R$ 30,40 de cada R$ 100**. Os valores de partida são ilustrativos. Na [captura do gráfico](assets/pagamentos.png), a legenda mostra centavos e as fatias mostram percentuais arredondados. Por isso, a soma visual pode diferir ligeiramente de 100%. Ao abrir “Outros”, as áreas menores continuam referidas ao total geral.

Veja a [conferência financeira](conferencia.md), o [comparador do Portal](../scripts/conferir_portal.py) e os [cálculos do gráfico](../frontend/contas.js).

## Como tratamos as entidades municipais?

Mantemos os valores de cada entidade separados dos da Prefeitura. Uma transferência a uma entidade e a despesa que ela paga com esse dinheiro poderiam aparecer duas vezes em uma soma direta. Para as séries mensais do [TCESP](https://transparencia.tce.sp.gov.br/apis), usamos os registros de valor pago do mês informado. A DAE, a CIJUN e o acervo da FUMAS têm consultas próprias. Um mês sem dados disponíveis permanece uma lacuna. Consulte a [cobertura por entidade](entidades.md).

## Como seguimos emendas e repasses?

Distinguimos a destinação anunciada, a ordem de transferência, o crédito em conta, o pagamento ao fornecedor e a entrega. Cada etapa precisa de evidência própria.

- **Receita municipal.** Selecionamos as transferências correntes e de capital, grupos 17 e 24, e conferimos as linhas detalhadas contra os totais da fonte. As emendas podem já estar incluídas nesses valores.
- **Emendas estaduais.** Filtramos o beneficiário pelo CNPJ da Prefeitura no [portal paulista](https://www.transparencia.sp.gov.br/). Para relacionar uma publicação, buscamos o número completo da emenda, o exercício e o valor pago. Quando a identificação é ambígua, a relação fica sem confirmação.
- **Emendas Pix.** No [Transferegov](https://api-publica.transferegov.gestao.gov.br/especiais/), acompanhamos o plano de ação. Para associar um crédito, verificamos conta, identificação do remetente, data e valor. Uma conta compartilhada ou mais de um candidato impede a confirmação automática. O crédito isolado não comprova a execução do objeto.

As regras de inclusão e as exceções estão nos scripts de [repasses](../scripts/repasses.py) e [transferências especiais](../scripts/emendas_pix.py).

## O que os documentos comprovam?

No catálogo, comparamos os campos de cada registro com a fonte e distinguimos linhas repetidas de registros distintos. Um contrato pode ter vários empenhos. Na [Imprensa Oficial](https://imprensaoficial.jundiai.sp.gov.br/), buscamos referências de processos, contratos e fornecedores no texto das páginas. Uma grafia parecida gera uma pista para revisão. Os dígitos verificadores de um CNPJ ajudam a detectar erros de digitação, mas não provam a identidade de quem recebeu um pagamento.

Uma publicação pode documentar um contrato sem detalhar todas as parcelas. A ausência de correspondência pode resultar de cobertura incompleta ou falha de extração. Sozinha, ela não demonstra irregularidade.

Veja a [conferência do catálogo](../scripts/conferir_registros.py), o [cruzamento com a imprensa](cruzamento-imprensa.md) e o [piloto de CNPJ](conferencia-cnpj.md).

## Como comparamos vereadores?

Usamos as [fichas da Câmara](https://jundiai.sp.leg.br/vereadores/por-ordem-alfabetica) e os [registros do SAPL](https://sapl.jundiai.sp.leg.br/). O recorte de projetos e pedidos desta versão vai de 01/01/2025 a 24/12/2026. A contagem de autoria principal separa coautorias. Uma lei vinculada indica um vínculo no cadastro. Para saber se foi executada, é preciso procurar outras evidências.

1. Selecionamos votações nominais da matéria principal de PLs e PLCs aprovados ou rejeitados, pelo ano da votação. Excluímos emendas, vetos e adiamentos.
2. Mantemos os projetos em que os dois vereadores votaram “Sim” ou “Não”. Ausência, abstenção, presidência e falta de registro ficam fora do denominador.
3. Dividimos o número de votos iguais pelo total comparável. Se houve 12 projetos, dois sem voto comparável e oito coincidências nos dez restantes, o resultado é **8 de 10, ou 80%**. Sem votos comparáveis, não há percentual a interpretar.

O filtro **Com Sim e Não** exige votos nos dois sentidos no plenário. Ele ajuda a perceber o efeito de decisões unânimes. A concordância descreve os projetos observados e pode variar bastante em amostras pequenas. Os temas vêm da ementa e são estimativas. Os resumos e as categorias não atribuem nota de qualidade, intenção ou impacto ao vereador. A chamada de abertura registra presença naquele momento.

Consulte os [critérios dos perfis](vereadores.md) e a [implementação da comparação](../frontend/vereadores.js).

## Como acompanhamos promessas?

Partimos do [plano da candidatura registrado no TSE](https://dadosabertos.tse.jus.br/dataset/candidatos-2024). Os trechos indexados facilitam a busca e podem dividir ou repetir uma proposta. Por isso, contar trechos não produz um total de promessas.

O [PPA 2026–2029](https://transparencia.jundiai.sp.gov.br/wp-content/uploads/PPA_LEI-N-10.423-DE-05-DE-NOVEMBRO-DE-2025.pdf) traz programas e metas para quatro anos. A LDO orienta as prioridades anuais e a LOA estima receitas e autoriza despesas. O período do PPA difere do mandato de 2025–2028. Para cada caso analisado, separamos proposta, previsão e evidência de entrega. A vinculação exige revisão humana. Falta de comprovação deixa a questão em aberto. Veja a [indexação dos planos](../scripts/planos.py).

## Como conferir a versão e pedir uma correção?

A rotina local guarda as respostas originais separadamente. O SHA-256 permite comparar os bytes de um arquivo com a cópia consultada. Ele não certifica a exatidão da fonte. Uma nova consulta pode encontrar dados retificados.

A [preparação do pacote estático](pre-publicacao.md) bloqueia a geração se uma das cinco verificações principais estiver pendente ou fora da janela de 48 horas. Esse prazo mede a idade da consulta. O catálogo, as votações e as demais séries mantêm seus próprios períodos. O painel estático só incorpora mudanças quando geramos outra versão.

Para indicar uma divergência, [abra uma ocorrência](https://github.com/aj1no/fiscaliza-jundiai/issues/new) com a tela, o órgão, o período, a data de consulta, os filtros, o resultado observado e o link oficial. Evite enviar dados pessoais, credenciais ou arquivos brutos.
