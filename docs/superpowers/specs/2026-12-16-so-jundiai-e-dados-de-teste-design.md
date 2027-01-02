# Só Jundiaí e dados de teste: desenho

## Por quê

- **Só Jundiaí.** Neste começo o app atende uma cidade só. Hoje um ponto fora de Jundiaí é aceito: ele só fica sem bairro, polui o mapa e os números, e abre espaço para relato de brincadeira ou de má-fé.
- **Dados de teste.** O dono quer testar o app com dados simulados realistas e apagá-los com um comando, sem zerar o banco e sem tocar em dado real. O uso é **só no computador** (Supabase local), nunca no app publicado.

## Objetivos

1. **O servidor recusa** relato, pergunta sorteada e confirmações quando o pino ou a pessoa estão fora da área atendida. O erro é `fora_da_area`.
2. **O app avisa** com "Por enquanto o Estamos de olho funciona só em Jundiaí." e mantém o mapa preso à região de Jundiaí.
3. **Comandos de teste.** `npm run teste:criar` cria um conjunto de dados de teste variado, e `npm run teste:limpar` apaga só esses dados.

## Fora do escopo

- Várias cidades ao mesmo tempo. A estrutura aceita mais de uma, mas nada de tela para isso.
- Dados de teste no Supabase publicado.

## Abordagens consideradas

- **Limite da cidade.**
  - **Escolhida:** polígono oficial do município (OpenStreetMap, relação `boundary=administrative`, `admin_level=8`, nome Jundiaí), guardado numa tabela `areas_atendidas` (nome, geom MultiPolygon). A checagem é `ST_Covers`.
  - **Descartada:** retângulo aproximado. Seria simples, mas aceita trechos de Itupeva, Várzea Paulista e Campo Limpo, o que contradiz "somente Jundiaí".
  - **Descartada:** "ter bairro". Hoje o bairro é atribuído até 3 km além do último centro, então não serve como limite.
- **Dados de teste.**
  - **Escolhida:** um script Node no próprio projeto, sem dependência nova. Ele usa a chave de serviço do Supabase local, lida de `npx supabase status`, e o SQL vai direto pelo `docker exec` no container local. Se a URL não for `127.0.0.1` ou `localhost`, ele **se recusa a rodar**.
  - **Descartada:** `seed.sql`, que só roda junto com um reset total do banco. O pedido é limpar sem zerar.

## Como fica

### Banco

- Tabela `areas_atendidas` com o polígono de Jundiaí, gerada por um script como o `importar_bairros.mjs`. A migration traz o polígono pronto, com a atribuição ODbL.
- `app.dentro_da_area(p_ponto geography) returns boolean`.
- Onde a checagem entra:
  - **`relatar`:** pino e posição da pessoa precisam estar dentro; senão `fora_da_area`.
  - **`sortear_pergunta`:** devolve null fora da área.
  - **`confirmar_resolucao`, `contestar_resolucao`, `responder_pergunta`:** recusam com `fora_da_area` quando a pessoa está fora.
  - **`eu_tambem_vi`:** fica de fora da checagem. Não recebe posição, e o problema já está dentro da área por construção.
- Problemas que já existem fora da área (não deve haver nenhum) ficam como estão.

### App

- `erros.js`: `fora_da_area` → "Por enquanto o Estamos de olho funciona só em Jundiaí."
- Mapa: `maxBounds` no retângulo de Jundiaí com folga de cerca de 2 km e zoom mínimo coerente. O retângulo é só para a navegação no mapa; quem decide é o servidor.
- Tela de relatar: se o pino cair fora, o app mostra a mensagem ao enviar. Não há checagem prévia no cliente.

### Dados de teste

- Ficam em `estamos-de-olho/scripts/teste/`, com `criar.mjs` e `limpar.mjs`, e entram em `package.json` como `teste:criar` e `teste:limpar`.
- **Contas:** e-mail `@teste.local`, que é a marca de dado de teste. Seis contas: ana, bia, caio, dani, edu e fê, todas `_teste`. A senha é gerada e gravada em `scripts/teste/.contas.json`, que fica no git-ignore e nunca aparece no chat. Uma das contas é admin, sem a verificação em duas etapas cadastrada.
- **Problemas:** uns 15, em bairros diferentes de Jundiaí, cobrindo todas as categorias:
  - pendentes (um com 1 de 2 confirmações sorteadas);
  - abertos (um com "visto por" e descrições);
  - um com conserto informado aguardando confirmação;
  - resolvidos;
  - um em verificação ("talvez não esteja mais aqui");
  - um expirado.
  - Uma pergunta sorteada fica pronta para a conta dani_teste no pendente de mato alto.
- **Como o script cria:** pelas mesmas funções do app (relatar, responder etc.), para respeitar as regras. Só "volta no tempo" por SQL nas datas, para ter histórico. As contas ficam fora de observação no fim.
- **`teste:limpar`:**
  - apaga os problemas em que **todos** os relatos são de contas `@teste.local`, junto com seus relatos, eventos, sorteios, vistos e confirmações;
  - apaga as contas `@teste.local` e os pontos, selos e sinais delas;
  - não mexe em nada de outras contas;
  - mostra quantos itens apagou.
- **`teste:criar`** primeiro roda a limpeza, então rodar duas vezes não duplica nada.

## Decisões deixadas para quem constrói

- Os textos das descrições de teste e a distribuição exata pelos bairros.
- O nível de zoom mínimo do mapa.
