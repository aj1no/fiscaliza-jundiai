# Pendências da integração v5 final

Criado na Tarefa 3, completado na Tarefa 11 e revisto em 21/12/2026, depois dos ajustes finais. O que foi
resolvido saiu desta lista e está registrado em [final.md](../final.md): o fluxo com várias contas pela interface
(`npm run v5:fluxo`), os estados difíceis (`npm run v5:estados`) e o deadlock das reaberturas simultâneas
(`npm run teste:emblemas-reabertura`).

## Antes da publicação (manuais)

- [ ] **Compartilhar e teclado em aparelho real.** O navegador de teste não abre o seletor nativo de compartilhamento
  (a prova automática stuba `navigator.share` e `navigator.canShare`) nem o teclado do celular. Conferir à mão:
  - Stories, com uma conquista de verdade (a ficha "Compartilhar conquista" e a festa "Compartilhar nos Stories"):
    - Android (Chrome): o botão "Compartilhar" aparece, o seletor nativo lista o Instagram, o PNG de 1080 × 1920
      chega ao Story sem corte e cancelar o seletor não mostra erro;
    - iOS (Safari): o mesmo, e "Salvar imagem" grava o arquivo para escolher na galeria;
    - desktop (Chrome, Firefox e Safari): "Salvar imagem" baixa `juntos-de-olho-<emblema>-<nível>.png`; onde o
      navegador não aceita arquivos no Web Share, o botão "Compartilhar" fica oculto e a mensagem manda usar a galeria.
  - Pergunta sorteada: responder uma pergunta sorteada de verdade no celular. No navegador emulado, o
    `getCurrentPosition` com `maximumAge: 0` nunca recebeu uma leitura nova enquanto o `watchPosition` do mapa
    rodava, e o `v5:fluxo` repete a última leitura por um atalho só de teste.
  - Teclado virtual: Relatar (descrição), Entrar, apelido e o código da verificação em duas etapas com o teclado
    aberto: o botão de enviar continua visível e nada fica sob a área segura. O CSS da área segura
    (`env(safe-area-inset-*)`) já está provado no navegador (`npm run v5:estados`); o teclado de verdade, não.
- [ ] **Dados municipais: condições de redistribuição.** Verificar, junto à Prefeitura de Jundiaí
  (GeoJundiaí e SITU), as condições de redistribuição dos dados que o app embute
  (`public/juntos/jundiai.pmtiles`, `linhas.json`, `locais.json`, `busca.json`). O app não atribui
  nenhuma licença aberta a esses dados nem ao próprio código. A página Sobre só credita as fontes.
  A verificação é manual e precisa acontecer antes da publicação.
- [ ] **Mapa contra a fonte oficial.** As divergências de traçado, estilo ou dado ausente nos cruzamentos
  conferidos (Centro, Teatro Polytheama, Parque da Uva, Fábrica das Infâncias, terminal, escola e praça) precisam
  ser comparadas à mão com o GeoJundiaí. A prova automática só confere camadas, zoom, pinos, mascotes e atribuições.
- [ ] **Clientes antigos em cache (C2).** Quem ainda tem a versão anterior do app guardada pelo service worker manda o
  relato e a confirmação de conserto sem a precisão do GPS: a assinatura antiga de `relatar` e `confirmar_resolucao`
  saiu (migração `20261218000100`), então o servidor recusa até o app atualizar. Conferir em um aparelho com a versão
  antiga instalada qual mensagem aparece, que a atualização chega e que, depois dela, o relato passa.

## Fora desta entrega

- **Painel administrativo.** É desenvolvido separadamente e terá um kit de implementação próprio; não foi iniciado
  aqui. A distribuição dos emblemas para admin existe no servidor (`admin_distribuicao_emblemas`), sem tela.

## Operação do banco

- **Mudar metas ou catálogo de emblemas.** Alterar `app.metas_especialidades` ou `app.especialidades`
  marca todas as contas com lançamento (ou com nível guardado) para recálculo, e o recálculo roda no commit dessa
  mesma transação, em ordem de id. Enquanto ele dura, o commit de qualquer outra gravação de pontuação dessas contas espera. Faça isso
  fora do horário de pico e, antes de a base crescer, passe o recálculo para lotes (várias transações curtas).
  Uma mudança de metas, o `recalcular_emblemas_todos` e a carga seguram, cada um, uma trava consultiva por conta até
  o commit. Passando de alguns milhares de contas, isso falha com "out of shared memory"
  (`max_locks_per_transaction` × `max_connections`). Por isso passar para lotes antes de a base crescer é
  obrigatório, não opcional.
