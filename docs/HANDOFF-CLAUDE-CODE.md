# Handoff: Fiscaliza Jundiaí (pipeline leve)

Estado em 2026-12-22. Branch `claude/amazing-noether-0pgjxd`, criada a partir da `main` (`83b6451`).
Responda ao dono em português simples.

## Regras do dono

- **Não fazer push, não publicar e não alterar banco remoto sem autorização explícita.** Trabalhar com commits locais.
- Mexer **só no Fiscaliza Jundiaí**. O "Juntos de Olho" é outro projeto e fica de fora.
- Não mudar o design sem consultar; preservar regras de negócio e identidade visual.
- **Sem IA por enquanto.** Foco em mineração e tratamento de dados, o mais leve e barato possível.
- Não abrir pull request sem pedido.

## Como receber os commits

Se a branch ainda não estiver no GitHub, use o arquivo `fiscaliza-pipeline-leve.bundle`, dentro de um clone do repositório:

```bash
git fetch /caminho/fiscaliza-pipeline-leve.bundle claude/amazing-noether-0pgjxd:claude/amazing-noether-0pgjxd
git switch claude/amazing-noether-0pgjxd
```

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
| Testes, em ambiente limpo (Python 3.13) | 141 passaram |
| Portal 2025 completo, site real | 3.907 documentos, 0 erros, cerca de 2 min, banco de 59 MB |
| Mesma carga repetida | 0 novos, 0 atualizados |
| Portal 2017, site real | 5.079 documentos, 0 erros (antes dos últimos ajustes de tamanho e mandato) |
| Imprensa Oficial, janeiro de 2025 | 10 edições, todas com texto; 33 MB de PDF viraram 3 MB de banco |
| Imprensa Oficial, março de 2017 | 3 edições, busca por mandato 2017-2020 funcionando |
| Painel no navegador com dados de 2025 | Carrega sem erros; receita R$ 3.451.845.217,11, despesa paga observada R$ 3.114.350.993,12 |
| Câmara (SAPL) | **Bloqueada**: HTTP 403, desafio anti-robô |

**Não verificado:** carga completa de 2025–2026 em todas as fontes; 2026 no Portal; os workflows no GitHub (inclusive se os sites aceitam acessos de lá); `docker compose up`; Python 3.11, usado no CI e no Docker.

Nenhum banco com dados reais acompanha este pacote: a primeira carga precisa ser rodada.

## Pendências, em ordem

1. **Push**, só com autorização. Nesta sessão o GitHub respondeu 403: o Claude GitHub App não estava instalado na conta do dono.
2. **Rodar a carga de 2025–2026** e conferir o `relatorio.md`. Depois, 2021–2024 e 2017–2020.
3. **Decisão do dono: agendamento diário.** Está comentado em `.github/workflows/coleta.yml`. O workflow publica o banco numa Release pública, com nomes e salários de servidores (já públicos no Portal, mas aqui em massa). Opções: publicar assim, tirar a remuneração do banco publicado ou guardar o banco em local privado.
4. **Testar o workflow manualmente** depois do push. O botão do GitHub só aparece quando o arquivo está na `main`.
5. **Câmara**: não contornar o bloqueio. Caminho: pedir acesso ou exportação à Câmara.
6. **Conferir `backend/app/dados/mandatos.json`** com o dono: Luiz Fernando Machado (2017-2020 e 2021-2024) e Gustavo Martinelli (2025-2028) foram preenchidos sem consulta a fonte oficial.
7. **Reconciliação das despesas**: aparece `sem_total_oficial`, porque a coleta é anual e a exportação não traz total. Comparar soma mensal com o ano exige `PORTAL_TRANSPARENCIA_GRANULARIDADE=mensal`, ainda não testado com o novo pipeline.
8. Mais tarde: correção pelo IPCA para comparar mandatos e painel estático no GitHub Pages.

## Cuidados

- Ao mudar tabelas, aumente `SCHEMA_VERSAO` em `app/setup_db.py` e escreva a migração. Não há Alembic.
- Um teste antigo mudou de propósito: `test_dois_raws_identicos_nao_duplicam_despesas_na_silver` agora espera só a resposta mais recente na Prata.
- Nunca mostrar valor parcial como total oficial: manter `consolidado`, `parcial` e `inseguro_para_soma`.
