# Lote B: contagens separadas, regra única e mensagem útil

Itens 03, 04 e 05 do plano de correções do dono. Aprovado em 16/12/2026.

## Por quê

- **03.** `pessoasViram` soma `relatores_ciclo` e `vistos_total`, então a mesma pessoa conta duas vezes. A mensagem para a prefeitura usa essa soma como "confirmado por N moradores". `vistos` não tem ciclo, e por isso um "Eu também vi" do ciclo antigo vale no novo.
- **04.** Com sorteio, a mensagem depois do envio lê `limiar_publicacao` (3), mas o cartão mostra `sorteadas_sim de limiar_sorteado` (0 de 2). Se a configuração falha, a tela Sobre apresenta a regra antiga como vigente.
- **05.** A mensagem de um pendente leva um link que quem recebe não abre. O protocolo aparece já no primeiro contato. O e-156 aponta para a página inicial da prefeitura.

## Decisões

### Servidor

`detalhe_problema` (mesma assinatura, `create or replace`) ganha três campos e mantém todos os outros:

- `ciclo_atual`: o número do ciclo atual.
- `reaberto_em`: o `inicio` do ciclo atual quando `ciclo_atual > 1`, senão null.
- `vistos_ciclo`: contas distintas e válidas com "Eu também vi" desde o início do ciclo atual. Segue a mesma regra de observação de `vistos_total_vis`: a conta em observação vê o próprio toque, e mais ninguém o vê.

`vistos_total` continua igual, para clientes antigos. Dados antigos não mudam. Como `vistos` não tem ciclo, um toque no mesmo dia da reabertura, mas antes dela, fica no ciclo antigo pelo horário.

### App: contagens (03)

- O cartão e o detalhe de um aberto mostram relatos e vistos separados, sem soma: "1 relato · visto de novo por 2 pessoas". A parte dos vistos só aparece quando `vistos_ciclo > 0`. Um servidor antigo, sem o campo, mostra só os relatos.
- A mensagem que sai do app não leva números.

### App: regra única (04)

- **Formatador comum** em `situacao.js`, que escolhe a regra:
  - com `limiar_sorteado` presente, vale o sorteio: "X de Y confirmações";
  - no modo clássico (`sorteadas_sim` e `limiar_sorteado` nulos e `limiar_publicacao` válido): "X de Y relatos";
  - sem dados: um texto neutro.
- **Depois do envio de um pendente:**
  - com sorteio: "Relato recebido. Quem passar pelo local poderá ser convidado a confirmar.";
  - no clássico: "Relato recebido. Ele precisa ser relatado por outras pessoas para aparecer no mapa.";
  - sem dados: "Relato recebido."
- **"Eu também vi"** ganha, ao lado do botão: "Registra que você viu. Não conta para publicar nem para resolver."
- **Falha de configuração.** Sobre ("Como funciona") e "Meus relatos" usam texto neutro, nunca o do modo clássico.

### App: mensagem para a prefeitura (05)

- **Pendente:**
  - sem link para o app;
  - "O problema foi relatado no Estamos de olho e ainda aguarda confirmação.";
  - um campo para a pessoa escrever o que está vendo.
- **Aberto:** "O problema está aberto há N dias e foi confirmado pela comunidade no Estamos de olho.", mais "Ver detalhes: <link>".
- **Reaberto** (ciclo maior que 1): "O problema voltou a ser relatado em <data> no Estamos de olho."
- **Resolvido:** não há mensagem. A página avisa que já foi consertado.
- **Localização aproximada:** "Localização aproximada (área de cerca de <raio_m> m)" e uma linha "Rua ou ponto de referência: [escreva aqui]". O GPS de quem está usando nunca entra.
- **Dois modos:**
  - "Primeiro pedido", sem protocolo;
  - "Cobrar um pedido", com "Protocolo do 156: [escreva aqui]".

  O protocolo só existe no texto, no aparelho. Trocar de modo só refaz o texto se a pessoa não o editou.
- **Destinos nomeados:** "Abrir no meu e-mail (Ouvidoria)" e "Mandar pelo WhatsApp da prefeitura". O e-156 aponta para `https://jundiai.sp.gov.br/156/`, conferido na página oficial do 156 em 16/12/2026.
- **Avisos:**
  - um fixo: "O Estamos de olho não envia nada à prefeitura. O pedido só existe quando você enviar e receber o número do protocolo.";
  - ao copiar: "Mensagem copiada." Nunca "pedido registrado".
- **Link antigo que não carrega:** "Não foi possível carregar este problema. Ele pode estar esperando confirmação ou não existir mais." Os passos do 156 continuam na tela.

## Fora do escopo

- Fotos (lote C).
- Pessoas únicas somando relatos e vistos.
- Conferir o número de WhatsApp da prefeitura, que fica como estava e é marcado para o dono reconferir.
- Nenhuma solicitação real é enviada nos testes.

## Aceite

- O autor toca "Eu também vi" hoje e amanhã, e `vistos_ciclo` fica 1.
- "Não sei", dispensa e expiração não contam.
- A reabertura zera `vistos_ciclo`.
- O cartão mostra 0/2 e 1/2 com sorteio e 2/3 no clássico, e o texto é neutro quando a regra não pode ser lida.
- A mensagem de um pendente não tem link. A de um aberto tem "Ver detalhes".
