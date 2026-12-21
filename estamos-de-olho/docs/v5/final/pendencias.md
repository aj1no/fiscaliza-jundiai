# Pendências da integração v5 final

Criado na Tarefa 3 e completado na Tarefa 11.

## Antes da publicação (manuais)

- [ ] **Dados municipais: condições de redistribuição.** Verificar, junto à Prefeitura de Jundiaí
  (GeoJundiaí e SITU), as condições de redistribuição dos dados que o app embute
  (`public/juntos/jundiai.pmtiles`, `linhas.json`, `locais.json`, `busca.json`). O app não atribui
  nenhuma licença aberta a esses dados nem ao próprio código. A página Sobre só credita as fontes.
  A verificação é manual e precisa acontecer antes da publicação.
- [ ] **`fsevents` sem texto.** Pacote só de desenvolvimento (macOS), ausente na máquina de build: sai com
  "O pacote não inclui o texto da licença." no inventário. Os binários de `lightningcss-*` e
  `@rolldown/binding-*` herdam o texto do pacote principal, e `pmtiles` e `murmurhash-js` têm o texto em
  `scripts/v5/licencas-extra/`. O build falha se um item de produção ficar sem texto.
- [ ] **Stories em aparelho real.** O navegador de teste não abre o seletor nativo de compartilhamento: a prova
  automática stuba `navigator.share` e `navigator.canShare`. Conferir à mão, com uma conquista de verdade (a
  ficha "Compartilhar conquista" e a festa "Compartilhar nos Stories"):
  - Android (Chrome): o botão "Compartilhar" aparece, o seletor nativo lista o Instagram, o PNG de 1080 × 1920
    chega ao Story sem corte e cancelar o seletor não mostra erro;
  - iOS (Safari): o mesmo, e "Salvar imagem" grava o arquivo para escolher na galeria;
  - desktop (Chrome, Firefox e Safari): "Salvar imagem" baixa `juntos-de-olho-<emblema>-<nível>.png`; onde o
    navegador não aceita arquivos no Web Share, o botão "Compartilhar" fica oculto e a mensagem manda usar a galeria.
  É manual e fica separado das provas automáticas (`npm run v5:final`).
- [ ] **Teclado virtual em aparelho real.** Relatar (descrição), Entrar, apelido e o código da verificação em duas
  etapas com o teclado do celular aberto: o botão de enviar continua visível e nada fica sob a área segura. O
  navegador de teste só confere o CSS (`env(safe-area-inset-*)`), não o teclado de verdade.
- [ ] **Mapa contra a fonte oficial.** As divergências de traçado, estilo ou dado ausente nos cruzamentos
  conferidos (Centro, Teatro Polytheama, Parque da Uva, Fábrica das Infâncias, terminal, escola e praça) precisam
  ser comparadas à mão com o GeoJundiaí. A prova automática só confere camadas, zoom, pinos, mascotes e atribuições.
- [ ] **Painel de estatísticas da administração (fora desta entrega).** O MD deixa o painel detalhado para a próxima
  etapa. A distribuição dos emblemas para admin existe no servidor (Tarefa 6), sem tela.
- [ ] **Clientes antigos em cache (C2).** Quem ainda tem a versão anterior do app guardada pelo service worker manda o
  relato e a confirmação de conserto sem a precisão do GPS: a assinatura antiga de `relatar` e `confirmar_resolucao`
  saiu (migração `20261218000100`), então o servidor recusa até o app atualizar. Conferir em um aparelho com a versão
  antiga instalada qual mensagem aparece, que a atualização chega e que, depois dela, o relato passa.
- [ ] **Fluxo com várias contas pela interface (não provado nesta rodada).** O lado do servidor está provado (pgTAP,
  `teste:mapa`, `teste:fotos`, `teste:presenca`, `teste:emblemas`). Falta conferir pela interface, com contas
  diferentes: visitante consulta e é barrado ao relatar; relato sem e com foto; possível duplicata com "Eu também vi";
  validação por outra conta; "Quero avisar a prefeitura" mostra os canais sem enviar nada; resolução e reabertura com
  histórico; Meus relatos e os números da home se atualizam.
- [ ] **Estados difíceis (não provados nesta rodada).**
  - rotas antigas `#/mapa/lista-aberto` e `#/acompanhar` (só há testes de unidade);
  - mapa com rede lenta (400 kbps): o carregamento aparece sem travar os controles;
  - offline de verdade: a home mostra o erro dos números com "Tentar novamente";
  - área segura em 390 com `viewport-fit=cover`: nenhum botão sob `env(safe-area-inset-*)`;
  - número grande (1.234) sem corte;
  - apelido longo com acentos sem corte fora da página Eu (na Eu já está provado a 320 px e a 200 %).
- **Texto novo dos Stories para o dono aprovar:** nenhum; toda a cópia dos Stories (prévia, mensagens, alt, botões e
  as linhas da arte) é a de `conta/story.js` do kit.

## Convenções

- **Semana dos emblemas.** A semana começa na segunda-feira às 00:00 no fuso `America/Sao_Paulo`
  (calendário de Jundiaí), pela decisão C3. O banco calcula com `app.semana_local(ts)`
  (`date_trunc('week', ts at time zone 'America/Sao_Paulo')`) e os testes usam a mesma função. Domingo
  23:59 fica na semana anterior, e 28/12/2026 e 03/01/2027 são a mesma semana. As semanas podem ser
  alternadas: conta o número de semanas distintas com contribuição.
- **Olhar atento.** `olhar_atento` conta os problemas que estão na categoria `outros` no momento do
  cálculo. Reclassificar um problema move o crédito para a especialidade da nova categoria (e de volta).

## Operação do banco

- **Mudar metas ou catálogo de emblemas.** Alterar `app.metas_especialidades` ou `app.especialidades`
  dispara o recálculo de todas as contas numa única transação, que bloqueia as gravações de pontuação
  enquanto durar. Faça isso fora do horário de pico e, antes de a base crescer, passe o recálculo para
  lotes (várias transações curtas).
- **Deadlock raro (40P01).** Reaberturas simultâneas que recalculam as mesmas pessoas em comandos
  diferentes podem, raramente, cruzar as travas por pessoa entre um comando e outro (SQLSTATE 40P01).
  Dentro de um comando a ordem das travas é sempre por id. Conhecido e aceito: o banco aborta uma das
  transações e a repetição resolve.
