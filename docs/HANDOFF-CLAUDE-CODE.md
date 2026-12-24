# Handoff: Fiscaliza Jundiaí (pipeline leve)

Estado em 2026-12-23. Branch `claude/amazing-noether-0pgjxd`, criada a partir da `main` (`83b6451`).
Responda ao dono em português simples.

## Regras do dono

- **Não fazer push, não publicar e não alterar banco remoto sem autorização explícita.** Trabalhar com commits locais.
- Mexer **só no Fiscaliza Jundiaí**. O "Juntos de Olho" é outro projeto e fica de fora.
- Não mudar o design sem consultar; preservar regras de negócio e identidade visual.
- **Sem IA por enquanto.** Foco em mineração e tratamento de dados, o mais leve e barato possível.
- Não abrir pull request sem pedido.

## O que mudou

- PostgreSQL, Redis, Celery e Gemini saíram. Agora há um arquivo SQLite e uma linha de comando.
- PDFs não são guardados: ficam texto por página, hash, tamanho e link oficial, com busca que ignora acentos.
- Carga histórica por ano, retomável, com cada registro ligado ao mandato.
- Relatório de qualidade a cada rodada, com alertas.
- Bloco "Pergunte" do painel oculto (`hidden` em `frontend/index.html`); rotas `/ask`, `/rag*`, `/tasks`, `/collect/manual` e `/analytics/process` removidas.
- `backend/app/collectors/camara_sapl.py` e `docs/rag.md` removidos.

Leia `docs/arquitetura.md` e `docs/superpowers/specs/2026-12-20-pipeline-leve-design.md`.

## Comandos

```bash
cd backend
pip install -r requirements.txt
DATABASE_URL=sqlite:///:memory: ADMIN_TOKEN=x COLETA_INTERVALO_SEGUNDOS=0 python -m unittest discover -s tests

python -m app.cli historico --desde 2025 --ate 2026   # primeira carga
python -m app.cli atualizar                           # rotina diária
python -m app.cli buscar "merenda escolar" --mandato 2025-2028
```

Código de saída: 0 tudo certo, 2 há alertas, 1 o programa falhou.

## O que foi verificado

| Verificação | Resultado |
|---|---|
| Testes, em ambiente limpo (Python 3.13) | 144 passaram (187 no Windows com Python 3.14, depois das despesas mensais) |
| Portal 2025 completo, site real | 3.907 documentos, 0 erros, cerca de 2 min, banco de 59 MB |
| Mesma carga repetida | 0 novos, 0 atualizados |
| Portal 2017, site real | 5.079 documentos, 0 erros (antes dos últimos ajustes de tamanho e mandato) |
| Imprensa Oficial, janeiro de 2025 | 10 edições, todas com texto; 33 MB de PDF viraram 3 MB de banco |
| Imprensa Oficial, março de 2017 | 3 edições, busca por mandato 2017-2020 funcionando |
| Painel no navegador com dados de 2025 | Carrega sem erros; receita R$ 3.451.845.217,11, despesa paga observada R$ 3.114.350.993,12 |
| Câmara (SAPL) | **Coletada no computador do dono** (2021 a 2026). Na nuvem o site responde HTTP 403 e a fonte aparece como `bloqueado` |

**Carga real concluída em 2026-12-23 (2021 a 2026):** 34.070 documentos, 1.083 edições da Imprensa Oficial (4850 a 5932, sem lacunas; a 4981 está com o título "4891" no próprio site), folha de 71 meses, banco de 896 MB, `integrity_check` ok.

| Ano | Receita orçamentária | Despesa paga observada |
|---|---|---|
| 2021 | 2.349.307.306,31 | 1.953.078.680,82 |
| 2022 | 2.793.529.192,41 | 2.336.497.598,06 |
| 2023 | 2.875.220.512,31 | 2.636.578.109,58 |
| 2024 | 3.436.804.369,82 | 3.090.790.062,11 |
| 2025 | 3.451.845.217,11 | 3.114.350.993,12 |
| 2026 (incompleto) | 3.543.332.174,97 | 3.142.853.572,27 |

Valores nominais, sem correção pela inflação. A despesa é a soma das secretarias coletadas, não um total oficial; autarquias e Câmara vêm sem valor pago.

**Não verificado:** os workflows no GitHub (inclusive se os sites aceitam acessos de lá); `docker compose up`; Python 3.11, usado no CI e no Docker.

O banco não está no repositório: o dono o recebeu como `fiscaliza-2021-2026.zip`. Ele contém nomes e salários e **não pode ser publicado**. Extraia-o em `backend/data` (ver `docs/RODAR-NO-COMPUTADOR.md`).

## Tabelas da Câmara (schema versão 3)

- Conferido em 2026-12-24, de 2021 a 2026: 28 vereadores (19 em exercício), 272 sessões, 28.814 votações, 63.475 votos e 30.610 proposições. O total de proposições de cada vereador bate com o site.
- Tabelas: `vereadores` (com mandatos, filiações e comissões), `sessoes`, `presencas`, `votacoes`, `votos`, `proposicoes` e `autorias`. As antigas menções por nome (`atuacoes_vereadores`) saíram.
- Rotas: `/vereadores`, `/vereadores/{id}` e suas listas `/proposicoes`, `/votos` e `/presencas`; `/proposicoes`, `/sessoes` e `/votacoes/{id}`.
- O site muda a ordem entre páginas e pula itens; o coletor divide o período até a contagem fechar e, num dia só, consulta por tipo de projeto.
- O site marca como "coautor" muitos projetos de autor único, quase todos de 2021 e 2022; aqui contam como autor principal. Quando há vários autores e nenhum é o principal no site, `principal` fica nulo (não informado).
- Voto "0" no site (2021 e 2022) é campo vazio e não é gravado. Em três votações de 28/02/2023 (51220 a 51222) o site lista 19 votos Sim por nome, mas informa 11 no total.
- `nominal` diz como a votação foi marcada; `votos_registrados` diz se há votos por nome.
- "Compareceu" é ter sido registrado presente em qualquer fase. Boa parte das ausências aparece só na ordem do dia, então mostre as fases.

## Tabelas de contratos (criadas no schema versão 2)

- O primeiro comando com o código novo migra o banco sozinho, em segundos, sem coletar de novo.
- Conferido em 2026-12-23: 1.229 contratos, 8.844 empenhos, 2.074 aditivos, 16.420 licitações e 675 fornecedores. Valor atual R$ 7.315.947.617,32 e empenhado R$ 3.171.434.691,92.
- `despesas` ficou só com os totais por secretaria.
- Rotas novas: `/contratos`, `/licitacoes` e `/fornecedores`, cada uma com ficha em `/{id}`.
- O front é feito à parte, no Codex: não mexer em `frontend/` até o dono avisar.

## Despesas mês a mês

- Tabela `despesas_mensais` (ano, mês, secretaria, empenhado, liquidado e pago), criada sozinha no primeiro comando. Fica separada de `despesas`, que tem o ano inteiro: nunca some as duas.
- A coleta do portal já traz os meses. Para completar anos anteriores sem repetir a carga: `python -m app.cli despesas-mensais --desde 2021`.
- A reconciliação compara a soma dos meses com o valor do ano e o relatório mostra o resultado. Os dois vêm do mesmo portal: isso prova coerência, **não é total oficial**, e o status continua `sem_total_oficial`.
- Conferido em 2026-12-24 no site: em 2025 e 2026, empenhado e pago batem no centavo. No liquidado, a soma dos meses passa do ano (R$ 30.323.292,77 em 2025). A causa não foi apurada; não use o liquidado mensal como total.
- O ano corrente só é comparado quando os meses e o ano foram lidos na mesma coleta.
- A opção `PORTAL_TRANSPARENCIA_GRANULARIDADE` saiu: ela buscava um mês só e se misturaria ao valor do ano.

## Pendências, em ordem

1. **Colocar o banco no computador do dono** e conferir busca e painel. Não é preciso repetir as cargas de 2021 a 2026. A de 2017–2020 é opcional: `python -m app.cli historico --desde 2017 --ate 2020`.
2. **Testar o workflow `Coleta` manualmente.** O botão do GitHub só aparece quando o arquivo está na `main`; o merge depende do dono.
3. **Ligar o agendamento diário** em `.github/workflows/coleta.yml` depois que o teste manual der certo.
4. **Despesas mês a mês, 2021 a 2026**: falta coletar no banco do dono, com o comando acima. São cerca de 72 consultas ao portal.
5. Mais tarde: correção pelo IPCA para comparar mandatos e painel estático no GitHub Pages.

## Decisões do dono (2026-12-23)

- **Mandatos confirmados**: Luiz Fernando Machado (2017-2020 e 2021-2024) e Gustavo Martinelli (2025-2028).
- **O banco publicado não leva salários de servidores.** O workflow usa `COLETAR_REMUNERACAO=0` e `app/publicacao.py` barra a publicação se a folha aparecer. Nunca publicar um banco local, que contém a folha.

## Cuidados

- Ao mudar tabelas, aumente `SCHEMA_VERSAO` em `app/setup_db.py` e escreva a migração. Não há Alembic.
- Um teste antigo mudou de propósito: `test_dois_raws_identicos_nao_duplicam_despesas_na_silver` agora espera só a resposta mais recente na Prata.
- Nunca mostrar valor parcial como total oficial: manter `consolidado`, `parcial` e `inseguro_para_soma`.
