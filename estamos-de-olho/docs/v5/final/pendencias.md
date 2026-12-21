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
