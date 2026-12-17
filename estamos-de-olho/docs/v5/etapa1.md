# Etapa 1 · Identidade, home e página do projeto · Prova visual

Gerado por `npm run v5:comparar` (exige a variável de ambiente `V5_DIR`, com a pasta do pacote da v5; Chrome instalado, `vite preview` do build, DPR 1). A diferença é a fração de pixels em que algum canal difere em mais de 16 (de 255), medida na área comum das duas imagens. Quando a altura muda, a coluna Tamanho mostra referência → app e a diferença cobre só a parte comum.

Capturas do app em `docs/v5/depois/`, referências copiadas em `docs/v5/referencia/`, mapas de diferença em `docs/v5/diferenca/` e lado a lado em `docs/v5/comparacao-etapa1.html`.

## Verificações de comportamento

| Verificação | Resultado | Detalhe |
|---|---|---|
| Sem hash abre a home | ok |  |
| Classe v5 no <html> na home | ok |  |
| 14 links a[href^="#mapa"] na home montada | ok | contados: 14 |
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
| #sobre: sem rolagem horizontal (390) | ok |  |
| Celular não chamou geolocation | ok | chamadas: 0 |
| axe em home: sem violações sérias ou críticas | ok | 0 violação(ões) no total |
| axe em #sobre: sem violações sérias ou críticas | ok | 0 violação(ões) no total |

## Isolamento (tela antiga aberta depois da home)

| Tela | Tamanho | Diferença | Onde | Explicação |
|---|---|---|---|---|
| numeros depois da home (1440×900) | 1440×900 | 0,098% | linhas 20–33 | Só o texto da marca no cabeçalho antigo: "Estamos de olho" virou "Juntos de Olho" (nome público, decisão do dono). O resto da tela é idêntico. Abrir a tela depois da home não muda o estilo (mesmo resultado da carga direta). (teto 0,5%) |
| eu depois da home (1440×900) | 1440×900 | 0,173% | linhas 20–359 | Só o texto da marca no cabeçalho antigo: "Estamos de olho" virou "Juntos de Olho" (nome público, decisão do dono). Mais a linha de rodapé "Sobre o Estamos de olho", que virou "Sobre o Juntos de Olho". O resto da tela é idêntico. Abrir a tela depois da home não muda o estilo. (teto 0,5%) |
| entrar depois da home (1440×900) | 1440×900 | 0,098% | linhas 20–33 | Só o texto da marca no cabeçalho antigo: "Estamos de olho" virou "Juntos de Olho" (nome público, decisão do dono). O resto da tela é idêntico. Abrir a tela depois da home não muda o estilo (mesmo resultado da carga direta). (teto 0,5%) |

## Isolamento (home aberta depois de tela antiga)

| Tela | Tamanho | Diferença | Onde | Explicação |
|---|---|---|---|---|
| home depois de números (1440×900) | 1440×900 | 0,000% | — | Idêntica. |

## Referência v5

| Tela | Tamanho | Diferença | Onde | Explicação |
|---|---|---|---|---|
| Home, primeira dobra (1440×900) | 1440×900 | 0,000% | — | Idêntica. |
| Home inteira (1440) | 1440×1593 | 0,066% | linhas 1534–1549 | Só a linha do rodapé (links novos "Minha conta" e "Números da cidade"). Mesma altura, resto idêntico. (teto 0,5%) |
| Home inteira no celular (390) | 390×1999 | 0,193% | linhas 1896–1911 | Só a linha do rodapé (links novos "Minha conta" e "Números da cidade"). Mesma altura, resto idêntico. (teto 0,5%) |
| Rodapé no celular (390×844) | 390×844 | 1,247% | linhas 741–817 | Só a área do rodapé: os links novos "Minha conta" e "Números da cidade" (acesso às telas antigas, que a v5 não tem) ocupam uma linha a mais do texto, e o texto abaixo desce junto. (teto 1,5%) |
| Página do projeto (1440) | 1440×1612 | 0,653% | linhas 1261–1348 | Idêntica fora do parágrafo da seção "O que já dá para fazer": o texto da prévia da v5 (dados só no navegador) foi trocado, no lugar, pelo do serviço conectado, com tamanho parecido. Mesma altura. (teto 1%) |
| Página do projeto no celular (390) | 390×1907 | 2,412% | linhas 91–1657 | Dois motivos. (1) Contorno de foco no título só na referência, que foi fotografada depois de navegação por teclado; no app, aberto por clique, o título recebe foco sem contorno. (2) O mesmo parágrafo trocado da prévia pelo do serviço. Mesma altura. (teto 3%) |

## Telas antigas (antes × depois)

| Tela | Tamanho | Diferença | Onde | Explicação |
|---|---|---|---|---|
| numeros (desktop) | 1440×900 | 0,098% | linhas 20–33 | Só o texto da marca no cabeçalho antigo: "Estamos de olho" virou "Juntos de Olho" (nome público, decisão do dono). O resto da tela é idêntico. (teto 0,5%) |
| numeros (celular) | 390×844 | 0,387% | linhas 20–33 | Só o texto da marca no cabeçalho antigo: "Estamos de olho" virou "Juntos de Olho" (nome público, decisão do dono). O resto da tela é idêntico. (teto 0,5%) |
| eu (desktop) | 1440×900 | 0,173% | linhas 20–359 | Só o texto da marca no cabeçalho antigo: "Estamos de olho" virou "Juntos de Olho" (nome público, decisão do dono). Mais a linha de rodapé "Sobre o Estamos de olho", que virou "Sobre o Juntos de Olho". O resto da tela é idêntico. (teto 0,5%) |
| eu (celular) | 390×844 | 0,681% | linhas 20–382 | Só o texto da marca no cabeçalho antigo: "Estamos de olho" virou "Juntos de Olho" (nome público, decisão do dono). Mais a linha de rodapé "Sobre o Estamos de olho", que virou "Sobre o Juntos de Olho". O resto da tela é idêntico. (teto 1%) |
| entrar (desktop) | 1440×900 | 0,098% | linhas 20–33 | Só o texto da marca no cabeçalho antigo: "Estamos de olho" virou "Juntos de Olho" (nome público, decisão do dono). O resto da tela é idêntico. (teto 0,5%) |
| entrar (celular) | 390×844 | 0,387% | linhas 20–33 | Só o texto da marca no cabeçalho antigo: "Estamos de olho" virou "Juntos de Olho" (nome público, decisão do dono). O resto da tela é idêntico. (teto 0,5%) |
| detalhe (desktop) | 1440×900 | 6,180% | linhas 20–835 | O texto da marca no cabeçalho antigo ("Estamos de olho" virou "Juntos de Olho") e, no pé da tela, o minimapa Leaflet do ponto, que saiu na etapa 2: no lugar dele fica o botão "Ver ponto no mapa", que abre o ponto no mapa da v5. O resto da tela é idêntico (o mesmo problema dos dois lados: a luz apagada do Traviú com conserto informado). (teto 6,5%) |
| detalhe (celular) | 390×844 | 7,383% | linhas 20–779 | O texto da marca no cabeçalho antigo ("Estamos de olho" virou "Juntos de Olho") e, no pé da tela, o minimapa Leaflet do ponto, que saiu na etapa 2: no lugar dele fica o botão "Ver ponto no mapa", que abre o ponto no mapa da v5. O resto da tela é idêntico (o mesmo problema dos dois lados: a luz apagada do Traviú com conserto informado). (teto 7,7%) |

## Acessibilidade (axe-core)

- **home**: nenhuma violação.
- **#sobre**: nenhuma violação.

## Diferenças que restam e por quê

Cada linha com diferença nas tabelas acima traz o motivo e o teto. Em resumo: o texto "Estamos de olho" virou "Juntos de Olho" nas telas antigas (nome público); a home e o rodapé têm dois links novos (Minha conta, Números da cidade); na página do projeto só o parágrafo da prévia foi trocado pelo do serviço conectado. Desde a etapa 2, o detalhe do problema troca o minimapa Leaflet pelo botão "Ver ponto no mapa", e a tela do mapa saiu desta comparação: o mapa da v5 é comparado com as prévias da v5 em `docs/v5/etapa2.md` (`npm run v5:comparar-mapa`). Qualquer diferença acima do teto (padrão 0.5%) ou sem explicação reprova o script.

## Limitações desta etapa

- Os atalhos de lista da home (`#mapa/lista-<filtro>`) abrem a tela da conta (Acompanhar) sem filtro, até a etapa seguinte.

## Notas

- O nome do fator MFA (friendlyName) passou a ser "Juntos de Olho"; fatores já cadastrados mantêm o nome antigo.
- As regras de "Como funciona", a privacidade e a atribuição do mapa saíram da página do projeto (que segue a referência) e estão em `web/src/v5/textos-servico.js`, para o diálogo "Dados do mapa" da etapa 2.
