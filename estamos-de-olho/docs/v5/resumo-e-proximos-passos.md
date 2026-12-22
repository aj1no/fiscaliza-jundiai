# Juntos de Olho: o que foi feito e próximos passos

Atualizado em 22/12/2026. Branch `feat/app-simples`.

## Situação em uma frase

O app tem a versão visual final aprovada, integrada ao banco, testada e revisada. Os textos passaram por uma auditoria para nunca dizerem algo falso.

Tudo está só no seu computador. São **95 commits** que ainda não foram para o GitHub, e o banco remoto não foi tocado. Nada é publicado sem o seu "Sim, manda".

---

## 1. O que foi feito

### 1.1 Antes do kit final (até 17/12)

Esta fase reuniu:
- o app simples com mapa de Jundiaí, relatos, confirmações, sorteio de quem valida, contestação e reabertura;
- contas de teste e dados sintéticos só de Jundiaí;
- a observação de contas suspeitas e a administração com código no celular;
- a v5 visual, com os pinos que você desenhou, a página Eu, os emblemas e os ajustes que vieram do Codex.

### 1.2 Kit final: 11 lotes (18 a 21/12)

| Lote | O que entrou |
|---|---|
| 1 | Navegação e cabeçalhos do kit: ícone do perfil, chamada com seta e o fim da aba Números. |
| 2 | Os números da cidade abrem na própria tela inicial, em "Ver detalhes". `#/numeros` e `#/ranking` levam para lá. |
| 3 | Sobre o projeto: licenças e créditos gerados no build, assinatura "by: Aj1no · since 2026" e a retirada do `leaflet`. |
| 4 | Presença: o servidor recusa GPS com margem acima de 100 m, e o aparelho recusa leitura com mais de 30 s. Os limites ficam na configuração. |
| 5 | Emblemas calculados no servidor: 13 emblemas com níveis menta, prata e ouro, e metas que você pode ajustar numa tabela. |
| 6 | Perfil público com os emblemas e o exemplo do Rodolfo (71 relatos, 45 resolvidos, 8 de 13 emblemas). |
| 7 | Página Eu: relatos, destaques, próxima conquista e minha conta. |
| 8 | Coleção de emblemas, ficha com os degraus de cada emblema e perfil público. |
| 9 | Comemoração automática quando a pessoa sobe de nível, sem repetir e sem atrapalhar o envio de relatos nem a pergunta do sorteio. |
| 10 | Imagem para os Stories (1080×1920), com prévia, salvar e compartilhar. |
| 11 | Prova final contra as suas 18 capturas e relatório (`docs/v5/final.md`). |

Depois disso, uma revisão do branch inteiro aprovou o trabalho e pediu alguns ajustes, que foram feitos: o banco foi recriado do zero e passou nos testes, a prévia dos Stories fecha ao trocar de conta e uma função antiga sem uso foi retirada.

### 1.3 Suas decisões de texto (21/12)

- **Sobre o Juntos de Olho:** fica como página própria.
- **Quem completou tudo vê** "Parabéns! Você alcançou o nível máximo em todos os emblemas!".
- **Filtro e perfil sem emblemas:** "Nenhum emblema nesta situação." e "Nenhum emblema conquistado ainda.".
- **Depois de atualizar a posição:** "Localização atualizada. Toque em enviar.".
- **Singular e plural** certos em todas as telas e no leitor de tela, e números grandes com ponto (1.234).
- **"Emblema" no lugar de "selo"** em todo texto visível. Os nomes internos do código e do banco ficaram como estavam.

### 1.4 Pendências técnicas resolvidas (21 e 22/12)

- **Conflito de reabertura simultânea:** primeiro foi reproduzido, depois corrigido. Agora os emblemas são recalculados uma vez só, no fim de cada operação.
- **Teste de troca de tipo de ponto:** criado.
- **Situações difíceis:** a prova `v5:estados` cobre rede lenta (400 kbps), sem internet e a volta da conexão, rotas antigas, área segura do celular, o número 1.234 e apelido longo com acento.
- **Fluxo com várias contas:** a prova `v5:fluxo` cobre:
  - o visitante bloqueado;
  - um relato e o "Eu também vi", inclusive a tentativa repetida;
  - a validação, a resolução e a reabertura;
  - o "Quero avisar a prefeitura", conferindo que ele não grava nada no servidor.

### 1.5 Auditoria de veracidade (22/12)

Cada texto que afirma uma regra foi comparado com o que o servidor realmente faz.

- **Corrigidas, com o seu aval:** 5 frases falsas e 28 incompletas ou dependentes da configuração. O registro item por item está em `docs/v5/final/auditoria-textos.md`.
- **As mais importantes:**
  - a privacidade agora diz que o servidor guarda perto de quais problemas a pessoa passou;
  - o "Como funciona" explica os dois caminhos até "resolvido" e que os limites podem mudar;
  - "Conta verificada" virou "Conta com muitos relatos publicados";
  - "Excluir minha conta" diz exatamente o que é apagado;
  - "150 m" e "100 m" passaram a vir da configuração;
  - o botão "Voltou a acontecer aqui" some depois do prazo de reabertura.

---

## 2. Como está a conferência hoje

| Conferência | Resultado |
|---|---|
| Testes do banco (banco recriado do zero) | 1442, todos passando |
| Testes do app | 768, todos passando |
| Build | sai limpo |
| Arquivos do kit iguais ao original | 104 (17 + 87) |
| Comparação com as suas capturas (`v5:final`) | 269 verificações, 0 falhas |
| Situações difíceis (`v5:estados`) | 40 verificações, 0 falhas |
| Fluxo com várias contas (`v5:fluxo`) | 27 verificações, 0 falhas |
| Revisões independentes | todas aprovadas |

Algumas telas mudaram um pouco de tamanho porque os textos aprovados ficaram mais longos. Cada diferença tem o motivo escrito em `scripts/v5/comparar-explicacoes.json` e `scripts/v5/comparar-final-explicacoes.json`.

---

## 3. Próximos passos

### 3.1 Antes de publicar (precisam de você)

1. **Testar num celular de verdade:**
   - compartilhar nos Stories;
   - o teclado virtual;
   - responder uma pergunta do sorteio. No GPS simulado, essa resposta travou esperando uma posição nova.
2. **Conferir os canais da Prefeitura:** telefones, horários, o WhatsApp, a DAE e a CPFL. O próprio código pede para reconferir o número do WhatsApp.
3. **Termos de uso dos dados da prefeitura:** confirmar que o projeto pode redistribuir os dados municipais.
4. **Mapa contra a fonte oficial:** conferir os cruzamentos de 7 lugares nos zooms 13, 15 e 17 com o GeoJundiaí.
5. **Autorizar a publicação.** Nada vai sem o seu "Sim, manda". Na hora, o app novo e as mudanças do banco precisam sair juntos, porque um app antigo guardado no celular tem os relatos recusados até atualizar.

### 3.2 Antes de crescer

- **Mudar as metas dos emblemas** recalcula todo mundo de uma vez. Com alguns milhares de usuários, isso falha. É preciso passar a recalcular em partes antes de chegar lá; enquanto isso, mude as metas fora do horário de pico.
- **Limpeza de fotos:** hoje depende de alguém rodar `supabase/snippets/limpar.mjs` à mão. Vale virar uma tarefa automática.

### 3.3 Pequenos ajustes ainda abertos

- **Fotos de contas excluídas:** ainda aparecem na lista do detalhe, mas a imagem não carrega.
- **Concordância na festa:** "Você fez 10 confirmações em 3 semanas diferentes de consertos no mapa" não é falsa, mas está mal construída.
- **`#/acompanhar`:** esse endereço nunca existiu e cai no mapa. Se você quiser um atalho para "Meus relatos", é uma linha.

### 3.4 Painel administrativo

Está sendo feito à parte e vai chegar com um kit próprio. Nada dele foi começado aqui. As funções de administração que já existem no banco continuam como estão.

---

## 4. Documentos para consulta

- `docs/v5/final.md`: relatório completo da integração, com comandos e resultados.
- `docs/v5/final/pendencias.md`: as pendências que continuam.
- `docs/v5/final/auditoria-textos.md`: auditoria de veracidade, item por item.
- `docs/v5/final/lado/`: imagens lado a lado (kit à esquerda, app à direita).
- `docs/superpowers/plans/2026-12-18-v5-final.md`: o plano dos 11 lotes.
