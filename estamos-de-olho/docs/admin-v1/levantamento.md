# Kit Administrativo V1 · Levantamento técnico

- **Data:** 22/12/2026.
- **Base:** branch `feat/app-simples`, HEAD `926b4db`. Banco local com 45 migrações aplicadas.
- **Contrato:** `LEIA-ME-CLAUDE.md` da pasta do kit, daqui em diante "o contrato". A pasta do kit é só leitura.
- **Método:** leitura do código e das migrações, consultas só de leitura ao banco local (`pg_proc`, `information_schema`, `pg_policies`, grants, `cron.job`) e leitura do protótipo congelado (`referencia/painel/*.js`, `*.css`, `capturas/resultados.json`). Nada foi alterado no projeto, no banco ou no kit.
- **Plano de implementação:** `docs/superpowers/plans/2026-12-22-admin-v1.md` (na raiz do repositório).

## Resumo para o dono

1. Hoje "administrador" é só uma marca sim/não na conta. Não há equipe, papéis, dono, histórico das decisões nem suspensão com prazo.
2. A segunda etapa (código do autenticador) já funciona e é conferida no servidor a cada chamada. Ela será mantida.
3. As funções de moderação que já existem (observação, análise, verificação, denúncias e métricas das perguntas) continuam. Elas passam para dentro do painel novo, com motivo obrigatório e registro de quem decidiu.
4. O painel novo precisa de cerca de 50 operações novas no servidor, todas conferindo a permissão de quem chama.
5. Faltam dados que o protótipo supõe. Não há número de protocolo, nem nome de rua, e 446 dos 447 bairros não têm contorno no banco.
6. O estado "Recusado" do protótipo não existe no app. É preciso definir o que "recusar" quer dizer antes do lote 05.
7. "Ver trecho" (o traço entre os locais de uma conta) toca na promessa de privacidade. Precisa de uma frase nova aprovada por você antes de ir ao ar.
8. Há 24 decisões numeradas na seção 6. Para cada uma há uma recomendação, e o plano já segue essas recomendações, marcando o que fica parado.
9. O painel fica numa página separada (`admin.html`). O app cidadão não carrega nada dele.
10. Igualdade de pixels com as 38 capturas só é possível com dados de teste iguais aos do protótipo. Isso será feito num banco local descartável, separado do banco de teste atual.

---

## 1. Estado atual

### 1.1 Quem é administrador

- Uma coluna booleana, `public.perfis.admin` (`supabase/migrations/20261210000200_tabelas.sql:11`). Não há tabela de papéis, de equipe nem de dono.
- Nenhuma migração ou RPC liga essa marca. Só os scripts de teste o fazem, por SQL direto: `scripts/teste/criar.mjs:364` (`ana_teste`), `scripts/teste/admin-mfa.mjs:78` e os arquivos pgTAP 07, 11, 12, 16, 17, 19, 21 e 22.
- A porta de entrada é `app.exigir_admin()` (`20261215000300_admin_mfa.sql:15`). Ela:
  1. recusa sem sessão (`nao_autenticado`);
  2. recusa quem não é admin, está banido ou excluído (`sem_permissao`);
  3. recusa sessão sem segunda etapa quando `config.admin_exige_mfa <> 0` (`mfa_necessario`);
  4. devolve o id.
- A checagem roda em toda chamada. Tirar o admin, banir ou excluir vale na próxima chamada, mesmo com o painel aberto. Duas coisas sobrevivem: as URLs assinadas de foto (600 s, `web/src/fotos.js:1`) e o que já está desenhado na tela.
- Qualquer admin pode tudo, inclusive `admin_banir` em outro admin. `excluir_minha_conta()` não protege o último admin.

### 1.2 Segunda etapa e recuperação

- `web/src/telas/admin.js:214-231` chama `adminResumo()`:
  - `null` mostra "Esta página é só para administradores.";
  - `precisa_mfa` monta `montarSegundaEtapa` (`web/src/telas/segunda-etapa.js:7-73`);
  - os demais casos carregam as três listas e as métricas das perguntas.
- `admin_resumo()` é `security definer` e não usa `exigir_admin`. Devolve `null` para quem não é admin e `{precisa_mfa:true}` em aal1.
- A segunda etapa usa TOTP do Supabase (`supabase/config.jsonc:352-360`). `mfa.js` normaliza o código e traduz erros. Não há códigos de recuperação. Perder o autenticador exige remover o fator à mão com a chave de serviço.
- "Recuperação" no app é a troca de senha (`web/src/sessao.js:7,26-33,61-65`). Depois dela a sessão volta a aal1 e o código é pedido de novo.
- `admin_exige_mfa` vale 1 e é legível por visitantes pela política `config_leitura`. É uma chave interna exposta. É inofensivo, mas o contrato pede proteger as chaves internas.

### 1.3 Funções administrativas existentes

Todas são `security definer` com `search_path public, app, extensions, pg_temp`. Detalhe no Apêndice B.

| Função | O que faz | Falta para o V1 |
|---|---|---|
| `admin_resumo()` | 2 contagens (observação, em análise) | período, filtros, comparação |
| `admin_metricas_perguntas(p_dias)` | perguntas geradas, exibidas, respondidas, dispensadas, vencidas | sem tela no protótipo |
| `admin_distribuicao_emblemas()` | pessoas por emblema e nível | sem tela em lugar nenhum |
| `admin_listar_observacao()` | contas em observação com sinais | paginação, filtros, autor |
| `admin_liberar(p_usuario)` | tira da observação e reavalia problemas | motivo, autor, auditoria |
| `admin_banir(p_usuario)` | `banido=true` e **apaga `pontos_lancamentos`** | prazo, motivo, autor, reversão |
| `admin_listar_em_analise()` | problemas em análise | paginação, filtros |
| `admin_decidir_analise(p_problema, p_aprovar)` | aprova (re-confere elegibilidade) ou recusa | motivo, autor, estado esperado |
| `admin_decidir_verificacao(p_problema, p_decisao)` | continua, resolvido ou falso (vira `expirado`) | motivo, autor |
| `admin_listar_denuncias()` | denúncias abertas por relato, `LIMIT 50` | paginação |
| `admin_decidir_denuncia(p_relato_id, p_decisao)` | oculta ou dispensa; grava `decidido_por` | motivo |
| `admin_ocultar_relato(p_relato_id)` | oculta; sem uso no web | deixa denúncias abertas |
| `admin_definir_limiar(p_chave, p_valor)` | 2 chaves; grava `config_historico` | 13 chaves, versão, concorrência |

Nenhuma delas grava motivo, identificador da operação nem valores de antes e depois. As únicas exceções são `denuncias.decidido_por/decidido_em` e `config_historico.alterado_por`.

### 1.4 Modelo de dados (resumo)

- **Situações do problema** (`status_problema`): `pendente`, `aberto`, `resolvido`, `expirado`. **Não existe "recusado".**
- **Problema:** id uuid, categoria (9), ponto, bairro, situação, datas, ciclo atual, marcas de análise. **Sem protocolo, sem rua e sem coluna de versão.**
- **Ciclos:** uma reabertura abre um novo ciclo do **mesmo** problema.
- **Relatos:** ponto, descrição até 500, foto, `oculto`. O ponto é o do problema quando a pessoa entra num problema existente. Num problema novo, é o 📍 que ela deixou.
- **Vistos ("Eu também vi"):** só o dia. Sem coordenada e **sem checagem de presença**.
- **Confirmações e contestações:** presença conferida na hora. Nenhuma coordenada é guardada.
- **Sorteios:** uma linha por problema perto do qual a pessoa passou. A data é sobrescrita a cada passagem.
- **Eventos:** linha do tempo sem autor e sem motivo.
- **Pontos e estornos** (`pontos_lancamentos`) alimentam `app.contribuicoes`, `app.emblemas_de` e `app.emblemas_nivel`.
- **Observação:** `perfis.em_observacao` e `sinais_suspeita`, com cinco regras: rajada, confirmacao_em_massa, grupinho, contas_em_sequencia e problema_falso. A varredura roda a cada 15 min.
- **Contas:** `perfis` não tem e-mail nem nome. O e-mail fica só em `auth.users`.
- **Bairros:** 447 linhas, de fonte OSM (ODbL). **Só 1 tem contorno (Fazenda Grande).** Os demais são só centro, e a atribuição usa o centro mais próximo em até 3 km.
- **Configuração:** 37 chaves, entre elas as 13 da tabela do §I do contrato (Apêndice C).
- **Acesso:** o schema `app` não tem USAGE para visitante nem para conta logada. As tabelas públicas não têm grant para eles, salvo `config`, `selos` e 3 visões. Todo acesso passa por RPC `security definer`. O painel segue o mesmo padrão.
- **Fotos:** bucket privado, URL assinada de 600 s. Um admin em aal2 lê **qualquer** foto, inclusive de conta excluída (`public.foto_legivel`).
- **Relógio:** `app.agora()` lê o GUC `app.agora_teste` e, sem ele, usa `now()`. O fuso é `America/Sao_Paulo` (`app.hoje()`).

### 1.5 Telas, rotas e carregamento

- A única rota é `#/admin` (`web/src/router.js:62-69`). `#/admin/<algo>` cai no mapa. O botão aparece em Eu quando `adminResumo()` não é nulo (`web/src/telas/eu.js:230-233`).
- `web/src/main.js` importa `telas/admin.js` de forma estática. Hoje **todo cidadão baixa o código do admin**.
- Não há botão de sair na tela do admin. Ao sair da conta, o que já foi desenhado continua na tela até a próxima navegação.
- Service worker (`web/public/sw.js`): toda navegação é servida pelo `index.html` guardado. O precache inclui todos os pedaços carregados sob demanda. Uma página `admin.html` separada seria trocada pelo `index.html` e depois gravada por cima dele no cache. Isso exige correção antes do lote 02.
- CSP (`web/src/csp.js`, `web/public/_headers`): permite worker `blob:`, imagens `data:`/`blob:` e tudo de mesma origem. Não se espera mudança. É preciso provar com `vite preview`, porque o modo dev não tem CSP.

### 1.6 Bibliotecas

- **Já no app e idênticas ao kit:** MapLibre 5.24.2, PMTiles 4.5.0 e Lucide 0.577.0.
- **Novas:** ExcelJS (versão 4.4.0, por inferência) e pdf-lib (1.17.1, por inferência).
- 86 dos 92 ativos do kit são idênticos byte a byte aos do app: emblemas, pinos, PMTiles, `busca.json` e fontes (Apêndice H).

### 1.7 Testes de base do app cidadão (`docs/v5/final.md:316-358`)

| Suíte | Resultado |
|---|---|
| `npx supabase test db` | 40 arquivos, 1442 testes, PASS |
| `npm test` | 63 arquivos, 768 testes (22/12) |
| `npm run v5:final` | 269 OK, 0 FALHA |
| `npm run v5:estados` / `v5:fluxo` | 40 OK / 27 OK |
| `teste:emblemas`, `-concorrencia`, `-reabertura` | 8, 4, 3 OK |
| `teste:presenca`, `teste:mapa`, `teste:fotos` | 7, 7, 10 OK |
| `teste:admin-mfa` | aal1 pede código, aal2 abre |

O pgTAP novo começa no arquivo `40_`.

---

## 2. Inventário das telas A–L

A rota é a do kit, relativa à página do painel. Os controles, os dados e as escritas completos estão no Apêndice A.

| Tela | Rota | Capturas | Controles principais | Dados do servidor | Escritas |
|---|---|---|---|---|---|
| Shell | todas | todas | menu em 2 grupos, selo de pendências, tema, "Abrir aplicativo", período, exportar | sessão, permissões, contagem da fila | consulta de área |
| A Visão geral | `#geral` | 01, 02, 35 | filtros, 4 indicadores, evolução, rankings, minimapa, últimas, exportar | coorte atual e anterior, série, grupos, últimas | exportação |
| B Mapa | `#mapa`, `?camada=calor#mapa`, `?camada=bairros#mapa` | 03–06, 36 | 3 modos, quantidade/taxa, lateral, matriz bairro × categoria | pontos reais, agregados por bairro, contornos, matriz | exportação |
| C Ocorrências | `#lista`, `?revisar=1#lista` | 07–09 | busca, abas com contagens, ordenação, paginação, mais filtros, favorito, ficha, notas | lista paginada, ficha, fotos, linha do tempo, notas | favorito, nota, decisão |
| D Moderação | `#moderacao`, `?fila=contas#moderacao` | 10–13 | 4 filas, pendências e histórico, busca, ordenação, conta, Ver trecho, decisão, sanção | fila, sinais, atividade da conta, trechos | decisões, sanções, sinal automático |
| E Penalidades | `#penalidades` | 14, 15 | busca, ordem, 4 cartões, abas, reversão | penalidades com hora do servidor | reverter, expirar |
| F Comunidade | `#comunidade` | 16–19 | busca, bairro, situação, ordem, perfil com 5 abas, ficha no perfil | diretório, perfil, atividades, emblemas, moderação | consulta de perfil |
| G Estatísticas | `#estatisticas`, `?aba=recorrencias#estatisticas` | 20–23 | 4 abas, comparação de períodos, indicador ativo, matriz de horários, recorrências | indicadores atual e referência, grupos, grade 7×8, pares | exportação |
| H Relatórios | `#relatorios` | 24, 25 | editor, 4 modelos, 7 seções, A4 ao vivo, PDF, Excel | agregados, linhas detalhadas, contornos, pontos | exportação |
| I Configurações | `#configuracoes` | 26–28, 37 | 3 abas, simuladores, metas, revisão, histórico | valores vigentes, metas, versões | salvar regras e metas |
| J Administradores | `#administradores` | 29–31 | diretório, cadastro, matriz R/W/X, desativar, Ver como | equipe, permissões, versão | cadastrar, editar, ativar |
| K Auditoria | `#historico`, `#historico?admin=<id>` | 32–34, 38 | filtros, busca, dias, detalhe, ficha sobre o histórico | eventos, fichas das decisões | nenhuma (só leitura) |
| L Tema escuro | as mesmas | 35–38 | `#theme` | — | — |

---

## 3. Matriz de cobertura

**Legenda:**
- A permissão é `área + letra`, com R = ver, W = alterar e X = exportar. As áreas são `geral`, `mapa`, `lista`, `moderacao`, `penalidades`, `comunidade`, `estatisticas`, `relatorios` e `configuracoes`. "Dono" = só o proprietário.
- Os testes são:
  - **pgTAP** `NN`, o arquivo `supabase/tests/NN_*.test.sql`;
  - **vitest** `nome`, o arquivo `web/src/admin-app/nome.test.js`;
  - **E2E** `En`, um cenário de ponta a ponta;
  - **Vis** `NN`, o par visual da captura NN.
- "nova" marca operação que ainda não existe. "existe" marca a que é reaproveitada.
- **BLOQ Dn** = depende da decisão n.

### 3.1 As 38 capturas

| # | Requisito | Tela / captura | Operação do servidor | Permissão | Teste |
|---|---|---|---|---|---|
| 01 | Indicadores da coorte, comparação justa, série, rankings, minimapa, últimas | A / 01 | `admin_painel_geral`, `admin_painel_serie`, `admin_painel_ultimas`, `admin_mapa_bairros` (nova) | geral R | pgTAP 45; vitest `filtros`, `formato`; Vis 01 |
| 02 | Diálogo de exportação com todas as páginas do recorte | A / 02 | `admin_exportar`, `admin_exportacao_registrar` (nova) | geral X | pgTAP 47; vitest `exportar`; E2E E7; Vis 02 |
| 03 | Pontos por categoria e situação, grupos, ficha rápida | B / 03 | `admin_mapa_pontos` (nova) | mapa R | pgTAP 46; Vis 03 |
| 04 | Calor com intensidade relativa e filtros | B / 04 | `admin_mapa_pontos` (nova) | mapa R | Vis 04 |
| 05 | Bairros por quantidade, "sem dados" ≠ zero | B / 05 | `admin_mapa_bairros`, `admin_bairros_contornos` (nova) | mapa R | pgTAP 46; Vis 05 (região explicada, BLOQ D4) |
| 06 | Taxa de resolução, situação bloqueada | B / 06 | as mesmas | mapa R | vitest `mapa-classes`; Vis 06 (BLOQ D4) |
| 07 | Lista com busca, abas, ordenação, paginação estável | C / 07 | `admin_ocorrencias_listar` (nova) | lista R | pgTAP 48; Vis 07 (BLOQ D5, D7, D13) |
| 08 | Ficha única: fotos assinadas, mapa, linha do tempo, notas, anterior/próxima | C / 08 | `admin_ocorrencia_ficha`, `admin_ocorrencia_vizinhas`, `admin_nota_adicionar`, `admin_acompanhar` (nova); `foto_legivel` (refeita) | lista R; notas e favorito lista W | pgTAP 49, 50; Vis 08 |
| 09 | Formulário de recusa com motivo e efeito | C / 09 | `admin_decidir_problema` (nova) | moderacao W | pgTAP 52; E2E E2; Vis 09, aberta por clique, sem `?revisar=1` (BLOQ D13, D14) |
| 10 | Filas com contagens, pendências, histórico | D / 10 | `admin_fila_listar`, `admin_fila_contagem` (nova) | moderacao R | pgTAP 51; Vis 10 (BLOQ D17) |
| 11 | Fila de contas suspeitas | D / 11 | `admin_fila_listar` (nova), sobre `sinais_suspeita` (existe) | moderacao R | pgTAP 51; Vis 11 |
| 12 | Ver trecho: dia, trechos, distância, intervalo, média, incerteza | D / 12 | `admin_conta_atividade`, `admin_conta_trechos` (nova) | moderacao R | pgTAP 53; vitest `trecho`; Vis 12 (BLOQ D3) |
| 13 | Suspender: 1–365 dias, duas etapas, término do servidor | D / 13 | `admin_penalidade_aplicar` (nova) | penalidades W | pgTAP 54, 55; E2E E3; Vis 13 (BLOQ D6) |
| 14 | Central de penalidades, tempo restante pela hora do servidor | E / 14 | `admin_penalidades_listar` (nova) | penalidades R | pgTAP 54; Vis 14 |
| 15 | Reversão com motivo e concorrência | E / 15 | `admin_penalidade_reverter` (nova) | penalidades W | pgTAP 54; E2E E3; Vis 15 |
| 16 | Diretório da comunidade | F / 16 | `admin_comunidade_listar`, `admin_comunidade_resumo` (nova) | comunidade R | pgTAP 56; Vis 16 (BLOQ D8, D9) |
| 17 | Perfil: resumo, contagens, alertas | F / 17 | `admin_perfil` (nova) | comunidade R | pgTAP 56; Vis 17 |
| 18 | Emblemas com níveis efetivos do servidor | F / 18 | `admin_perfil_emblemas` (nova, usa `app.emblemas_de`) | comunidade R | pgTAP 56; Vis 18 |
| 19 | Ficha aberta dentro do perfil, anterior/próxima nas atividades | F / 19 | `admin_perfil_atividades` (nova) + `admin_ocorrencia_ficha` | comunidade R + lista R | E2E E4; Vis 19 |
| 20 | Indicadores com referência, série, anel, rankings | G / 20 | `admin_estatisticas` (nova) | estatisticas R | pgTAP 57; vitest `comparacao`; Vis 20 |
| 21 | Bairros e categorias, variação | G / 21 | `admin_estatisticas_grupos` (nova) | estatisticas R | pgTAP 57; Vis 21 |
| 22 | Grade dia × faixa de 3 h no fuso de Jundiaí | G / 22 | `admin_estatisticas_horarios` (nova) | estatisticas R | pgTAP 57; Vis 22 |
| 23 | Recorrências: raio, escopo, pares A/B, mapa | G / 23 | `admin_recorrencias`, `admin_recorrencia_candidatos` (nova) | estatisticas R | pgTAP 58; E2E E5; Vis 23 (BLOQ D15) |
| 24 | Editor, A4 ao vivo, PDF e Excel | H / 24 | `admin_relatorio_dados` (nova) + `admin_exportar` | relatorios R; baixar relatorios X | pgTAP 59; vitest `relatorio-paginas`; `conferir-arquivos.py`; Vis 24 (BLOQ D2, D23) |
| 25 | Página 2 do A4 | H / 25 | a mesma | relatorios R | Vis 25 |
| 26 | Validação com simulador nas regras reais | I / 26 | `admin_config_ler` (nova) | configuracoes R | pgTAP 60; vitest `simulador`; Vis 26 |
| 27 | Metas por emblema | I / 27 | `admin_metas_ler` (nova) | configuracoes R | pgTAP 61; vitest `metas`; Vis 27 |
| 28 | Revisão explícita, versão, concorrência | I / 28 | `admin_config_salvar` (nova) | configuracoes W | pgTAP 60, 61; E2E E6; Vis 28 (BLOQ D18) |
| 29 | Equipe, dono protegido | J / 29 | `admin_equipe_listar` (nova) | Dono | pgTAP 42; Vis 29 (BLOQ D10) |
| 30 | Cadastro sem privilégios, e-mail único, ao menos uma área | J / 30 | `admin_equipe_salvar` (nova) | Dono | pgTAP 42; vitest `permissoes`; Vis 30 (BLOQ D19) |
| 31 | Ver como: rascunho, faixa, sem escrita | J / 31 | nenhuma escrita; o servidor segue negando pela conta real | Dono | vitest `previa`; E2E E1; Vis 31 |
| 32 | Trilha com filtros, dias, detalhe | K / 32 | `admin_auditoria_listar`, `admin_auditoria_item` (nova) | Dono | pgTAP 43; Vis 32 |
| 33 | Ficha completa sobre o histórico (aprovação) | K / 33 | `admin_auditoria_decisoes`, `admin_auditoria_ficha` (nova) | Dono + lista R | pgTAP 62; E2E E4; Vis 33 |
| 34 | Ficha da recusa, próxima, aba Histórico | K / 34 | as mesmas | Dono + lista R | pgTAP 62; Vis 34 |
| 35 | Visão geral escura | L / 35 | as do 01 | geral R | Vis 35 |
| 36 | Calor escuro | L / 36 | as do 04 | mapa R | Vis 36 |
| 37 | Metas escuro | L / 37 | as do 27 | configuracoes R | Vis 37 |
| 38 | Histórico escuro | L / 38 | as do 32 | Dono | Vis 38 |

Além das 38, todas as outras telas passam também no tema complementar, com o script de captura em modo `--tema=inverso`.

### 3.2 Cenários de ponta a ponta do contrato

| # | Cenário | Operações | Permissões provadas | Teste |
|---|---|---|---|---|
| E1 | Duas contas admin em contextos separados e uma cidadã. Consulta sem escrever nem exportar. Moderação decide sem banir. Análise exporta só o permitido. Dono delega, modifica, desativa e reativa. Negativas direto no serviço, inclusive com sessão antiga | todas as `admin_*`; `admin_sessao` | matriz completa; desativação vale na sessão aberta | pgTAP 41, 44, 63; E2E `e1-permissoes` |
| E2 | Caso comum (sem aprovação oferecida) e caso elegível. Aprovar e recusar em protocolos diferentes, duas decisões simultâneas, repetição após falha de rede. Efeito no app cidadão, pontos, emblemas, estatísticas e fila | `admin_decidir_problema`, `admin_fila_listar`; RPCs cidadãs | moderacao W | pgTAP 52; E2E `e2-decisoes` (BLOQ D13, D14) |
| E3 | Deslocamento normal e suspeito, fila no trecho certo, inspeção, suspender, expirar, banir e reverter, com limites e relógio do servidor | `app.avaliar_deslocamentos`, `admin_conta_trechos`, `admin_penalidade_*` | moderacao R, penalidades W | pgTAP 53–55; vitest `trecho`; E2E `e3-penalidades` (BLOQ D3, D6, D16) |
| E4 | Perfil e confirmação, fichas, foto e mapa, volta ao perfil. No histórico, buscar recusa depois de recarregar, abrir e fechar sem perder a busca. Repetir com aprovação, nota, sem foto e perda de permissão | `admin_perfil*`, `admin_auditoria_*` | comunidade R, lista R, Dono | pgTAP 62; E2E `e4-fichas` |
| E5 | Mesmo endereço com pontos distantes, outro ponto no raio, outra categoria, dois consertos anteriores, nova ocorrência no limite da janela | `admin_recorrencias`, `admin_recorrencia_candidatos` | estatisticas R/X | pgTAP 58; E2E `e5-recorrencias` |
| E6 | Editar regras e metas, simular, cancelar, salvar, recarregar, restaurar, conflito de duas abas. Regra válida no servidor e efeitos na v5. GPS, sorteio, diversidade, nível único, reabertura simultânea, estornos | `admin_config_*`, `admin_metas_ler`, `app.processar_recalculo_metas` | configuracoes R/W | pgTAP 60, 61; E2E `e6-config`; `teste:emblemas*` (BLOQ D18) |
| E7 | Exportações respeitam período, bairro, categoria, busca, nível de acesso e páginas além da primeira. Bloqueio com datas inválidas, seleção vazia, mapa indisponível e exportação simultânea | `admin_exportar`, `admin_relatorio_dados` | X por área; colunas por permissão | pgTAP 47, 59; vitest `exportar`; E2E `e7-exportacoes`; `conferir-arquivos.py` |
| E8 | Tema, teclado, foco, leitor de tela, nomes longos com acento, vazios, erro recuperável, sessão vencida, rede lenta, offline e retorno. Escrita só confirmada após sucesso do servidor | todas | — | E2E `e8-estados`; axe-core em cada tela |

### 3.3 Requisitos transversais

| # | Requisito | Onde | Operação | Teste |
|---|---|---|---|---|
| T1 | Menu, URL direta e retorno respeitam a permissão. Sem acesso, nada de dado escondido no DOM | shell | `admin_sessao` + checagem em cada RPC | E2E `e1-permissoes`; vitest `rotas` |
| T2 | Ao sair, trocar de conta ou perder permissão: limpar a tela, revogar `blob:`, abortar downloads | shell | `onAuthStateChange` + `admin_sessao` | E2E `e8-estados`; vitest `sessao` |
| T3 | O service worker não guarda `admin.html` nem os pedaços `admin-*`, e não pré-carrega o painel no cidadão | `web/public/sw.js`, `vite.config.js` | — | `web/src/sw.test.js` (novos casos) |
| T4 | O app cidadão não importa código do painel | `web/src/main.js` | — | vitest `entrada`; checagem do `dist/` |
| T5 | CSP do projeto sem mudança. Exportação sob o build real sem violações | preview | — | E2E `e7-exportacoes` com `securitypolicyviolation` |
| T6 | DOM com `no()`/`textContent`, sem `innerHTML` com dados | `web/src/admin-app/**` | — | vitest `sem-innerhtml` (varredura do código) |
| T7 | Nenhum atalho de simulação no build | `dist/` | — | `admin-v1:sem-atalhos` |
| T8 | pt-BR, 1.234, vírgula decimal, plural, datas de Jundiaí, "emblema" | tudo | — | vitest `formato`; varredura de textos |
| T9 | Auditoria na mesma transação, só acréscimo, sobrevive à desativação | servidor | `app.auditar` | pgTAP 40, 43 |
| T10 | Idempotência: a repetição após falha de rede não duplica | servidor | `app.admin_operacoes` | pgTAP 52, 54 |
| T11 | Licenças de ExcelJS, pdf-lib e dados no Sobre e no painel | build | — | `npm run build` (gerador de licenças) |
| T12 | Regressão do cidadão: as suítes da seção 1.7 seguem verdes | — | — | as suítes, no lote 11 |

---

## 4. Lacunas

| Item | Estado | Evidência |
|---|---|---|
| Equipe, papéis, matriz R/W/X, dono | FALTA | só `perfis.admin`; `exigir_admin` não recebe área nem ação |
| Convite e vínculo com identidade real | FALTA | e-mail só em `auth.users`; nenhum fluxo |
| Segunda etapa obrigatória | EXISTE | `app.exigir_admin`, `segunda-etapa.js`, `teste:admin-mfa` |
| Recuperação de segunda etapa perdida | FALTA | TOTP sem códigos de recuperação |
| Auditoria só de acréscimo na mesma transação | FALTA | só `denuncias.decidido_por` e `config_historico` (2 chaves) |
| Leituras sensíveis registradas | FALTA | — |
| Idempotência e estado esperado | PARCIAL | `FOR UPDATE` e checagens de estado; sem versão nem id de operação |
| Protocolo legível | FALTA | `problemas.id` é uuid; "protocolo" no app é a anotação 156 do cidadão (`web/src/v5/fiscalizacao.js:111-127`) |
| Rua ou endereço | FALTA | nenhuma coluna; `web/src/v5/lugares.js` só busca no cliente |
| Contornos de bairro | PARCIAL | 1 de 447 com polígono |
| Agregados com intervalo livre, comparação, mediana, participantes | PARCIAL | `estatisticas('30d'/'12m'/'tudo')`, rankings, 2 contagens |
| Lista e ficha administrativas paginadas | FALTA | listas sem paginação (salvo denúncias, 50) |
| Notas internas | FALTA | — |
| Favoritos por admin | FALTA | — |
| Estado "Recusado" | FALTA | enum sem esse valor; recusa da análise só marca `analise_recusada_em` e o problema segue `pendente` |
| Mudança livre de situação | FALTA (e não desejada) | só existem as transições de análise e verificação |
| Suspensão com prazo e reversão | FALTA | `admin_banir` permanente, apaga pontos, sem reversão |
| Fim da suspensão pela hora do servidor | FALTA | nenhum portão conhece prazo |
| Sinal de deslocamento | PARCIAL (só dados) | pontos de relato e horários existem; vistos não provam presença; nenhuma regra |
| Fila "Fraudes e duplicidades" | FALTA | nenhuma regra de duplicidade no servidor |
| Diretório e perfil para admin | FALTA | só `perfil_publico` |
| Recorrências | PARCIAL | `ciclos.fim`, `resolvido_em`, categoria e ponto existem; nenhuma função |
| Exportações CSV/JSON/PDF/XLSX com permissão | FALTA | — |
| Configuração versionada com histórico das 13 chaves | PARCIAL | `config_historico` sem leitura e só 2 chaves |
| Metas versionadas com recálculo em lotes | PARCIAL | `app.metas_especialidades` existe; trocar dispara recálculo de toda a população no commit (`app.gat_emblemas_todos`) |
| Tela administrativa | EXISTE (mínima) | `web/src/telas/admin.js`: observação, análise, verificação, denúncias e métricas |
| Botão de sair e limpeza da tela | FALTA | sair só em `eu.js:235-238`; a tela não é refeita |
| SW compatível com página separada | FALTA | navegação sempre vira `index.html` (`sw.js:68`) |
| Bibliotecas de mapa e ícones | EXISTE | idênticas ao kit |
| ExcelJS e pdf-lib | FALTA | não instaladas |
| Pilha local descartável e relógio fixo no banco | FALTA | só o GUC por transação nos testes SQL |
| Leitor independente de XLSX | PARCIAL | pypdf existe; openpyxl não; dá para ler com zip e XML da biblioteca padrão |

---

## 5. Riscos e conflitos

**Regras de precedência do contrato:**
- **P1:** a decisão funcional do contrato vale mais que o atalho de simulação.
- **P2:** regras, privacidade, autenticação e textos aprovados do app valem mais que o protótipo. Nunca se muda o sentido de uma métrica nem se afrouxa o servidor para imitar um exemplo.
- **P3:** produção só mostra dados reais. Os avisos de simulação só somem depois da integração.
- **P4:** toda divergência real fica registrada com imagem e justificativa.

| # | Risco ou conflito | Gravidade | Como se resolve |
|---|---|---|---|
| R1 | **Ver trecho** liga, em ordem de horário, os locais de uma conta. Os textos de privacidade dizem que pontos e horários ficam guardados, mas não que a equipe analisa deslocamentos. O contrato também pede "evitar coletar trilha contínua" | Alta | P2: sem frase nova aprovada, a função não vai ao ar (D3). Usar só relatos e confirmações, que tiveram presença conferida. Nunca usar vistos nem sorteios |
| R2 | **"Bairro mais frequente"** deduz onde a pessoa mora ou trabalha | Alta | P2: fica fora, salvo decisão contrária (D8) |
| R3 | **Nome e e-mail do cidadão.** O texto aprovado diz "Seu e-mail e o nome da sua conta Google nunca aparecem." | Alta | P2: o painel mostra só apelido e id interno (D9) |
| R4 | **Conta excluída.** O texto aprovado diz que os relatos ficam "sem identificação" e as fotos "deixam de aparecer". Hoje um admin em aal2 lê essas fotos | Média | P2: o admin também deixa de ver essas fotos (`foto_legivel` refeita) e os relatos nunca são agrupados pela conta excluída (D9) |
| R5 | **Banimento chamado de suspensão.** `erros.js:13` diz "Esta conta foi suspensa." para quem foi banido. Com suspensão real, esse texto fica falso | Média | Separar os textos, com aprovação do dono (D6) |
| R6 | **Banimento apaga pontos.** Sem os pontos, a reversão não devolve emblemas | Média | Excluir pela regra da conta válida em vez de apagar (D6) |
| R7 | **Contornos.** 446 bairros sem polígono; o protótipo usa 12 polígonos simulados | Alta (visual e dados) | P2/P3: nada de polígono simulado em produção (D4). As capturas 05 e 06 terão regiões explicadas |
| R8 | **"Recusado" não existe.** O texto de efeito do protótipo ("O relato sairá do mapa e dos indicadores") seria falso com a recusa atual | Alta | P2: definir por objeto antes do lote 05 (D13) |
| R9 | **"Alterar status" livre** permite marcar Resolvido sem confirmações | Alta | P2: só as transições que o servidor já aceita (D14) |
| R10 | **Comparação inflada.** Na captura 01, "Em validação +280,5%" compara a situação atual de duas coortes de idades diferentes | Média | P2: sem comparação a partir de base zero ou parcial, com aviso quando a idade da coorte distorce (D11) |
| R11 | **"Relatos recebidos" conta ocorrências.** Um problema reúne vários relatos | Média | Decisão do rótulo (D24) |
| R12 | **Mudar metas recalcula todo mundo no mesmo commit** e pode disparar festas em massa | Alta (desempenho) | Recálculo em lotes com progresso, sem festa por mudança de meta (D18) |
| R13 | **O SW troca `admin.html` pelo index** e grava por cima no cache | Alta (técnico) | Lote 02: só rede para `admin.html` e `assets/admin-*`, com teste nos dois sentidos |
| R14 | **Código do admin no pacote cidadão** (import estático) | Baixa | Lote 02: entrada separada; `#/admin` só redireciona |
| R15 | **Tela desenhada sobrevive ao sair** | Média | Lote 02: desmontar e revogar ao mudar a sessão |
| R16 | **Chave interna `admin_exige_mfa` legível** por visitante | Baixa | Lote 02: tirar da política de leitura pública, depois de conferir que o cidadão não a lê |
| R17 | **Sem protocolo e sem rua** | Alta (dados) | D5 e D7. Nada de rua inventada |
| R18 | **Zero diferença de pixels** é impossível onde o produto deve divergir: "Dados simulados", "Rodolfo", "Só ações locais", nomes reais, rasterização do mapa | Média | P3/P4: regiões explicadas por tela, sem mascarar painel inteiro (D12) |
| R19 | **Relógio do banco via PostgREST nunca foi testado** (`alter database … set app.agora_teste`) | Média | Lote 01: prova na pilha descartável. Sem prova, as capturas usam dados com datas absolutas e o relógio só no navegador |
| R20 | **ExcelJS do npm**: cerca de 170 pacotes e um sem licença (`buffers@0.1.1`) | Média | D2 |
| R21 | **RPCs antigas** sem motivo nem auditoria, executáveis por anon (que é recusado na hora) | Média | Lote 02: novo portão por área. Lote 05: novas versões com motivo. As antigas perdem o grant quando a tela antiga sai |
| R22 | **Admin pode banir admin** | Média | Recusar penalidade contra membro ativo da equipe. O dono desativa antes (D10) |
| R23 | **Alerta de deslocamento** pôr a conta em observação já tira o valor das contribuições (`app.conta_valida` exige `not em_observacao`), na prática uma sanção automática | Alta | P2: o alerta só entra na fila (D16) |
| R24 | **Recorrências por "mesma via"** pedem rua | Média | Só distância real (D15) |
| R25 | **Rótulos de categoria diferentes** ("Lixo e entulho" no protótipo, "Lixo ou entulho" no app) | Baixa | P2: valem os textos aprovados do app. Diferença registrada nas capturas |
| R26 | **`?revisar=1` é gancho de teste** do protótipo | Baixa | P1/P3: não entra no build. A captura 09 chega ao estado por cliques |
| R27 | **Tabela de bairros do relatório** não cabe com mais de 12 linhas | Média | D23 |
| R28 | **Segunda etapa perdida** tranca o admin para fora | Média | D20 |
| R29 | **Duas pilhas Supabase ao mesmo tempo** pesam na máquina | Baixa | Desligar a descartável ao fim de cada sessão de prova |
| R30 | **A unidade das métricas** (problema, ciclo ou relato) muda os totais | Alta | D11 fixa a unidade, e D24 fixa o rótulo |
| R31 | **Expirados naturais** não têm lugar nas 4 situações do protótipo | Média | D13 |

---

## 6. Decisões que dependem do dono

> **Aprovadas.** Em 22/12/2026 o dono aprovou todas as recomendações abaixo, inclusive os textos novos para o cidadão.

Cada decisão tem a pergunta, as opções, o que se ganha e o que se perde, a recomendação e o que fica parado até a resposta. O plano já segue as recomendações. Onde a resposta muda o trabalho, a tarefa está marcada "BLOQUEADO até decisão Dn".

### D1 · Onde mora o painel

- **Pergunta:** o painel abre numa página própria ou dentro do app cidadão?
- **Opções:**
  - (a) Página própria, `admin.html`, com os endereços iguais aos do protótipo (`admin.html#geral`, `admin.html?camada=calor#mapa`).
  - (b) Dentro do app, em `#/admin/geral` e semelhantes.
- **Ganha e perde:**
  - (a) Fica igual ao protótipo, e o cidadão não baixa nada do painel. Em troca, exige ajustar o service worker.
  - (b) Não mexe no service worker, mas obriga a reescrever todo o estilo para não brigar com o app e afasta o painel do protótipo.
- **Recomendação:** (a). O antigo `#/admin` passa a levar para `admin.html#geral`. Mantêm-se a sessão, a segunda etapa e as funções antigas: verificação, denúncias, em análise, observação e métricas das perguntas. O service worker não guarda nada do painel.
- **Bloqueia:** lote 02 inteiro.

### D2 · Como trazer a biblioteca do Excel

- **Pergunta:** usamos o arquivo do Excel que veio no kit ou instalamos pelo gerenciador de pacotes?
- **Opções:**
  - (a) Copiar o `exceljs.min.js` do kit, com a licença.
  - (b) Instalar pelo npm.
- **Ganha e perde:**
  - (a) São os mesmos bytes do protótipo aprovado, sem 170 pacotes extras. Atualizar fica manual.
  - (b) A atualização é automática, mas entra um pacote sem licença declarada e vários pacotes antigos.
- **Recomendação:** (a). O pdf-lib vem do npm (1.17.1, 5 pacotes, licenças limpas). Lucide, MapLibre e PMTiles já estão no app.
- **Bloqueia:** a parte de Excel do lote 08.

### D3 · "Ver trecho" e a frase de privacidade

- **Pergunta:** a equipe pode ver o traço entre os locais e horários das ações de uma conta? Se puder, você aprova a frase nova para o cidadão?
- **Opções:**
  - (a) Liberar com uma frase nova na página de privacidade.
  - (b) Não oferecer "Ver trecho" nem o mapa da conta.
  - (c) Mostrar só a lista de ações com horário, sem mapa nem distâncias.
- **Ganha e perde:**
  - (a) A equipe consegue perceber contas que "pulam" de um lado para o outro da cidade. Em troca, o cidadão passa a saber que isso é analisado.
  - (b) É o mais protetor, mas a tela 12 e a aba Mapa do perfil saem.
  - (c) Fica no meio-termo.
- **Recomendação:** (a), com cuidados:
  - Usar só relatos e confirmações, que exigiram estar perto. Nunca "Eu também vi", que não confere presença, nem a passagem perto de problemas (sorteios).
  - Mostrar sempre o aviso de que o traço liga locais de problemas e não prova onde a pessoa esteve. A distância pode errar em algumas centenas de metros por causa do raio de presença e do GPS.
  - **Frase proposta, a acrescentar na privacidade:** "Para conferir abusos, a equipe do projeto pode ver os horários e os locais dos problemas que sua conta relatou ou confirmou."
- **Bloqueia:** a tela 12, a aba Mapa do perfil, o sinal automático de deslocamento (D16) e o cenário E3 na parte do trecho.

### D4 · Contornos dos bairros

- **Pergunta:** o banco tem contorno de só 1 dos 447 bairros. Como mostrar o modo "Bairros" do mapa?
- **Opções:**
  - (a) Importar contornos reais de uma fonte. Exige baixar dados e decidir a licença, e a autorização de redistribuição do GeoJundiaí ainda está pendente.
  - (b) Desenhar o contorno só onde ele existe. Os outros bairros aparecem como "sem contorno" na lista e no ranking, com os números certos.
  - (c) Usar os 12 contornos simulados do kit.
- **Ganha e perde:**
  - (a) Fica completo, mas depende de terceiros.
  - (b) É verdadeiro hoje, mas o mapa fica quase vazio no modo Bairros.
  - (c) Não é permitido em produção.
- **Recomendação:** (b) agora e (a) depois. Nos testes visuais, os 12 contornos do kit podem entrar só no banco descartável, marcados como dado de teste.
- **Bloqueia:** o modo Bairros (05, 06), os mapas de bairro do relatório e a fidelidade das capturas 05 e 06.

### D5 · Número de protocolo

- **Pergunta:** criamos um número fixo para cada problema, no formato "JO-00123"? O cidadão também vê esse número?
- **Opções:**
  - (a) Número sequencial guardado no banco, visível só para a equipe.
  - (b) O mesmo, visível também para o cidadão.
  - (c) Um código calculado do identificador interno, sem guardar nada.
- **Ganha e perde:**
  - (a) Não mexe no app cidadão.
  - (b) Ajuda o cidadão a citar o caso, mas pode confundir com o protocolo da Prefeitura (156) que ele já anota no app.
  - (c) Não é sequencial e fica feio.
- **Recomendação:** (a). Os problemas que já existem recebem números pela ordem de criação. Os números nunca são reaproveitados.
- **Bloqueia:** a busca por protocolo, as tabelas de todas as telas e a migração do lote 01.

### D6 · Suspensão temporária e os textos para o cidadão

- **Pergunta:** criamos suspensão com prazo, além do banimento? Você aprova os textos novos que o cidadão vai ler?
- **Opções:**
  - (a) Suspensão de 1 a 365 dias e banimento definitivo, como no protótipo. O banimento deixa de apagar os pontos, então uma reversão devolve tudo.
  - (b) Só banimento, como hoje.
- **Ganha e perde:**
  - (a) Dá para punir com proporção e corrigir um erro. Em troca, mexe nas regras do app cidadão.
  - (b) Não muda nada, mas a tela 13 e a central de penalidades perdem metade do sentido.
- **Recomendação:** (a), com estes efeitos:
  - **Suspensão:** impede ações novas (relatar, "Eu também vi", confirmar, contestar, responder pergunta, enviar foto). Os relatos e emblemas antigos ficam como estão.
  - **Banimento:** o que já acontece hoje (perfil público escondido, contribuições que não contam), mas sem apagar os pontos.
- **Textos propostos, a aprovar:**
  - Suspensão: "Esta conta está suspensa até 15/01/2027 às 14h30. Até lá, você pode ver o mapa, mas não pode relatar, confirmar nem responder perguntas."
  - Banimento: "Esta conta foi banida e não pode mais relatar, confirmar nem responder perguntas."
  - Confirmação do banimento no painel, no lugar de "Os relatos existentes permanecem inalterados.", que seria falso: "Os relatos da conta continuam no mapa, mas deixam de contar para publicar e resolver problemas."
- **Bloqueia:** o lote 05 na parte de penalidades, as capturas 13 a 15 e o cenário E3.

### D7 · Busca por rua

- **Pergunta:** o banco não guarda nome de rua. Como fica a busca "Protocolo, rua ou bairro"?
- **Opções:**
  - (a) Buscar por protocolo, bairro e pelo texto que o cidadão escreveu.
  - (b) Calcular uma "via aproximada" a partir da lista de ruas que o app já carrega, sempre com a palavra "aproximada".
  - (c) Guardar a rua no banco a partir de agora.
- **Ganha e perde:**
  - (a) É sempre verdadeiro, mas a palavra "rua" do campo de busca fica sem efeito.
  - (b) Ajuda, mas pode errar de rua em esquinas.
  - (c) Precisa de uma fonte de endereços.
- **Recomendação:** (a). O campo passa a dizer "Protocolo, bairro ou descrição". A opção (b) fica para depois, se você quiser. Nenhuma rua é inventada.
- **Bloqueia:** a busca da lista (07), a coluna Local, o bloco "Repetições por rua" das recorrências (D15) e o texto da captura 07.

### D8 · "Bairro mais frequente" de cada pessoa

- **Pergunta:** a Comunidade mostra e exporta o bairro onde cada pessoa mais participa?
- **Opções:**
  - (a) Não mostrar nem exportar.
  - (b) Mostrar só na tela, sem exportar.
  - (c) Mostrar e exportar, como no protótipo.
- **Ganha e perde:** o dado ajuda a entender a participação, mas aponta onde a pessoa mora ou trabalha. Nenhum texto aprovado avisa isso.
- **Recomendação:** (a).
  - O filtro "Bairro de participação" pode ficar, porque os relatos já são públicos por problema.
  - Saem a coluna, a exportação e o bloco "Participação por bairro" do perfil, que mostra a mesma coisa.
- **Bloqueia:** a coluna e a exportação da Comunidade (16) e o bloco do perfil (17).

### D9 · Como cada pessoa aparece no painel

- **Pergunta:** o painel mostra e-mail ou nome do Google do cidadão?
- **Opções:**
  - (a) Só o apelido e o número interno da conta.
  - (b) Também o e-mail, só para o dono.
- **Ganha e perde:** (b) facilita contato, mas desmente a frase aprovada "Seu e-mail e o nome da sua conta Google nunca aparecem."
- **Recomendação:** (a), com mais três regras:
  - Os membros da equipe aparecem pelo próprio e-mail de login.
  - Os relatos de conta excluída aparecem como "conta excluída" e nunca agrupados por conta.
  - As fotos de conta excluída também somem para a equipe.
- **Bloqueia:** a lista, a ficha, a Comunidade e as exportações (07, 08, 16–19).

### D10 · A conta do dono

- **Pergunta:** como se define quem é o proprietário, e o que o protege?
- **Recomendação:**
  - Em produção, por um comando de banco feito uma vez e descrito no documento de implantação. No ambiente local, por uma conta de teste semeada.
  - O dono não pode ser desativado nem rebaixado, e sempre existe ao menos um dono.
  - O dono não pode ser suspenso, banido nem excluir a própria conta enquanto for o único dono. Mensagem: "Transfira a função de proprietário antes de excluir a conta."
  - Também fica proibido punir um membro ativo da equipe pelo painel. É preciso desativá-lo antes.
- **Opção:** criar já a transferência de dono pelo painel. Recomendo deixar para depois.
- **Bloqueia:** o lote 02 e a captura 29.

### D11 · Como os números são contados (informativo)

Não é pergunta. São as regras que vou seguir, porque o texto do contrato vale mais que o exemplo do protótipo:
- **Unidade:** a ocorrência, ou seja, o problema com seu protocolo.
- **Data:** a do primeiro relato.
- **Situação:** a atual.
- **Reaberturas:** um problema reaberto conta uma vez só.
- **Consertos realizados no período** é um número à parte. Ele conta os consertos concluídos dentro das datas, mesmo de problemas registrados antes. Aparece na nota da Visão geral e nas exportações.
- **Taxa de resolução:** resolvidos da coorte ÷ total elegível. Média e mediana usam só consertos concluídos, do início do ciclo à confirmação.
- **Sem comparação inflada:**
  - sem comparação quando a base anterior é zero;
  - sem comparação quando o período anterior começa antes do primeiro dado do banco;
  - nesses casos o painel mostra "Sem comparação".
- **Recusados ficam fora** de todos os indicadores, e cada tela diz isso.
- **Fuso:** os dias começam e terminam no horário de Jundiaí.
- **Exportações:** toda célula CSV que começa com `=`, `+`, `-`, `@`, tabulação ou retorno ganha um apóstrofo, em todas as exportações.

### D12 · Como provar a igualdade visual

- **Pergunta:** as capturas do protótipo usam dados inventados. Onde reproduzimos esses dados para comparar?
- **Opções:**
  - (a) Uma segunda instalação local do banco, descartável, só para as provas.
  - (b) O banco local atual, apagado e recriado.
- **Ganha e perde:**
  - (a) Não toca nos dados de teste atuais, mas pesa mais na máquina.
  - (b) É mais leve, mas apaga as contas de teste (que podem ser recriadas).
- **Recomendação:** (a).
  - Os dados vêm do mesmo gerador do protótipo (semente 2026), copiado para um semeador que só roda no ambiente local.
  - O relógio fica fixo em 22/12/2026 15h30 no navegador e no banco.
  - Onde o produto precisa ser diferente, a diferença é mostrada lado a lado com explicação, sem esconder painéis inteiros: "Dados simulados" removido, nomes de verdade e o mapa.
- **Bloqueia:** os lotes 01 e 11.

### D13 · O que é "Recusado"

- **Pergunta:** o app não tem a situação "Recusado". O que quer dizer recusar cada coisa?
- **Como é hoje:** recusar a publicação deixa o problema aguardando confirmação. Ele volta à análise se chegarem relatos novos e expira em 60 dias se nada mudar. "Falso" na verificação encerra o problema como expirado. Denúncia aceita esconde o relato.
- **Opções:**
  - (a) Manter as regras de hoje e só dar nome certo às coisas:
    - Recusadas = problemas cuja publicação a equipe recusou e que seguem parados, mais os marcados como falsos;
    - os expirados por prazo ganham uma aba própria, "Expiradas";
    - o relato escondido por denúncia continua sendo coisa do relato, não do problema.
  - (b) Criar uma situação nova "recusado" no app cidadão, que tira o problema do mapa na hora.
- **Ganha e perde:**
  - (a) Não muda regra nenhuma, mas cria uma quinta aba e troca o texto de efeito do protótipo. O texto passa a ser: "A publicação será recusada. O problema continua aguardando confirmação e só volta à análise com relatos novos. Sem novidade, expira em 60 dias."
  - (b) Fica igual ao protótipo, mas muda o app cidadão, as estatísticas públicas e os testes da v5.
- **Recomendação:** (a). Nos números, os expirados entram em "recebidos" com uma nota ("inclui N expirados sem confirmação").
- **Aprovado pelo dono em 23/12/2026:** a publicação que a equipe recusou, sem relato novo válido, continua "Recusado" depois dos 60 dias. Não passa para "Expirado".
- **Bloqueia:** as abas da lista (07), o formulário de recusa (09), a fila (10) e os indicadores (01, 20).

### D14 · Até onde vai "Alterar status"

- **Pergunta:** o protótipo deixa mudar qualquer situação para qualquer outra. Isso pode?
- **Opções:**
  - (a) Só as mudanças que o servidor já aceita para aquele caso:
    - na análise de publicação: aprovar ou recusar;
    - na análise de conserto: aprovar ou recusar;
    - na verificação: continua aberto, resolvido ou falso.
  - (b) Qualquer mudança, como no protótipo.
- **Ganha e perde:**
  - (a) Mantém verdadeira a frase "Resolvido quer dizer que moradores confirmaram ou que a equipe decidiu", sem burlar as confirmações.
  - (b) Dá liberdade, mas permite "resolver" sem ninguém ter confirmado e reabrir sem relato.
- **Recomendação:** (a). O botão "Alterar status" continua, mas a lista de opções mostra só as permitidas.
- **Bloqueia:** o formulário de decisão do lote 05.

### D15 · Recorrências sem nome de rua

- **Pergunta:** o protótipo considera "mesma rua aproximada" como recorrência e tem uma tabela "Repetições por rua". Sem ruas no banco, o que fazemos?
- **Opções:**
  - (a) Usar só a distância real (até 100 m, mesma categoria) e esconder a tabela por rua.
  - (b) A tabela com "via aproximada" (ver D7 b).
  - (c) Trocar a tabela por "Repetições por bairro".
- **Recomendação:** (a). E mais duas regras:
  - Quando não houver par dentro do raio e a tela mudar sozinha para "Todos os pares", ela avisa: "Nenhum par até 25 m; mostrando todos até 100 m."
  - Reabertura do mesmo protocolo nunca conta como recorrência.
- **Bloqueia:** o bloco por rua da captura 23.

### D16 · O alerta de deslocamento põe a conta em observação?

- **Pergunta:** hoje, entrar em observação faz as ações da pessoa pararem de contar até a equipe liberar. O alerta de deslocamento também deve fazer isso?
- **Opções:**
  - (a) O alerta só entra na fila para a equipe olhar.
  - (b) O alerta também põe em observação, como as outras regras.
- **Ganha e perde:**
  - (a) Respeita o contrato ("o alerta isolado nunca aplica sanção automática"), porque o traço é um sinal fraco.
  - (b) Protege mais rápido, mas pode punir quem só relatou dois problemas longe um do outro.
- **Recomendação:** (a).
- **Bloqueia:** o sinal automático (lote 05). Também depende de D3.

### D17 · O que entra em "Fraudes e duplicidades"

- **Pergunta:** o servidor não tem regra de duplicidade. O que essa fila mostra?
- **Opções:**
  - (a) Só o que já existe: problemas ligados a sinais de grupo (grupinho, contas em sequência) e a problemas marcados como falsos. As possíveis duplicatas (mesma categoria até 100 m) aparecem só como contexto dentro da ficha.
  - (b) Criar uma regra nova de duplicidade, que alimenta a fila.
- **Recomendação:** (a). O cartão nunca mostra número inventado e, quando estiver vazio, diz "Nenhuma pendência".
- **Bloqueia:** a contagem do cartão (10) e a regra (b), se escolhida.

### D18 · Efeito de mudar as metas dos emblemas

- **Pergunta:** quando uma meta muda, quem ganha um nível vê a festa? Quem perde um nível perde mesmo?
- **Opções:**
  - (a) Os níveis seguem a regra nova, para cima e para baixo, como já acontece com os estornos. Não há festa para nível ganho por mudança de meta. Antes de salvar, o painel mostra quantas pessoas ganham e quantas perdem cada nível.
  - (b) Ninguém perde nível já ganho.
  - (c) Há festa também para quem subiu por mudança de meta.
- **Recomendação:** (a). O recálculo roda em lotes, com progresso e retomada, e não trava o app.
- **Bloqueia:** salvar metas (28, cenário E6).

### D19 · Como um novo administrador entra

- **Pergunta:** quando o dono cadastra alguém, como essa pessoa ganha acesso?
- **Opções:**
  - (a) O dono cadastra nome e e-mail. A pessoa entra no app com esse mesmo e-mail, já confirmado. Na primeira visita ao painel, o vínculo acontece sozinho e ela faz a segunda etapa. Nenhum e-mail é enviado pelo projeto.
  - (b) O sistema manda um convite por e-mail. Em produção isso exige um servidor de e-mail; localmente o e-mail fica preso no Inbucket.
- **Recomendação:** (a). É mais simples e não envia nada para fora.
- **Bloqueia:** o cadastro (30) e o cenário E1.

### D20 · Se um administrador perder o autenticador

- **Opções:**
  - (a) Um procedimento manual descrito na documentação, feito pelo dono no banco.
  - (b) Um botão do dono "Redefinir segunda etapa" para outro membro, com registro.
- **Recomendação:** (a) agora, (b) depois.
- **Bloqueia:** só a documentação do lote 11.

### D21 · Onde ficam as funções antigas sem lugar no protótipo

- **Pergunta:** as métricas das perguntas sorteadas e a distribuição dos emblemas não têm cartão no protótipo. Onde colocá-las?
- **Recomendação:**
  - Métricas das perguntas: num bloco recolhível "Como as perguntas estão funcionando" em Configurações › Validação, abaixo do simulador.
  - Distribuição dos emblemas: em Configurações › Emblemas, uma linha "Pessoas em cada nível".
  - As duas ficam fora da área das capturas, com a diferença registrada.
- **Opção:** colocá-las em Estatísticas.
- **Bloqueia:** nada crítico. Está no lote 09.

### D22 · O que o histórico registra das consultas

- **Pergunta:** além das decisões, quais leituras ficam registradas, e por quanto tempo?
- **Recomendação:**
  - Registrar:
    - a abertura de cada área, uma vez por visita, como no protótipo;
    - fichas, contas, perfis e trechos abertos;
    - cada exportação, em três momentos: pedida, concluída e falhou.
  - Guardar sem prazo no V1, com revisão antes de publicar. Ninguém da equipe edita nem apaga.
- **Bloqueia:** nada. Está nos lotes 02 e 10.

### D23 · Relatório com muitos bairros

- **Pergunta:** a tabela de bairros do relatório cabe 12 linhas, e Jundiaí tem muito mais. O que fazer?
- **Opções:**
  - (a) A tabela continua na página seguinte, com o cabeçalho repetido, sem cortar nada.
  - (b) Mostrar os 12 maiores e somar o resto em "Demais bairros".
- **Recomendação:** (a).
- **Bloqueia:** o modelo "Fiscalização por bairro" do lote 08.

### D24 · O nome do número "Relatos recebidos"

- **Pergunta:** o painel conta ocorrências (um problema pode reunir vários relatos), mas o cartão diz "Relatos recebidos". Trocamos o nome?
- **Opções:**
  - (a) "Ocorrências recebidas" em todo o painel.
  - (b) Contar relatos de verdade (cada pessoa conta). Mas a situação é do problema, então um problema resolvido com 3 relatos contaria 3 vezes em "Resolvidos".
  - (c) Manter o nome com uma nota.
- **Recomendação:** (a). É uma diferença pequena de texto nas capturas 01, 20 e 24, registrada com imagem.
- **Bloqueia:** os textos das telas A, G e H.

---

## 7. Apêndices

### Apêndice A · Detalhe por tela

**Shell (todas):**
- Menu "Monitoramento" (geral…comunidade) e "Análise" (estatísticas…administradores), lateral de 224 px.
- O selo em Moderação conta pendências no período.
- "Abrir aplicativo" aponta para `./`, em nova aba. `#theme` alterna `body.dark`, sem guardar.
- O bloco da pessoa vem da sessão, nunca "Rodolfo".
- Cabeçalho: "Jundiaí, SP", título por tela, `#date` e `#export`. A etiqueta "Dados simulados" sai em produção.
- Barra de filtros com bairro, categoria, situação (0..2), "Limpar" e o intervalo explícito.
- Diálogo de período: 7/30/90 e datas de hoje−364 a hoje. Agrupa por semana acima de 65 dias.
- Área proibida: o menu não mostra, a URL direta troca para a primeira área permitida e aparece o aviso "Área indisponível para este perfil".
- Um `<dialog>` por camada. Escape fecha só a de cima.

**A Visão geral:**
- Os cartões abrem a lista filtrada.
- Evolução com agrupamento D/S/30, séries ativáveis (a última não desliga) e dica no ponteiro. Um clique abre a lista do intervalo.
- Rankings com os 5 maiores e "Ver todas".
- Minimapa só agregado por bairro, nunca como posição de relato.
- Últimas: 5 linhas, 6 ordens.
- Ficha rápida.
- Exportação:
  - 5 conteúdos (detalhadas, matriz, diária, categoria, bairro) e 2 formatos;
  - CSV com BOM, `;`, aspas e CRLF; JSON sem `simulado`;
  - nome `juntos-<tela>-<tipo>-<de>_<ate>`.
- Falta no protótipo: equivalente em texto do gráfico. Será acrescentado como tabela recolhível.

**B Mapa:**
- 3 modos com `aria-pressed`.
- A taxa limpa a situação, com o aviso "A taxa inclui todas as situações.".
- Pontos com pinos `pino-{situação}-{categoria}.svg` e grupos.
- Calor com intensidade por zoom.
- Bairros com quantidade e taxa, classes de volume `ceil(max/5)`, classes de taxa <30/30/40/50/≥60, cinza "Sem dados".
- Lateral por bairro e categoria. Matriz bairro × categoria navegável e exportável.
- Atribuição "GeoJundiaí · © OpenStreetMap", mais "Bairros: © OpenStreetMap (ODbL)" enquanto os contornos forem OSM.

**C Ocorrências:**
- Busca, bairro, categoria, "Mais filtros" (dias sem resolução 0/7/15/30; só acompanhadas, com foto, sinalizadas), "Limpar", chip ativo e "Voltar à análise".
- Abas Todas/Em aberto/Em validação/Resolvidas/Recusadas, mais Expiradas (D13).
- Ordem por categoria, local, registro, duração, apoios e situação. Empate pelo protocolo.
- Página de 10/25/50.
- Ficha: Resumo/Histórico/Notas.
  - Fotos ampliáveis ou "Sem foto anexada".
  - Mapa ampliável com o ponto real.
  - Linha do tempo de `eventos` e `ciclos` mais as decisões auditadas.
  - Notas com autor e horário reais, até 600 caracteres.
  - Anterior/próxima pela sequência do recorte inteiro.
- Apoios = vistos ("Eu também vi").

**D Moderação:**
- 4 cartões de fila e 2 abas (Fila de revisão / Histórico de decisões).
- Busca por protocolo, conta ou motivo. Ordem mais recentes/mais antigas. Página de 10.
- Painel de decisão só quando o servidor diz que o caso é elegível. Motivo obrigatório até 500 caracteres. Texto de efeito antes de confirmar.
- Sanção em duas etapas.
- Conta: abas Tudo/Relatos/Confirmações/Ligadas ao alerta. "Ver trecho" com dia, trechos, A/B, distância em linha reta, intervalo e média teórica.
- Critério `metros × 0,06 / (minutos + 1) > 120`.
- Cartões e trechos sem regra por número de protocolo.

**E Penalidades:**
- Busca (com `#123` exato) e ordem recentes/vencimento.
- Cartões Suspensas/Banidas/Expiram em 24 h/Revertidas.
- Abas ativas/suspensas/banidas/encerradas. As abas "expiram" e "revertidas" só pelos cartões.
- Tempo restante pela hora do servidor, com atualização a cada 60 s.
- Reversão com motivo e aviso de concorrência "Esta penalidade já terminou ou foi alterada. Atualize a lista.".

**F Comunidade:**
- Indicadores: contas, ativos em 30 dias, confirmações em 365 dias, com emblemas.
- Busca por apelido ou `#conta`, bairro de participação e situação (Regular/Em análise/Em observação/Suspensa/Banida).
- 4 ordens. Página de 10.
- Perfil em 5 abas. A ficha dentro do perfil tem faixa "Voltar ao perfil" e não tem painel de decisão.
- Emblemas: 13 especialidades e 37 conquistas, com os níveis do servidor.

**G Estatísticas:**
- Diálogo com 7/30/90/180 e comparação automática, manual (sem sobreposição, dentro de 365 dias) ou desligada.
- 8 indicadores: recebidos, taxa, mediana, participantes, média, abertos, validação, resolvidos.
- Série com faixa de teclado. Anel. Rankings com variação. Tabela de comparação.
- Grade 7×8 (seg…dom × faixas de 3 h).
- Recorrências:
  - raio 10/25/50/100 m;
  - dentro/fora/todos;
  - ordem recentes/curtos/perto;
  - lista de 40 por bloco;
  - mapa com A, B, círculo e linha;
  - "Conserto anterior" quando há vários candidatos.

**H Relatórios:**
- 4 modelos. Título até 80, observação até 240. Períodos 7/30/90/180/365 ou livre.
- Vários bairros e categorias. Situação. 7 seções. 4 mapas.
- A4 em canvas de 1600×2264, com paginação por alturas fixas.
- PDF de uma imagem por página. Excel com "Página N", Resumo, Indicadores, Bairros, Categorias, Evolução, Horários e Ocorrências, com tipos corretos.
- Bloqueia sem período válido, sem seção, sem linhas ou com o mapa pendente ou em falha. Descarta capturas velhas.

**I Configurações:**
- Validação com 13 campos (Apêndice C) e simulador de GPS, agrupamento, publicação, perguntas e decisões.
- Emblemas com 13 entradas e metas N1–N3 (quantidade, variedade) e simulação.
- Histórico com as últimas 30 versões e "Recuperar versão anterior" para o rascunho.
- Revisão com diff e motivo opcional (até 180). Conflito: "Outra aba salvou alterações. Recarregue antes de editar.".

**J Administradores:**
- Equipe com busca, Todos/Ativos/Desativados, cadastro (nome até 70, e-mail até 150) e perfil de acesso.
- Matriz R/W/X com as regras de dependência (Apêndice D).
- Desativar/Reativar preservando as permissões.
- Ver como: faixa, menu filtrado, controles escondidos, nenhuma escrita, retorno ao rascunho.
- Guarda "Descartar alterações?".

**K Auditoria:**
- Filtros de pessoa, tipo (12), período (tudo/hoje/7/30/livre) e busca. Atualizar.
- Cabeçalhos por dia. Página de 10.
- Detalhe com autor, data, objeto, antes → depois, motivo e contexto.
- Decisão abre a ficha sobre o histórico, com faixa da decisão, anterior/próxima só entre decisões com ficha e retorno com seleção, página, busca, foco e rolagem.
- Sem "Só ações locais" nem etiquetas Exemplo/Local em produção.

**L Tema escuro:** os tokens `body.dark` do `dash.css` e as sobrescritas por módulo. A folha A4 continua clara.

### Apêndice B · Funções existentes (última definição)

| Função | Arquivo:linha | Grant |
|---|---|---|
| `admin_resumo()` | `20261215000300_admin_mfa.sql:37` | anon, authenticated |
| `admin_metricas_perguntas(int)` | `20261217000800_perguntas_exibidas.sql:208` | authenticated |
| `admin_distribuicao_emblemas()` | `20261218000310_emblemas_nivel.sql:275` | authenticated |
| `admin_listar_observacao()` | `20261210001400_observacao_contas.sql:148` | anon, authenticated |
| `admin_liberar(uuid)` | `20261216000200_sorteio_publicar.sql:564` | anon, authenticated |
| `admin_banir(uuid)` | `20261210001900_correcoes_finais.sql:438` | anon, authenticated |
| `admin_listar_em_analise()` | `20261216000300_sorteio_continua.sql:450` | anon, authenticated |
| `admin_decidir_analise(uuid, bool)` | `20261216000300_sorteio_continua.sql:397` | anon, authenticated |
| `admin_decidir_verificacao(uuid, text)` | `20261216000500_sorteio_falso_ciclo.sql:6` | anon, authenticated |
| `admin_listar_denuncias()` | `20261217000600_denuncias_fila.sql:11` | anon, authenticated |
| `admin_decidir_denuncia(uuid, text)` | `20261217000600_denuncias_fila.sql:52` | anon, authenticated |
| `admin_ocultar_relato(uuid)` | `20261210000800_contas.sql:111` | anon, authenticated |
| `admin_definir_limiar(text, int)` | `20261216000200_sorteio_publicar.sql:622` | anon, authenticated |

Internas usadas pelo painel:
- `app.exigir_admin`, `app.sessao_aal2`, `app.cfg`;
- `app.conta_valida` (exige `not banido and not em_observacao`), `app.exigir_usuario_apto` (gera `conta_banida`), `app.pode_ver_pendentes`;
- `app.colocar_em_observacao`, `app.checar_regras_na_hora`, `app.rodar_varredura`;
- `app.recalcular_emblemas*`, `app.marcar_emblemas`, `app.gat_emblemas_todos`.

Cron: `varrer-suspeitas` `*/15 * * * *`, `expirar-pendentes` `20 6 * * *`, `limpar-sorteios` `30 6 * * *`.

### Apêndice C · Chaves de configuração do §I

| Campo | Chave | Valor local | Validação no painel |
|---|---|---|---|
| Raio de presença | `raio_presenca_m` | 150 m | inteiro ≥ 1 |
| Margem do GPS | `precisao_max_m` | 100 m | inteiro ≥ 1 |
| Idade da leitura | `idade_max_s` | 30 s | inteiro ≥ 1 (vale no aparelho) |
| Agrupamento | `raio_agrupamento_m` | 40 m | inteiro ≥ 1 |
| Chance inicial | `sorteio_chance_pct` | 50% | 0..100 |
| Teto ampliado | `sorteio_chance_max_pct` | 75% | 0..100 e ≥ chance |
| Ampliar após | `dias_ampliar_sorteio` | 7 dias | inteiro ≥ 1 |
| Prazo para responder | `sorteio_validade_min` | 10 min | inteiro ≥ 1 |
| Perguntas por pessoa | `sorteio_max_dia` | 5 em 24 h | inteiro ≥ 1 |
| Publicar | `confirmacoes_sorteadas_publicar` | 2 | inteiro ≥ 1 |
| Descartar pendência | `nao_para_descartar` | 2 | inteiro ≥ 1 |
| Encaminhar para análise | `nao_para_analise` | 3 | inteiro ≥ 1 |
| Confirmar conserto | `confirmacoes_para_resolver` | 3 | inteiro ≥ 1 |

- `validacao_sorteio` (1) é a chave liga/desliga. O painel a mostra só para leitura.
- `relatos_para_publicar` (3) vale quando o sorteio está desligado.
- As chaves `obs_*` e `admin_exige_mfa` não aparecem no painel.
- Os limites finais saem do código do servidor e são conferidos no lote 09, antes de valerem no painel.

### Apêndice D · Permissões

| Perfil | geral | mapa | lista | moderacao | penalidades | comunidade | estatisticas | relatorios | configuracoes |
|---|---|---|---|---|---|---|---|---|---|
| Moderação | R | R | RW | RW | R | R | · | · | · |
| Análise | RX | RX | R | · | · | · | RX | RX | · |
| Consulta | R | R | R | · | · | · | R | · | · |
| Gestão | RX | RX | RWX | RWX | RWX | RX | RX | RX | RW |
| Personalizado | · | · | · | · | · | · | · | · | · |

- **W existe só** em lista (notas e acompanhar), moderacao (decisões), penalidades (aplicar e reverter) e configuracoes (regras e metas).
- **X existe** em todas, menos configuracoes.
- **Regras de dependência:**
  1. W ou X implica R.
  2. Tirar R limpa a área.
  3. Penalidades W garante moderacao R e lista R.
  4. Qualquer moderacao garante lista R.
  5. Sem lista, sem moderacao.
  6. Sem moderacao, penalidades perde W.
  7. Mudança manual vira "Personalizado".
- Equipe e auditoria são só do dono.
- **As funções antigas mudam de portão no lote 02:**
  - `admin_resumo`: qualquer membro ativo;
  - listas de observação, análise e denúncias: moderacao R;
  - liberar, decidir análise, verificação e denúncia, ocultar: moderacao W;
  - banir: penalidades W;
  - definir limiar: configuracoes W;
  - métricas de perguntas: configuracoes R;
  - distribuição de emblemas: comunidade R.

### Apêndice E · Textos aprovados que limitam o painel

- `web/src/v5/textos-servico.js:8-14` (PRIVACIDADE):
  - o que é público;
  - o GPS "não fica guardada junto com o relato";
  - a navegação "Essa posição não fica guardada. Fica registrado perto de quais problemas você passou, com data e hora";
  - fotos sem metadados.
- `#avisoExcluir`: ao excluir, os relatos continuam "sem identificação" e as fotos "deixam de aparecer".
- Auditoria I-23: "Resolvido quer dizer que moradores confirmaram ou que a equipe decidiu".
- `erros.js:13` `conta_banida`: "Esta conta foi suspensa." Precisa ser separado (D6).

### Apêndice F · Só de simulação (não entra no build)

- **Gerador de dados:**
  - PRNG `seed=2026` e gerador `db` (`dash.js:21-36`);
  - relógio relativo; `demoWeekday`;
  - `assignReason` por módulo do protocolo;
  - `fraud()`, `overdue()` de 15 dias;
  - `accountEvents`/`scanTravel` fabricados;
  - `penaltyExamples`; nomes fictícios com "Rodolfo"; `memberBadges` no cliente.
- **Textos e etiquetas de simulação:**
  - "Dados simulados", "Simulação local", "Salvo neste navegador", "Só ações locais", "Exemplo/Local";
  - "Foto ilustrativa · IA", "Ponto simulado", "DADOS SIMULADOS" no A4;
  - `simulado:true` no JSON; prefixo `juntos-simulado-`.
- **Ganchos e dados locais:**
  - `?revisar=1`;
  - chaves `jdo-demo-*` do localStorage (7);
  - `exemplos.png`;
  - os 12 bairros fixos.

### Apêndice G · Ambiente e portas

| Uso | Porta |
|---|---|
| Vite do usuário | 5173 (nunca usar) |
| Supabase local atual | API 54321, DB 54322, shadow 54320, Studio 54323, Inbucket 54324, analytics 54327, pooler 54329 |
| Servidor do kit (`node servir.mjs`) | 47833 |
| Referência e validação da v5 | 47838, 47839 |
| Pilha descartável do V1 (proposta) | 55320–55329 (API 55321, DB 55322) |
| Prévia do painel | livre, por `portaLivre()`, nunca as acima nem 4180 e 47832 |

Ambiente conferido: Node 24.19.0, npm 11.17.0, Docker 29.8.2, Python 3.14.4 com Pillow 12.2.0 e pypdf 6.14.2 (sem openpyxl), Edge 159.0.4402.72 (o mesmo build das capturas). O CLI do Supabase roda por `npx`.

### Apêndice H · Ativos e licenças

- **Idênticos ao app (86):**
  - 13 emblemas base e 36 níveis em `web/public/juntos/emblemas/**`;
  - 27 pinos;
  - `olho.svg`, `bairro.svg`, `jundiai.pmtiles`, `busca.json`, `creditos.txt`;
  - Manrope e League Spartan (latin).
- **Sem par no app:**
  - `conta/colecao.js` e `regras.js`, comparados por comportamento com `app.metas_especialidades`;
  - duas licenças de mesmo conteúdo;
  - `referencia/licencas.txt`;
  - `painel/bairros.json` (GeoJundiaí, 74 feições; não vai para produção sem D4).
- **Licenças:**
  - MapLibre e PMTiles: BSD-3-Clause;
  - Lucide: ISC;
  - ExcelJS: MIT, com JSZip 3.10.1 MIT;
  - pdf-lib: MIT, com pako MIT/Zlib e tslib 0BSD;
  - fontes: OFL;
  - bairros: OSM ODbL.
- A redistribuição dos dados municipais continua pendente antes de publicar.
