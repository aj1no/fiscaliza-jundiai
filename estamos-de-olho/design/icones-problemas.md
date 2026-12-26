# Ícones dos problemas: guia para criar no Banana 3

Este é o guia para criar os ícones personalizados de cada tipo de problema do **Estamos de olho**. Os ícones aparecem no mapa, como os pinos dos problemas, e na caixa "O que você quer relatar?".

## O que o ícone precisa fazer

- **Ser entendido sozinho, no mapa.** Sem legenda e sem texto, a pessoa olha o pino e já sabe se é buraco, luz apagada, mato… Isso vale também para quem tem pouca familiaridade com tecnologia e para quem enxerga pouco.
- **Estilo clean:** desenho simples, plano (flat), sem degradê, sem sombra, sem textura e sem detalhes pequenos.
- **Vermelho para chamar a atenção:** o problema é vermelho.
- **Funcionar pequeno:** no mapa o pino tem uns 32 a 40 pixels. Se o desenho não for reconhecível nesse tamanho, ele está detalhado demais.
- **Uma família só:** os 9 ícones com o mesmo traço, a mesma espessura de linha, o mesmo peso visual e o mesmo enquadramento.

## Duas versões de cada ícone

O app precisa de duas versões de cada problema:

1. **Pino (para o mapa):** um círculo vermelho com o desenho em branco no meio. É o ícone "problema aberto".
2. **Só o desenho (para recolorir):** o mesmo desenho, preto, com fundo transparente e sem o círculo. O app usa essa versão para:
   - pintar o círculo de outra cor quando o problema muda de situação;
   - mostrar o ícone nos botões da caixa de relatar, no modo claro e no escuro.

### Cores

| Uso | Cor | Hex |
|---|---|---|
| Problema aberto (cor principal do pino) | Vermelho | `#D32F2F` |
| Desenho dentro do pino | Branco | `#FFFFFF` |
| Contorno do pino (separa do mapa) | Branco | `#FFFFFF` |
| Versão "só o desenho" | Preto | `#1A1A1A` |

O app recolore o círculo nas outras situações. Isso não precisa ser gerado:

- **Aguardando confirmação:** cinza `#757575`.
- **Resolvido:** verde `#2E7D32`, com um ✓ pequeno no canto do pino.

O ✓ existe porque vermelho e verde se confundem para quem tem daltonismo. A forma ajuda onde a cor não ajuda.

## Especificações técnicas

- **Formato:** PNG com fundo transparente. Se o Banana 3 exportar SVG, melhor ainda.
- **Tamanho:** 1024 × 1024 px, quadrado. O app reduz depois.
- **Margem:** o desenho ocupa uns 60% do círculo, centralizado, com respiro em volta.
- **Traço:** linhas grossas e cantos arredondados. Pense em ícone de sinalização de trânsito, não em ilustração.
- **Sem texto, sem letras e sem números** dentro do ícone.
- **Nomes dos arquivos** (para eu ligar cada ícone ao tipo certo no app):
  - pino: `pino-<id>.png` (exemplo: `pino-buraco.png`);
  - só o desenho: `icone-<id>.png` (exemplo: `icone-buraco.png`).

## Os 9 ícones

| # | `id` (nome do arquivo) | Nome no app | O que o desenho deve mostrar |
|---|---|---|---|
| 1 | `buraco` | Buraco | Um buraco na rua: asfalto rachado com uma abertura funda, visto de leve de cima. |
| 2 | `iluminacao` | Luz apagada | Um poste de rua com a lâmpada apagada. Um pequeno "x" ou um raio cortado ajuda a dizer "não funciona". |
| 3 | `mato_alto` | Mato alto | Tufos de mato alto, passando da altura de uma calçada ou cerca baixa. |
| 4 | `lixo_entulho` | Lixo / entulho | Um monte de sacos de lixo e entulho jogados no chão. |
| 5 | `calcada` | Calçada | Uma calçada quebrada: pisos levantados ou rachados, com a silhueta de um pé ou de uma pessoa andando. |
| 6 | `sinalizacao` | Sinalização | Uma placa de trânsito torta, caída ou apagada. |
| 7 | `arvore` | Árvore | Uma árvore inclinada ou com galho quebrado, com risco de cair. |
| 8 | `vazamento_esgoto` | Vazamento / esgoto | Uma tampa de bueiro com água transbordando, ou um cano com gotas vazando. |
| 9 | `outros` | Outro | Três pontos (•••) ou um ponto de interrogação simples, no mesmo estilo dos outros. |

## Prompts para o Banana 3

Modelos de imagem costumam seguir melhor instruções em inglês, por isso os prompts estão em inglês. Use o **prompt base** e troque só a parte `[DESENHO]` pelo texto de cada ícone abaixo.

### Prompt base: versão pino (círculo vermelho)

```
Flat minimalist map pin icon, a solid red circle (#D32F2F) with a thick white outline,
centered white pictogram of [DESENHO]. Bold, simple shapes, thick rounded strokes,
no gradients, no shadows, no texture, no text, no letters. Must be instantly
recognizable at 32 pixels. Consistent icon family style, like traffic sign pictograms.
Square 1024x1024, transparent background, pictogram fills about 60% of the circle.
```

### Prompt base: versão só o desenho (preto, sem círculo)

```
Flat minimalist pictogram of [DESENHO], solid dark gray (#1A1A1A) on a transparent
background, no circle, no frame. Bold, simple shapes, thick rounded strokes,
no gradients, no shadows, no texture, no text, no letters. Must be instantly
recognizable at 32 pixels. Same style as a traffic sign pictogram family.
Square 1024x1024, centered, with even padding.
```

### O `[DESENHO]` de cada ícone

1. **buraco:** `a pothole in the road, cracked asphalt with a deep hole, slight top-down view`
2. **iluminacao:** `a street lamp post with its light turned off, a small cross mark next to the lamp`
3. **mato_alto:** `tall overgrown grass and weeds growing over a low sidewalk curb`
4. **lixo_entulho:** `a pile of trash bags and construction debris dumped on the ground`
5. **calcada:** `a broken sidewalk with raised and cracked paving tiles and a small walking person silhouette`
6. **sinalizacao:** `a bent, tilted traffic sign on a pole`
7. **arvore:** `a leaning tree with a broken branch, at risk of falling`
8. **vazamento_esgoto:** `a manhole cover with water overflowing and splashing out`
9. **outros:** `three bold dots in a row`

## Dicas para acertar a família

- **Gere primeiro o buraco.** Quando ele estiver bom, use a imagem como referência ("same style as this image") para gerar os outros 8. Assim todos saem com o mesmo traço.
- **Teste pequeno.** Reduza cada ícone para uns 40 px e veja se você ainda entende o que é. Se não entender, peça "simpler, fewer details".
- **Compare lado a lado.** Ponha os 9 juntos numa linha. Nenhum deve parecer mais pesado, mais fino ou maior que os outros.
- **Veja no claro e no escuro.** Coloque o pino em cima de um fundo claro (mapa de dia) e de um escuro (mapa de noite). O contorno branco tem que separar bem nos dois.

## Rodada 2: ajustes depois de ver no mapa

Testados no tamanho real do mapa (cerca de 38 px), os ícones mostraram dois problemas.

### O que muda em todos os 9 (pino e desenho)

- **O desenho deve ocupar 70 a 75% do círculo**, e não mais 60%. No pino pequeno, o desenho fica miúdo.
- **O traço deve ser mais grosso**, cerca de 1,5 vez o atual.
- **Menos detalhes:** sem rachaduras, sem respingos, sem folhinhas ou linhas finas. Se um traço some com 38 px, ele sai.

Mudar só alguns deixaria a família desigual. Por isso refaça os 9, usando o pino de **Sinalização** como referência, que é o que está mais legível.

### Correções específicas

| Ícone | Problema visto | O que pedir |
|---|---|---|
| `buraco` | As rachaduras em volta viram ruído, e o buraco fica pequeno. | Um buraco simples e grande: uma forma oval escura no asfalto, com no máximo duas rachaduras grossas. |
| `iluminacao` | O "x" ao lado da lâmpada quase some. | O poste maior, com a lâmpada riscada por uma barra diagonal grossa, como o símbolo de "proibido", ou um "x" grande sobre a lâmpada. |
| `mato_alto` | Muitos fios finos de mato, que embolam. | Poucas folhas largas (5 a 7), altas e bem separadas, passando de uma linha de calçada. |
| `vazamento_esgoto` | Água com muitos respingos finos. | Uma tampa de bueiro redonda e grande, com 3 gotas grandes saindo para cima. |

### Prompt para a rodada 2

Use junto com o pino de Sinalização como imagem de referência:

```
Same style as the reference image. Make the white pictogram bigger, filling about
70-75% of the red circle, with strokes about 1.5x thicker and fewer, simpler details.
No thin lines, no small splashes, no cracks texture. Must read clearly at 38 pixels.
Pictogram: [DESENHO]
```

Os `[DESENHO]` revisados (os outros 5 continuam os da tabela anterior):

- **buraco:** `a simple large pothole, one dark oval hole in the asphalt with at most two thick cracks`
- **iluminacao:** `a large street lamp post with its lamp crossed out by one thick diagonal bar`
- **mato_alto:** `five to seven tall wide grass blades, clearly separated, rising over a sidewalk curb line`
- **vazamento_esgoto:** `a large round manhole cover with three big water drops spurting upward`

Para a versão "só o desenho" (`icone-*.png`), use o mesmo ajuste: desenho maior, traço mais grosso e menos detalhes.

## Quando terminar

Coloque os 18 arquivos (9 pinos e 9 desenhos) na pasta `estamos-de-olho/web/public/icones/` e me avise. Eu ligo cada um ao tipo de problema no app.
