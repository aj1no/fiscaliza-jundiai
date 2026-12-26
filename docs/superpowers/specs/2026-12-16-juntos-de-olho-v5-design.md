# Juntos de Olho v5 · integração no módulo estamos-de-olho

Fonte da verdade: o documento do dono `JUNTOS-DE-OLHO-CLAUDE-CODE.md`, com o seu pacote `juntos-verde/` (v5, 16/12/2026), na pasta indicada por `V5_DIR` (pasta do pacote da v5, `Juntos-de-Olho-v5-Claude-Code`) (84 arquivos conferidos pelo SHA256SUMS). Este desenho não repete o documento. Ele registra como a integração será feita, as decisões tomadas e a ordem das etapas.

Decisão do dono: "Quero usar tudo isso que construímos juntos, quero exatamente assim como está."

Em 16/12/2026 o dono decidiu levar para esta integração as tarefas 2 (perguntas) e 3 (mapa por área) do lote D.

## Intenção

Quem vê um problema em Jundiaí marca o local estando lá, registra o que viu e acompanha a solução com os vizinhos. A v5 define a cara e o comportamento: home, mapa, confirmação do local, formulário, detalhe e acompanhamento. O módulo atual entra com o que é real: login, Supabase, sorteio, fotos privadas, moderação, números e administração.

## Metas

- A pessoa reconhece a v5 ao abrir a home, marcar um problema, acompanhar uma ocorrência e ler sobre o projeto.
- Toda ação vai ao servidor. Nenhuma simulação aparece no fluxo conectado.
- O servidor confere a presença em toda ação presencial: distância de 150 m, margem de erro de até 100 m e leitura de até 30 s.

## Não-metas

- Hospedagem e publicação.
- O restante do plano antigo, exceto o que o documento da v5 exige (itens 09, 10 e 12 no que tocam o mapa e o service worker).
- Regenerar a cartografia.
- Busca de rua.
- Ranking.

## Antimetas

O trabalho falha, mesmo funcionando, se acontecer qualquer um destes:
- uma simulação gerar voto real;
- o GPS da pessoa sobrescrever o ponto do problema;
- o mapa ou a home divergirem das capturas por gosto pessoal;
- uma assinatura antiga de RPC aceitar ação presencial sem as novas checagens;
- telas que já funcionam (conta, números, admin, e agora) quebrarem.

## Restrições

- Só no ambiente local. Sem push e sem banco remoto. Nada é escrito no pacote de referência.
- Stage por caminho explícito, sem tocar nas mudanças do dono fora de `estamos-de-olho/` e `docs/superpowers/`.
- **Dependências novas.** O documento autoriza as dependências novas: as mesmas versões do lockfile da v5 para `maplibre-gl`, `pmtiles`, `lucide`, `@fontsource-variable/league-spartan` e `@fontsource-variable/manrope`. Em desenvolvimento entram `playwright` e `axe-core`, para as capturas e a acessibilidade. Nenhum serviço pago.
- O caminho técnico `estamos-de-olho/`, o id de instalação da PWA e os links antigos (`#/p/<id>`, `#/relatar?problema=`, `#/eu`, `#/entrar`, `#/apelido`, `#/admin`, `#/numeros`, `#/e-agora`) continuam funcionando.

## Abordagens consideradas

1. **Hospedar a v5 como aplicação separada em `/mapa/`.**
   - Rápido.
   - O documento proíbe ("não entregue um iframe, uma segunda aplicação concorrente ou um redirecionamento").
2. **Reescrever as telas do módulo imitando a v5.**
   - Mantém o código atual.
   - Arrisca divergir no detalhe visual, que o dono quer idêntico.
3. **Escolhida: transplantar o DOM, o CSS, os SVGs, os dados e os módulos da v5 para dentro do módulo.** As telas da v5 viram telas do roteador atual, e os mecanismos de demonstração são trocados pelas chamadas de `api.js`. Preserva o visual por construção e o roteador continua único.

## Como será feito

### Onde fica o código

- Os módulos da v5 vão para `web/src/v5/` com os nomes originais: `base.js`, `lugares.js`, `presenca.js`, `fiscalizacao.js` e os cinco CSS. Ficam com os ajustes mínimos de caminho e integração, e cada ajuste é comentado.
- `ciclo.js` e `main.js` da v5 não são copiados como estão: são a demonstração. O comportamento deles vira código nas telas, ligado a `api.js`.
- Os dados públicos (`jundiai.pmtiles`, `locais.json`, `paradas.json`, `linhas.json`, `busca.json`, `creditos.txt`, `olho.svg` e `bairro.svg`) vão para `web/public/juntos/`, sem alteração byte a byte. A conferência é feita pelo SHA256SUMS do ZIP. Tudo é lido via `import.meta.env.BASE_URL`.
- O CSS da v5 carrega na ordem original. Os seletores globais da v5 que afetariam as telas antigas ficam restritos por uma classe na raiz das telas v5. Os seletores globais do `estilo.css` atual que afetariam as telas v5 ficam restritos do mesmo jeito. O critério é duplo: as telas antigas continuam iguais às capturas de hoje e as telas v5 ficam iguais às capturas da v5.

### Rotas

`router.js` continua sendo o único roteador.

- **Home (`inicio`).**
  - Abre sem hash, com `#inicio-site` e com `#/`.
  - Mudança de comportamento: hoje a entrada sem hash abre o mapa.
  - O `start_url` do manifesto passa a ser `./`.
- **Mapa:** `#mapa` e `#/mapa`.
- **Relatar:** `#mapa/relatar` e `#mapa/relatar-<categoria>`, e só com uma categoria válida.
- **Listas de acompanhamento:** `#mapa/lista-<todos|pendente|aberto|resolvido>`.
- **Página do projeto:** `#sobre` e `#/sobre` abrem a página da v5, que substitui a tela atual. O texto de privacidade é atualizado para o serviço conectado.
- **Locais:** `?local=` e `?p=lng,lat` com `#mapa` abrem fichas de consulta. Os parâmetros são validados, e nunca valem como ponto de relato.
- **Sessão:** a guarda de sessão de `rotas.js` continua igual. O retorno do login conserva a intenção e a categoria.

### Mapa

- **Troca de biblioteca.**
  - O MapLibre GL com PMTiles substitui o Leaflet em `telas/mapa.js` e em `telas/relatar.js`.
  - `telas/cartao.js` e `telas/detalhe.js` deixam de usar o Leaflet: o mini mapa vira "Ver ponto no mapa".
  - O Leaflet sai do `package.json` só depois que o grep não achar nenhum uso. Hoje ele também aparece em `estilo.css`, `main.js` e `relatar.test.js`.
  - A CSP de `csp.js` ganha `worker-src blob:` e `child-src blob:` para o worker do MapLibre. O comentário sobre o Leaflet sai.
- **Ciclo de vida.**
  - O protocolo PMTiles é registrado uma vez.
  - Existe uma instância de mapa por vez, e ao desmontar o mapa, os marcadores, os timers, os eventos e o `watchPosition` são liberados.
  - Ida e volta repetida é testada.
- **Pinos das ocorrências.**
  - As migrations de perguntas e de área entram nesta etapa como estão no desenho aprovado `2026-12-16-numeros-perguntas-mapa-design.md`, seções 09 e 10. `problemas_no_mapa` continua para versões antigas.
  - Os pinos são uma camada GeoJSON vinda de `problemas_na_area` (desenho do lote D, item 10).
  - **Servidor:** a função tem limite de 500, devolve uma linha a mais como sinal de incompleto e recorta pela posição mostrada. Um pendente aproximado é recortado pelo centro da área dele, nunca pelo ponto real.
  - **Cliente:** espera o mapa parar por 300 ms, descarta respostas antigas, não repete consulta igual e mostra o aviso "Há mais problemas nesta área. Aproxime o mapa.".
  - Os pinos ficam ocultos durante a marcação.
  - A prova por HTTP de 999, 1000 e 1001 pontos entra nesta etapa.
- **Perguntas sorteadas** (desenho do lote D, item 09).
  - **No servidor:**
    - `exibida_em` e `dispensada_em`, mais a RPC `marcar_pergunta_exibida`;
    - `sortear_pergunta` devolve null quando a pergunta aberta está fora do raio;
    - `admin_metricas_perguntas` traz as contagens agregadas, sem taxa.
  - **No mapa:**
    - só sorteia com a tela visível, sem cartão aberto e sem chamada em curso;
    - retoma a pergunta guardada sem chamar o servidor (até 100 m e ainda válida);
    - recarrega os pinos depois de 50 m e 30 s, sem recentralizar.
  - O cartão da pergunta ganha o visual da v5.
- **Lugares da cidade:** as camadas `destaque`, `publicos`, `outros` e `paradas`, com o zoom mínimo e a escala do documento, ficam como em `lugares.js`. Os pinos das ocorrências não dependem desses limites.

### Presença

Mudanças no servidor ficam numa migration nova, posterior a `20261217000700`. Os testes SQL e `scripts/teste/criar.mjs` que chamam as assinaturas antigas são reescritos junto.

- **Configuração nova:** `precisao_max_m = 100` e `leitura_max_s = 30`. `raio_presenca_m` continua 150.
- **Ações presenciais.** São elas: `relatar` (o que também cobre reabrir e salvar separado), `eu_tambem_vi`, `confirmar_resolucao`, `contestar_resolucao` e `responder_pergunta`.
  - Cada uma ganha `p_precisao_m` e `p_lida_em`.
  - `eu_tambem_vi` ganha também a posição, com raio contado a partir do ponto canônico.
  - O servidor recusa precisão ausente, menor ou igual a zero, ou acima do máximo, com o erro `gps_impreciso`.
  - Também recusa leitura mais velha que o máximo ou mais de 1 s no futuro, em relação a `app.agora()`, com o erro `leitura_expirada`.
  - Depois disso valem as checagens de sempre: área do município, raio e elegibilidade.
- **Assinaturas antigas.**
  - As assinaturas antigas dessas RPCs são removidas.
  - Versões instaladas do app recebem erro nas ações presenciais até atualizar. As telas de consulta continuam funcionando.
  - É o que o documento exige; o app avisa "Atualize o aplicativo".
- **Sem trilha.** Nada de leitura de GPS é guardado além do que já é guardado hoje. Precisão e instante só são checados.
- **App.**
  - Usa `conferirPresenca` da v5, com o raio vindo de `lerRaioPresenca()` e os novos limites vindos da config.
  - Faz nova leitura de alta precisão (`maximumAge: 0`, `timeout: 15000`) imediatamente antes de cada ação presencial.
  - Bloqueia envios concorrentes e preserva o rascunho quando a leitura falha.
- **Divergência de configuração.** Se a config do servidor difere dos valores da v5, a tela usa a do servidor, e o relatório registra a divergência.

### Fiscalização

- **Formulário.** Segue a ordem da v5:
  - coordenadas e "Ajustar ponto";
  - categoria;
  - "Onde fica?" (até 120 caracteres);
  - detalhes (até 500);
  - foto;
  - aviso;
  - "Salvar relato".
- **Campo "Onde fica?".** Hoje não existe referência separada no banco, só a descrição. Decisão:
  - Uma coluna nova `referencia text` em `relatos`, nula nos relatos antigos.
  - `relatar` ganha `p_referencia`, obrigatório no servidor em todo relato novo, inclusive reabertura e relato num problema existente: de 1 a 120 caracteres sem espaços nas pontas. Fora disso o erro é `referencia_invalida`.
  - A visibilidade é a mesma de `descricoes` em `detalhe_problema`: fica escondida de quem não pode ver pendentes, para não revelar o local que o mapa aproxima.
  - É moderada junto com o relato.
  - Relato antigo sem referência: o detalhe não mostra a linha.
- **Foto.** Segue a v5: maior lado de 900 px, em JPEG. Se passar do limite do servidor, há uma nova tentativa a 720 px. O arquivo aceito vai até 16 MB. O armazenamento privado, a URL assinada e o reenvio do lote C continuam.
- **Possível duplicata.** Vem de `problemas_proximos`, que já usa o raio de agrupamento de 40 m e a categoria. A tela segue a v5: "É o mesmo problema?", com "Ver o relato existente" e "É outro problema. Salvar separado". Salvar separado usa `p_recusados`, do lote A.
- **Detalhe.** Segue a v5 e é ligado a `detalheProblema`, com participação, sorteio, limiares e contagens do servidor.
  - "Eu também vi" chama `eu_tambem_vi` e é um sinal em problema aberto.
  - **Validar a existência de um pendente.** No modo sorteio, só pela pergunta sorteada, conforme a decisão anterior do dono contra publicação falsa: no lugar do botão, o detalhe mostra o texto de `regraDePublicacao`. No modo clássico, por um relato no mesmo problema (`relatar` com `p_problema_id`).
  - Confirmar e contestar conserto chamam `confirmar_resolucao` e `contestar_resolucao`.
  - A tela só pré-valida a presença com o ponto que conhece. A recusa do servidor é a palavra final, e a mensagem vem de `erros.js`.
  - "Preparar solicitação ao 156" reaproveita `mensagem.js` e `canais.js` (lote B). "Voltou a acontecer aqui" reabre com `relatar` mais `p_problema_id`, mantendo o ID e o ponto.
- **Anotação particular.**
  - Tabela nova `anotacoes (usuario_id, problema_id, protocolo ≤ 60, resposta ≤ 1000, atualizado_em)`, com chave `(usuario_id, problema_id)`.
  - Acesso só por RPC da própria conta: `minha_anotacao(p_problema_id)`, `salvar_anotacao(...)` e `apagar_anotacao(...)`.
  - A tabela tem RLS ativa e nenhum grant direto. Ela é apagada ao excluir a conta.
  - Não exige presença.
- **Acompanhamento.**
  - "Meus relatos", "Em validação", "Em aberto" e "Resolvido" usam `meus_relatos` e filtram por status: pendente, aberto e resolvido.
  - Expirado aparece só em "Meus relatos", com o rótulo "Expirado".
- **Exclusão.** A "Excluir relato deste aparelho" da v5 não existe no app conectado. A exclusão de conta continua no perfil.
- **Simulação.** Saem "Simular participação dos vizinhos", as identidades fictícias, `jdo-relatos-locais-v1` e "Salvar relato local".

### Demais telas

- **Acesso.** Conta, login, apelido, recuperação, perfil, números, "e agora" e admin continuam com o visual atual, cada uma com "Voltar ao início".
  - No rodapé da home, na linha de texto acima de "Sobre o projeto", entram dois links discretos no mesmo estilo: "Minha conta" e "Números da cidade". "Sobre o projeto" continua sendo o último link.
  - Admin, por `#/admin`.
  - "Meus relatos" sem sessão leva ao login e volta para a lista.
- **Restrições visuais.** A home e o painel do mapa ficam exatamente como as capturas, sem a barra de navegação antiga por cima.
- **Nome e instalação.**
  - O nome público passa a ser "Juntos de Olho", com "A gente fiscaliza" e "Fiscaliza Jundiaí".
  - O manifesto ganha nome, cores e ícones da v5. Os ícones são gerados a partir de `olho.svg`, sem redesenhar.
  - O id de instalação continua o mesmo.
- **Service worker e base.**
  - `sw.js`, o registro em `main.js` e o manifesto deixam de usar caminhos absolutos (`/sw.js`, `/icons/`, `fetch('/')`) e passam a respeitar a base do app.
  - Versão por build.
  - A limpeza fica restrita ao prefixo do app.
  - O `jundiai.pmtiles` fica fora do fallback HTML e é servido com resposta 206.
  - Auth, API e fotos ficam fora do cache persistente.

## Etapas

Cada etapa tem plano próprio, execução com revisão e relatório no modelo do dono, com capturas.

1. **Identidade e páginas.** Dependências, fontes, CSS isolado, SVGs, home, "Sobre o projeto", rotas novas, manifesto e nome. O mapa ainda pode ser o atual nesta etapa, pois o atalho leva a `#mapa`.
2. **Mapa.** MapLibre com PMTiles, lugares, temas, favoritos, camadas, GPS ao entrar, pinos por área, perguntas (servidor e app) e a prova por HTTP. O Leaflet sai.
3. **Presença.** Migration de presença, "Confirme o local", círculo de 150 m, mensagens dos estados e nova leitura antes de cada ação.
4. **Fiscalização.** Formulário, coluna de referência, duplicata, detalhe, participação, 156, reabertura, listas de acompanhamento e anotações.
5. **Prova.** Capturas lado a lado nos tamanhos do documento, `axe`, testes de zoom e presença adaptados ao app conectado, revisão do service worker e relatório final de diferenças e pendências.

## Riscos registrados

- **Versões antigas perdem as ações presenciais.** Depois da Etapa 3, uma versão instalada antiga recebe erro em relatar e confirmar até atualizar. Essa é a escolha do documento.
- **Tamanho do download.** O MapLibre aumenta o JavaScript em cerca de 800 KB, e o PMTiles soma 4 MB, baixado por blocos.
- **Termos municipais.** Os termos de redistribuição dos dados municipais precisam ser conferidos antes de publicar. O aviso fica na página "Dados do mapa".
- **GPS simulável.** A localização informada pelo navegador pode ser simulada. O servidor reduz inconsistências, mas não prova presença física.

## Decisões minhas, para o dono conferir

- Os módulos da v5 ficam em `web/src/v5/` e os dados em `web/public/juntos/`.
- `#/` passa a abrir a home.
- Foto a 900 px como na v5 (antes 1280/960).
- "Onde fica?" vira uma coluna própria (`referencia`), obrigatória no relato novo e com a visibilidade das descrições.
- As anotações particulares ficam numa tabela nova, acessível só por RPC da própria conta.
- As assinaturas antigas das RPCs presenciais são removidas.
- As telas antigas mantêm o visual atual.
- Conta e números entram como dois links discretos no rodapé da home, antes de "Sobre o projeto".
- Validação de pendente: no modo sorteio, só pela pergunta sorteada; no modo clássico, por relato no mesmo problema.
- A prova por HTTP e as capturas usam o Supabase local e as contas de `teste:criar`. As capturas ficam em `estamos-de-olho/docs/v5/`.

## Deixado ao construtor

Nomes internos, a estrutura das funções de cola, a técnica exata de isolamento do CSS (desde que os dois critérios visuais valham) e o lugar exato do acesso à conta no painel do mapa, conferido contra as capturas.
