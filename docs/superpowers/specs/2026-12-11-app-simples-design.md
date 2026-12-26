# Estamos de olho, nova cara: app simples para todas as idades

Data: 2026-12-11. Status: aguardando aprovação.

## 1. Intenção

O **Estamos de olho** é uma ferramenta de fiscalização feita de munícipe para munícipe. Hoje o app funciona, mas é complicado para quem tem dificuldade com tecnologia. O dono quer que ele fique **limpo, simples e acessível para todas as idades**, pensando principalmente em idosos.

Esta mudança também responde a uma pergunta que o dono ouviu de quem usa: *"Beleza, relatei aqui. E agora? Se eu quiser levar para frente?"*. Por isso o app passa a mostrar como acionar a prefeitura. E mostra, com números e sem atacar ninguém, o que a cidade relata e o que a prefeitura conserta. A ideia é transparência, não oposição.

## 2. Objetivos, não objetivos e antiobjetivos

**Objetivos**
- Abrir o app e já ver o mapa com os problemas, entendendo cada ponto pelo ícone e pela cor, sem ler nada.
- Relatar um problema em 3 passos curtos, como no Waze.
- Letra grande, botões grandes, textos em português simples e nenhum termo técnico ("contestar" vira "Não, continua com problema").
- Modo claro e modo escuro, seguindo o tema do celular.
- Mostrar o caminho oficial para pedir o conserto (156, WhatsApp, site, Ouvidoria), com uma mensagem pronta.
- Mostrar números da cidade de forma neutra: o que mais é relatado, o que mais é consertado e em quanto tempo.

**Não objetivos (fora desta mudança)**
- Outras áreas de fiscalização (vagas na educação, transporte público, atendimento nas UBSs). O dono quer isso no futuro. O que for feito agora não pode fechar essa porta (ver 7.3).
- Login por SMS ou qualquer coisa que gere custo.
- Mudar as regras do banco: limiares, pontos, observação de contas. A segurança contra fraude fica exatamente como está.
- Endereço com nome de rua (ver 7.2).

**Antiobjetivos: seria um fracasso mesmo funcionando se...**
- ...um idoso abrir o app e não souber o que fazer.
- ...a tela de Números parecer um ataque à prefeitura, com tom de denúncia, adjetivos ou vermelho para tudo.
- ...a simplificação tirar a proteção contra fraude, por exemplo mostrando problemas pendentes a quem está longe ou deixando relatar sem login.
- ...o app passar a depender de um serviço pago ou de um serviço novo que exija cadastro.

## 3. Restrições

- **Custo zero.** Nenhum serviço novo pago. Tudo roda no Supabase e no Cloudflare Pages já usados.
- **A tecnologia atual continua:** Vite com JavaScript puro, Leaflet com OpenStreetMap, Supabase e Vitest/pgTAP. O DOM é sempre montado com `textContent` e `no()`, nunca com `innerHTML` contendo dados.
- **Mesmas regras de privacidade e segurança:** pendentes aproximados para quem está longe, foto recodificada no navegador, RLS e RPCs `security definer`.
- **Acessibilidade:**
  - letra de no mínimo 15px em qualquer texto e 16px no texto corrido;
  - alvo de toque com no mínimo 48px;
  - contraste mínimo WCAG AA (4,5:1 para texto) nos dois temas;
  - situação nunca indicada só pela cor (o resolvido tem ✓ e texto);
  - tudo funciona com o leitor de tela (rótulos nos botões e ícones com `alt`).

## 4. Abordagens consideradas

1. **Um projeto só, entregue em 5 etapas** (escolhida pelo dono). Um design para tudo e um plano em etapas, cada uma deixando o app funcionando e publicável. Vantagem: tudo coerente. Desvantagem: o app completo demora mais.
2. **Dois projetos:** primeiro o visual, depois Números e E agora?. A cara nova sairia antes, mas "Quero avisar a prefeitura" e as abas novas ficariam vazias no meio do caminho, e o design seria revisado duas vezes.
3. **Reescrever com um framework (React, Svelte).** Descartada: refaz o que já está testado e não deixa nada mais simples para quem usa.

## 5. As telas

Todos os modelos foram aprovados pelo dono, tela a tela. As referências visuais estão em `.superpowers/brainstorm/1545-1797000163/content/`: `tela-inicial-v3.html`, `relatar-v2.html`, `detalhe.html`, `eu.html`, `numeros-e-agora.html` e `icones-v2.html`. Essa pasta é local e fica fora do git.

### 5.1 Estrutura geral

- **Topo:** só o nome "Estamos de olho" (que não pode quebrar em duas linhas) e o ícone da conta 👤, que leva à aba Eu. Saem do topo o link "Sobre" e o botão "Entrar".
- **Abas embaixo:** Mapa, Números, E agora? e Eu, com ícone e texto. A aba Ranking deixa de existir; o conteúdo dela vai para Números.
- **Tema:** segue `prefers-color-scheme` do sistema. **Não há botão de tema** (decisão do dono). Cores de cada tema:

| | Claro | Escuro |
|---|---|---|
| Fundo | `#FFFFFF` | `#141414` |
| Superfície (cartões) | `#F4F4F0` | `#232323` |
| Texto | `#1A1A1A` | `#F2F2F2` |
| Texto secundário | `#4D4D4D` | `#C0C0C0` |
| Bordas | `#CFCFC8` | `#3D3D3D` |
| Destaque (botão principal) | `#FFCC00` com texto `#1A1A1A` | igual |

- **Cores de situação**, iguais nos dois temas:
  - aberto: vermelho `#D32F2F`;
  - aguardando: cinza `#757575`;
  - resolvido: verde `#2E7D32`, com ✓.
- **"Aguardando" no mapa e na legenda** é o status `pendente`: o problema ainda espera mais pessoas confirmarem para ser publicado.
  - Quem está perto vê o pendente como pino cinza, no ponto exato, como hoje.
  - Quem está longe continua vendo só a área aproximada.
  - Um problema **aberto** com alguém dizendo que foi consertado continua vermelho no mapa. O cinza "Alguém disse que foi consertado" aparece só no bloco de situação da página do problema (5.4).
- **Filtros do mapa:**
  - "Todos" (`p_status` nulo) inclui pendentes, abertos e resolvidos, como hoje.
  - "Abertos" usa `abertos` e "Resolvidos" usa `resolvidos`, com o mesmo significado atual de `problemas_no_mapa`.

### 5.2 Mapa (tela inicial)

- Abre direto no mapa (decisão do dono, opção A).
- **Filtros:** só três, "Todos", "Abertos" e "Resolvidos". Os filtros por tipo de problema saem desta tela.
- **Pinos:** a imagem `pino-<categoria>.png`, em cerca de 38px.
  - Pino vermelho: problema aberto.
  - Aguardando e resolvido: o círculo é recolorido (cinza e verde) a partir de `icone-<categoria>.png`. O resolvido ganha um ✓ pequeno.
  - Pendente aproximado (para quem está longe): continua sendo uma área, sem pino, como hoje.
- **Legenda fixa** no canto: Aberto, Aguardando, Resolvido.
- **Botão "◎ Perto de mim":** centraliza o mapa na posição da pessoa e mostra um ponto azul. Se ela negar a localização, aparece uma mensagem curta e nada quebra.
- **Botão largo "＋ Relatar um problema"** fixo embaixo, sobre o mapa. Sem login, leva para a aba Eu (entrar).
- **Tocar num pino abre um cartão que sobe de baixo**, sem trocar de tela. Ele mostra:
  - ícone e tipo;
  - situação em texto ("Aberto há 12 dias");
  - bairro;
  - "N pessoas já viram";
  - um botão principal de acordo com a situação (ver 5.4);
  - "Ver tudo sobre o problema", que abre a página do problema.

  O cartão fecha arrastando para baixo, tocando fora ou com o botão voltar.

  **De onde vêm os dados do cartão:** ao tocar no pino, o app chama `detalhe_problema` (que já existe e já traz bairro, contagens e situação). Não muda nada em `problemas_no_mapa`. Enquanto carrega, o cartão mostra o ícone e o tipo.

  **"N pessoas já viram"** soma as pessoas que relataram o problema no ciclo atual e as que tocaram em "Eu também vi": `relatores_ciclo` + `vistos_total`, nas versões que o próprio chamador vê. Assim quem está em observação continua vendo números coerentes com as próprias ações. Quem só confirmou o conserto não entra nessa soma.
- **Mapa escuro:** os mesmos tiles do OpenStreetMap, escurecidos por filtro CSS (`invert` + `hue-rotate`) só na camada de tiles, nunca nos pinos. Sem serviço novo.

### 5.3 Relatar em 3 passos

1. **"O que você quer relatar?":** uma caixa sobe de baixo, por cima do mapa, com os 9 tipos numa grade 3×3. Cada botão tem o `icone-<categoria>.png` e um nome curto: Buraco, Luz apagada, Mato alto, Lixo / entulho, Calçada, Sinalização, Árvore, Vazamento / esgoto e Outro. Tem também o botão "Cancelar".
2. **"Onde?":**
   - O mapa abre centralizado onde a pessoa está, com um 📍 fixo no meio da tela.
   - Ela arrasta o mapa até o 📍 ficar no lugar certo, com a dica "Arraste o mapa até o 📍 ficar em cima do problema".
   - O ponto continua limitado ao raio de presença, como hoje (`limitarAoRaio`).
   - **Problema igual por perto:** se houver um problema do mesmo tipo perto do ponto, o app pergunta ali mesmo "Já tem um buraco relatado a 20 m. É o mesmo?".
     - "Sim, é esse" soma a pessoa àquele problema, com o mesmo efeito de hoje ao escolher um problema existente.
     - "Não, é aqui ✓" continua o relato novo.
   - Sem problema parecido, aparece só "É aqui ✓".
3. **"Quer mandar uma foto?":**
   - Tem um resumo no topo, com o ícone, o tipo e o bairro.
   - Embaixo vêm o botão grande "📷 Tirar foto" e um campo de texto opcional.
   - Os botões finais são "Enviar relato" e "Enviar sem foto".
   - A foto continua recodificada no navegador e o texto continua com o limite de 500 caracteres.

**Depois de enviar**, a mensagem de sucesso diz o que acontece agora:
- relato novo ainda pendente: "Relato enviado. Ele aparece no mapa quando N pessoas confirmarem". O N vem de `limiar_publicacao`, que o app já lê depois de relatar, como hoje em `mensagemDeSucesso`;
- relato que somou a um problema já existente: "Obrigado! Seu relato foi somado a este problema." Em seguida vem um convite: "Quer avisar a prefeitura também?", que leva à mensagem pronta (5.6).

### 5.4 Página do problema

No topo ficam o ícone, o tipo e o bairro. Logo abaixo, um **bloco grande com a situação**, na cor da situação:
- aberto: "Aberto há 12 dias · 5 pessoas já viram";
- aguardando confirmação do conserto: "Alguém disse que foi consertado · 2 de 3 confirmações";
- resolvido: "✓ Resolvido · Ficou 21 dias aberto · consertado em 3 mar.";
- pendente: "Esperando mais pessoas confirmarem · 1 de 3".

Depois vêm as fotos e **só os botões que fazem sentido naquele momento**:

| Situação | Botões |
|---|---|
| Pendente | "👁 Eu também vi" |
| Aberto, sem confirmação de conserto | "👁 Eu também vi" e "🔧 Foi consertado" |
| Alguém disse que foi consertado | A pergunta "Você passou por lá? Está consertado?", com "✓ Sim, está consertado" e "✗ Não, continua com problema" |
| Resolvido | "Voltou a acontecer aqui" |

Os botões seguem as mesmas regras e RPCs de hoje: `eu_tambem_vi`, relatar no problema, `confirmar_resolucao` e `contestar_resolucao`. Isso inclui os bloqueios por distância e por "já fez hoje".

**Quando a ação não está disponível**, o botão aparece desativado, com o motivo escrito logo abaixo em texto simples. Não some e não vira um erro depois do toque. Exemplos:
- "Você já disse que viu hoje. Volte amanhã.";
- "Você já confirmou este conserto.";
- "Chegue mais perto do local para confirmar.";
- sem login: "Entre na sua conta para ajudar", com link para a aba Eu.

O app decide isso com os campos que `detalhe_problema` já devolve. Se faltar algum campo, o botão continua ativo e a mensagem de erro da RPC aparece em português simples, como hoje.

Em todas as situações, menos resolvido:
- o link "📞 Quero avisar a prefeitura" leva à mensagem pronta (5.6);
- "Ver histórico e comentários" abre ou fecha a linha do tempo e as descrições;
- "← Voltar ao mapa" fica no topo.

**Denúncia:** continua por item, porque a RPC `denunciar` recebe um relato. Cada foto e cada descrição, dentro de "Ver histórico e comentários", tem um "Denunciar" pequeno, como hoje. Não há denúncia do problema inteiro.

### 5.5 Números

Tom neutro: só fatos, sem adjetivos, e o vermelho só nas barras de "relatados".

- **Período:** "Últimos 30 dias", "12 meses" ou "Tudo".
- **Quatro números grandes:** problemas relatados, consertados, ainda abertos e tempo médio até o conserto.
- **"O que mais é relatado":** barras por tipo, com ícone e contagem. Mostra os 3 primeiros e um "Ver todos os tipos".
- **"O que a prefeitura mais conserta":** por tipo, "24 de 28 consertados · em média 3 dias", com barra verde e porcentagem.
- **"Bairros com mais problemas abertos":** os 5 primeiros.
- **"🏅 Quem mais ajuda a cidade":** o ranking de cidadãos (top 10), no fim da página (decisão do dono).
- **Rodapé:** "Os números contam só problemas confirmados por várias pessoas." Pendentes e expirados não entram.

### 5.6 E agora?

- **Título:** "Relatou. E agora?"
- **Frase de abertura:** "O Estamos de olho mostra o problema para a cidade, mas **não é a prefeitura**."
- **Passo 1: "Abra um pedido no 156"**, com "Anote o número do protocolo". Três botões:
  - "📞 Ligar para o 156" (`tel:156`);
  - "💬 WhatsApp da prefeitura" (`https://wa.me/551145898900`);
  - "🌐 Abrir pelo site (e-156)".
- **Passo 2: "Não resolveram?"**, com a orientação de escrever para a Ouvidoria informando o protocolo. Botão "✉️ Escrever para a Ouvidoria".
- **No pé:**
  - água e esgoto: DAE, 0800 0133 155 (24h);
  - poste e fiação: CPFL, 0800 055 7878.

**Mensagem pronta.** Ao chegar por "Quero avisar a prefeitura" (página do problema ou depois de relatar), a tela mostra o texto já preenchido:

```
Assunto: <Tipo> no bairro <Bairro>

Olá. Gostaria de pedir o conserto de um(a) <tipo em minúsculas> no bairro <Bairro>.
Localização no mapa: <link do Google Maps com lat,lng>

O problema está aberto há <N> dias e foi confirmado por <M> moradores no
Estamos de olho. Fotos e detalhes: <link do problema no app>

Protocolo do 156: [escreva aqui]

Obrigado(a).
```

Três botões para enviar:
- "✉️ Abrir no meu e-mail": `mailto:ouvidoria@jundiai.sp.gov.br` com o assunto e o corpo;
- "📋 Copiar a mensagem";
- "💬 Mandar pelo WhatsApp": `wa.me` para o número da prefeitura, com o texto.

Sem um problema escolhido, a aba E agora? mostra só os passos e os canais.

**Os contatos ficam num arquivo de configuração** (`web/src/canais.js`), não espalhados pelo código, porque podem mudar. Valores de 11/12/2026, tirados do site da prefeitura:

| Canal | Contato |
|---|---|
| 156 | seg a sex, 7h às 19h |
| WhatsApp "Ju" | (11) 4589-8900, 24h |
| e-156 | Portal da Prefeitura |
| Ouvidoria | ouvidoria@jundiai.sp.gov.br |
| DAE | 0800 0133 155 |
| CPFL | 0800 055 7878 |

O dono deve reconferir os contatos antes de publicar.

### 5.7 Eu

**Com login:**
- "Olá, <apelido>";
- um cartão com os pontos, a frase "Você ajudou a mostrar N problemas da cidade" e os selos;
- "Meus relatos": ícone, tipo e situação por extenso, cada um levando à página do problema;
- linhas simples: "Mudar meu apelido" (o campo só aparece ao tocar), "Sobre o Estamos de olho" e "Sair";
- "Excluir minha conta" pequeno, no pé;
- "Administração" para admins, como hoje.

**Sem login:**
- o título "Entre para relatar";
- uma explicação curta: "Qualquer pessoa pode ver o mapa. Para relatar ou confirmar um problema, você precisa de uma conta. Assim cada relato vem de uma pessoa de verdade.";
- os botões grandes "Entrar com Google" e "✉️ Entrar com e-mail". O segundo abre o formulário atual, com o Turnstile;
- "Sobre o Estamos de olho".

## 6. Ícones

- Os 18 arquivos estão em `web/public/icones/`: `pino-<id>.png` (círculo vermelho e desenho branco) e `icone-<id>.png` (desenho preto, fundo transparente). Todos têm 1024×1024 px e fundo transparente.
- O guia de criação está em `estamos-de-olho/design/icones-problemas.md`.
- **Uma segunda rodada de ícones está sendo feita pelo dono:** desenho maior e traço mais grosso. Ela vai substituir os arquivos com os mesmos nomes. O código só depende dos nomes.
- No tema escuro, `icone-*` é exibido invertido (branco) por CSS.
- Os PNGs de 1024 px são pesados para um mapa. O build deve gerar versões pequenas (ver 8).

## 7. Decisões tomadas pelo assistente (o dono pode mudar)

1. **Mapa escuro por filtro CSS nos tiles do OpenStreetMap**, em vez de um provedor de mapa escuro. Mantém custo zero e nenhum cadastro novo.
2. **Sem nome de rua.** O app não guarda endereço, só o ponto e o bairro. Buscar o nome da rua exigiria um serviço de geocodificação, com limite de uso ou custo. Por isso cartão, página e mensagem mostram o **bairro**, e a mensagem leva um link do Google Maps com a coordenada. Os modelos mostravam "Rua Barão de Jundiaí" só como exemplo.
3. **A porta para outras áreas fica aberta:**
   - Os tipos de problema continuam vindo de uma lista única (`categorias.js`).
   - A caixa de relatar monta a grade a partir dessa lista.
   - Números agrupa por categoria, sem nomes fixos no código.
   - Uma área nova, no futuro, entra como um grupo de categorias, sem refazer as telas.
4. **Os filtros por tipo saem do mapa.** A pessoa idosa precisa de poucas escolhas, e o tipo já aparece no ícone de cada pino.
5. **Números entra no banco como uma RPC nova** (`estatisticas(p_periodo text)`), pública (anon e authenticated), `security definer`. Ela reaproveita a lógica das views `ranking_categorias` e `ranking_bairros` e acrescenta o filtro de período. Conta só problemas publicados (abertos ou resolvidos); pendentes e expirados ficam de fora. Cada número é contado pela data do próprio acontecimento, para não favorecer nenhum lado:
   - **relatados:** problemas publicados no período (`publicado_em`);
   - **consertados:** ciclos fechados no período (`ciclos.fim`). Um problema consertado duas vezes conta duas;
   - **ainda abertos:** os abertos agora, sem filtro de período;
   - **tempo médio até o conserto:** média de `fim - inicio` dos ciclos fechados no período. Medir pelos problemas publicados no período deixaria a média melhor do que a realidade em períodos curtos, porque os consertos demorados ainda não teriam acontecido;
   - **"N de M consertados" por tipo:** N são os ciclos daquele tipo fechados no período e M é N mais os abertos agora daquele tipo.
6. **O ranking de cidadãos em Números usa a view `ranking_cidadaos` existente** (top 10 por pontos totais).
7. **Decisões tomadas depois da revisão do documento**, descritas nas seções indicadas:
   - "Aguardando" é o pendente (5.1);
   - o cartão do pino usa `detalhe_problema` (5.2);
   - "N pessoas já viram" soma relatores do ciclo e vistos (5.2);
   - a ação indisponível aparece desativada, com o motivo (5.4);
   - a denúncia continua por item (5.4);
   - Números conta cada evento pela data dele (7.5);
   - a aba Eu sem login entra na etapa 1 (9).
8. **Rotas:**
   - `#/ranking` passa a redirecionar para `#/numeros`;
   - `#/sobre` continua existindo, sem link no topo;
   - entram `#/numeros` e `#/e-agora`, com o parâmetro opcional do problema para a mensagem pronta (por exemplo `#/e-agora/<id>`).

## 8. O que fica para quem construir

- A forma exata do filtro CSS do mapa escuro, desde que fique legível e não afete os pinos.
- Gerar no build, ou uma vez, versões pequenas dos ícones (por exemplo 96 px, ou WebP), mantendo os originais.
- Como animar e fechar o cartão e a caixa de relatar (arrastar, tocar fora, voltar do Android), contanto que funcione com toque e com teclado.
- A forma exata do retorno da RPC `estatisticas`.
- Os textos de erro e de vazio em cada tela, sempre em português simples. Por exemplo: "Ainda não há problemas neste período."

## 9. Etapas de entrega

Cada etapa deixa o app funcionando, com testes passando, e pode ser publicada sozinha.

1. **Base visual:**
   - o tema claro e o escuro pelo sistema, com as cores da 5.1;
   - letra, botões e topo novos;
   - a aba **Eu sem login** (5.7), adiantada para esta etapa: com "Entrar" fora do topo, ela vira a porta de entrada. `#/eu` deixa de redirecionar quem não está logado para `#/entrar` e passa a mostrar essa tela. "Entrar com e-mail" leva ao formulário atual, em `#/entrar`. "Relatar" sem login leva para `#/eu`;
   - as abas novas, com Números e E agora? ainda simples;
   - o mapa com os ícones, a legenda, "Perto de mim", o botão largo de relatar e o cartão do pino.
2. **Relatar em 3 passos** (5.3).
3. **Página do problema e E agora?**, com a mensagem pronta (5.4 e 5.6).
4. **Números**, com a RPC `estatisticas` e o ranking dentro (5.5).
5. **Eu com login** (5.7), com os ajustes finais de acessibilidade nos dois temas.
