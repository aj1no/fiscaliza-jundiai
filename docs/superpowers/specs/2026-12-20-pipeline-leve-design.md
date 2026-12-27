# Pipeline leve de coleta e tratamento — Desenho

Data: 2026-12-20
Status: rascunho para aprovação

## Intenção

Transformar o Fiscaliza Jundiaí num programa **leve e barato** de rodar, que
coleta e trata dados públicos oficiais de Jundiaí sem depender de servidor
ligado 24h. Nesta fase o foco é só a **mineração e o tratamento dos dados**.
A IA sai por enquanto. O painel e a forma de publicá-lo ficam para uma fase
seguinte.

## Objetivos

1. **Um comando só** (`python -m app.cli atualizar`) que roda tudo em ordem:
   coleta de todas as fontes → Bronze → Prata → Ouro → Reconciliação →
   relatório de qualidade.
2. **Banco num arquivo** (SQLite), sem servidor de banco, sem Redis e sem Celery.
3. **PDFs não são guardados.** O programa baixa, extrai o texto página por
   página e guarda texto, hash SHA-256 do arquivo, tamanho, link oficial e
   número de páginas. Depois apaga o PDF.
4. **Consulta textual leve** sobre o texto dos documentos, usando a busca
   textual embutida no SQLite (FTS5), com resultado por página e trecho
   destacado.
5. **Relatório de qualidade** a cada rodada: o que foi coletado por fonte, o
   que falhou, o que mudou desde a rodada anterior e quais meses ficaram
   `divergente` ou `parcial` na reconciliação.
6. **Execução diária automática** e gratuita via GitHub Actions.
7. Os testes existentes continuam passando, ajustados onde o comportamento
   mudou de propósito.

## Fora do escopo (nesta fase)

- IA: Gemini (`llm_service.py`), busca vetorial (`vector_rag.py`), Qdrant e
  as rotas `/ask`, `/rag`, `/rag/*`. Removidas.
- Painel estático e publicação no GitHub Pages.
- OCR de PDFs escaneados.
- Novas fontes de dados e gastos por vereador.

## Anti-objetivos (seria fracasso mesmo funcionando)

- Perder a separação `consolidado` / `parcial` / `inseguro_para_soma` ou a
  reconciliação. Essa é a parte que dá credibilidade ao projeto.
- Exibir um número parcial como se fosse total oficial.
- O arquivo de dados crescer sem controle (por exemplo, guardando PDFs ou
  texto em duplicidade).
- Falha silenciosa: uma fonte parar de responder e ninguém perceber.

## Restrições

- Custo zero ou perto de zero.
- Repositório público no GitHub (Actions e Releases gratuitos).
- Os sites oficiais podem bloquear acessos vindos do GitHub. **Isso precisa
  ser testado antes de construir o resto** (ver Riscos).
- A Imprensa Oficial só expõe as últimas edições na página inicial (o coletor
  pega as 10 mais recentes). O histórico só existe se o banco for preservado
  entre rodadas.

## Abordagens consideradas (para os PDFs)

| Opção | Como | Troca |
|---|---|---|
| **A — só texto (escolhida)** | Extrai texto por página, guarda texto + hash + link, apaga o PDF | Leve. Se o PDF sair do ar, sobra só o texto (o hash prova qual arquivo foi lido) |
| B — texto + PDF em armazenamento externo | Igual a A, mais o PDF num bucket ou nas Releases | Auditoria completa, mas mais uma peça e espaço crescendo todo mês |
| C — só metadados | Título, data e link, sem texto | Mais leve de todas, mas perde a informação útil. Descartada |

A opção A foi escolhida pelo usuário. A opção B pode ser acrescentada depois
sem refazer nada.

## Como fica (decisões)

### Execução
- Novo módulo `app/cli.py` com os subcomandos `atualizar` (tudo),
  `coletar [--fonte X]`, `processar`, `relatorio` e `buscar "termo"`.
- Os coletores e as etapas Prata, Ouro e Reconciliação são chamados
  diretamente, em sequência, sem fila. A falha de uma fonte não interrompe as
  outras. Ela é registrada e aparece no relatório.
- `worker.py`, `scheduler.py`, Celery, Redis e APScheduler são removidos. A
  lógica útil de `worker.py` (extração de texto de PDF, HTML, CSV e JSON) vai
  para um módulo comum de processamento.

### Banco
- SQLite em `data/fiscaliza.db` (caminho configurável por `DATABASE_URL`).
- Os ajustes de schema específicos do PostgreSQL (`apply_runtime_schema_fixes`)
  são removidos. O schema é criado com `create_all`.
- Uma tabela simples `schema_versao` permite futuras migrações à mão.
  *(decisão do construtor: Alembic fica para depois)*

### Documentos (PDF, HTML e afins)
- Nova tabela `documento_paginas(documento_id, pagina, texto)` com uma tabela
  virtual FTS5 associada, usando o tokenizador `unicode61 remove_diacritics 2`
  para que "saude" encontre "saúde".
- O texto passa a ser guardado **uma única vez**. Somem `texto_extraido` em
  duplicidade com `texto_limpo` e a tabela `documento_chunks` (era da IA).
- `DocumentoBruto` continua com `url_origem`, `hash_arquivo`, `formato`,
  `data_publicacao` e ganha `tamanho_bytes`, `paginas` e `tem_texto`.
- PDF sem texto (escaneado) fica com `tem_texto = false` e só o link.
- O arquivo baixado é apagado logo após a extração. `caminho_arquivo` deixa de
  existir para PDFs.
- As respostas brutas do Portal (JSON e CSV, que são pequenas) **continuam
  guardadas** na camada Bronze, compactadas (gzip) dentro do banco em vez de
  arquivos soltos. *(decisão do construtor: preserva a auditoria financeira
  ocupando pouco espaço)*

### Classificação de temas e bairros
- A extração de entidades e temas (`entity_extractor.py`,
  `text_classifier.py`) não usa IA e é mantida, rodando sobre o texto por
  página.

### Persistência entre rodadas (GitHub Actions)
- Workflow agendado (1x por dia, fora do horário de pico) que:
  1. baixa o `fiscaliza.db` da Release `dados-latest`;
  2. roda `python -m app.cli atualizar`;
  3. publica o banco atualizado de volta na Release, guardando também uma cópia
     datada da semana anterior como backup;
  4. escreve o relatório de qualidade no resumo da execução do Actions;
  5. marca a execução como falha se alguma fonte falhar ou se a reconciliação
     piorar, para o GitHub avisar por e-mail.
- *(decisão do construtor: a Release evita inchar o histórico do git com um
  arquivo binário mudando todo dia)*

### API e painel durante a transição
- As rotas de leitura da FastAPI continuam funcionando sobre o SQLite, para o
  painel atual não quebrar.
- As rotas administrativas que enfileiravam tarefas no Celery são removidas (o
  comando de linha as substitui).
- `/search` passa a usar o FTS5.
- O bloco "Pergunte" do painel é ocultado.
- `docker-compose.yml` fica só com `backend` e `frontend`.

### Histórico e mandatos
- **Começa do zero.** Não há migração do PostgreSQL antigo: o histórico é
  buscado direto das fontes oficiais (decisão do usuário, por recomendação).
- **Carga histórica** por comando: `python -m app.cli historico --desde 2025 --ate 2026`.
  - Vale para todas as fontes: Portal (receitas, despesas, licitações,
    contratos, remuneração), Imprensa Oficial (navegando nas páginas antigas
    de edições) e Câmara (sessões).
  - **Retomável:** guarda até onde chegou e, se cair no meio, continua dali.
  - **Educado com os sites:** pausa entre requisições e limite de requisições
    por minuto.
  - **Idempotente:** rodar de novo não duplica nada (usa hash e chave natural).
- **Ordem:** primeiro 2025–2026 (mandato atual até agora). Depois, anos
  anteriores, um mandato por vez (2021–2024, 2017–2020…), com o mesmo comando.
- **Tabela de referência `mandatos`** (inicio, fim, prefeito, legislatura),
  preenchida à mão no repositório. Cada dado com data ganha o mandato
  correspondente, para permitir comparar mandatos depois.
- **Limite conhecido:** só dá para voltar até onde cada fonte oficial ainda
  publica. O relatório registra o primeiro ano realmente encontrado em cada
  fonte.
- **Fora do escopo desta fase, mas preparado:** corrigir valores pela inflação
  (IPCA) para comparar mandatos de forma justa. Fica para a fase de análise.

### Relatório de qualidade
- Gerado em `data/relatorio.md` e `data/relatorio.json`.
- Conteúdo:
  - por fonte: status, itens novos, itens alterados, erros;
  - documentos sem texto;
  - meses `divergente` e `parcial`;
  - tamanho atual do banco.

## Riscos e o que fazer primeiro

1. **Bloqueio dos sites oficiais aos servidores do GitHub.** Primeira tarefa:
   um workflow de teste que só acessa cada fonte
   (`web21.cijun.sp.gov.br`, `transparencia.jundiai.sp.gov.br`,
   `imprensaoficial.jundiai.sp.gov.br`, `sapl.jundiai.sp.leg.br`) e reporta o
   status. Se bloquear, a alternativa é rodar o mesmo comando num servidor
   pequeno ou no computador do usuário. O resto do desenho não muda.
2. **Agendamento pausado** pelo GitHub após cerca de 60 dias sem atividade no
   repositório. A própria execução diária publicando a Release pode não contar
   como atividade. Mitigação: o workflow avisa quando estiver perto do limite,
   ou o usuário reativa com um clique.
3. **Alterações de schema no futuro** sem Alembic: a tabela `schema_versao`
   fica como ponto de partida.

## Deixado para o construtor

- Organização interna dos módulos e nomes de funções.
- Formato exato do relatório.
- Como dividir `service.py` e `portal_transparencia.py` (só se ajudar nesta
  fase; não é objetivo).

## O que a implementação descobriu (2026-12-22)

- **Imprensa Oficial**: o site tem a API pública do WordPress, que permite
  consultar qualquer período (testado até março de 2017). A restrição de "10
  edições mais recentes" deixou de existir.
- **Câmara (SAPL)**: respondeu com um desafio anti-robô (HTTP 403). O coletor
  está pronto, mas a fonte aparece como `bloqueado`. A proteção não é
  contornada; o caminho é pedir acesso ou exportação à Câmara.
- **Limites antigos cortavam dados**: em 2025 há 1.656 licitações e 1.370
  linhas de contratos; o coletor antigo parava em 100 e 150. O limite agora é
  10.000 e o relatório avisa se cortar.
- **Contratos e receitas se sobrescreviam**: o Portal repete o contrato a cada
  termo aditivo, e receitas extraorçamentárias não têm código. Agora há um
  documento por contrato, com todos os termos, e uma receita por descrição.
- **Alerta de falha**: um bloqueio alerta só na primeira vez em que aparece.
- `collectors/camara_sapl.py` foi removido por não ser usado.
- O teste de acesso a partir do GitHub ainda não foi feito: depende do push.
