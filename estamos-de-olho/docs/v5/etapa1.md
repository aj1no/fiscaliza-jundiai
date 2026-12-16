# Etapa 1 · Identidade, home e página do projeto · Prova visual

Gerado por `npm run v5:comparar` (Chrome instalado, `vite preview` do build, DPR 1). A diferença é a fração de pixels em que algum canal difere em mais de 16 (de 255), medida na área comum das duas imagens. Quando a altura muda, a coluna Tamanho mostra referência → app e a diferença cobre só a parte comum.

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
| numeros depois da home (1440×900) | 1440×900 | 0,098% | linhas 20–33 | Só o texto da marca no cabeçalho antigo: "Estamos de olho" virou "Juntos de Olho" (nome público, decisão do dono). O resto da tela é idêntico. Abrir a tela depois da home não muda o estilo (mesmo resultado da carga direta). |
| eu depois da home (1440×900) | 1440×900 | 0,173% | linhas 20–359 | Só o texto da marca no cabeçalho antigo: "Estamos de olho" virou "Juntos de Olho" (nome público, decisão do dono). Mais a linha de rodapé "Sobre o Estamos de olho", que virou "Sobre o Juntos de Olho". O resto da tela é idêntico. Abrir a tela depois da home não muda o estilo. |
| entrar depois da home (1440×900) | 1440×900 | 0,098% | linhas 20–33 | Só o texto da marca no cabeçalho antigo: "Estamos de olho" virou "Juntos de Olho" (nome público, decisão do dono). O resto da tela é idêntico. Abrir a tela depois da home não muda o estilo (mesmo resultado da carga direta). |

## Isolamento (home aberta depois de tela antiga)

| Tela | Tamanho | Diferença | Onde | Explicação |
|---|---|---|---|---|
| home depois de números (1440×900) | 1440×900 | 0,000% | — | Idêntica. |

## Referência v5

| Tela | Tamanho | Diferença | Onde | Explicação |
|---|---|---|---|---|
| Home, primeira dobra (1440×900) | 1440×900 | 0,000% | — | Idêntica. |
| Home inteira (1440) | 1440×1593 | 0,066% | linhas 1534–1549 | Só a linha do rodapé (links novos "Minha conta" e "Números da cidade"). Mesma altura, resto idêntico. |
| Home inteira no celular (390) | 390×1999 | 0,193% | linhas 1896–1911 | Só a linha do rodapé (links novos "Minha conta" e "Números da cidade"). Mesma altura, resto idêntico. |
| Rodapé no celular (390×844) | 390×844 | 1,247% | linhas 741–817 | Só a área do rodapé: os links novos "Minha conta" e "Números da cidade" (acesso às telas antigas, que a v5 não tem) ocupam uma linha a mais do texto, e o texto abaixo desce junto. |
| Página do projeto (1440) | 1440×1612 → 1440×2550 | 20,908% | linhas 1142–1611 | Idêntica até a linha 1141 (cabeçalho, apresentação e "Como funciona"). Dali em diante o app tem conteúdo que a v5 não tem: as regras do serviço (sorteio, "Eu também vi", números da cidade, contestação), o texto de privacidade do serviço conectado e a atribuição do mapa, no lugar do texto de prévia local da v5 (que o guia manda trocar quando há envio real). A altura passa de 1612 para 2550. |
| Página do projeto no celular (390) | 390×1907 → 390×3604 | 28,413% | linhas 91–1906 | Dois motivos. (1) Linhas 91–180: o contorno de foco no título existe só na referência, que foi fotografada depois de uma navegação por teclado; no app, aberto por clique, o título recebe foco sem contorno. (2) Da linha 1370 em diante, o mesmo conteúdo de serviço descrito no projeto de 1440: regras, privacidade e atribuição do mapa no lugar do texto de prévia da v5. A altura passa de 1907 para 3604. Cabeçalho, apresentação e "Como funciona" são idênticos. |

## Telas antigas (antes × depois)

| Tela | Tamanho | Diferença | Onde | Explicação |
|---|---|---|---|---|
| numeros (desktop) | 1440×900 | 0,098% | linhas 20–33 | Só o texto da marca no cabeçalho antigo: "Estamos de olho" virou "Juntos de Olho" (nome público, decisão do dono). O resto da tela é idêntico. |
| numeros (celular) | 390×844 | 0,387% | linhas 20–33 | Só o texto da marca no cabeçalho antigo: "Estamos de olho" virou "Juntos de Olho" (nome público, decisão do dono). O resto da tela é idêntico. |
| eu (desktop) | 1440×900 | 0,173% | linhas 20–359 | Só o texto da marca no cabeçalho antigo: "Estamos de olho" virou "Juntos de Olho" (nome público, decisão do dono). Mais a linha de rodapé "Sobre o Estamos de olho", que virou "Sobre o Juntos de Olho". O resto da tela é idêntico. |
| eu (celular) | 390×844 | 0,681% | linhas 20–382 | Só o texto da marca no cabeçalho antigo: "Estamos de olho" virou "Juntos de Olho" (nome público, decisão do dono). Mais a linha de rodapé "Sobre o Estamos de olho", que virou "Sobre o Juntos de Olho". O resto da tela é idêntico. |
| entrar (desktop) | 1440×900 | 0,098% | linhas 20–33 | Só o texto da marca no cabeçalho antigo: "Estamos de olho" virou "Juntos de Olho" (nome público, decisão do dono). O resto da tela é idêntico. |
| entrar (celular) | 390×844 | 0,387% | linhas 20–33 | Só o texto da marca no cabeçalho antigo: "Estamos de olho" virou "Juntos de Olho" (nome público, decisão do dono). O resto da tela é idêntico. |
| mapa (desktop) | 1440×900 | 0,098% | linhas 20–33 | Só o texto da marca no cabeçalho antigo: "Estamos de olho" virou "Juntos de Olho" (nome público, decisão do dono). O resto da tela é idêntico. |
| mapa (celular) | 390×844 | 0,387% | linhas 20–33 | Só o texto da marca no cabeçalho antigo: "Estamos de olho" virou "Juntos de Olho" (nome público, decisão do dono). O resto da tela é idêntico. |
| detalhe (desktop) | 1440×900 | 0,098% | linhas 20–33 | Só o texto da marca no cabeçalho antigo: "Estamos de olho" virou "Juntos de Olho" (nome público, decisão do dono). O resto da tela é idêntico. |
| detalhe (celular) | 390×844 | 0,387% | linhas 20–33 | Só o texto da marca no cabeçalho antigo: "Estamos de olho" virou "Juntos de Olho" (nome público, decisão do dono). O resto da tela é idêntico. |

## Acessibilidade (axe-core)

- **home**: nenhuma violação.
- **#sobre**: nenhuma violação.

## Diferenças que restam e por quê

Cada linha com diferença nas tabelas acima traz o motivo na coluna Explicação. Em resumo: o texto "Estamos de olho" virou "Juntos de Olho" nas telas antigas (decisão de nome público), a home e o projeto têm os dois links novos no rodapé (Minha conta, Números da cidade) e a página do projeto ganhou as regras de "Como funciona" e a privacidade do serviço.
