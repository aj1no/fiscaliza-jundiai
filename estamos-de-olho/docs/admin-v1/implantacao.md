# Admin V1 · Implantação

Nada aqui foi executado fora do computador de desenvolvimento. Cada passo que toca o banco remoto, o site ou o GitHub pede a autorização do proprietário.

## Antes de começar

- **Cópia de segurança do banco remoto**, testada, antes da primeira migração.
- **Mapa da Prefeitura:** `jundiai.pmtiles`, `busca.json`, `linhas.json` e `locais.json` não estão no repositório. Publicar o mapa pede permissão por escrito da Prefeitura. Sem os arquivos, o mapa abre em branco, no app e no painel.
- **Licenças do que vem dentro do ExcelJS:** completar a lista antes de publicar (`pendencias.md`, lote 08).
- **Segunda etapa:** no Supabase de produção, confirmar TOTP ligado em Authentication > Multi-Factor.
- **Horário:** de madrugada, com pouco uso. Três migrações travam tabelas em uso enquanto rodam: `…0110` reescreve todas as ocorrências, para dar o número de protocolo; `…0520` e `…1100` criam índices.

## 1. Banco

- São 32 migrações, de `20261222000100_admin_modelo` a `20261222001120_admin_ajustes_finais`, depois das que já existem. A ordem é a do nome do arquivo, e `supabase db push` a segue. Nenhuma pode ser pulada.
- Elas acrescentam tabelas no schema `app`, funções, e colunas em `problemas`, `bairros` e `sinais_suspeita`. Nenhuma muda os valores que já estão em `config`.
- A primeira transforma cada conta com `perfis.admin = true` em membro da equipe, com o perfil Gestão. **Ninguém vira proprietário sozinho:** isso é o passo 2.
- **Não fazer:** `supabase db reset`, rodar a semente (`seed`), rodar os scripts de `scripts/teste` ou `scripts/admin-v1`, gravar valores de `config` por cima dos que estão em uso, ou ligar `app.agora_teste`.

### Voltar atrás

Cada migração tem um arquivo de mesmo nome em `supabase/reversao/`. Rode do mais novo para o mais antigo. O caminho inteiro, de ida e volta, foi provado na pilha descartável (`npm run admin-v1:reversao`). **A reversão desfaz as estruturas e leva junto o que foi gravado nelas:** equipe, histórico, notas e penalidades. Depois de o painel entrar em uso, prefira consertar com uma migração nova; se for preciso voltar, parta da cópia de segurança.

- Ponha antes o site anterior no ar: o painel novo pede funções que vão sumir.
- Os arquivos de reversão não mexem no registro de migrações. Depois deles, rode `supabase migration repair --status reverted <versões desfeitas>`; sem isso, o próximo `db push` acha que elas ainda estão no banco e as pula.

## 2. Proprietário

A pessoa precisa já ter entrado no app uma vez. No SQL Editor:

```sql
select app.definir_proprietario('<e-mail da conta>');
```

- Repetir o comando não muda nada. Se der `nao_encontrado`, não existe conta com esse e-mail.
- Só o proprietário cadastra a equipe, vê o histórico e usa "Ver como". Não há envio de convite: a pessoa cadastrada entra com aquele e-mail e abre `/admin.html`; o acesso é ligado nessa primeira visita. Entrar só no app do morador não liga nada.
- **Painel sem proprietário:** acontece se a conta do único dono for apagada direto no painel do Supabase. O mesmo comando, com outra conta, resolve. Pelo app e pelo painel o último dono não consegue sair.

## 3. Site

- `npm run build` com as variáveis `VITE_*` de produção, e depois `npm run admin-v1:sem-atalhos`, que reprova se houver atalho de simulação ou chave de serviço no que vai ao ar.
- **Banco antes do site.** O painel novo pede funções que só existem depois das migrações. A exportação detalhada de ocorrências, por exemplo, falha sem a `…1120`.
- O painel fica em `/admin.html`. `#/admin` continua valendo e leva até ele.
- **`sw.js` sem cache:** `web/public/_headers` já pede `no-cache`, para Cloudflare Pages e Netlify. Em outra hospedagem, configure à mão. Confira no endereço publicado: `curl -I https://<site>/sw.js`.
- A prévia e o domínio final precisam estar em Authentication > URL Configuration.

## 4. Conferência no ar

1. Entrar com o proprietário e cadastrar a segunda etapa.
2. Abrir as 12 telas. Números, mapa e fotos aparecem.
3. Entrar com uma conta de morador: `/admin.html` mostra só a entrada, sem dado nenhum.
4. Baixar um CSV, um Excel e um PDF, e abrir nos programas de uso. Aqui eles foram conferidos por leitores automáticos, não no Microsoft Excel nem num leitor de PDF instalado.
5. No SQL Editor, `select jobname, schedule, active from cron.job order by 1;` mostra 8 tarefas ativas.
6. Cadastrar uma segunda pessoa de confiança como membro.

## Operação

- **Celular perdido, na equipe (D20).** Confirme antes, por outro meio, que é a própria pessoa quem pede. Depois, **nesta ordem**: apagar só o fator deixaria quem está com o celular, com a conta aberta, cadastrar o próprio autenticador.
  1. Desative a pessoa em Administradores. Vale na hora. O proprietário não pode ser desativado: no caso dele, comece pelo passo 2 e faça os seguintes sem demora.
  2. A pessoa troca a senha. Se entra com o Google, encerra o acesso daquele aparelho na conta Google.
  3. No SQL Editor, apague as sessões e o fator juntos:

     ```sql
     begin;
     delete from auth.sessions where user_id = (select id from auth.users where email = '<e-mail>');
     delete from auth.mfa_factors where user_id = (select id from auth.users where email = '<e-mail>');
     commit;
     ```

  4. Espere vencer o acesso já emitido (1 hora, no padrão do Supabase) e reative a pessoa. Ela entra de novo e cadastra o autenticador novo.

  Os passos saíram da leitura do código; não foram ensaiados num Supabase de produção.
- **Membro que excluiu a própria conta e voltou com o mesmo e-mail:** a tela recusa o cadastro, porque o antigo continua com aquele e-mail. Com a conta nova já criada, rode no SQL Editor `update public.perfis set admin = true where id = '<id da conta nova>';`. O cadastro antigo é religado e fica ativo; confira as permissões em Administradores.
- **Banimento muito grande:** uma conta que derrube cerca de 2 mil consertos leva de 4 a 6 s, e o limite é 8 s. Faça fora do horário de movimento. Enquanto roda:
  - quem relata ou confirma conserto nas mesmas ocorrências espera;
  - quem relata outra ocorrência da mesma categoria também pode esperar;
  - se passar de 8 s, a pessoa vê "Algo deu errado. Tente novamente.", nada é gravado, e dá para repetir.
- **Reversão de um banimento desse tamanho** chegou a 7,4 s numa medida. Se passar de 8 s, é desfeita inteira, e dá para tentar de novo.
- **Medir de novo** quando passar de 50 mil ocorrências ou 12 mil contas (`provas/explain/resumo.md`). Os tempos são do computador de desenvolvimento.

## Lançamento do Juntos de Olho

- Pôr no site principal do Fiscaliza Jundiaí o link para o Juntos de Olho, como o proprietário pediu. O link contrário já está em Sobre.
