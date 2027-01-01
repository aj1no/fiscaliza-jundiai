# Como o Fiscaliza analisa os dados

[Voltar à apresentação](../README.md) · [Abrir as fontes no painel](https://fiscalizajundiai.com.br/#fontes)

## Como refazer uma conta

Escolha o órgão e o exercício. Confira o período disponível, a etapa da despesa e os filtros da consulta original. Ao abrir **Conferir com o portal**, procure a mesma classificação na fonte indicada. O [manifesto da versão atual](https://fiscalizajundiai.com.br/conferencia.json) registra a geração do painel e as datas de consulta.

**Exemplo ilustrativo.** Se um órgão pagou R$ 1.000 no período e R$ 300 foram destinados à saúde, a participação é de 300 ÷ 1.000 × 100 = 30%. No gráfico, a saúde recebe R$ 30 de cada R$ 100. O cálculo usa o total pago pelo órgão no período selecionado. Arredondamentos na tela podem alterar a soma das parcelas exibidas.

## Da publicação oficial ao gráfico

1. **Coleta.** As rotinas consultam serviços de dados, tabelas e documentos oficiais. Cada fonte tem seu próprio período de cobertura. O painel registra a data de consulta e referências para reencontrar os documentos.
2. **Organização.** O tratamento separa órgão, ano, classificação e etapa da despesa. Os cálculos usam centavos. Linhas de total e seus componentes são tratados separadamente para evitar dupla contagem.
3. **Conferência.** As rotinas verificam a composição das linhas e comparam somas por área e por ação. A reconstrução usa cópias das respostas guardadas na coleta. Se uma verificação obrigatória falhar, a publicação pode ficar na última versão válida.
4. **Publicação.** O site recebe arquivos estáticos. O manifesto informa os códigos SHA-256 para conferir se os arquivos correspondem à versão publicada. Uma coincidência de arquivos comprova sua integridade, sem garantir que a fonte original esteja completa.

## Receitas e pagamentos

| Etapa | Significado no painel |
| --- | --- |
| Previsto | Estimativa do que o órgão espera arrecadar. |
| Arrecadado | Receita registrada no período. |
| Empenhado | Reserva de orçamento para uma despesa. |
| Liquidado | Reconhecimento do valor devido após conferência. |
| Pago | Pagamento registrado pelo órgão. |

Somar empenhado, liquidado e pago contaria a mesma despesa mais de uma vez. A diferença entre receitas e pagamentos parciais também é insuficiente para calcular o saldo em caixa.

Na [Prefeitura](https://transparencia.jundiai.sp.gov.br/), usamos a receita orçamentária. Na [Câmara](https://transparencia.jundiai.sp.leg.br/), os balanços de 2021 e 2022 informam transferências financeiras recebidas. Desde 2023, usamos o total geral das receitas. A mudança de definição limita a comparação entre esses períodos.

A partir de 2027, cada órgão abre seu exercício separadamente quando há receita publicada e execução da despesa conferida por área e por ação. Se houver apenas previsão orçamentária ou faltarem dados, o painel mantém o último exercício disponível. A comparação do ano em andamento usa janeiro até o último mês encerrado nos dois anos, em valores nominais. A variação é a diferença dividida pela base anterior e multiplicada por 100. Com base zero, não exibimos variação percentual.

### Inflação e séries históricas

Em **Gestão → Jundiaí ao longo do tempo**, a série da Prefeitura começa em 2003. A comparação em reais de 2025 usa os números-índice mensais do [IPCA do IBGE, tabela 1737](https://sidra.ibge.gov.br/tabela/1737). Para cada ano completo, calculamos a média dos 12 índices mensais.

**Total corrigido = total original × média do índice em 2025 ÷ média do índice no ano de origem.**

Essa é uma aproximação anual porque receitas e pagamentos ocorrem ao longo dos meses. A opção **Valor original** mostra os valores da época. Períodos parciais ficam fora das comparações entre anos completos.

## Entidades, emendas e repasses

As entidades municipais aparecem separadas da administração direta. Nas séries do [TCESP](https://transparencia.tce.sp.gov.br/), o painel soma os registros de valor pago pelo mês informado. O último mês publicado varia por entidade. Antes de somar contas de órgãos diferentes, verifique se houve transferências entre eles.

Para emendas estaduais, consultamos o [Portal da Transparência de São Paulo](https://www.transparencia.sp.gov.br/) e verificamos o beneficiário. Para transferências especiais, também chamadas de emendas Pix, consultamos o [Transferegov](https://api-publica.transferegov.gestao.gov.br/especiais/). Identificamos plano, origem, destinação e registros disponíveis de execução. O crédito em conta, por si só, não comprova a realização de uma obra ou serviço.

## Imprensa Oficial e documentos

O catálogo permite filtrar registros por fonte, ano e tipo. Um contrato pode ter vários empenhos. O agrupamento visual permite consultar cada registro sem confundir o número de contratos com o número de pagamentos.

A rotina procura no texto da [Imprensa Oficial](https://imprensaoficial.jundiai.sp.gov.br/) referências como processo, exercício, valor e fornecedor. Validar os dígitos de um CNPJ ajuda a detectar erros de digitação. Grafias parecidas exigem revisão. Um PDF digitalizado ou um período incompleto pode impedir a localização de uma publicação. A ausência de correspondência, isoladamente, não demonstra irregularidade.

## Câmara e comparação de votos

As [fichas da Câmara](https://jundiai.sp.leg.br/vereadores/por-ordem-alfabetica) e o [SAPL](https://sapl.jundiai.sp.leg.br/) fundamentam os perfis. A primeira autoria e a coautoria são tratadas separadamente. O resumo ajuda a entender a proposta. O texto original e a tramitação ficam no link do projeto.

Na comparação, selecionamos votações nominais da matéria principal de projetos de lei e projetos de lei complementar aprovados ou rejeitados. Consideramos o ano da votação. Excluímos emendas, vetos e adiamentos. Para cada par de vereadores, entram apenas as votações em que ambos registraram “Sim” ou “Não”.

Se os dois participaram de 10 votações comparáveis e votaram da mesma forma em 8, a concordância foi de 80%. Ausência, abstenção, exercício da presidência sem voto e falta de registro ficam fora da base. O filtro **Com Sim e Não** destaca votações com divergência no plenário. A amostra, a classificação temática e a presença de decisões unânimes afetam a interpretação.

## Gestão e compromissos

O plano de governo registra propostas. O PPA organiza programas e metas para quatro anos, a LDO orienta prioridades e a LOA estima receitas e autoriza despesas. O [PPA 2026–2029](https://transparencia.jundiai.sp.gov.br/wp-content/uploads/PPA_LEI-N-10.423-DE-05-DE-NOVEMBRO-DE-2025.pdf) tem datas diferentes do mandato de 2025–2028. Avaliamos separadamente a proposta, a previsão orçamentária e a evidência de entrega. A associação entre elas exige revisão humana.

## Correções e limites

Um órgão pode retificar dados já publicados. Para [pedir uma revisão](https://github.com/aj1no/fiscaliza-jundiai/issues/new), informe a fonte, a data, os filtros e o resultado observado. Preserve os dados pessoais ao enviar capturas de tela.
