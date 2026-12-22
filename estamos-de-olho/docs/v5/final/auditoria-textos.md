# Auditoria: o app nunca pode dizer algo falso

Data: 22/12/2026. Versão conferida: `191c35d` (branch `feat/app-simples`).

**O que foi feito.** Cada texto do app que afirma uma regra, um número, uma consequência ou quem vê o quê foi comparado com o código que de fato faz aquilo. Para as regras, isso quer dizer a última versão de cada função do banco. Ninguém mudou texto nenhum: cada sugestão abaixo espera a decisão do dono.

**Resultado:**
- 52 afirmações conferidas e verdadeiras.
- 5 falsas.
- 26 incompletas ou enganosas, isto é, tecnicamente certas mas que levam o morador a concluir algo errado.
- 2 que só valem para a configuração de hoje.
- 7 que não dá para conferir daqui.

As 52 verdadeiras e as provas de cada uma estão no relatório completo da auditoria. Ele está em inglês, com arquivo e linha para cada item.

"Kit" indica texto que veio da v5 aprovada.

## 1. Falsas

| # | Onde | Texto de hoje | Por que é falso | Sugestão |
|---|---|---|---|---|
| F-01 | Dados do mapa › Privacidade | "Essa posição não fica guardada: o que fica registrado de uma pergunta sorteada é só qual problema foi perguntado e a sua resposta." | O servidor grava sua conta, o problema e a hora para **cada** problema a até 150 m pelo qual você passa, mesmo quando nenhuma pergunta é sorteada. Esse registro fica guardado por até 90 dias. | "Essa posição não fica guardada. Fica registrado perto de quais problemas você passou, com data e hora, e, quando há pergunta, a sua resposta." |
| F-02 | Como funciona; aviso depois de relatar | "Um problema só aparece no mapa depois que pessoas sorteadas confirmam… Enquanto isso ele fica pendente, com a localização aproximada." | Quem tem conta já vê o problema pendente no mapa, marcado "Em validação". Quem está a até 300 m vê o ponto exato. | "Um problema só é publicado no mapa depois que pessoas sorteadas confirmam, no local, que ele existe. Até lá ele fica pendente: só quem tem conta o vê, como “Em validação”, e quem está longe vê só uma área aproximada." Aviso depois de relatar: "Relato recebido. Ele precisa ser relatado por outras pessoas para ser publicado no mapa." |
| F-03 | Como funciona (contestação) | "…pode tocar em “Não está resolvido”." | Esse botão não existe. O botão de verdade se chama "✗ Não, continua com problema". | "…pode tocar em “Não, continua com problema”." |
| F-07 | Mensagem para a Prefeitura | "O problema foi confirmado hoje pela comunidade…" | Aparece sempre que o primeiro relato tem menos de 24 h. Pode ter sido confirmado ontem. | "O problema foi relatado há menos de 1 dia e já foi confirmado pela comunidade no Juntos de Olho." (Outra saída é calcular "hoje" pela data de publicação.) |
| F-12 | Início › Ver detalhes | "Ainda não há conserto neste período." | Aparece quando nenhum problema foi *publicado* no período, mesmo com consertos confirmados no mesmo período. | "Nenhum problema publicado neste período." |

## 2. Privacidade e conta (incompletas)

| # | Onde | Texto de hoje | O que falta | Sugestão |
|---|---|---|---|---|
| I-04 | Privacidade | "É público: seu apelido, seus emblemas e os relatos, agregados por problema…" | Cada descrição aparece com seu apelido, a data e a hora. A marca "Conta verificada" e a data de criação da conta também são públicas. | "É público: seu apelido, seus emblemas, a marca de conta verificada (quando houver), a data de criação da conta e os relatos, agregados por problema. As descrições que você escreve aparecem com seu apelido, a data e a hora. Seu e-mail e o nome da sua conta Google nunca aparecem." |
| I-05 | Eu › Excluir minha conta | "Isso apaga seu perfil e seus dados pessoais…" | As descrições continuam públicas. As fotos deixam de aparecer, mas não são apagadas na hora: dependem de uma limpeza feita à mão. | "Isso apaga seu e-mail, seu apelido e seus emblemas. Seus relatos e descrições continuam no mapa, sem identificação, e suas fotos deixam de aparecer. Não dá para desfazer." |
| I-19 | Privacidade | "Ao relatar ou confirmar, o app envia sua localização só para conferir se você está perto…" | A localização também é enviada ao contestar, ao responder uma pergunta e em "Quero avisar a prefeitura". | "Ao relatar, confirmar, contestar ou responder uma pergunta, o app envia sua localização (GPS) para conferir se você está perto do problema; em “Quero avisar a prefeitura”, ela serve para mostrar o ponto exato." |
| I-16 | Privacidade | "A checagem de GPS é feita no seu navegador…" | O servidor também confere a distância. Ele só não tem como provar que o GPS é verdadeiro. | "A checagem de GPS usa a posição informada pelo seu navegador e pode ser burlada. Ela é uma barreira contra trotes casuais, não uma garantia: a proteção principal vem de exigir a confirmação de várias contas diferentes." |
| I-08 | Eu e perfil público | Marca "Conta verificada" / "Verificado" | Não há verificação de identidade. A marca só quer dizer 20 relatos publicados e conta com 30 dias ou mais. | "Conta com muitos relatos publicados", ou explicar a regra numa linha no perfil. |
| I-15 | Eu (sem conta) | "Assim cada relato vem de uma pessoa de verdade." | Uma conta não prova que é uma pessoa única. | "Assim cada relato fica ligado a uma conta." |
| I-29 | Perfil público | "Jundiaí, SP" embaixo de todo apelido (sua decisão C8) | O app não sabe onde a pessoa mora. | Tirar, ou "Juntos de Olho · Jundiaí". |
| I-27 | Erro de apelido | "Use de 3 a 20 letras, números ou _." | O servidor também aceita ponto e traço. | "Use de 3 a 20 letras, números, ponto, traço ou _." |

## 3. Números da cidade e tempos

| # | Onde | Texto de hoje | O que falta | Sugestão |
|---|---|---|---|---|
| I-06 | Cartão, detalhe, mensagem | "Aberto há N dias" / "Ficou N dias aberto" / "está aberto há N dias" | A conta começa no primeiro relato, então inclui o tempo em validação. | "N dias sem conserto"; "Ficou N dias sem conserto, desde o primeiro relato · consertado em …"; na mensagem: "O problema foi relatado há N dias e confirmado pela comunidade no Juntos de Olho." |
| I-11 | Início | "Tempo médio de conserto" | Também conta do primeiro relato, não de quando o problema foi publicado. | "Tempo médio do relato ao conserto" |
| I-25 | Início | "N moradores ajudaram nos últimos 30 dias" | Conta só quem teve relato ou confirmação validados. | "N moradores tiveram relatos ou confirmações validados nos últimos 30 dias" |
| I-26 | Início | Título "Últimos 30 dias" em cima de "Bairros com mais problemas abertos" | Essa lista mostra o que está aberto agora, não o que foi aberto nos últimos 30 dias. | "Bairros com mais problemas abertos agora" |
| I-13 | Início › Ver detalhes | "Bairro pelo ponto marcado no mapa; perto da divisa pode ser o vizinho." | 446 dos 447 bairros não têm contorno, só um ponto central. O bairro é o centro mais próximo, até 3 km, e pode estar errado longe de qualquer divisa. | "Bairro estimado pelo centro de bairro mais próximo do ponto marcado; pode não coincidir com o bairro oficial." |
| I-14 | Sobre › Licenças (kit) | "Ruas, bairros… vêm do GeoJundiaí" | Os bairros usados nos relatos e nos números, e o limite da área atendida, vêm do OpenStreetMap. | Acrescentar: "Os bairros usados nos relatos e nos números, e o limite da área atendida, vêm do OpenStreetMap." |

## 4. Regras do sorteio, da resolução e do "Eu também vi"

| # | Onde | Texto de hoje | O que falta | Sugestão |
|---|---|---|---|---|
| I-09 | Como funciona | "Quem confirma é escolhido por sorteio… para que ninguém consiga combinar confirmações." | O sorteio vale só para confirmar que o problema existe; o conserto é confirmado por quem quiser. E o sorteio dificulta combinar, não impede. | "Quem confirma que o problema existe é escolhido por sorteio entre as pessoas que passam pelo local, para dificultar que alguém combine confirmações." |
| I-18 | Como funciona | "…e o app sempre mostra o valor atual." (a frase aprovada hoje) | A mesma janela tem "150 m" e "100 m" escritos fixos (C-17). Os números do sorteio não aparecem. | "Esses números podem mudar com o tempo." |
| I-23 | "Quero avisar a prefeitura" num resolvido | "Este problema já foi consertado." | "Resolvido" quer dizer que moradores confirmaram ou que a equipe decidiu. Ninguém conferiu oficialmente. | "Moradores confirmaram que este problema foi resolvido. Não há pedido a fazer." |
| I-24 | Cartão e Sobre (kit) | "visto de novo por N pessoas"; "Isso indica que o problema continua." | "Eu também vi" também vale para problemas pendentes, e cada pessoa marca uma vez por dia. | "marcado como visto por N pessoas" |
| I-10 | Sobre › Todos acompanham (kit) | "Anote o protocolo e a resposta… Se o problema voltar, reabra a ocorrência…" | Só dá para reabrir até 90 dias depois do conserto. O botão aparece depois disso, mas o servidor recusa. | "Guarde o número do protocolo que a Prefeitura informar. Confira o conserto no local. Se o problema voltar pouco depois do conserto, reabra a ocorrência sem perder o histórico." Também esconder o botão depois dos 90 dias. |
| I-31 | Sobre (kit) | "Os relatos e as fotos… aparecem para os outros moradores." | As descrições e as fotos de problemas pendentes não aparecem. | "Depois que o problema é publicado, os relatos e as fotos aparecem para qualquer pessoa no mapa." |
| I-32 | Detalhe | "Ver histórico e comentários" | O app não tem comentários, só as descrições dos relatos. | "Ver histórico e descrições" |
| I-33 | Situação "Expirado" (hoje não aparece) | "Não teve confirmações suficientes" | Também expira quando pessoas sorteadas respondem "Não". | "Expirado", sem motivo. |

## 5. Emblemas

| # | Onde | Texto de hoje | O que falta | Sugestão |
|---|---|---|---|---|
| I-20 | Emblema "Primeiro relato" | "Primeiro relato publicado na cidade." | Dá a entender o primeiro relato da cidade toda. A regra é o primeiro relato publicado da própria pessoa. | "Teve o primeiro relato publicado." |
| I-21 | Emblema "Olhar atento" (kit) | "Só contam os que permanecerem em “Outro problema” após a revisão." | Não existe revisão nem troca de categoria no app. | "Só contam os casos publicados em “Outro problema”." |
| I-22 | Emblema "Confirmador" | "Só valem confirmações distintas que continuam válidas." | A confirmação só conta quando o problema vira resolvido, e deixa de contar se ele for reaberto logo depois. | "Confirme que um problema foi resolvido. A confirmação conta quando o problema é marcado como resolvido e deixa de contar se ele for reaberto logo depois." |

## 6. Valem só para a configuração de hoje

| # | Onde | Texto de hoje | Risco | Sugestão |
|---|---|---|---|---|
| C-17 | Dados do mapa › Sua localização (kit) | "…até 150 m do problema, com margem de erro do GPS de até 100 m." | Os números estão escritos fixos. Se a configuração mudar, o texto fica falso. | Preencher os dois números a partir da configuração, sem mudar as palavras. O app já faz isso em outra tela. |
| C-28 | Administração | "…ela pede um código do celular além da senha." | Só vale enquanto a exigência de código estiver ligada. Além disso, o acesso pode ser pelo Google, sem senha. | "…ela pede um código do celular além do login." |
| — | Painel admin | "Sempre age junto com a mesma conta" (I-30, só para a equipe) | A regra é "em pelo menos 3 problemas, com ações a menos de 10 minutos". | "Agiu junto com a mesma conta em vários problemas" |

## 7. Não dá para conferir daqui

- Telefones, horários e endereços dos canais da Prefeitura, da DAE e da CPFL. O próprio código pede para o dono reconferir o número do WhatsApp.
- O que a Prefeitura faz com os pedidos.
- Que o projeto é independente e não é um canal oficial.
- A origem e as datas dos dados do mapa.
- As configurações do Supabase hospedado: regra de senha, confirmação de e-mail, Google e captcha.
- **"Sua posição não fica guardada"** também depende dos registros de acesso do servidor hospedado, porque as coordenadas viajam nas requisições.
- **Fotos apagadas:** a exclusão de verdade depende de alguém rodar a limpeza (`supabase/snippets/limpar.mjs`). Não existe tarefa automática para isso.

## 8. Achados que não são texto, mas deixam texto errado

- Fotos de contas excluídas ainda aparecem na lista do detalhe, mas a imagem não carrega.
- "Voltou a acontecer aqui" aparece depois do prazo de reabertura, e o servidor recusa. Isso entra junto com a I-10.
- A festa diz "Você fez 10 confirmações em 3 semanas diferentes de consertos no mapa." É um erro de concordância, não de verdade.

## 9. Aplicado em 22/12

O dono aprovou **todas** as sugestões. Cada texto abaixo foi trocado pela coluna "Sugestão", palavra por palavra, com um teste que confere a frase exata e outro que confere que a frase antiga sumiu. Caminhos a partir de `web/`.

| # | Onde mudou |
|---|---|
| F-01 | `src/v5/textos-servico.js` (Privacidade, 3º parágrafo). A mesma frase falsa também estava no diálogo "Dados do mapa" (`index.html`, `#v5-info`, "Sua localização"), e foi trocada lá |
| F-02 | `src/como-funciona.js`, nos três ramos (sorteio ligado: texto aprovado; sem sorteio e sem leitura: mesma frase, trocando só a regra); `src/telas/relatar.js` (aviso depois de relatar). "só aparece no mapa" não existe mais em nenhum ramo |
| F-03 | `src/como-funciona.js` (contestação) |
| F-07 | `src/mensagem.js` (decisão do dono: "O problema foi relatado há menos de 1 dia e já foi confirmado pela comunidade no Juntos de Olho.") |
| F-12 | `src/numeros-detalhes.js` |
| I-04 | `src/v5/textos-servico.js`, com a decisão do dono sobre I-08: "a marca de conta com muitos relatos publicados (quando houver)" |
| I-05 | `index.html` (`#avisoExcluir`) |
| I-06 | `src/situacao.js` (título do cartão e do detalhe: "N dias sem conserto", "Menos de 1 dia sem conserto"; resolvido: "Ficou N dias sem conserto, desde o primeiro relato · consertado em …"); `src/mensagem.js` ("O problema foi relatado há N dias e confirmado pela comunidade no Juntos de Olho."); `src/formato.js` (função sem uso, trocada só para não deixar a frase antiga). Não estava na lista, mas é a mesma conta: o "N dias aberto ao todo" dos problemas reabertos virou "N dias sem conserto ao todo". Sem dias (0): "Menos de 1 dia sem conserto", porque "desde hoje" teria o mesmo defeito de F-07 |
| I-08 | `src/selo.js` (`aria-label` e `title`), `src/telas/eu.js` e `src/telas/perfil.js` (mesmo rótulo): "Conta com muitos relatos publicados". Nenhum texto visível dizia "Verificado" |
| I-09 | `src/como-funciona.js` |
| I-10 | `index.html` (Sobre › Todos acompanham). O botão "Voltou a acontecer aqui" some quando o servidor recusaria: `src/acoes.js` compara `resolvido_em` com `dias_reabrir` (regra de `app.agrupavel`, última definição em `20261210000600_reabertura.sql`: aceita `resolvido_em >= agora - dias_reabrir`). O prazo vem de `lerDiasReabrir()` (`src/config-db.js`) em `src/telas/cartao.js` e `src/telas/detalhe.js`. Sem o prazo ou sem a data, o botão fica e o servidor decide. Conta em observação continua vendo o botão: o app não sabe disso |
| I-11 | `src/v5/inicio.js` |
| I-13 | `src/numeros-detalhes.js` (`RESSALVA`) |
| I-14 | `index.html` (Sobre › Licenças), frase acrescentada ao parágrafo existente |
| I-15 | `src/telas/eu.js` |
| I-16, I-19 | `src/v5/textos-servico.js` |
| I-18 | `src/como-funciona.js` |
| I-20 | `src/eu-regras.js` |
| I-21, I-22 | `src/selos.js` |
| I-23 | `src/telas/e-agora.js` |
| I-24 | `src/situacao.js` ("marcado como visto por N pessoas") |
| I-25 | `src/numeros.js` (a linha dos moradores na home e a nota de `src/v5/inicio.js`) |
| I-26 | `src/numeros-detalhes.js` ("Bairros com mais problemas abertos agora"). O título "Últimos 30 dias" da home não mudou: ele vale para os quatro números |
| I-27 | `src/erros.js` |
| I-29 | `src/telas/perfil.js` ("Juntos de Olho · Jundiaí") |
| I-30 | `src/admin.js` |
| I-31 | `src/v5/textos-servico.js` e `index.html` (Sobre) |
| I-32 | `src/telas/detalhe.js` |
| I-33 | `src/situacao.js`: "Expirado", sem motivo (o detalhe ficou vazio) |
| C-17 | `index.html` (`#v5-info`): os números viraram `<span data-limite="raio|precisao">150 / 100</span>`; `src/limites-texto.js` os preenche com `lerLimitesPresenca()` (formato pt-BR) quando o diálogo abre, em `src/telas/mapa.js`. Enquanto carrega, e se a leitura falhar, ficam 150 e 100. Nenhum arquivo do kit foi mexido |
| C-28 | `src/telas/segunda-etapa.js` |

**Não aplicado ou aplicado só em parte:**

- **I-24, passo 2 do "Sobre"**: aplicado depois, com texto aprovado pelo dono em 22/12: "toque em “Eu também vi”. Isso registra que você viu o problema; não conta para publicar nem para resolver."
- **I-25, ajuste aprovado em 22/12:** a contagem também inclui quem só respondeu às perguntas sorteadas ("continua lá?"); o texto passou a "N moradores tiveram relatos, confirmações ou respostas validados nos últimos 30 dias".
- **Seção 8 (achados que não são texto):** as fotos de contas excluídas na lista do detalhe e a concordância da festa ("10 confirmações em 3 semanas diferentes de consertos") não estavam na lista aprovada e não foram mexidas. A nota "semanas com atividade" do emblema Confirmador (I-22) também não.
- **README.md:** a linha 222 diz que o administrador precisa de código "além da senha" (mesmo defeito de C-28, mas em documento, não no app). Não foi mexida.
- **Textos do kit que o app nunca mostra** (`src/v5/fiscalizacao.js`, `src/v5/presenca.js`) continuam byte a byte iguais ao kit.

**Kit byte a byte.** Nenhum item exigiu editar um arquivo conferido por `v5:conferir` ou `v5:conferir-kit`. Os textos do kit que mudaram (I-04, I-10, I-14, I-31, C-17) vivem em `index.html` e em `src/v5/textos-servico.js`, que não são conferidos (`v5:conferir`: 17 arquivos; `v5:conferir-kit`: 87 arquivos, os dois sem divergência). `src/v5/inicio.js` (I-11) também não é conferido.

**Provas visuais.** As trocas de texto mudaram pixels de pares que antes davam diferença pequena. Os tetos de `scripts/v5/comparar-explicacoes.json` subiram só nos pares abaixo, cada um com a explicação ligada ao item da auditoria: `inicio-completa` (2,3 → 3,7), `inicio-celular-completa` (19,5 → 21,0), `projeto-completa` (1,0 → 1,4), `projeto-celular` (3,0 → 9,7), `eu-desktop` e `apos-inicio-eu-desktop` (1,2 → 1,3). O par `rodape` deixou de comparar a captura inteira e passou a comparar só o rodapé (recorte de 390×164 px), com teto de 1,0% (medido 0,910%); o deslocamento da seção dos números não o afeta mais. Em todos os outros o desenho é o mesmo, deslocado pelas linhas a mais (home, Sobre) ou pela frase mais curta (Eu). Os pares que não mudaram de texto ficaram com a mesma % de antes. As verificações de texto de `comparar.mjs`, `comparar-final.mjs` e `estados.mjs` passaram a esperar os novos textos.

