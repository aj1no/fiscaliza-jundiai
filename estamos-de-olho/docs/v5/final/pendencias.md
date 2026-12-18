# Pendências da integração v5 final

Criado na Tarefa 3 e completado na Tarefa 11.

## Antes da publicação (manuais)

- [ ] **Dados municipais: condições de redistribuição.** Verificar, junto à Prefeitura de Jundiaí
  (GeoJundiaí e SITU), as condições de redistribuição dos dados que o app embute
  (`public/juntos/jundiai.pmtiles`, `linhas.json`, `locais.json`, `busca.json`). O app não atribui
  nenhuma licença aberta a esses dados nem ao próprio código. A página Sobre só credita as fontes.
  A verificação é manual e precisa acontecer antes da publicação.
- [ ] **Texto da licença do `pmtiles`.** O pacote npm `pmtiles` 4.5.0 não traz arquivo de licença, então
  `licencas.json` e `licencas.txt` mostram "O pacote não inclui o texto da licença." para ele (e para
  `murmurhash-js`). A licença declarada é BSD-3-Clause; incluir o texto original do repositório do
  projeto, se a publicação exigir o aviso completo.
- [ ] **Pacotes de plataforma ausentes.** `@rolldown/binding-*`, `lightningcss-*` e `fsevents` estão no
  lockfile, mas só o da plataforma de build está instalado: os demais saem sem texto de licença
  (todos de desenvolvimento). Gerar o inventário em uma máquina com todos os binários se isso importar.
