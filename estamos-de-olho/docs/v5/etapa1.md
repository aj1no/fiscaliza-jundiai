# Etapa 1 · Identidade, home e página do projeto · Prova visual

Gerado por `npm run v5:comparar` (exige a variável de ambiente `V5_DIR`, com a pasta do pacote da v5; Chrome instalado, `vite preview` do build, DPR 1). A diferença é a fração de pixels em que algum canal difere em mais de 16 (de 255), medida na área comum das duas imagens. Quando a altura muda, a coluna Tamanho mostra referência → app e a diferença cobre só a parte comum.

Capturas do app em `docs/v5/depois/`, referências da página do projeto copiadas em `docs/v5/referencia/`, referências da home em `docs/v5/referencia-previa-1013/`, mapas de diferença em `docs/v5/diferenca/` e lado a lado em `docs/v5/comparacao-etapa1.html`.

A home segue, desde 17/12, a prévia das 10:13 aprovada pelo dono ("Números da cidade" no lugar dos atalhos, mascotes na escolha do problema e sem a barra de abas no celular). As referências da home foram fotografadas dessa prévia compilada por `npm run v5:referencia-previa`, nos mesmos tamanhos e estados, sem as peças só da prévia (menu e botão "Explorar", aviso de GPS simulado e as regras de previa.css anteriores ao trecho de desenho) e com o período "Últimos 30 dias" no lugar de "Últimos 30 dias · Dados de exemplo". As prévias originais da v5 da home ficam em `docs/v5/referencia/` como registro.

A base das telas antigas (`docs/v5/antes/`) foi recapturada com `npm run v5:capturas` depois do restyle das telas antigas feito pelo dono em 17/12 (commit 6655b73), que já inclui o nome "Juntos de Olho" e o detalhe sem o minimapa da etapa 2. As capturas de antes da etapa 1 ficam guardadas em `docs/v5/antes-original/`, como registro.

## Verificações de comportamento

| Verificação | Resultado | Detalhe |
|---|---|---|
| Sem hash abre a home | ok |  |
| Classe v5 no <html> na home | ok |  |
| Home sem link a[href^="#mapa"] e sem "Ver ocorrências" (#explorar-mapa) | ok | contados: 0 |
| Home sem a seção dos atalhos | ok |  |
| #cidade: 4 métricas com os rótulos da prévia | ok | Problemas publicados | Consertos confirmados | Em aberto agora | Tempo médio do relato ao conserto |
| #cidade: os 4 números são os do banco local (estatisticas 30d) | ok | app: 30 | 22 | 29 | 5,1 dias; banco: 30 | 22 | 29 | 5,1 dias |
| #cidade: período "Últimos 30 dias", linha dos moradores e "Ver detalhes" (botão que expande #detalhes-cidade, fechado e habilitado depois de carregar) | ok | Últimos 30 dias · 9 moradores tiveram relatos, confirmações ou respostas validados nos últimos 30 dias. · detalhes-cidade|false|false |
| #cidade: uma só região de aviso (role="status"), com caixa, fora de #resumo-cidade | ok | 1 região(ões); "Números dos últimos 30 dias carregados." |
| Home: ícone do perfil (#eu-home, "Eu — Meu perfil") para #/eu; rodapé sem link da conta nem de "Números" | ok |  |
| Home não chama navigator.geolocation | ok | chamadas: 0 |
| Clique em "Sobre o projeto" vai para #sobre | ok | #sobre |
| #sobre: foco no título ao abrir | ok |  |
| #sobre: home escondida | ok |  |
| #sobre: recarregar mantém a página do projeto | ok |  |
| #sobre: recarregar leva o foco ao título | ok |  |
| #sobre: sem rolagem horizontal (1440) | ok |  |
| #sobre: voltar leva à home | ok |  |
| Navegação inicio/sobre não chamou geolocation | ok | chamadas: 0 |
| Sem erros de script na home e em #sobre | ok |  |
| Computador (1440): barra de abas só com Mapa e E agora (sem Números e sem Eu); ícone da conta no cabeçalho | ok | flex; mapa,e-agora |
| Celular (390): barra de abas escondida (--altura-abas 0px); marca e ícone da conta no cabeçalho | ok | display none; --altura-abas 0px |
| #sobre: sem rolagem horizontal (390) | ok |  |
| Celular não chamou geolocation | ok | chamadas: 0 |
| #cidade: erro anunciado e "Tentar novamente" leva o foco aos números (não ao <body>) | ok | foco em metricas-cidade; aviso "Números dos últimos 30 dias carregados." |
| Escolha do problema (390×844): 9 mascotes carregados (naturalWidth > 0), alt vazio, de /juntos/emblemas/ | ok | 9 de 9 |
| Escolha do problema (390×844): "Lixo ou entulho" e "Vazamento ou esgoto" | ok | Buraco | Mato alto | Luz apagada | Lixo ou entulho | Calçada | Sinalização | Árvore | Vazamento ou esgoto | Outro |
| Escolha do problema (390×844): sem rolagem horizontal | ok |  |
| Escolha do problema (390×844): barra de abas escondida | ok | none |
| Escolha do problema (320×568): 9 mascotes carregados (naturalWidth > 0), alt vazio, de /juntos/emblemas/ | ok | 9 de 9 |
| Escolha do problema (320×568): "Lixo ou entulho" e "Vazamento ou esgoto" | ok | Buraco | Mato alto | Luz apagada | Lixo ou entulho | Calçada | Sinalização | Árvore | Vazamento ou esgoto | Outro |
| Escolha do problema (320×568): sem rolagem horizontal | ok |  |
| Escolha do problema (320×568): barra de abas escondida | ok | none |
| Escolha do problema (1280×810): 9 mascotes carregados (naturalWidth > 0), alt vazio, de /juntos/emblemas/ | ok | 9 de 9 |
| Escolha do problema (1280×810): "Lixo ou entulho" e "Vazamento ou esgoto" | ok | Buraco | Mato alto | Luz apagada | Lixo ou entulho | Calçada | Sinalização | Árvore | Vazamento ou esgoto | Outro |
| Escolha do problema (1280×810): sem rolagem horizontal | ok |  |
| Escolha do problema (1280×810): barra de abas visível | ok | flex |
| axe em home: sem violações sérias ou críticas | ok | 0 violação(ões) no total |
| axe em #sobre: sem violações sérias ou críticas | ok | 0 violação(ões) no total |

## Isolamento (tela antiga aberta depois da home)

| Tela | Tamanho | Diferença | Onde | Explicação |
|---|---|---|---|---|
| eu depois da home (1440×900) | 1440×900 | 1,234% | linhas 14–515 | Só a barra de abas do cabeçalho, sem a aba "Eu" (como eu-desktop). O estilo da home não vaza para a tela. Na referência final de 18/12 a aba "Números" saiu da barra do computador (a barra tem só "Mapa" e "E agora?"), então as abas restantes se recentralizam. Texto aprovado na auditoria de veracidade (I-15, 22/12): "Assim cada relato fica ligado a uma conta." no lugar de "…vem de uma pessoa de verdade." (teto 1,3%) |
| entrar depois da home (1440×900) | 1440×900 | 1,064% | linhas 14–69 | Só a barra de abas do cabeçalho, sem a aba "Eu" (como entrar-desktop). O estilo da home não vaza para a tela. Na referência final de 18/12 a aba "Números" saiu da barra do computador (a barra tem só "Mapa" e "E agora?"), então as abas restantes se recentralizam. (teto 1,2%) |

## Isolamento (home aberta depois de tela antiga)

| Tela | Tamanho | Diferença | Onde | Explicação |
|---|---|---|---|---|
| home depois de E agora? (1440×900) | 1440×900 | 2,331% | linhas 32–674 | Mesmo motivo de inicio-abertura: O cabeçalho da home e a chamada seguem a referência final de 18/12 (P1): ícone do perfil ao lado de "Perto de mim" e "Relatar um problema" com a seta em círculo (botão de 58 px) no lugar do "+", sem "Ver ocorrências". O estilo da tela antiga não vaza para a home. (teto 2,5%) |

## Referência: prévia das 10:13 aprovada pelo dono (home)

| Tela | Tamanho | Diferença | Onde | Explicação |
|---|---|---|---|---|
| Home, primeira dobra (1440×900) | 1440×900 | 2,331% | linhas 32–674 | Referência: a prévia das 10:13 de 17/12 (docs/v5/referencia-previa-1013/), que ficou ANTERIOR à referência final aprovada de 18/12 e não foi regravada. O cabeçalho da home e a chamada seguem a referência final de 18/12 (P1): ícone do perfil ao lado de "Perto de mim" e "Relatar um problema" com a seta em círculo (botão de 58 px) no lugar do "+", sem "Ver ocorrências". O resto da abertura é idêntico. O 01-home de v5:final compara a mesma área com a captura da referência final (0%). (teto 2,5%) |
| Home inteira (1440) | 1440×1418 → 1440×1442 | 3,621% | linhas 32–1409 | Referência: a prévia das 10:13 de 17/12, aprovada pelo dono (docs/v5/referencia-previa-1013/), sem as peças só da prévia. Mesmo desenho, mas a altura não é a mesma (1418 px na prévia, 1442 px no app: ver o texto aprovado no fim); diferem só os 4 números e a linha dos moradores na seção "Números da cidade": a prévia mostra os dados fictícios dela e o app, os do banco local (conferidos com estatisticas('30d') nas verificações acima). Também diferem, de propósito (referência final de 18/12): O cabeçalho da home e a chamada seguem a referência final de 18/12 (P1): ícone do perfil ao lado de "Perto de mim" e "Relatar um problema" com a seta em círculo (botão de 58 px) no lugar do "+", sem "Ver ocorrências". Texto aprovado na auditoria de veracidade (I-11 e I-25, 22/12): o rótulo "Tempo médio do relato ao conserto" e a linha "N moradores tiveram relatos ou confirmações validados nos últimos 30 dias" ficam mais longos e a página cresce 24 px; o que vem abaixo se desloca. (teto 3,7%) |
| Home inteira no celular (390) | 390×1380 → 390×1409 | 20,946% | linhas 20–1376 | Referência: a prévia das 10:13 de 17/12 (docs/v5/referencia-previa-1013/), que ficou ANTERIOR à referência final aprovada de 18/12 e não foi regravada. O cabeçalho da home e a chamada seguem a referência final de 18/12 (P1): ícone do perfil ao lado de "Perto de mim" e "Relatar um problema" com a seta em círculo (botão de 58 px) no lugar do "+", sem "Ver ocorrências". O botão de 58 px empurra tudo o que vem abaixo 8 px (altura 1388 px, a mesma da captura final 390-01-home.png; a prévia de 10:13 tinha 1380 px), então toda a faixa abaixo do botão conta como diferente. Mesmo desenho, só deslocado, mais os 4 números e a linha dos moradores (dados fictícios × banco local). Texto aprovado na auditoria de veracidade (I-11 e I-25, 22/12): o rótulo "Tempo médio do relato ao conserto" e a linha dos moradores passam a ocupar duas linhas no celular, e a página cresce mais 21 px; o que vem abaixo se desloca. Esta captura é a página inteira em uma única imagem: o texto aprovado mais longo deixa a página 21 px mais alta e desloca tudo abaixo dele, então não há recorte ou máscara que preserve o sentido sem esconder justamente o rodapé e o botão "Ver detalhes" que a prova existe para conferir. O teto (21,0%) fica por isso; o rodapé, sozinho, é conferido no par rodape (teto 1,0%). (teto 21%) |
| Rodapé no celular (390, só o rodapé) | 390×164 | 0,910% | linhas 62–76 | Referência: a prévia das 10:13. Desde 22/12 só se compara o rodapé (recorte de 390×164 px do fim da captura, as duas imagens cortadas na mesma altura a partir do topo do rodapé do app): a seção "Números da cidade" acima dele já é comparada inteira em inicio-celular-completa, e o texto aprovado mais longo dela (I-11, I-25) deslocava a captura inteira, o que escondia regressões do rodapé. No recorte diferem só o rodapé sem o link "Minha conta" (referência final de 18/12: o acesso à conta é o ícone do cabeçalho) e o deslocamento de linha que isso causa. (teto 1%) |

## Referência v5

| Tela | Tamanho | Diferença | Onde | Explicação |
|---|---|---|---|---|
| Página do projeto (1440) | 1440×1612 → 1440×1743 | 4,953% | linhas 50–1586 | Idêntica fora do parágrafo da seção "O que já dá para fazer": o texto da prévia da v5 (dados só no navegador) foi trocado, no lugar, pelo do serviço conectado, com tamanho parecido. Alturas diferentes (1612 px na referência, 1718 px no app): o app tem a seção "Licenças e créditos" e a assinatura, que a referência não tem; a comparação cobre a área comum. Texto aprovado na auditoria de veracidade (I-10, I-31 e I-14, 22/12): os parágrafos de "Todos acompanham" e "O que já dá para fazer?" mudaram de texto e de quebra de linha. Passo 2 de "Os vizinhos conferem" com o texto aprovado pelo dono em 22/12 (I-24): uma linha a mais, que desloca tudo abaixo da seção verde, sem mudar o desenho. (teto 5,1%) |
| Página do projeto no celular (390) | 390×1907 → 390×2085 | 13,774% | linhas 37–1906 | Dois motivos. (1) Contorno de foco no título só na referência, que foi fotografada depois de navegação por teclado; no app, aberto por clique, o título recebe foco sem contorno. (2) O mesmo parágrafo trocado da prévia pelo do serviço. Alturas diferentes (1907 px na referência, 2061 px no app): o app tem "Licenças e créditos", a assinatura e uma linha a mais em "Todos acompanham"; a comparação cobre a área comum. Texto aprovado na auditoria de veracidade (I-10 e I-31, 22/12): "Todos acompanham" ganha uma linha no celular e o texto de "O que já dá para fazer?" muda; tudo abaixo da seção verde se desloca (mesmo desenho, deslocado). Passo 2 de "Os vizinhos conferem" com o texto aprovado pelo dono em 22/12 (I-24): uma linha a mais, que desloca tudo abaixo da seção verde, sem mudar o desenho. (teto 13,9%) |

## Telas antigas (antes × depois)

| Tela | Tamanho | Diferença | Onde | Explicação |
|---|---|---|---|---|
| eu (desktop) | 1440×900 | 1,234% | linhas 14–515 | Só a barra de abas do cabeçalho: sem a aba "Eu" no computador (prévia das 10:13 aprovada pelo dono; o ícone da conta a cobre), as outras três se recentralizam. Na referência final de 18/12 a aba "Números" saiu da barra do computador (a barra tem só "Mapa" e "E agora?"), então as abas restantes se recentralizam. Texto aprovado na auditoria de veracidade (I-15, 22/12): "Assim cada relato fica ligado a uma conta." no lugar de "…vem de uma pessoa de verdade." (teto 1,3%) |
| eu (celular) | 390×844 | 25,997% | linhas 147–835 | Sem a barra de abas de baixo no celular (prévia das 10:13 aprovada pelo dono), a área útil cresce 76 px e o bloco "Entre para relatar", que é centralizado na vertical, desce cerca de 38 px: quase todo o bloco (desenho, título, texto e botões) conta como diferente, mas o conteúdo é o mesmo. (teto 26,5%) |
| entrar (desktop) | 1440×900 | 1,064% | linhas 14–69 | Só a barra de abas do cabeçalho, sem a aba "Eu" no computador (prévia das 10:13 aprovada pelo dono). Na referência final de 18/12 a aba "Números" saiu da barra do computador (a barra tem só "Mapa" e "E agora?"), então as abas restantes se recentralizam. (teto 1,2%) |
| entrar (celular) | 390×844 | 2,015% | linhas 768–835 | Só o pé da tela: sem a barra de abas de baixo no celular (prévia das 10:13 aprovada pelo dono), aparece o que estava por baixo dela. (teto 2,2%) |
| detalhe (desktop) | 1440×900 | 1,414% | linhas 14–899 | Só a barra de abas do cabeçalho, sem a aba "Eu" no computador; a aba Mapa, a ativa no detalhe, muda de lugar com a recentralização. Na referência final de 18/12 a aba "Números" saiu da barra do computador (a barra tem só "Mapa" e "E agora?"), então as abas restantes se recentralizam. (teto 1,5%) |
| detalhe (celular) | 390×844 | 2,475% | linhas 768–840 | Só o pé da tela: sem a barra de abas de baixo no celular (prévia das 10:13 aprovada pelo dono), aparece o que estava por baixo dela (o fim de "Ver ponto no mapa" e "Ver histórico e descrições"). (teto 2,7%) |

## Acessibilidade (axe-core)

- **home**: nenhuma violação.
- **#sobre**: nenhuma violação.

## Diferenças que restam e por quê

Cada linha com diferença nas tabelas acima traz o motivo e o teto. Em resumo: as telas antigas são comparadas com a base recapturada depois do restyle do dono (`docs/v5/antes/`; as originais, com "Estamos de olho" e o minimapa, em `docs/v5/antes-original/`); a home e o rodapé diferem da prévia aprovada só nos números (dados fictícios da prévia × banco local); as telas antigas perderam a barra de abas no celular e a aba "Eu" no computador, e os nomes curtos das categorias trocaram a barra por "ou"; na página do projeto só o parágrafo da prévia foi trocado pelo do serviço conectado. Desde a etapa 2, a tela do mapa saiu desta comparação: o mapa da v5 é comparado com as prévias da v5 em `docs/v5/etapa2.md` (`npm run v5:comparar-mapa`). Qualquer diferença acima do teto (padrão 0.5%) ou sem explicação reprova o script.

## Limitações desta etapa

- Os atalhos de lista (`#mapa/lista-<filtro>`), agora só na tela Eu, abrem a tela da conta (Acompanhar) sem filtro, até a etapa seguinte.
- No celular, sem a barra de abas, a página geral "E agora?" (`#/e-agora`) só abre pelo aviso de falha do mapa; a de cada problema (`#/e-agora/<id>`) continua no detalhe e no fim do relato. Mapa (home), Números ("Ver detalhes" na home) e Eu (ícone do cabeçalho e "Minha conta" no rodapé) seguem acessíveis.

## Notas

- O nome do fator MFA (friendlyName) passou a ser "Juntos de Olho"; fatores já cadastrados mantêm o nome antigo.
- As regras de "Como funciona", a privacidade e a atribuição do mapa saíram da página do projeto (que segue a referência) e estão em `web/src/v5/textos-servico.js`, para o diálogo "Dados do mapa" da etapa 2.
