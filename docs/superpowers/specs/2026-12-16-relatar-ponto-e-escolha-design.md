# Relatar: ponto do problema e escolha respeitada (lote A): desenho

Este desenho vem dos itens 01 e 02 do plano de correções colado pelo dono em 16/12/2026, aprovado com "Aprovo, segue".

## Por quê

- **01.** Ao reabrir ("Voltou a acontecer aqui", `#/relatar?problema=<id>`), a tela usa o GPS da pessoa como pino, e o servidor grava esse pino em `relatos.ponto`. O relato guarda a posição da pessoa em vez do ponto do problema. Isso é dado de localização desnecessário.
- **02.** "Não, é aqui" envia `p_problema_id = null`. O servidor então agrupa sozinho com o problema parecido a até 40 m, e pode reabrir justamente o problema recusado: estorna confirmações e abre um ciclo novo.
- **Achado extra.** `problemas_proximos` sugere problemas a até 150 m **do pino**. Já `relatar` com id exige a pessoa a até 150 m **do problema**. O app pode sugerir algo que o envio depois recusa.

## Como fica

### Servidor (`relatar` e `problemas_proximos`)

- **Problema conhecido (`p_problema_id` informado).**
  - O relato grava o **ponto do problema**. O pino enviado é ignorado.
  - A checagem de área usa só a posição da pessoa, porque o problema já está dentro da cidade.
  - A presença é a pessoa a até `raio_presenca_m` do problema; essa regra continua.
  - Vale também para clientes antigos.
- **Novo parâmetro opcional `p_recusados uuid[]`**, todos os problemas que a pessoa recusou com "Não, é aqui" neste relato. A lista evita que um problema recusado volte a ser oferecido depois de `outro_parecido`:
  - O agrupamento automático procura candidatos **excluindo** todos os recusados. Lista vazia ou nula mantém a regra automática.
  - Se nenhum aparecer, cria um pendente novo. O problema recusado não muda: nem ciclo, nem pontos, nem status.
  - Se outro candidato aparecer e a mesma pessoa já tiver relato no ciclo atual dele, o erro é `ja_relatou`. Isso cobre o toque duplo.
  - Se outro candidato aparecer e não for esse caso, o erro é `outro_parecido`, e nada é gravado.
  - Mandar `p_problema_id` junto com uma lista não vazia dá `parametros_invalidos`.
- **Sem os dois parâmetros**, a regra automática continua igual. Assim as versões antigas do app seguem funcionando.
- **Assinatura.** A função antiga é removida (`drop`) e a nova criada com o parâmetro extra, para não haver sobrecarga ambígua. Os grants são os mesmos da original: `revoke` de `public`, `grant execute` para `anon` e `authenticated`.
- **`problemas_proximos`** só devolve candidatos a até `raio_presenca_m` **da pessoa**. A distância exibida continua sendo do pino.

### App

- **"Não, é aqui ✓"** acrescenta o candidato mostrado à lista `recusados` e envia a lista inteira. A busca de parecidos não mostra quem já está na lista. "Sim, é esse" envia só o id escolhido, sem lista.
- **Erro `outro_parecido`.** O app volta ao passo "Onde?", procura de novo e mostra o aviso "Apareceu outro problema parecido aqui perto. Confira antes de enviar." O texto, a foto e a descrição já preenchidos são preservados.
- **Reabertura.** O pino vai com o ponto do problema quando o detalhe não é aproximado. Se for aproximado, vai a posição da pessoa, mas o servidor grava o ponto do problema de qualquer forma.
- **Tela Sobre (privacidade).** Explica que o GPS é enviado só para conferir que a pessoa está perto, e que o ponto guardado é o do problema escolhido ou o pino marcado.

### Dados antigos

Não são alterados. Na entrega, uma contagem agregada (só leitura) informa quantos relatos de ciclo maior que 1 ficaram com ponto diferente do ponto do problema.

## Fora do escopo (decisões do dono, pendentes)

- Segunda confirmação para pino quase coincidente com um problema existente.
- Mostrar vários candidatos.
- Identificador de pedido para envio repetido depois de a resposta se perder.
- Itens 03 em diante do plano de correções.

## Restrições

- Sem push, sem serviço novo, só dados sintéticos e o banco local.
- Testes: pgTAP e Vitest, com tudo passando.
