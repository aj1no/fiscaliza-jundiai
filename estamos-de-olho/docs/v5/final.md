# Juntos de Olho v5 · Relatório final da integração da referência de 18/12

Este relatório compara o app real com as capturas aprovadas da referência final (18/12) e lista o que está
aprovado e o que ficou pendente. As decisões do dono de 21/12 já estão aplicadas.

Um aviso antes: o build passar não prova paridade. Cada item abaixo diz qual prova o sustenta. Quando a prova é
só automática e precisa de um aparelho de verdade ou de uma conferência à mão, o item fica **pendente**.

## Resumo

- **Telas.** As 18 telas das capturas, em 390 × 844 escuro e 1440 × 960 claro, mais as 3 artes dos Stories,
  foram comparadas pixel a pixel. 6 das 18 telas ficaram **idênticas** (0,000%) nas duas larguras: 01, 06, 14, 15, 16
  e 18. Antes da auditoria de veracidade (22/12) eram 8: o 12 e o 13 mudaram por texto aprovado (ver abaixo). As 3 artes dos Stories (PNG 1080 × 1920) também ficaram idênticas. As outras têm a diferença explicada logo abaixo: dados vivos do banco de teste, um estado de
  ponteiro na captura do kit ou um desvio que você já aceitou.
- **Larguras e temas.** Em 320, 360, 390, 430, 768, 1280 e 1440, nos dois temas, foram conferidas 210 telas: nenhuma
  tem rolagem horizontal, e os controles principais (botões, links-botão, campos e seletores) não se sobrepõem.
- **Acessibilidade.** O axe rodou em 60 telas (15 telas × 4 combinações de largura e tema) sem violação séria ou
  crítica. O Tab leva o foco a um controle com contorno visível em todas elas.
- **Testes.** Os do banco, de unidade, de HTTP e do navegador passaram, incluindo as provas novas do fluxo com várias
  contas (`v5:fluxo`), dos estados difíceis (`v5:estados`) e das reaberturas simultâneas (`teste:emblemas-reabertura`).
  Os números estão em "Comandos e resultados".
- **Decisões.** Nenhuma decisão em aberto. O dono decidiu os 8 itens de texto e comportamento e aprovou as seis
  decisões técnicas do relatório final em 21/12 (seção "Decisões do dono").
- **Conferências manuais.** 4 itens dependem de aparelho real ou de conferência à mão; o painel administrativo fica
  fora desta entrega ([pendencias.md](v5/final/pendencias.md)).

## Provas visuais por tela

Para cada par há três imagens em `docs/v5/final/`:

- `app/`: a captura do app já mascarada;
- `lado/`: o kit à esquerda e o app à direita;
- `diff/`: os pixels diferentes em vermelho.

O nome do arquivo é `<largura>-<par>.png`. A % é a fração de pixels que diferem mais que a tolerância de 16 por
canal.

Os pares 08, 10 e 11 são diálogos. Neles a % mede só o interior do diálogo, com teto de 3%. O kit fotografa a prévia
dentro de um iframe abaixo do próprio cabeçalho, e por isso a página inteira não se compara. Esse é o método de
geometria dos diálogos descrito em "Desvios aceitos".

| Par | Tela | 390 escuro | 1440 claro | Leitura |
|---|---|---|---|---|
| 01 | Home | 0,000% | 0,000% | idêntico (os Números da cidade ficam de fora: dados do banco) |
| 02 | Home com os detalhes dos números | 15,541% | 11,150% | dados do banco local (outros tipos, 7 consertados em vez de 5, outros bairros) e, desde 22/12, o texto aprovado da auditoria: "Tempo médio do relato ao conserto" (I-11), a linha dos moradores (I-25), "Bairros com mais problemas abertos agora" (I-26) e a ressalva dos bairros (I-13). A página fica mais alta e desloca o resto. Ondas, cores, letras e mascotes coincidem |
| 03 | Sobre o projeto | 9,374% | 0,741% | texto aprovado em 22/12: "Todos acompanham" (I-10) e o parágrafo de "O que já dá para fazer?" (I-31). No celular o primeiro ganha uma linha e desloca tudo abaixo (mesmo desenho, deslocado); a 1440 sobram só as letras desses parágrafos |
| 04 | Sobre com Licenças e créditos | 11,243% | 0,599% | os mesmos textos do par 03 (I-10, I-31) e a frase de OpenStreetMap acrescentada às licenças (I-14). Mesmo desenho; no celular, deslocado |
| 05 | Mapa (controles) | 1,280% | 0,676% | o mapa vivo aparece nos cantos arredondados dos painéis, que a máscara retangular não cobre |
| 06 | Relatar: escolha do problema | 0,000% | 0,000% | idêntico |
| 07 | Eu (Rodolfo) | 3,088% | 0,831% | desvio aceito: a ordem dos destaques segue os dados (rua limpa, caçador, olho no mato) |
| 08 | Ficha do emblema | 0,169% | 2,889% | diálogo dentro do teto de 3% |
| 09 | Meus emblemas | 0,639% | 0,161% | a captura do kit tem o cartão "Olho no mato" sob o ponteiro (borda menta) |
| 10 | Festa: primeiro relato | 0,131% | 2,646% | diálogo dentro do teto |
| 10 | Festa: caçador de buracos | 0,127% | 2,584% | diálogo dentro do teto |
| 10 | Festa: rua limpa | 0,262% | 2,219% | diálogo dentro do teto |
| 11 | Prévia do Story: primeiro relato | 0,033% | 1,220% | diálogo dentro do teto |
| 11 | Prévia do Story: caçador de buracos | 0,033% | 1,220% | diálogo dentro do teto |
| 11 | Prévia do Story: rua limpa | 0,033% | 1,220% | diálogo dentro do teto |
| 12 | Perfil público | 0,218% | 0,078% | só a faixa embaixo do apelido: "Juntos de Olho · Jundiaí" no lugar de "Jundiaí, SP" (I-29) |
| 13 | Ocorrência | 14,090% | 0,000% | a 1440, idêntico. A 390, o título da situação ("N dias sem conserto", I-06) e "marcado como visto por N pessoas" (I-24) ganham uma linha no bloco mascarado e os botões descem 25 px (mesmo desenho, deslocado) |
| 14 | E agora? | 0,000% | 0,000% | idêntico |
| 15 | Entrar | 0,000% | 0,000% | idêntico |
| 16 | Escolha do apelido | 0,000% | 0,000% | idêntico |
| 17 | Administração | 6,862% | 7,343% | listas vivas: mais problemas em análise, nenhuma denúncia e a seção "Perguntas (30 dias)" do app. O conteúdo das listas é mascarado, mas a altura dos cartões muda |
| 18 | Verificação em duas etapas | 0,000% | 0,000% | idêntico |

**Arte dos Stories (PNG 1080 × 1920):** 0,000% contra `story-primeiro_relato.png`, `story-cacador_buracos.png` e
`story-rua_limpa.png`. As imagens estão em `docs/v5/final/story/`.

**Como os pares foram montados:**

- **Máscaras.** O que é só da prévia (o menu Explorar, o aviso de GPS simulado e a faixa "Acesso de demonstração"
  das telas 15 e 16) e o que é dado vivo (tempos, contagens, bairros e listas) sai das duas imagens. Nas telas 15 e
  16 a prova aplica ao app a mesma regra de CSS da faixa da prévia, para o formulário ficar na mesma altura, e depois
  mascara a faixa.
- **Contas sintéticas.** As telas 16, 17 e 18 usam contas criadas e apagadas pela própria prova
  (`scripts/teste/admin-mfa.mjs`):
  - 16: uma conta sem apelido;
  - 17 e 18: um admin com o autenticador TOTP confirmado pela API do Supabase local, em aal2 na tela 17 e em aal1
    (pede o código) na tela 18.
- **Explicações.** Toda diferença acima de 0,5% fora dos diálogos tem explicação e teto em
  `scripts/v5/comparar-final-explicacoes.json`. O `v5:final` falha se um par passar do teto.

**Temas invertidos (390 claro e 1440 escuro).** O kit não tem essas capturas. As imagens estão em
`docs/v5/final/invertido/` para conferência a olho. Nas 210 combinações de tela, largura e tema não houve rolagem
horizontal nem controles sobrepostos.

## Quadro aprovado/pendente (lista de aceite do §11 do MD)

| Requisito do §11 | Situação | Prova |
|---|---|---|
| Comparar 390 escuro e 1440 claro com as capturas, temas invertidos, larguras 320 a 1280, lado a lado e diferença | **Aprovado** | Os 18 pares e os 3 Stories acima. Temas invertidos e 7 larguras: 210 telas sem rolagem horizontal nem sobreposição dos controles principais |
| Home sem duplicações, ícone do perfil, Perto de mim, relato direto, retorno pelo logo | **Aprovado** | Par 01 0,000%; `v5:comparar` (ícone do perfil, rodapé sem "Números"); logo do Sobre para `#inicio-site` |
| Estatísticas: expandir, recolher, teclado e estados | **Aprovado** | `v5:final` par 02: abre, fecha, Escape devolve o foco, "Ver todos os tipos", rede bloqueada com "Tentar novamente" (agora conferindo o estado real depois da nova tentativa), `#/numeros` e `#/ranking`, 320 px. Vitest do `ligarExpansor` |
| Sobre completo, licença legível, download íntegro, assinatura única | **Aprovado** | Pares 03 e 04; teclado abre grupo e item; o texto mais longo a 320 px não rola; o TXT baixado tem o mesmo SHA-256 de `dist/licencas.txt`; "Aj1no" só no Sobre |
| Arquivos efetivos do build e atribuições cartográficas | **Aprovado** | Inventário de licenças gerado no build (falha se um item de produção ficar sem texto); `v5:comparar-mapa` |
| Mapa claro e escuro, zoom reversível, transições, 27 pinos, 9 mascotes | **Aprovado** | `v5:comparar-mapa` (camadas por zoom iguais à tabela, troca de tema mantém posição e zoom). `v5:final`: 27 pinos e 9 mascotes respondem 200; PMTiles responde 206 a `Range: bytes=0-15` |
| Cruzamentos do mapa e dados contra a fonte oficial | **Pendente (manual)** | Precisa comparar à mão com o GeoJundiaí ([pendencias.md](v5/final/pendencias.md)). Ainda não há uma tabela de cruzamentos com capturas em zoom 13, 15 e 17 |
| GPS concedido, negado, impreciso, expirado, fora da cidade, dentro e fora do raio, suspensão, tentativa remota recusada | **Aprovado** | `v5:final` (presença: concedido, 150 m impreciso, negado, fora da cidade, aba oculta e de volta, relógio +31 s mantendo descrição e foto); `teste:presenca` (o servidor recusa precisão ausente ou ruim e longe do raio; nada é gravado nas recusas) |
| Visitante e autenticado, sem e com foto, duplicata, outra conta valida, protocolo, resolução e reabertura, Meus relatos e números, nenhum canal real | **Aprovado** | Pela interface, `npm run v5:fluxo` (26 OK, 0 FALHA), com as contas locais de `teste:criar`: visitante barrado ao relatar e com as ações desativadas; relato de bia_teste; "Eu também vi" de caio_teste e a repetição ("Você já marcou este problema hoje.", sem segundo registro); o parecido oferecido ao relatar o mesmo tipo no mesmo lugar; validação pelas perguntas sorteadas respondidas por edu_teste e fe_teste no mapa; "Quero avisar a prefeitura" mostra os canais sem nenhum pedido a outro servidor; conserto confirmado por três contas no local; reabertura com "Voltou a acontecer aqui" e o histórico (Relatado, Publicado no mapa, Marcado como resolvido, Reaberto); Meus relatos e os números da home a cada passo. Foto: `teste:fotos` (servidor) e a prova da presença do `v5:final` (anexo na interface). Servidor: pgTAP (1442 testes), `teste:mapa`, `teste:presenca`, `teste:emblemas` |
| Perfil do titular e público, histórico, filtros, 13 especialidades, 37 artes, limites das metas, Primeiro relato único, estados de progresso | **Aprovado** | Pares 07, 08, 09 e 12; provas da Eu e da coleção no `v5:final`; pgTAP das metas e dos níveis; `teste:emblemas` |
| Comemoração após confirmação, fila, reconexão, deduplicação, isolamento entre contas, nada ao recarregar | **Aprovado** | `v5:final`: festa nas 3 conquistas, Escape, duas abas, app fechado, enviando, pergunta aberta, movimento reduzido, `?celebrar=` ignorado, ponta a ponta. pgTAP da reserva e do isolamento; `teste:emblemas-concorrencia` e `teste:emblemas-reabertura` |
| Stories com a arte certa, marca acima dos raios, dimensões, compartilhar com suporte, sem suporte e cancelado; bloqueados e visitantes sem ação | **Aprovado (automático)** | PNG 1080 × 1920 a 0,000%; share simulado (ok, sem suporte, cancelado, falha); bloqueado e visitante sem botão; CSP sem violação |
| Stories em aparelho real | **Pendente (manual)** | [pendencias.md](v5/final/pendencias.md) |
| Login, apelido, ocorrência, E agora?, admin e MFA sem regressão; zero atalhos | **Aprovado** | Pares 13 a 18 (14, 15, 16 e 18 idênticos; o 13 só difere por texto aprovado na auditoria de 22/12; o par 17 se apoia no título, nos cartões e nos títulos das seções, porque as listas estão mascaradas); `teste:admin-mfa` (aal1 pede o código e aal2 abre a administração); busca no `dist/` abaixo. Estados difíceis: `npm run v5:estados` (40 OK, 0 FALHA em 22/12; 34 OK na rodada de 21/12), descrito em "Estados difíceis" |
| Teclado virtual do celular | **Pendente (manual)** | [pendencias.md](v5/final/pendencias.md) |
| Relatório com arquivos, migrações, comandos, capturas e quadro | **Aprovado** | Este documento |

## Decisões C1 a C8

| Decisão | Situação | Como foi conferida |
|---|---|---|
| C1. O app envia a precisão e o servidor recusa acima de 100 m; a idade de 30 s fica no cliente; os dois valores vêm de `public.config` | **Aprovado** | Migração `20261218000100`, pgTAP, `teste:presenca`, prova do relógio +31 s |
| C2. Os limites valem já | **Aprovado**, com uma pendência | A assinatura antiga de `relatar` saiu. Os clientes antigos em cache são recusados até atualizar ([pendencias.md](v5/final/pendencias.md)) |
| C3. A semana começa na segunda às 00:00 de São Paulo; `olhar_atento` conta a categoria atual | **Aprovado** | `app.semana_local` e pgTAP das semanas e das metas ajustáveis |
| C4. Na estreia, os níveis já alcançados ficam comemorados | **Aprovado** | Migração `20261218000400`; recarregar não traz festa (`v5:final`) |
| C5. Fica o texto do app sobre "Sua localização" | **Aprovado** | O texto do bloco "Sua localização" de `index.html` foi mudado em 22/12 por decisão do dono (auditoria): a frase "essa posição não é guardada" ganhou o que fica registrado (F-01) e os números 150 e 100 viraram `<span data-limite>` preenchidos pela configuração (C-17), com as mesmas palavras e os valores de hoje como padrão. Antes disso, o bloco não tinha mudado desde o início da entrega |
| C6. `#/numeros` e `#/ranking` levam à home com os detalhes abertos | **Aprovado** | `v5:final` par 02 |
| C7. A dependência `leaflet` sai | **Aprovado** | `leaflet` não está em `package.json` nem no lock. No `dist/`, "leaflet" aparece só dentro do código da `pmtiles` (nome de função e mensagem de erro: `leafletRasterLayer`); não é a biblioteca Leaflet |
| C8. Sem "Dados de exemplo"; faixa fixa no perfil público | **Aprovado** | Busca no `dist/` e prova do perfil público. A faixa dizia "Jundiaí, SP" e, por decisão do dono em 22/12 (auditoria I-29, o app não sabe onde a pessoa mora), passou a dizer "Juntos de Olho · Jundiaí" |

## Build final (busca de texto no `dist/`)

| Procurado | Resultado |
|---|---|
| `celebrar=`, `caso=`, `abrePrevia`, `menuPrevia`, `explorar-mapa`, `Alt+J` | nenhum |
| `dom-falso`, `NoFalso`, `teste/` (DOM falso e ajudas de teste) | nenhum |
| `Explorar` | só `aria-label="Explorar o mapa"` do painel do mapa; não existe o menu Explorar |
| `leaflet` | só dentro do código da `pmtiles` (nome de função e mensagem de erro, `leafletRasterLayer`); ver C7 |
| `Dados de exemplo` | nenhum |
| `Aj1no` | uma vez, em `.autor-app` do Sobre; a prova confere que nenhuma outra tela mostra |
| `sw.js` | requisições com Range e caminhos `auth/`, `rest/`, `storage/` e `functions/` nunca passam pelo cache |
| Fontes, ícones, pinos, mascotes e PMTiles | sem 404 |

## Desvios aceitos

1. **Ordem dos destaques de Rodolfo (pares 07 e 08).** A vitrine segue a regra real, das conquistas mais recentes
   para as mais antigas: rua limpa, caçador de buracos, olho no mato. A captura mostra o caçador primeiro. Os três
   emblemas, as contagens e os níveis são os da referência. A ordem é forçada pelos dados sintéticos e não se muda a
   regra por causa de uma fixture.
2. **Cor de erro no tema escuro: `#FF8A80`.** As mensagens de erro da página Eu (apelido, exclusão e o aviso com
   "Tentar de novo") usam o token `--erro` do app, que no tema escuro é `#FF8A80`, um vermelho claro, em vez de uma
   cor própria da referência.
3. **Geometria dos pares de diálogo (08, 10 e 11).** O kit fotografa o app dentro de um iframe que começa abaixo do
   cabeçalho da prévia (68 px a 390 e 84 px a 1440). A prova roda o app nessa mesma área (390 × 776 e 1440 × 876),
   corta o kit no mesmo ponto e mede só o interior do diálogo de cima, com teto de 3%. A página inteira sai só como
   informação.
4. **Seção "Perguntas (30 dias)" na administração (par 17).** O app mostra essa seção (métricas das perguntas
   sorteadas) depois de "Denúncias". Ela não existe na captura do kit. Faz parte do app real e fica.

## Decisões do dono (21/12)

Não há mais decisões pendentes. O dono aprovou as seis decisões técnicas apresentadas no relatório final e decidiu os
oito itens abaixo. Os textos estão aplicados exatamente como foram aprovados.

| # | Onde | Decisão | Texto no app |
|---|---|---|---|
| 1 | Eu sem login (tela de entrada) | "Sobre o Juntos de Olho" continua como página própria (`#/sobre`) | sem mudança |
| 2 | Eu, próxima conquista (tudo no máximo) | Texto trocado | "Parabéns! Você alcançou o nível máximo em todos os emblemas!" |
| 3 | Eu, coleção e números | Singulares aprovados e concordância de número auditada em todo o app | "1 relato enviado", "1 resolvido", "1 emblema." |
| 4 | Eu, falha ao carregar | Aviso com o botão "Tentar de novo" mantido | sem mudança |
| 5 | Coleção, filtro sem resultado | Texto trocado | "Nenhum emblema nesta situação." |
| 6 | Perfil público sem emblemas | Texto trocado | "Nenhum emblema conquistado ainda." |
| 7 | Relatar, depois de renovar a localização | Aviso trocado quando a leitura nova é boa; não reenvia sozinho | "Localização atualizada. Toque em enviar." |
| 8 | Leitores de tela | Concordância também em `.sr` e `aria-label` | "1 de 1 resolvido" |

**Concordância.** Todo texto montado a partir de um número passa por um único ajudante, `plural()`/`contagem()`
(`web/src/plural.js`), no singular e no plural, e o número sai com o milhar brasileiro ("1.234"). Isso vale para
a home, os números, a Eu, a coleção, a ficha, o perfil público, a festa, o mapa, os cartões, a administração, a
mensagem para a prefeitura e "Como funciona" ("1 pessoa diferente confirma" / "3 pessoas diferentes confirmam").
Os leitores de tela (`.sr` e `aria-label`) usam o mesmo ajudante. `web/src/concordancia.test.js` cobre singular,
plural e 1234 em cada caminho.

**"Emblema" em todo o app.** Não há mais "selo" para emblemas em texto visível, `aria-label`, título ou aviso (a
política de privacidade agora diz "seus emblemas"). Os identificadores internos ficam como estão, de propósito:
colunas e tabelas (`selos`, `selos_usuario`, `selos_regra_antiga`), módulos e funções (`selos.js`, `SELOS`,
`seloVerificado`) e classes CSS. Renomeá-los traria risco sem nada visível para quem usa o app. O selo de conta
verificada (`selo.js`, `.selo-verificado`) não é um emblema e também fica.

## Estados difíceis (`npm run v5:estados`)

Provas no navegador contra o build e o Supabase local (`scripts/v5/estados.mjs`). Nada é gravado no banco.
Resultado: 40 OK, 0 FALHA (rodada de 22/12; na de 21/12 eram 34 OK).

| Estado | O que a prova faz | Resultado |
|---|---|---|
| Rede lenta | 400 kbps pelo CDP (`Network.emulateNetworkConditions`, cache desligado) no mapa a 390 px | "Carregando Jundiaí…" (`role=status`) aparece; a página responde (14 ms) durante o carregamento; o mapa termina em cerca de 18 s, sem erro na página e sem aviso de falha |
| Offline | `context.setOffline` | Home: "Não foi possível carregar os números." com "Tentar novamente"; sem rede, a nova tentativa volta ao aviso; com a rede de volta, os números carregam. Mapa: abre e mostra "Não foi possível atualizar os problemas do mapa…" (com E agora? e o fechar); com a rede de volta, a próxima consulta responde 200 e o aviso sai sozinho; nenhuma exceção sem tratamento |
| Rotas antigas | navegação direta | `#/mapa/lista-aberto` com conta: Meus relatos, filtro "aberto", aba Eu; visitante: `#/entrar`. `#/acompanhar` não é rota do app (só `#/mapa/lista-*` abre a tela "acompanhar"): cai no mapa, como qualquer endereço desconhecido |
| Área segura | `Emulation.setSafeAreaInsetsOverride` (47 px em cima, 34 px embaixo) a 390 px, em home, mapa, Eu, relatar, ocorrência e Sobre | Toda regra com `env(safe-area-inset-*)` que vale para um elemento visível muda o valor calculado (8 no mapa, 2 no relatar, 1 na Eu e na ocorrência); nenhum controle fixo fica sob a área |
| Formatação | resposta de `rpc/estatisticas` trocada na rede da página | 1234 aparece como "1.234" nos quatro números e em "1.234 moradores tiveram relatos, confirmações ou respostas validados nos últimos 30 dias.", sem corte a 320 e 390 px |
| Apelido longo | resposta de `perfil_publico` e de `rpc/detalhe_problema` trocada na rede da página | "Ação Comunitária São João da Conceição" (38 caracteres) e um apelido de 40 caracteres acentuados, inteiros e sem rolagem lateral no perfil público e na descrição da ocorrência, a 320 e 390 px |

O apelido longo entra pela rede da página porque `definir_apelido` só aceita de 3 a 20 letras, números, `_`, `.` e
`-`, sem espaço: a prova confere que a tela aguenta um apelido maior que a regra.

## Fluxo com várias contas (`npm run v5:fluxo`)

Prova no navegador com as contas locais de `teste:criar` (`scripts/v5/fluxo.mjs`), descrita no quadro acima.
Resultado: 26 OK, 0 FALHA. Durante a prova, e só nela, as regras de observação ficam desligadas e a chance do
sorteio vai a 100%, como em `teste:criar`. No fim, a configuração original volta e o problema da prova é apagado (em
cascata); a prova confere as duas coisas. A comemoração automática recebe uma lista vazia na rede da página, porque
a festa tem prova própria no `v5:final`.

O GPS emulado do Chrome entrega uma leitura só. Com o acompanhamento de alta precisão do mapa ligado, o
`getCurrentPosition` da resposta à pergunta sorteada (`maximumAge: 0`) não recebe outra leitura e expira. Por isso,
nas páginas que respondem à pergunta, a prova repete a última leitura emulada com a hora atual. Um GPS de verdade
continua mandando leituras. Responder à pergunta sorteada num aparelho real fica como conferência recomendada.

## Deadlock das reaberturas simultâneas (40P01)

**Causa.** Os gatilhos de `app.emblemas_nivel` recalculavam comando a comando e pegavam a trava de cada pessoa no
fim de cada comando. Dentro de um comando a ordem era por id, mas entre comandos, não. Duas reaberturas
simultâneas com confirmadores cruzados podiam travar as mesmas pessoas em ordens opostas:

- A trava X (estorno) e depois Z (relato);
- B trava Z (estorno) e depois X (relato).

**Reprodução.** `npm run teste:emblemas-reabertura` (`scripts/teste/emblemas-reabertura.mjs`) usa três sessões
`psql` reais no banco local. A e B chamam `public.relatar` como as contas sintéticas, e C segura o recálculo de uma
terceira conta. Com a migração anterior, a primeira rodada falhou com `FALHOU rodada 1: B: ERROR:  40P01: deadlock detected`.

**Correção** (`20261218000310_emblemas_nivel.sql`, editada no lugar porque não foi publicada).

- Os gatilhos de comando só anotam as pessoas afetadas em `app.emblemas_pendentes`, uma fila da própria
  transação.
- Um constraint trigger `DEFERRABLE INITIALLY DEFERRED` (`emblemas_drenar`) esvazia a fila no commit. Ele recalcula
  todas as pessoas de uma vez, em ordem de id.
- No commit, cada transação pega as travas em ordem e, no uso normal, não espera mais nada enquanto as segura, então
  não há ciclo. Resta uma exceção rara: os inserts em `emblemas_nivel` tomam `FOR KEY SHARE` em `perfis` e
  `especialidades`, de modo que um `DELETE` físico de perfil ainda pode formar um ciclo. As contas costumam ser
  apagadas de forma lógica (soft delete), e por isso isso quase não acontece.
- No commit, os níveis guardados são iguais aos ao vivo, e `perfil_publico` continua lendo a tabela.

**Depois da correção.**

- `teste:emblemas-reabertura`: 3 rodadas OK. A espera C, B espera A, as duas reaberturas confirmam e o guardado é
  igual ao ao vivo para as três contas.
- `teste:emblemas-concorrencia` segue passando. A disputa agora acontece no commit.
- pgTAP (`37_emblemas_nivel`) cobre:
  - o modo adiado: nada é recalculado antes do commit, a pessoa entra na fila uma vez e a fila fica vazia depois;
  - a troca de um lançamento de `confirmacao` para `confirmacao_sorteada`, que recalcula e deixa o guardado igual ao
    ao vivo.

Os testes pgTAP rodam numa transação só, por isso `_helpers.psql` liga o modo imediato.

## Convenções

- **Semana dos emblemas.** A semana começa na segunda-feira às 00:00 no fuso `America/Sao_Paulo`
  (calendário de Jundiaí), pela decisão C3. O banco calcula com `app.semana_local(ts)`
  (`date_trunc('week', ts at time zone 'America/Sao_Paulo')`) e os testes usam a mesma função. Domingo
  23:59 fica na semana anterior, e 28/12/2026 e 03/01/2027 são a mesma semana. As semanas podem ser
  alternadas: conta o número de semanas distintas com contribuição.
- **Olhar atento.** `olhar_atento` conta os problemas que estão na categoria `outros` no momento do
  cálculo. Reclassificar um problema move o crédito para a especialidade da nova categoria (e de volta).
- **Licenças sem texto.** `fsevents` é só de desenvolvimento (macOS) e não existe na máquina de build. Por isso sai no
  inventário com "O pacote não inclui o texto da licença.". Os binários de `lightningcss-*` e `@rolldown/binding-*`
  herdam o texto do pacote principal, e `pmtiles` e `murmurhash-js` têm o texto em `scripts/v5/licencas-extra/`. O
  build falha se um item de produção ficar sem texto.

## Pendências

Estão em [docs/v5/final/pendencias.md](v5/final/pendencias.md):

- compartilhar e o teclado virtual em aparelho real;
- as condições de redistribuição dos dados municipais;
- a conferência do mapa contra a fonte oficial;
- os clientes antigos em cache, recusados até atualizar (C2);
- a nota de operação sobre o recálculo quando as metas mudam;
- o painel administrativo, que é desenvolvido separadamente, com kit próprio, e não foi iniciado.

Outros pontos que ficaram para depois:

- `app.contribuicoes` conta, nas estatísticas de bairro do admin, contas excluídas que não foram banidas. Isso já era
  assim antes desta entrega.
- A fixture de Rodolfo fecha problemas sem 3 confirmações. Ela só existe no banco local.

## Migrações

- `20261218000100_presenca_precisao.sql`: precisão do GPS no servidor e limites em `public.config` (C1 e C2).
- `20261218000200_emblemas_calculo.sql`: níveis calculados no servidor com metas ajustáveis (C3).
- `20261218000300_emblemas_exposicao.sql`: perfil público com níveis e distribuição para o admin.
- `20261218000310_emblemas_nivel.sql`: níveis guardados (`app.emblemas_nivel`), gatilhos que anotam as pessoas
  afetadas (`app.emblemas_pendentes`) e recálculo único no commit, em ordem de id, com trava por pessoa.
- `20261218000320_meus_emblemas_metas.sql`: `meus_emblemas` devolve as metas dos degraus.
- `20261218000400_conquistas_fila.sql`: fila de comemorações com reserva e marcação (C4).

## Arquivos alterados

A entrega vai de `6f329e3` até o commit deste relatório. Ao todo são 350 arquivos em `estamos-de-olho/`, a maior parte
ativos do kit copiados byte a byte (36 níveis, mascotes, marca e fontes) e as imagens de prova. Por tarefa:

| Tarefa | Commits | O que mudou |
|---|---|---|
| 1. Home | `bf78f68`, `f882ebe` | ícone do perfil, chamada com seta, sem aba Números; `comparar-final.mjs` |
| 2. Números | `c1b6bda` | `numeros-detalhes.js`, expansor na home, C6 |
| 3. Sobre | `eb030f2`, `6ef824b` | licenças e créditos, assinatura, `licencas.mjs`, sem leaflet (C7) |
| 4. Presença | `937c124`, `e802998` | `src/presenca.js`, migração 100, `teste:presenca` |
| 5. Cálculo dos emblemas | `e03771e`, `b89ed5e` | migração 200, pgTAP |
| 6. Exposição dos emblemas | `32f6a79`, `b4d94c0`, `0194fc6` | migrações 300 e 310, `teste:rodolfo`, `teste:emblemas`, `teste:emblemas-concorrencia` |
| 7. Página Eu | `f88a446`, `6710602` | `telas/eu.js`, `v5/conta/`, `escopo/conta.css`, `ajustes-conta.css` |
| 8. Coleção e perfil público | `023bbc1`, `5acdc72` | coleção, ficha, perfil público, migração 320 |
| 9. Comemoração | `67f417d`, `65401c6` | `comemoracao.js`, migração 400 |
| 10. Stories | `3cc1ddc`, `358f596` | `story.js`, `teste/dom-falso.js` |
| 11. Prova final | `8015a24`, `ababc3e`, `64a1648`, `ff13465` | pendências menores, pares 15 a 18, larguras, build e axe, `admin-mfa.mjs`, este relatório |
| 12. Ajustes finais (21/12) | `67171d1`, `fa8fc83`, `9623025`, `ca95792` e o commit deste relatório | textos do dono e "emblema"; concordância por `plural()`/`contagem()`; recálculo dos emblemas no commit e `teste:emblemas-reabertura`; `v5:estados` e `v5:fluxo` |

## Comandos e resultados

Rodados em 21/12/2026, depois dos ajustes finais, sobre o commit `ca95792`, nesta ordem e no Supabase local. Abaixo,
a última linha real de cada comando.

**Nota:** os números deste relatório (as % dos pares e as linhas finais) foram copiados à mão da saída dessas
execuções; o relatório não é gerado pelo script. As % dos pares não mudaram em relação à rodada anterior (`ababc3e`).

| Comando | Resultado |
|---|---|
| reprodução antes da correção (migração `0310` de `67171d1`, `db reset`, `teste:emblemas-reabertura`) | `FALHOU rodada 1: B: ERROR:  40P01: deadlock detected` |
| `npx supabase db reset` | `Finished supabase db reset on branch feat/app-simples.` |
| `npx supabase test db` | `Files=40, Tests=1442` · `Result: PASS` |
| `npm run teste:criar` | `Contas de teste: 6`, `Problemas: 15 (pendente 4, aberto 6, resolvido 4, expirado 1)` |
| `npm run teste:rodolfo` | `Rodolfo: 71 relatos, 45 resolvidos, 8 de 13 emblemas, verificado` |
| `npm run teste:emblemas` | `OK 8. admin_distribuicao_emblemas: conta comum recebe sem_permissao; admin sem MFA, mfa_necessario` |
| `npm run teste:emblemas-concorrencia` | `OK 4. níveis guardados no fim: cacador_buracos 1, primeiro_relato 1` |
| `npm run teste:emblemas-reabertura` | `OK 3. rodada 3: A esperou C, B esperou A; as duas reaberturas confirmaram sem erro; guardado = ao vivo (X, Y, Z)` |
| `npm test` | `Test Files 59 passed (59)` · `Tests 727 passed (727)` (em 22/12, com a auditoria de textos aplicada: `Test Files 63 passed (63)` · `Tests 768 passed (768)`) |
| `npm run build` | `✓ built in 709ms` |
| `npm run v5:conferir` (com `V5_DIR`) | `17 arquivos conferidos` |
| `npm run v5:conferir-kit` | `87 arquivos conferidos` |
| `npm run v5:escopo` | `escopo/conta.css` (sem mudança nos arquivos versionados) |
| `npm run v5:estados` | `Todas as provas de estados passaram.` (34 OK, 0 FALHA; rodada de 21/12) |
| `npm run v5:fluxo` | `Todas as provas do fluxo passaram.` (26 OK, 0 FALHA) |
| `npm run v5:comparar` | `Todas as verificações passaram` (código 0) |
| `npm run v5:comparar-mapa` | `Todas as verificações passaram` (código 0) |
| `npm run v5:final` | `18 18-mfa 1440x960 light: 0.000%  (1440x960 kit, 1440x960 app)` (código 0, 269 OK, 0 FALHA) |
| `npm run teste:presenca` | `OK 7. limpeza: o problema do teste apagado` |
| `npm run teste:mapa` | `OK 7. limpeza: 1001 problema(s) sintético(s) apagados` |
| `npm run teste:fotos` | `OK 10. limpeza: 20 arquivo(s) e o problema do teste apagados` |
| `npm run teste:admin-mfa` | `admin-mfa: aal1 pede o código (precisa_mfa=true); aal2 abre a administração (precisa_mfa=false)` |

`v5:comparar`, `v5:comparar-mapa` e `v5:final` rodaram um atrás do outro. As imagens que essas provas regravam em
`docs/v5/` foram restauradas antes do commit; as % desta rodada são as mesmas da tabela.

**Rodada de 22/12 (auditoria de textos aplicada, [auditoria-textos.md](v5/final/auditoria-textos.md) seção 9).** Rodada no Supabase local, depois do `teste:criar` e do `teste:rodolfo`. Abaixo, a última linha real de cada comando:

| Comando | Resultado |
|---|---|
| `npm test` | `Test Files 63 passed (63)` · `Tests 768 passed (768)` |
| `npm run build` | `✓ built in 759ms` |
| `npm run v5:conferir` (com `V5_DIR`) | `17 arquivos conferidos` |
| `npm run v5:conferir-kit` (com `KIT`) | `87 arquivos conferidos` |
| `npm run v5:escopo` | `escopo/conta.css` (código 0, sem mudança nos arquivos versionados) |
| `npm run v5:estados` | `Todas as provas de estados passaram.` (40 OK, 0 FALHA) |
| `npm run v5:fluxo` | `Todas as provas do fluxo passaram.` (27 OK, 0 FALHA) |
| `npm run v5:comparar` | `Todas as verificações passaram` (código 0) |
| `npm run v5:comparar-mapa` | `Todas as verificações passaram` (código 0) |
| `npm run v5:final` | `18 18-mfa 1440x960 light: 0.000%  (1440x960 kit, 1440x960 app)` (código 0, 269 OK, 0 FALHA) |

Uma revisão posterior ainda trocou o par `rodape` do `v5:comparar` por um recorte só do rodapé (teto 1,0%) e ajustou `reabrivel()`, o aviso tardio de `dias_reabrir` no detalhe e o parágrafo vazio do "Expirado"; depois dela: `npm test` com 768 testes e `v5:comparar` e `v5:final` passando (269 OK, 0 FALHA).

A primeira rodada de `v5:final` reprovou 7 larguras por teto excedido (pares 02, 03, 04 e 13, todos por texto aprovado). Os tetos subiram em `scripts/v5/comparar-final-explicacoes.json` e `scripts/v5/comparar-explicacoes.json`, cada um com a explicação ligada ao item da auditoria, e a segunda rodada passou. Só as imagens dos pares que mudaram (02, 03, 04, 12 e 13 em `docs/v5/final/`, e os pares da home, do Sobre e da conta em `docs/v5/depois/` e `docs/v5/diferenca/`) foram mantidas; o resto do que as provas regravam foi restaurado.

Os scripts `teste:limpar` e `fotos:limpar` não foram rodados: eles apagam dados e não testam nada.
