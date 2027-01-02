# Desempenho do painel com volume (lote 11A)

Gerado por `admin-v1:desempenho -- resumo`. Base: 100.000 ocorrências, 300.000 relatos, 12.000 contas e 9.000 pendências. Tempos em ms, no computador de desenvolvimento, pela API. "Ano" é o período inteiro da base. O limite da API é de 8.000 ms; o do impacto das metas e o da prévia do conserto, de 5.000 ms.

Nos JSON já gravados, dois ajustes foram feitos à mão, sem tocar em nenhuma medida: o campo `migracao` dos `tempos-*.json`, que saía trocado, virou `funcoes_novas` (se as funções da 1110 estavam instaladas), e três nomes de `escritas-*.json` passaram a dizer o que de fato cai.

## Leituras, p95

As 10 chamadas com ¹ (Recorrências, Relatórios e `insight-points`) têm o "depois" medido em outra carga do mesmo volume, depois do último ajuste das Recorrências. As demais são da carga anterior.

| Chamada | Antes | Depois | Linhas | KB |
|---|---:|---:|---:|---:|
| Visão geral · indicadores · ano | 2.703 | 882 | 1 | 1,9 |
| Visão geral · série por dia · ano | 793 | 179 | 365 | 41,3 |
| Visão geral · últimas · ano | 900 | 246 | 5 | 1,5 |
| Mapa · pontos · ano | 2.747 | 1.707 | 98.000 | 15.846,3 |
| Mapa · bairros · ano | 955 | 145 | 521 | 75,3 |
| Mapa · matriz · ano | 801 | 309 | 12 | 3,2 |
| Estatísticas · painel · ano | 6.124 | 2.019 | 53 | 25,4 |
| Estatísticas · horários · ano | 940 | 411 | 1 | 4,4 |
| Recorrências · raio 50 m · ano¹ | passou do limite | 2.195 | 40 | 30,6 |
| Recorrências · raio 100 m · ano¹ | passou do limite | 3.902 | 40 | 30,5 |
| Relatórios · todas as seções · ano¹ | passou do limite | 3.082 | 98.000 | 3.670,2 |
| Visão geral · indicadores · 30 dias | 409 | 394 | 1 | 2 |
| Visão geral · série por dia · 30 dias | 161 | 51 | 30 | 3,4 |
| Visão geral · últimas · 30 dias | 106 | 49 | 5 | 1,5 |
| Mapa · pontos · 30 dias | 259 | 164 | 9.702 | 1.572,1 |
| Mapa · bairros · 30 dias | 103 | 37 | 521 | 75,3 |
| Mapa · matriz · 30 dias | 110 | 123 | 12 | 3,1 |
| Estatísticas · painel · 30 dias | 2.302 | 581 | 5 | 16,1 |
| Estatísticas · horários · 30 dias | 236 | 263 | 1 | 4,2 |
| Recorrências · raio 50 m · 30 dias¹ | passou do limite | 1.274 | 40 | 30,6 |
| Recorrências · raio 100 m · 30 dias¹ | passou do limite | 1.598 | 40 | 30,6 |
| Relatórios · todas as seções · 30 dias¹ | 1.443 | 602 | 9.702 | 375,3 |
| Mapa · contornos | 57 | 42 | 75 | 151,6 |
| Recorrências · todas, perto, última página · ano¹ | passou do limite | 2.062 | 8 | 6,5 |
| Recorrências · candidatos de uma¹ | 23 | 27 | 0 | 0,3 |
| Relatórios · só bairros · ano¹ | 3.251 | 1.090 | 1 | 2,7 |
| Ocorrências · ano | 4.653 | 423 | 50 | 15,7 |
| Ocorrências · 30 dias | 3.243 | 206 | 50 | 15,7 |
| Ocorrências · ano, última página | 4.630 | 415 | 50 | 15,6 |
| Ocorrências · ano, por apoios | 5.542 | 1.537 | 50 | 16,1 |
| Ocorrências · ano, por duracao | 4.782 | 938 | 50 | 15,6 |
| Ocorrências · ano, busca por texto | passou do limite | 1.854 | 50 | 16,1 |
| Ocorrências · ano, busca sem resultado | passou do limite | 1.333 | 0 | 0,1 |
| Ocorrências · 30 dias, busca por texto | 3.620 | 335 | 50 | 16,1 |
| Ocorrências · busca por protocolo | 2.739 | 176 | 1 | 0,4 |
| Ocorrências · ano, com_foto | 6.168 | 804 | 50 | 15,8 |
| Ocorrências · ano, sinalizadas | 7.222 | 500 | 50 | 16,5 |
| Ocorrências · ano, quem não lê a Moderação | 2.055 | 267 | 50 | 15,5 |
| Ocorrências · vizinhas · ano | 2.479 | 289 | 1 | 0,2 |
| Ficha · fora da fila | 2.598 | 186 | 3 | 10,9 |
| Ficha · na fila | 4.801 | 313 | 4 | 15,3 |
| Ficha · quem não lê a Moderação | 33 | 20 | 4 | 11,7 |
| Moderação · fila | 2.631 | 266 | 10 | 4,5 |
| Moderação · fila, última página | 2.695 | 261 | 10 | 4,6 |
| Moderação · fila, busca | 3.346 | 564 | 10 | 4,5 |
| Moderação · histórico · ano | 478 | 393 | 10 | 7,3 |
| Moderação · histórico · ano, última página | 425 | 375 | 10 | 7,9 |
| Moderação · histórico · ano, busca | 1.222 | 820 | 10 | 6,9 |
| Moderação · contagem do menu | 3.349 | 164 | 1 | 0 |
| Moderação · contas em observação | 34 | 20 | 0 | 0 |
| Moderação · detalhe · problema | 3.018 | 178 | 1 | 1,5 |
| Moderação · detalhe · conta | 3.623 | 172 | 1 | 2,2 |
| Moderação · detalhe · fraude | 5.285 | 303 | 1 | 3,8 |
| Moderação · detalhe · denuncia | 2.978 | 174 | 1 | 1,6 |
| Moderação · atividade da conta grande | 332 | 311 | 500 | 284,3 |
| Moderação · trechos de um dia | 57 | 60 | 14 | 7,1 |
| Penalidades · ativas | 33 | 22 | 10 | 4,8 |
| Penalidades · encerradas | 38 | 27 | 10 | 5,1 |
| Penalidades · encerradas, busca | 49 | 51 | 10 | 5,1 |
| Ficha · devolução | 32 | 36 | 1 | 0 |
| Comunidade · lista | 5.219 | 700 | 10 | 4,3 |
| Comunidade · lista, última página | 5.487 | 665 | 10 | 2,8 |
| Comunidade · lista, por participativos | 5.961 | 846 | 10 | 4,3 |
| Comunidade · busca | 5.168 | 508 | 10 | 4,3 |
| Comunidade · um bairro | 5.902 | 962 | 10 | 4,3 |
| Comunidade · só em_analise | 4.997 | 465 | 10 | 4,3 |
| Comunidade · resumo | 164 | 148 | 1 | 0,1 |
| Comunidade · bairros | 575 | 565 | 12 | 1,1 |
| Comunidade · distribuição de emblemas | 1.340 | 259 | 1 | 33,1 |
| Comunidade · perfil da conta grande | passou do limite | 686 | 1 | 1,9 |
| Comunidade · perfil comum | passou do limite | 722 | 1 | 1,9 |
| Comunidade · perfil, quem não lê a Moderação | 4.935 | 324 | 1 | 1,7 |
| Comunidade · atividades da conta grande, última página | 42 | 31 | 20 | 5,6 |
| Comunidade · emblemas da conta grande | 188 | 139 | 13 | 1,1 |
| Histórico · tudo | 149 | 138 | 10 | 4,8 |
| Histórico · tudo, última página | 159 | 150 | 6 | 3 |
| Histórico · 30 dias | 38 | 29 | 10 | 5 |
| Histórico · aprovações e recusas | 44 | 37 | 10 | 5,1 |
| Histórico · busca por texto | 2.588 | 818 | 10 | 5,1 |
| Histórico · busca sem resultado | 2.811 | 869 | 0 | 0 |
| Histórico · busca por protocolo | 22 | 16 | 0 | 0 |
| Histórico · busca por conta | 34 | 28 | 10 | 4,3 |
| Histórico · sequência das decisões | 220 | 250 | 10.000 | 978,7 |
| Histórico · sequência, com busca | 400 | 237 | 8.000 | 783,2 |
| Histórico · ficha de uma decisão | 2.621 | 415 | 1 | 5,7 |
| Histórico · detalhe | 10 | 13 | 1 | 0,8 |
| Configurações · ler | 11 | 13 | 1 | 1,8 |
| Configurações · metas | 11 | 15 | 1 | 1,6 |
| Configurações · histórico | 12 | 14 | 1 | 2,1 |
| Configurações · métricas das perguntas | 11 | 15 | 1 | 0,1 |
| Configurações · impacto de um emblema | 2.129 | 1.817 | 3 | 0,2 |
| Configurações · impacto dos 12 emblemas | passou do limite | 3.931 | 36 | 2,4 |
| Configurações · prévia do conserto com 2 | 776 | 1.007 | 1 | 0 |
| Equipe · listar | 33 | 39 | 1 | 5 |
| Entrada · sessão | 14 | 14 | 1 | 0,7 |
| Exportação · geral · all | 2.155 | 1.920 | 1.000 | 276,8 |
| Exportação · geral · matrix | 913 | 320 | 12 | 3,5 |
| Exportação · geral · b | 1.422 | 1.032 | 12 | 3,2 |
| Exportação · lista · all | 6.480 | 2.264 | 1.000 | 347,3 |
| Exportação · lista · matrix | 4.018 | 677 | 12 | 3,5 |
| Exportação · lista · b | 3.826 | 711 | 12 | 3,2 |
| Exportação · comunidade · diretorio | 5.855 | 668 | 1.000 | 265 |
| Exportação · moderacao · fila | 3.429 | 506 | 1.000 | 253,8 |
| Exportação · estatisticas · insight-points¹ | passou do limite | 2.877 | 1.000 | 278,3 |
| Exportação · estatisticas · all | 2.524 | 1.392 | 1.000 | 276,8 |
| Exportação · relatorios · ocorrencias | 1.742 | 1.218 | 10.000 | 2.231,2 |

## Exportações, arquivo inteiro, em segundos

| Exportação | Antes | Depois | Páginas |
|---|---:|---:|---:|
| Exportação · geral · all | 209,9 | 136,4 | 98 |
| Exportação · lista · all | 639,7 | 230,2 | 100 |
| Exportação · comunidade · diretorio | 64,4 | 7,1 | 12 |
| Exportação · moderacao · fila | 29,6 | 4,2 | 9 |
| Exportação · estatisticas · insight-points¹ | não terminou | 114,1 | 40 |
| Exportação · estatisticas · all | 226,6 | 126,7 | 98 |
| Exportação · relatorios · ocorrencias | 17,5 | 11,8 | 10 |

## Escritas, ação + emblemas no fim da transação

Cada parte tem o seu limite de 8.000 ms. As ocorrências ficam travadas pela soma. Antes, 1 medida; depois, a mediana e a maior de 3 (a maior de cada parte).

| Escrita | Antes | Depois, mediana | Depois, maior | Contas refeitas | Travas |
|---|---:|---:|---:|---:|---:|
| Banir · autora de 2.020 publicações, 967 caem | 20.896 + 30.547 | 2.708 + 3.090 | 3.225 + 3.114 | 2.255 | 2.395 |
| Reverter · autora de 2.020 publicações | 2.575 + 24.429 | 1.619 + 3.507 | 1.627 + 3.583 | 1.751 | 2.409 |
| Banir · 2.020 consertos caem | 23.127 + 51.739 | 4.277 + 5.523 | 4.630 + 5.545 | 3.794 | 3.934 |
| Reverter · 2.020 consertos, 0 com relato novo | 5.804 + 40.980 | 2.382 + 5.457 | 2.524 + 5.575 | 2.870 | 3.948 |
| Reverter · 2.020 consertos, 200 com relato novo | 7.369 + 42.926 | 2.680 + 5.826 | 2.726 + 5.961 | 3.035 | 4.095 |
| Reverter · 2.020 consertos, 950 com relato novo | 14.957 + 46.207 | 3.802 + 5.016 | 7.097 + 7.361 | 3.544 | 4.533 |
| Reverter · 2.020 consertos, 2020 com relato novo | 24.325 + 55.959 | 5.018 + 5.808 | 5.466 + 5.912 | 4.156 | 5.040 |
| Devolver aos moradores · autora de 2.020 publicações | 9.677 + 23.974 | 1.761 + 2.623 | 1.779 + 2.902 | 1.751 | 2.413 |
| Salvar metas · os 12 emblemas | 18 + 1 | 17 + 1 | 18 + 1 | 0 | 55 |
| Conserto com 2 confirmações · até 500 ocorrências se resolvem | 106.840 + 10.115 | 1.466 + 1.301 | 1.491 + 1.362 | 913 | 1.027 |
| Conserto com 2 confirmações · até 2000 ocorrências se resolvem | não medido | 3.699 + 4.421 | 3.713 + 4.490 | 3.197 | 3.311 |
| Conserto com 2 confirmações · até 3900 ocorrências se resolvem | não medido | 5.426 + 6.265 | 5.903 + 6.312 | 4.571 | 4.685 |

## O morador que relata enquanto isso

Papel `authenticated` e limite de 8s, como na API. Cada medida repete a ação inteira. "Na ocorrência travada": uma das que a ação mexe. "Noutra, da mesma categoria": uma ocorrência que a ação não mexe, com o primeiro morador ainda esperando. Sem ninguém travando, de 49 a 55 ms.

| Durante | Ação + emblemas | Na ocorrência travada | Noutra, da mesma categoria |
|---|---:|---:|---:|
| Banir · autora de 2.020 publicações, 967 caem | 2.863 + 3.035; 3.014 + 3.184; 2.726 + 3.105 | 5.494, passou; 5.800, passou; 5.431, passou | 4.793, passou; 5.120, passou; 4.755, passou |
| Reverter · autora de 2.020 publicações | 1.750 + 3.412; 1.678 + 4.143; 1.688 + 3.343 | 4.764, passou; 5.424, passou; 4.626, passou | 4.084, passou; 4.746, passou; 3.950, passou |
| Banir · 2.020 consertos caem | 4.349 + 5.444; 4.184 + 5.333; 4.281 + 5.190 | 8.002, falhou (57014); 8.001, falhou (57014); 8.001, falhou (57014) | 7.338, passou; 7.330, passou; 7.329, passou |
| Reverter · 2.020 consertos, 0 com relato novo | 2.531 + 5.394; 2.487 + 5.572; 2.519 + 6.298 | 7.539, passou; 7.658, passou; 8.001, falhou (57014) | 6.863, passou; 6.991, passou; 7.325, passou |
| Reverter · 2.020 consertos, 200 com relato novo | 2.786 + 5.840; 2.824 + 5.671; 2.937 + 5.811 | 8.001, falhou (57014); 8.001, falhou (57014); 8.002, falhou (57014) | 7.313, passou; 7.314, passou; 7.343, passou |
| Reverter · 2.020 consertos, 950 com relato novo | 3.826 + 5.154; 3.850 + 4.947; 3.980 + 4.997 | 8.001, falhou (57014); 8.001, falhou (57014); 8.001, falhou (57014) | 7.330, passou; 7.318, passou; 7.332, passou |
| Reverter · 2.020 consertos, 2020 com relato novo | 5.176 + 5.783; 5.847 + 5.811; 5.167 + 5.884 | 8.001, falhou (57014); 8.001, falhou (57014); 8.001, falhou (57014) | 7.344, passou; 7.302, passou; 7.326, passou |
| Devolver aos moradores · autora de 2.020 publicações | 1.762 + 2.593; 2.210 + 2.612; 1.749 + 2.571 | 3.962, passou; 4.341, passou; 3.923, passou | 3.277, passou; 3.711, passou; 3.251, passou |

## O índice das confirmações no maior banimento

| Índice | Ação + emblemas |
|---|---:|
| sem | 26.942 + 5.382; 26.385 + 5.345; 27.381 + 5.383 |
| com | 4.378 + 5.443; 4.341 + 5.464; 4.229 + 5.865 |

## O relato de um morador sem ninguém travando

| Relato de um morador | Antes, p50 e p95 | Depois, p50 e p95 |
|---|---:|---:|
| Relatar · em uma ocorrência aberta | 16,71 e 19,77 | 5,27 e 7,04 |
| Relatar · pelo lugar | 19 e 23,24 | 8,31 e 11,34 |

| Recálculo das metas, em lotes de até 1 s | Antes | Depois |
|---|---:|---:|
| Recálculo das metas · metas maiores | 185.724 em 183 lotes | 18.760 em 24 lotes |
| Recálculo das metas · de volta às de antes | 204.961 em 202 lotes | 25.336 em 26 lotes |
