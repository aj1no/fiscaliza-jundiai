# Lote C: fotos privadas, moderação e envio recuperável

Itens 06 e 07 do plano de correções do dono. Aprovado em 16/12/2026, com retenção de 24 horas para foto sem relato e 30 dias para as demais.

## Por quê

- **06.**
  - O bucket `fotos` é público, e o caminho leva o id da conta (`<uid>/<uuid>.jpg`). Esse caminho aparece no `detalhe_problema`.
  - Ocultar um relato não impede abrir o endereço da foto. Fotos de pendentes, expirados e órfãs continuam abertas, e nada é apagado.
  - `denunciar` grava a denúncia, mas o admin não tem fila para vê-la.
- **07.**
  - Dá para enviar com a foto ainda em preparo.
  - Quando a pessoa troca de foto, um preparo antigo pode chegar por último e ganhar.
  - A foto pode passar de 2 MiB mesmo depois da segunda compressão.
  - O upload seguido de uma falha deixa a foto órfã, e a nova tentativa sobe a foto de novo.

## Decisões

### Acesso (sem servidor extra nem chave no app)

- **Bucket.** O bucket `fotos` passa a ser privado. O limite de 2 MiB e o formato `image/jpeg` continuam.
- **Leitura.**
  - O app pede URLs assinadas em lote (`createSignedUrls`), válidas por **600 s**.
  - O Storage só assina quando a política de leitura permite. A política chama `public.foto_legivel(name)`, uma função `security definer` que devolve só um booleano.
  - É verdadeiro quando:
    - um relato não oculto aponta para o arquivo;
    - o problema está `aberto` ou `resolvido`;
    - o autor é visível ao chamador (`app.visivel_ao_chamador`).
  - Admin com segundo fator também pode ler, para a moderação.
- **Ocultar.** Nenhuma assinatura nova é emitida para a foto. A que já foi emitida vale até vencer, no máximo 10 minutos. Cópias já baixadas não são apagadas, e o app não promete isso.
- **Caminho opaco.**
  - Os novos envios vão para `<uuid>.jpg`, na raiz do bucket, e a dona do arquivo fica só em `storage.objects.owner_id`.
  - A política de envio aceita só esse formato, com no máximo **20 fotos por conta em 24 horas** (`config.fotos_por_dia`), em `public.foto_envio_permitido(name)`.
  - A política antiga, por pasta da conta, é removida. Um app antigo deixa de conseguir enviar foto, mas ainda envia sem ela.
- **`relatar`.**
  - Aceita `p_foto_path` só no formato novo.
  - Exige um objeto no bucket com esse nome, `owner_id` igual ao chamador e enviado há menos de 24 horas. Senão dá `foto_invalida`.
  - Se um relato já usa o arquivo, dá `ja_relatou`. Como o dono foi conferido antes, esse relato é de quem chama: é o mesmo envio repetido depois de uma resposta perdida, e o app trata como sucesso.
  - Todo o resto de `relatar` fica igual.
- **Fotos antigas.** Ninguém apaga nem move as fotos com caminho antigo. Elas seguem a mesma política de leitura. A entrega traz `estamos-de-olho/scripts/fotos/inventario.sql`, uma consulta só de leitura (`begin read only; ... rollback;`) para inventariar o banco hospedado. Ela devolve:
  - quantidade e bytes dos objetos no formato antigo (`^[0-9a-f-]{36}/`) e no novo;
  - os relatos com foto de caminho antigo, por estado do problema, `oculto` e autor `excluido`;
  - os relatos cujo `foto_path` não tem objeto no bucket.

### Retenção e limpeza

- **Foto sem relato:** apagável depois de 24 horas do envio.
- **Relato oculto, problema expirado ou conta excluída:** a foto deixa de ser servida na hora. Fica apagável 30 dias depois da primeira vez que a limpeza a viu nesse estado. Isso fica registrado em `public.fotos_retencao(path, motivo, desde)`.
- **Prévia e limpeza.**
  - `public.fotos_para_limpar()`, só para `service_role`, devolve `path`, `bytes`, `motivo` e `apagavel`.
  - O script `npm run fotos:limpar` mostra a prévia, com total e tamanho.
  - Com `-- --apagar`, apaga pela API do Storage só o que é apagável.
  - O script recusa hosts que não sejam locais, a não ser com `--permitir-remoto`. Nesta tarefa ele só roda no local.
- **Metadados.** O app recodifica a foto e, com isso, tira o EXIF. Um envio feito por fora do app não passa por isso, e sem custo não há onde reprocessar. O risco fica registrado.

### Denúncias

- A tabela `denuncias` ganha:
  - `decisao` (`ocultado` ou `dispensado`, ou null enquanto aberta);
  - `decidido_em`;
  - `decidido_por`.
- `admin_listar_denuncias()`, que exige admin com segundo fator, agrupa as denúncias abertas por relato, deixa de fora os relatos já ocultos e traz no máximo 50 (os de denúncia mais recente). Devolve:
  - `relato_id`, `problema_id`, `categoria`, `descricao` e `foto_path`;
  - `quantidade`;
  - os últimos 5 motivos;
  - `primeira` e `ultima`.
- `admin_decidir_denuncia(p_relato_id, p_decisao)`, com `'ocultar'` ou `'dispensar'`, trava a linha do relato antes de conferir as denúncias abertas:
  - ocultar faz o mesmo que `admin_ocultar_relato`;
  - as duas opções fecham todas as denúncias abertas daquele relato.
- A tela de admin ganha a seção "Denúncias", com a foto (URL assinada), a descrição, os motivos, a quantidade, as datas e os botões "Ocultar" e "Dispensar".
  - As fotos são assinadas numa só chamada (`urlsAssinadas`). As outras seções aparecem antes; a de denúncias é preenchida quando a assinatura volta.
  - "Ocultar" pede confirmação antes.

### Envio (07)

- **Enquanto a foto é preparada,** "Enviar" fica desabilitado e aparece "Preparando a foto...". "Enviar sem foto" continua disponível. Sem foto e sem preparo, "Enviar relato" fica escondido.
- **Enquanto envia,** "Tirar foto" e "Remover foto" ficam desabilitados. Voltam quando o envio termina com erro.
- **Upload.** Vai com `cacheControl: '600'`. Qualquer erro do Storage vira `foto_nao_enviada` ("Não foi possível enviar a foto. Tente de novo ou remova a foto e envie sem ela.").
- **Preparo antigo.** Trocar de foto, remover ou sair da tela descarta o resultado de um preparo anterior, com um contador.
- **Foto grande.** Se depois da qualidade 0.6 a foto ainda passar de 2 MiB, ela é refeita com o lado maior de 960 px. Se ainda passar, aparece "A foto ficou grande demais. Escolha outra ou envie sem foto.".
- **Nova tentativa.**
  - A foto que já subiu é guardada no estado e reaproveitada, sem novo upload.
  - Trocar ou remover a foto esquece o caminho.
  - Uma resposta perdida, seguida de novo envio, cai em `ja_relatou` e é tratada como sucesso, como já acontece hoje.
  - Se o caminho reaproveitado passou do prazo e `relatar` dá `foto_invalida`, o app esquece o caminho, sobe a foto de novo e tenta mais uma vez. Só uma vez.
- **Erro recuperável.** Texto e foto ficam na memória. A URL temporária da prévia é liberada ao sair. O service worker já não guarda nada do Supabase, e isso continua.

## Aceite

- Por HTTP, no Storage local:
  - visitante sem login recebe a foto de um aberto;
  - não recebe a de um pendente, de um relato ocultado nem a de uma órfã;
  - a resposta tem cache de no máximo 600 s, e uma URL vencida não abre;
  - depois de ocultar, uma nova assinatura falha, e a URL emitida antes segue abrindo até vencer;
  - o endereço público antigo não abre;
  - um upload numa pasta com id de conta é recusado;
  - o 21º upload do dia é recusado.
- Uma ação cria no máximo um relato, e dá para terminar sem foto.

## Riscos registrados

- **Nomes listáveis.** Visitante sem login consegue listar em lote os nomes das fotos que ele pode ler. As fotos antigas têm o id da conta no nome, tanto na listagem quanto em `detalhe_problema.fotos[].path`. O `inventario.sql` mede quantas são.
- **EXIF.** O app recodifica a foto e tira o EXIF. Um envio feito por fora do app, direto na API do Storage, mantém o EXIF.
- **Cota de envio.** O limite de 20 fotos em 24 horas conta os objetos na hora do envio. Envios simultâneos da mesma conta podem passar um pouco do limite.
- **Arquivo em dois relatos.** Não há índice único em `relatos.foto_path`. `relatar` recusa o reuso sob a trava da conta, mas o índice único só entra depois de conferir no banco hospedado que não há duplicados.
- **URL já emitida.** Uma URL assinada antes de ocultar o relato continua abrindo até vencer, em no máximo 10 minutos. O `teste:fotos` documenta essa janela.

## Fora do escopo

- Reprocessar a foto num servidor.
- Copiar fotos no ambiente hospedado.
- Revogar na hora uma URL já emitida.
