# Vereadores de Jundiaí

O painel usa um recorte de 24/12/2026 da 19ª legislatura. Os dois primeiros anos vão de 01/01/2025 à data da consulta. O mandato termina em 2028. O seletor de ano das contas não altera o período dos perfis.

## Origem e atualização

- A [galeria oficial](https://jundiai.sp.leg.br/vereadores/por-ordem-alfabetica) publica os [parlamentares em exercício](https://sapl.jundiai.sp.leg.br/@@vereadores) e os [nomes parlamentares](https://sapl.jundiai.sp.leg.br/@@vereadores?op=init&num_legislatura_sel=19). Cada perfil tem um código de parlamentar e um código de autor diferente. As fotos em `frontend/vereadores/` são os arquivos da galeria, identificados pelo código do parlamentar.
- Em cada ficha pública, usamos o partido atual, os votos do mandato 19, o telefone do gabinete e o e-mail institucional. Os dados da ficha podem mudar. A [Mesa do biênio](https://sapl.jundiai.sp.leg.br/@@mesas/54) vale até 31/12/2026. A [nova Mesa](https://jundiai.sp.leg.br/imprensa/noticias/camara-elege-a-mesa-diretora-do-bienio-2027-2028) assume em 01/01/2027. Na próxima atualização, verificar novamente os mandatos em exercício, as substituições e o período da Mesa.
- Na seção de comissões, usamos as participações cujo período inclui 24/12/2026 e cruzamos os códigos com a [lista de comissões](https://sapl.jundiai.sp.leg.br/@@comissoes). Os cartões contam apenas as permanentes. As demais aparecem em separado, inclusive registros de recesso com períodos sobrepostos. Presença, votos e relatorias exigem outros registros.
- No [relatório por autor](https://sapl.jundiai.sp.leg.br/relatorios_administrativos/materiaAutor/materiaAutor_novo_index_html), selecionar o intervalo, um autor e os tipos 1 (PL) e 5 (PLC). Consultar primeira autoria e coautoria separadamente. Conferir a paginação e o total por autor. Não incluir emendas, substitutivos, indicações, moções, projetos de decreto, resoluções ou requerimentos. A ação da Mesa como órgão não entra na conta pessoal do presidente.
- Cruzar cada identificador com a [pesquisa de matérias](https://sapl.jundiai.sp.leg.br/consultas/materia/pesquisa_materias) por tipo e ano. A coluna de leis exige uma norma derivada pública. Um parecer favorável ou uma votação não bastam. A lei pode ter recebido alterações e vetos.
- O arquivo `frontend/mandatos.js` é estático. A revisão de cada perfil deve conferir o exemplo escolhido com a ficha do projeto e manter a pergunta de acompanhamento separada dos resultados. As fotos têm origem na Câmara. Antes de redistribuí-las fora da prévia local, conferir as condições de uso da fonte.

## Mesa Diretora

O seletor abre em 2027–2028 e permite consultar 2025–2026. Em `mandatos.js`, o campo `role` registra a composição de 2025–2026. A lista `electedBoard` registra os sete eleitos em 01/12/2026 pelo código do parlamentar, incluindo os três substitutos (2ª vice-presidente, 3º secretário e 4ª secretária). Até a posse em 01/01/2027, no horário de Brasília, os novos cargos aparecem como eleitos. A mudança de período reorganiza a lista e os cargos nos perfis, preservando a data de referência das comissões e dos projetos.

## Raio-X e comparação

O anel divide o número de votos iguais pelo número de projetos com Sim ou Não de ambos. As barras repetem o cálculo dentro de cada tema, com numerador e denominador à vista. Sem projetos comparáveis, o anel mostra um traço. O recorte “Com Sim e Não” exige pelo menos um voto em cada sentido entre os vereadores registrados, independentemente dos dois selecionados. Os botões de votos iguais e diferentes restringem os detalhes e preservam os denominadores das barras.

O seletor de tipo usa a ementa e o assunto para separar homenagens, datas e nomes, remuneração, tributos, orçamento, serviços e outros tipos. A classificação é aproximada. O placar de cada votação soma os registros Sim, Não e abstenção do painel. No conjunto atual, essas três contagens coincidiram com os totais do relatório nominal nas 441 votações. Repetir a conferência a cada nova coleta.

O recorte em `frontend/atividade.js` é estático. A chave de cada vereador é o código de parlamentar do SAPL. A ordem de `ids` define a posição em cada lista compactada de registros, independentemente da ordem escolhida para a Mesa. Conferir os 19 códigos antes de atualizar.

O comparador usa dois vereadores e apenas votações nominais da matéria principal de PL e PLC com aprovação ou rejeição. No recorte até 24/12/2026 são 441 votações de 441 projetos distintos. Conferir a unicidade por matéria ao atualizar. O ano do filtro é o da votação. Votos 0/0 e 1/1 são iguais, 0/1 e 1/0 são diferentes. Outros pares ficam sem comparação. O filtro de plenário dividido busca a presença de ambos os códigos na mesma votação entre os 19 parlamentares do painel.

O assunto vem do cadastro de projetos por identificador da matéria. Na ausência de um tema específico, o comparador procura termos na ementa e agrupa em “Outros assuntos” quando não encontra correspondência. Cada proposta recebe um tema estimado. Votos diferentes em uma proposta não indicam oposição geral ao tema. Para auditar, confira a data, o número e o turno no relatório nominal da Câmara.

- O [calendário](https://sapl.jundiai.sp.leg.br/consultas/sessao_plenaria) trouxe 79 sessões ordinárias em 2025–2026. Na chamada de abertura, 0 indica presença, 1 ausência justificada e 2 falta. O indicador não mede frequência integral.
- O [relatório nominal](https://sapl.jundiai.sp.leg.br/relatorios_administrativos/votacaoNominalMaterias/votacaoNominalMaterias_novo_index_html) trouxe 1.353 votações. Excluímos as duas sem nomes. Para as demais, os códigos de 0 a 5 significam sim, não, abstenção, ausência na votação, presidência e não informado. O vínculo usa o nome completo normalizado. Não inferir votos pelo placar.
- Pelo relatório de primeira autoria, foram 6.873 indicações e 311 requerimentos. O filtro de informação busca o início “Informações”. Para 74 bairros da camada LC_461-2008_bairros do [GeoJundiaí](https://geo.jundiai.sp.gov.br/), a correspondência é textual, com contexto adicional para nomes ambíguos. Não é geocodificação. Ementas com possíveis dados de contato ou identificadores foram substituídas por referência à fonte.
- As ementas dos 956 PLs e PLCs são indexadas por código da matéria. A lista simplifica alguns verbos iniciais, encurta textos longos e inclui paráfrases específicas. Conferir os textos originais e as exceções de `projectSummary` na atualização.
- Usamos a [folha de novembro de 2026](https://transparencia.jundiai.sp.leg.br/despesas/remuneracao-mensal-de-servidores-publicos/) pelo nome completo e apenas [adiantamentos](https://transparencia.jundiai.sp.leg.br/prestacao-de-contas/diarias-passagens-e-adiantamentos-2/) identificados em nome do vereador. Conferir recebido, utilizado e devolvido. Não inferir custo do gabinete.
- Os dados do [TSE de 2020](https://dadosabertos.tse.jus.br/dataset/candidatos-2020-subtemas) e [2024](https://dadosabertos.tse.jus.br/dataset/candidatos-2024) usam município, cargo e nome completo normalizado. Somar bens por sequência da candidatura, preservando valores ausentes. As [receitas eleitorais](https://dadosabertos.tse.jus.br/dataset/prestacao-de-contas-eleitorais-2024) foram agrupadas por origem, sem identificar doadores.

## Indicadores

A contagem abrange apenas quem estava em exercício na data da coleta. Há 956 identificadores distintos em primeira autoria, dos quais 922 são PLs e 34 são PLCs. Há 54 participações em coautoria, que não devem ser somadas aos 956. Um projeto pode ter mais de um coautor.

| Grupo | Primeira autoria | Com lei vinculada |
| --- | ---: | ---: |
| Regras e serviços | 642 | 127 |
| Nomes de vias e locais | 111 | 73 |
| Datas e eventos | 57 | 47 |
| Reconhecimentos | 49 | 11 |
| A revisar | 97 | 23 |
| Total | 956 | 281 |

Para cada vereador, a parcela é a quantidade do grupo dividida por todos os projetos em primeira autoria da pessoa. No panorama, usamos o total dos 19. A presença de lei vinculada é apurada separadamente, dentro de cada grupo. Não há peso nem pontuação por tipo de projeto. A contagem usa a data da apresentação. Foram 567 projetos apresentados em 2025 e 389 em 2026. Treze dos apresentados em 2026 têm número de 2025. O número de projetos reflete também as oportunidades e o tempo em exercício.

## Regras de triagem

Aplicar a sequência abaixo à ementa oficial. O primeiro teste positivo decide o grupo. Os códigos 0 a 4 correspondem, na ordem, às cinco linhas da tabela. O código 4 inclui casos mistos e termos insuficientes. O título temático curto de cada linha é uma pista de leitura e não interfere nas contas. Para corrigir uma classificação, registrar o identificador da matéria, o texto que motivou a revisão, a fonte e a data. Atualizar as contagens no mesmo recorte.

```python
import re, unicodedata

def norm(t):
 return ' '.join(re.sub(r'[\u0300-\u036f]','',unicodedata.normalize('NFD', t.lower())).split())
def classify(text):
 s=norm(text)
 if re.match(r'(re)?denomina\b|estende a denominacao|altera a lei 8\.841/2017, que denomina',s):return 1
 if re.match(r'altera a denominacao',s):return 4
 if re.search(r'\b(calendario (municipal|oficial)|inclui no calendario|dia municipal|semana municipal|mes municipal)',s):
  if re.search(r'criar campanha|criar a campanha|programa|veiculacao de|obrigatoriedade|acoes de',s):return 4
  return 2
 if re.match(r'^(declara|reconhece)\b',s) or re.search(r'utilidade publica|^(cria|institui) (o )?(selo|premio|medalha)\b',s):return 3
 if re.match(r'^(proibe|obriga|assegura|exige|veda|determina|regulamenta|regula|disciplina|torna obrigator|estende|permite)\b',s):return 0
 if re.search(r'\b(obrigatori[ae]|obrigatoriedade|proibicao|vedacao|programa|politica municipal|atendimento|prioridade|diretrizes|isencao|fiscalizacao|regras|servico|servicos|regulamentacao|distribuicao|gratuidade|fornecimento|concessao|codigo tributario|plano diretor|castracao|reserva de vagas|estatuto dos funcionarios|sistema municipal|tratamento|prevencao|seguranca|direito|mobilidade|acessibilidade|incentivo fiscal|regularizacao|monitoramento|transparencia|sancoes|divulgacao|controle|prote[cç]ao|acolhimento|arborizacao|meio ambiente|educacao|saude|tributos?|infracoes|multa|instalacao|transporte|escolas?|afixacao|campanha|divulgacao|escolar|gestao|deficiencia|beneficio|imposto|estacionamento|servidores|codigo de obras|acesso|tarifa|atencao|protocolo|direitos|contratacao|acompanhamento|municipio fica autorizado)\b',s):return 0
 return 4
```

## Como avaliar efeitos

Cada exemplo inclui uma pergunta que pode ser verificada com registros de execução. Para avançar, associar a cada norma o órgão responsável, a data de implantação e uma evidência de entrega, como relatório de atendimento, contrato executado ou dados de cobertura. Para avaliar resultados, definir antes o indicador, período, linha de base, população atendida e comparação possível. Diferenciar ausência de informação de ausência de execução. Uma melhora observada após uma lei, isoladamente, não demonstra causalidade.

## Mandato coletivo do Cardume

A [entrevista com o Cardume](https://tribunadejundiai.com.br/mais/entrevistao/mandato-coletivo-jundiai-cardume/) identifica Patrícia Torricelli e Carol Lemos como covereadoras e descreve a tomada de decisões. Usamos os nomes públicos adotados pelo grupo. A identificação do coletivo é editorial e fica vinculada à [ficha de Henrique do Cardume no SAPL](https://sapl.jundiai.sp.leg.br/consultas/parlamentar/parlamentar_mostrar_proc?cod_parlamentar=276). As integrantes não geram novas cadeiras, votos ou autorias nas contagens. Revisar a composição quando houver mudanças no mandato.

As imagens de [Patrícia Torricelli](https://tribunadejundiai.com.br/wp-content/uploads/2025/10/cardume-6-421x237.jpg) e [Carol Lemos](https://tribunadejundiai.com.br/wp-content/uploads/2025/10/cardume-7-421x237.jpg) são do arquivo pessoal do Movimento Cardume, conforme as legendas da entrevista da Tribuna de Jundiaí.
