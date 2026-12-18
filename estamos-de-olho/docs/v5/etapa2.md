# Etapa 2 · Mapa da v5 · Prova visual e de comportamento

Gerado por `npm run v5:comparar-mapa` (exige a variável de ambiente `V5_DIR`, com a pasta do pacote da v5; `npm run build`; Supabase local com `npm run teste:criar`; Chrome instalado, `vite preview` do build, DPR 1, WebGL por software como nas prévias). A diferença é a fração de pixels em que algum canal difere em mais de 16 (de 255), com o mesmo teto por par e a mesma regra da etapa 1: diferença sem explicação ou acima do teto (padrão 0,5%) reprova o script.

As capturas do app ficam em `docs/v5/etapa2/app/`, as prévias da v5 copiadas em `docs/v5/etapa2/referencia/`, os mapas de diferença em `docs/v5/etapa2/diferenca/` e o lado a lado em `docs/v5/etapa2/comparacao.html`.

## Como as capturas foram feitas

Cada captura reproduz as condições do script da v5 que gerou a prévia:

- `noite.png`, `dia.png`, `municipio.png` e `telefone.png` (`scripts/navegador.mjs`): GPS de teste perto do Teatro Polytheama (longitude −46,880893, latitude −23,192376, precisão de 12 m), 1400×840 ou 390×844, aparelho no tema escuro (`colorScheme: 'dark'`). O mapa segue o tema do aparelho, sem botão próprio: `dia.png` é a mesma página depois de o aparelho passar a claro (`emulateMedia`), como na v5. O município inteiro vem pelo mesmo caminho de `navegador.mjs` (voltar à home, reabrir o mapa, divisas em Camadas, fichas da Japy e do Terminal Central, Início e Município inteiro).
- `cel-mapa.png` (`scripts/previa.mjs`): 390×844, GPS (−23,19; −46,89; 10 m), mapa aberto pelo "Explorar o mapa" da home, aparelho no tema claro (o padrão da página nova do Playwright).
- `revisao/paulino-depois.png` e `revisao/paulino-noite.png` (`scripts/revisao-mapa.mjs`): 1360×820, sem GPS, ponto da ponte, zoom 18,2 no claro e 19 no escuro (o zoom em que o script da v5 termina antes de fotografar; o tema passa a escuro pelo aparelho), recorte 560×460 em (400, 180).
- Pinos de ocorrências não aparecem nas prévias da v5. Nas capturas, a consulta `problemas_na_area` responde vazia (interceptada pelo teste), e nenhum pino aparece no quadro. Os pinos são provados à parte, com os dados reais de `teste:criar`.
- A instância do MapLibre é lida por uma armadilha no `addInitScript` do teste; o app não expõe o mapa.
- O contorno de foco na marca (`#inicio`) aparece porque o app mantém o foco que a v5 também põe nela ao abrir o mapa. Na página da v5 esse foco se perde logo depois, por causa não identificada (um focusout sem pilha de script), e as prévias saem sem o contorno. É a única diferença nos pares que não são idênticos.
- Não há par para `sem-gps.png`: ela mostra o formulário de relato da v5, que entra na etapa 3.

## Verificações de comportamento

| Verificação | Resultado | Detalhe |
|---|---|---|
| Aparelho escuro: tema noturno (classe, cor da barra, sem botão de tema nem chave local) | ok | {"noite":true,"botoes":0,"barras":["#092f2a","#092f2a"],"chave":null} |
| Aparelho trocado para claro com o mapa aberto: tema claro (classe, cor da barra, sem botão de tema nem chave local) | ok | {"noite":false,"botoes":0,"barras":["#f9f8f4","#f9f8f4"],"chave":null} |
| Tema trocado com o mapa aberto mantém posição e zoom | ok | {"lng":-46.880893,"lat":-23.192376,"zoom":16.8} → {"lng":-46.880893,"lat":-23.192376,"zoom":16.8} |
| Aparelho claro, depois de recarregar: tema claro (classe, cor da barra, sem botão de tema nem chave local) | ok | {"noite":false,"botoes":0,"barras":["#f9f8f4","#f9f8f4"],"chave":null} |
| Aparelho de volta ao escuro: tema noturno (classe, cor da barra, sem botão de tema nem chave local) | ok | {"noite":true,"botoes":0,"barras":["#092f2a","#092f2a"],"chave":null} |
| Tema trocado em outro centro e zoom (15,3) mantém os dois | ok | {"lng":-46.8712,"lat":-23.2031,"zoom":15.3} → {"lng":-46.8712,"lat":-23.2031,"zoom":15.3} |
| Home com o aparelho escuro: sem a classe noite e todas as barras (theme-color) no papel #f9f8f4 | ok | {"noite":false,"botoes":0,"barras":["#f9f8f4","#f9f8f4"],"chave":null} |
| Depois de sair do mapa, trocar o tema do aparelho na home não põe html.noite nem dá erro | ok | {"noite":false,"botoes":0,"barras":["#f9f8f4","#f9f8f4"],"chave":null} |
| Mapa reaberto pela home: tema noturno (classe, cor da barra, sem botão de tema nem chave local) | ok | {"noite":true,"botoes":0,"barras":["#092f2a","#092f2a"],"chave":null} |
| Tema trocado com a ficha de um lugar aberta: a ficha continua aberta | ok | "Fábrica das Infâncias Japy" → "Fábrica das Infâncias Japy" |
| Celular, aparelho escuro: tema noturno (classe, cor da barra, sem botão de tema nem chave local) | ok | {"noite":true,"botoes":0,"barras":["#092f2a","#092f2a"],"chave":null} |
| Celular: sem aba Lugares nem alternador (#aba-lugares, #alternar) | ok |  |
| Mapa em 1400×840: sem rolagem horizontal | ok | scrollWidth 1400, largura 1400 |
| Mapa em 390×844: sem rolagem horizontal | ok | scrollWidth 390, largura 390 |
| Mapa em 320×720: sem rolagem horizontal | ok | scrollWidth 320, largura 320 |
| Mapa em tablet 768×1024: sem rolagem horizontal | ok | scrollWidth 768, largura 768 |
| Mapa em paisagem 844×390: sem rolagem horizontal | ok | scrollWidth 844, largura 844 |
| minzoom das camadas igual à tabela do GUIA-VERDE | ok | {"destaque":12.5,"publicos":13.6,"outros":14.6,"paradas":15.6} |
| Zoom 11,9 → 16 → 11,9 no tema escuro: camadas nos limites 12,5 / 13,6 / 14,6 / 15,6 | ok | 11,9: destaque 0, publicos 0, outros 0, paradas 0; 12,9: destaque 3, publicos 0, outros 0, paradas 0; 14,1: destaque 4, publicos 14, outros 0, paradas 0; 15: destaque 3, publicos 7, outros 51, paradas 0; 16: destaque 2, publicos 2, outros 18, paradas 4; 15: destaque 3, publicos 7, outros 51, paradas 0; 14,1: destaque 4, publicos 14, outros 0, paradas 0; 12,9: destaque 3, publicos 0, outros 0, paradas 0; 11,9: destaque 0, publicos 0, outros 0, paradas 0 |
| Zoom 11,9 → 16 → 11,9 no tema claro: camadas nos limites 12,5 / 13,6 / 14,6 / 15,6 | ok | 11,9: destaque 0, publicos 0, outros 0, paradas 0; 12,9: destaque 3, publicos 0, outros 0, paradas 0; 14,1: destaque 4, publicos 14, outros 0, paradas 0; 15: destaque 3, publicos 7, outros 51, paradas 0; 16: destaque 2, publicos 2, outros 18, paradas 4; 15: destaque 3, publicos 7, outros 51, paradas 0; 14,1: destaque 4, publicos 14, outros 0, paradas 0; 12,9: destaque 3, publicos 0, outros 0, paradas 0; 11,9: destaque 0, publicos 0, outros 0, paradas 0 |
| Range bytes=0-15 em juntos/jundiai.pmtiles: 206, 16 bytes iguais ao arquivo, começando por "PMTiles" | ok | status 206, 16 bytes, content-range bytes 0-15/4670218, início "PMTiles" |
| Range bytes=0-15 em juntos/jundiai.pmtiles?v=teste: 206, 16 bytes iguais ao arquivo, começando por "PMTiles" | ok | status 206, 16 bytes, content-range bytes 0-15/4670218, início "PMTiles" |
| Home antes do mapa: nenhum watchPosition nem getCurrentPosition | ok | watch 0, getCurrentPosition 0 |
| 10 entradas: no máximo 1 canvas maplibregl-canvas com o mapa aberto | ok | máximo 1 |
| 10 entradas: no máximo 1 contexto WebGL vivo com o mapa aberto | ok | máximo 1; criados 10 |
| Depois de sair: nenhum canvas do mapa e nenhum contexto WebGL vivo | ok | canvas 0, vivos 0 |
| watchPosition e clearWatch balanceados (fora do mapa, nenhum watch ativo) | ok | watch 10, clearWatch 10 |
| Ouvintes em window/document não acumulam (1ª saída = 10ª saída) | ok | depois da 1ª: 22; da 10ª: 22 |
| 10 entradas e saídas sem erro de script | ok |  |
| Tela antiga depois da home: theme-color de volta às cores originais do index.html | ok | ["#f9f8f4","#092f2a"]; originais ["#f9f8f4","#092f2a"] |
| GPS negado: mostra a mensagem da v5 | ok | "Permita a localização no navegador para relatar." |
| GPS negado: o mapa continua consultável (zoom pelo botão, sem tela de erro) | ok | zoom 12.90 → 13.90 |
| GPS fora do recorte: mostra a mensagem e para o GPS | ok | "Você está fora da área deste mapa de Jundiaí."; watch 1, clearWatch 1 |
| Pinos: problemas_na_area devolve o problema e o pino aparece na camada ocorrencias | ok | 2 consulta(s), última com 1 linha(s); 1 pino(s) desenhado(s) |
| Pinos: as 27 imagens (estado × categoria) estão no mapa, vindas dos desenhos do dono em juntos/pinos/ | ok | faltam no mapa: nenhuma; arquivos sem 200: nenhum; desenho antigo usado: 0 |
| Pinos: tocar no pino abre o cartão do problema | ok | h2 "Buraco na via" |
| Tema trocado com pinos reais: a camada ocorrencias continua e desenha o pino | ok | 1 pino(s) depois da troca |
| Tema trocado: as 27 imagens dos pinos voltam ao estilo novo | ok | todas |
| axe em mapa (1280×800): sem violações sérias ou críticas | ok | 0 violação(ões) no total |
| axe em mapa no celular (390×844): sem violações sérias ou críticas | ok | 0 violação(ões) no total |
| Capturas e verificações sem erro de script nem recurso externo | ok |  |
| npm run teste:mapa | ok | OK 7. limpeza: 1001 problema(s) sintético(s) apagados |

## Prévias da v5 × app

| Tela | Tamanho | Diferença | Onde | Explicação |
|---|---|---|---|---|
| Mapa no tema escuro do aparelho (1400×840) | 1400×840 | 0,445% | linhas 42–144 | Só o contorno de foco (3 px de --foco com 6 px de papel) em volta da marca "Juntos de Olho" (#inicio). Ele aparece porque o app mantém o foco que a v5 também põe em #inicio ao abrir o mapa (navegar() do main.js). Na página da v5 esse foco se perde logo depois, por causa não identificada (um focusout sem pilha de script), e a prévia sai sem contorno. O resto da tela é idêntico. Mais, de propósito (referência final aprovada de 18/12, P1): o botão "Relatar um problema" do painel (linhas 129–144 da imagem) troca o "+" pela seta, que a prévia da v5 não tem. (teto 0,5%) |
| Mapa depois de o aparelho passar a claro (1400×840) | 1400×840 | 0,291% | linhas 43–144 | Só o contorno de foco (3 px de --foco com 6 px de papel) em volta da marca "Juntos de Olho" (#inicio). Ele aparece porque o app mantém o foco que a v5 também põe em #inicio ao abrir o mapa (navegar() do main.js). Na página da v5 esse foco se perde logo depois, por causa não identificada (um focusout sem pilha de script), e a prévia sai sem contorno. O resto da tela é idêntico. Mais, de propósito (referência final aprovada de 18/12, P1): o botão "Relatar um problema" do painel (linhas 129–144 da imagem) troca o "+" pela seta, que a prévia da v5 não tem. (teto 0,35%) |
| Município inteiro, com divisas (1400×840) | 1400×840 | 0,102% | linhas 129–144 | Só o botão "Relatar um problema" do painel (linhas 129–144): na referência final aprovada de 18/12 (P1) o "+" deu lugar à seta, que a prévia da v5 não tem. O resto da tela é idêntico. (teto 0,15%) |
| Mapa no celular, escuro (390×844) | 390×844 | 1,276% | linhas 20–67 | Só o contorno de foco (3 px de --foco com 6 px de papel) em volta da marca "Juntos de Olho" (#inicio). Ele aparece porque o app mantém o foco que a v5 também põe em #inicio ao abrir o mapa (navegar() do main.js). Na página da v5 esse foco se perde logo depois, por causa não identificada (um focusout sem pilha de script), e a prévia sai sem contorno. O resto da tela é idêntico. (teto 1,35%) |
| Mapa no celular aberto pela home, claro (390×844) | 390×844 | 0,000% | — | Idêntica. |
| Ponte Paulino Nivoloni, claro, zoom 18,2 (recorte 560×460) | 560×460 | 0,000% | — | Idêntica. |
| Ponte Paulino Nivoloni, escuro, zoom 19 (recorte 560×460) | 560×460 | 0,000% | — | Idêntica. |

## Acessibilidade (axe-core)

- **mapa (1280×800)**: nenhuma violação.
- **mapa no celular (390×844)**: nenhuma violação.

## `npm run teste:mapa`

```
OK 1. N=999 (+6 outros abertos) · problemas_no_mapa: 1000 linhas (corte: faltam 5, 5 dos sintéticos) · 120 ms · 229.2 KB
OK 2. N=999 · problemas_na_area: 1005 ids únicos (0 repetido(s) de borda), em 5 consultas (1 incompleta(s), subdivididas) · 223 ms · 345.2 KB
OK 3. N=1000 (+6 outros abertos) · problemas_no_mapa: 1000 linhas (corte: faltam 6, 6 dos sintéticos) · 91 ms · 229.2 KB
OK 4. N=1000 · problemas_na_area: 1006 ids únicos (0 repetido(s) de borda), em 5 consultas (1 incompleta(s), subdivididas) · 224 ms · 345.4 KB
OK 5. N=1001 (+6 outros abertos) · problemas_no_mapa: 1000 linhas (corte: faltam 7, 7 dos sintéticos) · 82 ms · 229.2 KB
OK 6. N=1001 · problemas_na_area: 1007 ids únicos (0 repetido(s) de borda), em 5 consultas (1 incompleta(s), subdivididas) · 217 ms · 345.6 KB
OK 7. limpeza: 1001 problema(s) sintético(s) apagados
```

## Limitações desta etapa

- A tela de relatar ainda é a antiga (`#mapa/relatar`), com o Leaflet; o formulário da v5 entra na etapa 3. O Leaflet só fica no relatar: saiu do mapa e do detalhe (o detalhe tem "Ver ponto no mapa").
- Os atalhos de lista (`#mapa/lista-<filtro>`), que saíram da home (prévia das 10:13 de 17/12) e ficam na tela Eu, continuam abrindo a tela da conta (Acompanhar), sem filtro.
- Os pinos são uma camada de símbolos do MapLibre, não botões: pelo teclado, Enter com um pino no centro do mapa abre o problema.
- O tema do app é o do aparelho (`prefers-color-scheme`): o app não tem escolha própria de tema, então o caso "escolha do app diferente da do sistema" da matriz de aceite não se aplica. A chave `jdo-verde-tema`, da escolha manual de antes, é apagada ao abrir o mapa.
- Linhas da matriz de aceite do pacote, no escopo da etapa 2, ainda sem prova no navegador (só revisão de código ou testes unitários): Tab, Shift+Tab, Escape e setas no mapa; retorno do foco ao fechar fichas e diálogos; avisos anunciados (`#mensagem` com `role="status"`); a mira recentrando na pessoa; desligar `compartilhar-gps` em Camadas; aba escondida interrompendo o `watchPosition` (coberto só por testes unitários de `v5/gps.js`); texto a 200%.
- Conferidos uma vez à mão na tarefa 3, mas fora da prova de navegador gravada: o ciclo da pergunta sorteada (guardada quando outra coisa ocupa a ficha, retomada depois, sem `dispensar` ao sair do mapa, `marcar` ao exibir) e o "Ver ponto no mapa" do detalhe com Voltar e Avançar do navegador.
- A comparação de pixels vale para o WebGL por software (`--enable-unsafe-swiftshader`) das prévias; com a GPU da máquina, o antisserrilhado das vias muda alguns pixels.
