# Estamos de olho

## 1. O que é

Mapa colaborativo de problemas de zeladoria urbana de Jundiaí (buracos, mato alto, iluminação, lixo etc.). Um problema só aparece no mapa depois de relatado por várias pessoas diferentes e só vira "resolvido" quando várias pessoas, no local, confirmam. Projeto independente, sem vínculo com a Prefeitura.

Especificação: [`docs/superpowers/specs/2026-12-10-estamos-de-olho-design.md`](../docs/superpowers/specs/2026-12-10-estamos-de-olho-design.md).

Estrutura: `web/` (site estático: Vite, JavaScript puro, MapLibre GL, PMTiles, supabase-js) e `supabase/` (migrations, testes SQL e scripts). Interface 100% em português do Brasil.

## 2. Desenvolvimento local

Pré-requisitos: Node 20+ e Docker Desktop aberto. Os comandos do Supabase rodam a partir de `estamos-de-olho/`.

```bash
npx supabase start        # sobe o stack local (Postgres, Auth, Storage, Mailpit)
npx supabase db reset     # reaplica todas as migrations
npx supabase test db      # roda os testes SQL (pgTAP)
```

Observações:
- O Supabase CLI 3.6 usa `supabase/config.jsonc` (não `config.toml`).
- Ao final do `start`, o CLI mostra a URL da API (`http://127.0.0.1:54321`) e a chave `anon`. Copie `web/.env.example` para `web/.env` e coloque a chave local em `VITE_SUPABASE_ANON_KEY`. O `web/.env` nunca é commitado.
- O Mailpit (e-mails de login/recuperação em desenvolvimento) fica em http://127.0.0.1:54324.

Front, a partir de `estamos-de-olho/web/`:

```bash
npm install
npm run dev      # http://localhost:5173
npm test         # Vitest
npm run build    # gera web/dist
```

O service worker só é registrado no build de produção (`npm run build` + `npm run preview`), nunca no `npm run dev`. Para regenerar os ícones do PWA: `node scripts/gerar-icones.mjs`.

### Mapa-base

O mapa de fundo não vem no repositório. Os arquivos `jundiai.pmtiles`, `busca.json`, `linhas.json` e `locais.json`, de `web/public/juntos/`, foram feitos com dados do GeoJundiaí e só entram aqui com permissão por escrito da Prefeitura para redistribuir. Sem eles, o build funciona, mas o mapa abre em branco. As imagens de prova em que esse mapa aparece também ficam de fora: os documentos citam algumas que não estão no repositório.

### Dados de teste (só no computador)

Com o Supabase local rodando, a partir de `estamos-de-olho/web/`:

```bash
npm run teste:criar    # apaga os dados de teste anteriores e cria tudo de novo
npm run teste:limpar   # apaga só os dados de teste
```

- `teste:criar` cria 6 contas (`ana_teste`, `bia_teste`, `caio_teste`, `dani_teste`, `edu_teste` e `fe_teste`, todas `@teste.local`) e 15 problemas em bairros diferentes de Jundiaí: pendentes, abertos, um com conserto informado, resolvidos, um em verificação, um expirado e uma pergunta sorteada aberta para a `dani_teste`. A `ana_teste` é admin. Tudo é feito pelas mesmas funções do app; só as datas são recuadas por SQL, para ter histórico.
- A senha das contas muda a cada `teste:criar` e fica só em `scripts/teste/.contas.json`, que não vai para o git.
- `teste:limpar` apaga as contas com e-mail `@teste.local` e os problemas em que todos os relatos são delas. Um problema que também tem relato de outra conta fica; só as linhas das contas de teste saem dele. Também saem os pontos, vistos e denúncias de outras contas nos problemas criados só por contas de teste. O `teste:limpar` não recalcula o status de problemas compartilhados.
- **Trava:** os dois comandos só rodam no Supabase local (`127.0.0.1` ou `localhost`). Com qualquer outra URL eles param com "Os dados de teste só rodam no Supabase local." e não mexem em nada.

## 3. Criar o projeto no Supabase

1. Em https://supabase.com crie um projeto no plano grátis, região **South America (São Paulo)**.
2. A partir de `estamos-de-olho/`: `npx supabase login`, depois `npx supabase link --project-ref <ref-do-projeto>`.
3. `npx supabase db push` aplica as migrations no projeto remoto.
4. O `db push` já habilita o **pg_cron** (a migration faz `create extension`) e agenda a expiração diária de pendentes (03h15 em São Paulo). Confira em Database > Extensions que `pg_cron` está ativo e, se a migration não tiver conseguido habilitá-lo, ative-o ali e rode o `db push` de novo.
5. Em Project Settings > API, anote a URL e a chave `anon` para as variáveis `VITE_*`.

**Cuidado com o sal da posição aproximada.** Pendentes aparecem no mapa só como um círculo aproximado, deslocado por um sal guardado em `app.segredos` (chave `sal_centro_aproximado`), gerado pela própria migration. Nunca refaça o seed nem reinicialize o banco de produção: um novo sal move todos os círculos dos pendentes.

### Bairros

Os bairros vêm do OpenStreetMap, que tem só 1 polígono e cerca de 446 pontos de vizinhança para Jundiaí. Por isso a atribuição de bairro é **aproximada** (centro mais próximo, até 3 km). Se você tiver um GeoJSON oficial, o importador o aceita, com a fonte dos dados (`osm` ou `geojundiai`), que o painel credita no mapa. A saída vai para uma migração nova, com data depois de `20261222000555_bairros_fonte.sql`:

```bash
node supabase/scripts/importar_bairros.mjs <arquivo.geojson> <fonte> > supabase/migrations/<data>_bairros_oficiais.sql
```

**A importação soma, não substitui.** O importador só gera `insert`: não altera nem apaga os bairros que já estão no banco, e só tira nomes repetidos dentro do próprio arquivo. Como o nome não é único na tabela, um bairro que já existe fica duplicado, com outro id, e as ocorrências antigas continuam ligadas ao antigo. Ainda não há um procedimento pronto para juntar ou retirar os antigos: resolva isso antes de aplicar a migração.

Um contorno trocado à mão, sem dizer a fonte, fica com "fonte não informada". Confirme antes a permissão de usar e redistribuir os dados.

Sem argumento, ele consulta a Overpass API e gera `20261210000310_bairros_dados.sql`. Regenerar essa migration só faz sentido antes do primeiro `db push`.

## 4. Login com Google (OAuth)

1. Acesse o [Google Cloud Console](https://console.cloud.google.com) e crie (ou escolha) um projeto.
2. **APIs e serviços > Tela de consentimento OAuth**: tipo Externo, preencha nome do app, e-mail de suporte e domínio; publique o app.
3. **Credenciais > Criar credenciais > ID do cliente OAuth** e escolha o tipo **Aplicativo da Web**.
4. Em **URIs de redirecionamento autorizados**, adicione `https://<projeto>.supabase.co/auth/v1/callback`.
5. Copie o **client id** e o **client secret**.
6. No Supabase: **Authentication > Providers > Google**, ative e cole o client id e o secret.
7. No Supabase: **Authentication > URL Configuration**: defina o **Site URL** com a URL de produção do site (ex.: `https://estamos-de-olho.pages.dev`) e adicione em **Redirect URLs** a URL de produção e variações usadas (por exemplo `https://estamos-de-olho.pages.dev/**`). Sem isso, o login e a recuperação de senha redirecionam para o endereço errado.

O e-mail e o nome da conta Google ficam só no Supabase Auth; o app só mostra o apelido.

## 5. E-mail

O login por e-mail e senha e a recuperação de senha enviam mensagens. O SMTP padrão do Supabase tem limite muito baixo de envios por hora e serve só para testes. Em produção, configure um SMTP próprio (Resend, Brevo, Amazon SES etc.) em **Authentication > Emails > SMTP Settings** e ajuste o remetente.

## 6. Deploy do front no Cloudflare Pages

1. Crie um projeto no Cloudflare Pages ligado ao repositório.
2. Diretório raiz: `estamos-de-olho/web`. Comando de build: `npm run build`. Pasta de saída: `dist`.
3. Variáveis de ambiente (Production): `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_TILE_URL`, `VITE_TILE_ATTRIBUTION`.
4. Depois do primeiro deploy, volte ao Supabase e confirme o Site URL e as Redirect URLs (seção 4).

A chave `anon` é pública por desenho; a segurança vem das políticas RLS e das funções `security definer`.

## 7. Tiles do mapa

Os tiles do OpenStreetMap (`tile.openstreetmap.org`, o padrão em desenvolvimento) **não devem ser usados em produção**: a política de uso deles não permite tráfego de um app publicado. Use um provedor com chave grátis (por exemplo MapTiler ou Stadia Maps) e defina:

```
VITE_TILE_URL=https://api.maptiler.com/maps/streets-v2/256/{z}/{x}/{y}.png?key=<sua-chave>
VITE_TILE_ATTRIBUTION=© MapTiler © OpenStreetMap contributors
```

O service worker nunca guarda tiles em cache.

## 8. Administração

Para tornar alguém admin (a pessoa precisa ter entrado e escolhido apelido), no SQL Editor do Supabase:

```sql
update perfis set admin = true where apelido = 'fulano';
```

### Subir os limiares com o tempo

Os limiares `relatos_para_publicar` e `confirmacoes_para_resolver` começam em 3 e crescem com o uso. A função `admin_definir_limiar` exige uma sessão de admin (`auth.uid()`), então **não funciona colada direto no SQL Editor** (dá `nao_autenticado`). Dois caminhos que funcionam:

**(a) Pelo site, logado como admin.** O cliente `supabase` do app não fica exposto no console, então chame a API REST com o token da sessão, que o supabase-js guarda no `localStorage` (no console do navegador, na página do site):

```js
const chave = Object.keys(localStorage).find((k) => k.startsWith('sb-') && k.endsWith('-auth-token'))
const token = JSON.parse(localStorage[chave]).access_token
const r = await fetch('https://<projeto>.supabase.co/rest/v1/rpc/admin_definir_limiar', {
  method: 'POST',
  headers: { apikey: '<chave-anon>', Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({ p_chave: 'relatos_para_publicar', p_valor: 5 }),
})
console.log(r.status, await r.json()) // 200 e o número de problemas que mudaram de status
```

Repita com `confirmacoes_para_resolver` para o outro limiar. O token expira em cerca de 1 hora; se der 401, recarregue a página e tente de novo.

**(b) Pelo SQL Editor, simulando o admin numa única transação** (troque o uuid pelo `id` do admin em `perfis`):

```sql
begin;
select set_config('request.jwt.claims',
  json_build_object('sub', '<uuid-do-admin>', 'role', 'authenticated')::text, true);
select admin_definir_limiar('relatos_para_publicar', 5);
commit;
```

Aceita valores de 2 a 50 e devolve quantos problemas mudaram de status. Suba um de cada vez. Regras de transição (spec §6.3.1):

- **Só para a frente:** o valor novo vale para as próximas checagens; o que já está aberto continua aberto e o que já foi resolvido continua resolvido.
- **Pendentes** passam a precisar do limiar novo (um com 2 relatos passa a mostrar "2/5").
- **Resolução em andamento:** as confirmações já feitas continuam valendo; o ciclo passa a precisar do limiar novo.
- **Ao baixar** o limiar, pendentes e resoluções que já atingem o número novo são publicados/resolvidos na hora.
- Cada problema guarda o limiar com que foi publicado e cada ciclo o limiar com que foi resolvido.

Consultar o histórico (quem, quando, valor antigo e novo):

```sql
select chave, valor_antigo, valor_novo, alterado_por, alterado_em
from config_historico order by alterado_em desc;
```

### Limites da checagem de GPS

A checagem de presença por GPS é feita no navegador e pode ser burlada (é uma decisão de projeto). A garantia real contra abuso vem de exigir relatos e confirmações de várias contas diferentes.

## 9. Proteção contra robôs e contas em observação

### Captcha (Cloudflare Turnstile)

Os formulários de **e-mail** (criar conta, entrar e "Esqueci a senha") usam o Cloudflare Turnstile, que só aparece para a pessoa se o Cloudflare desconfiar dela. O login com Google **não** usa captcha.

1. No painel da Cloudflare, em **Turnstile**, crie um widget (grátis) para o domínio do site.
2. Ponha a **chave do site** no Cloudflare Pages, na variável `VITE_TURNSTILE_SITE_KEY`. Sem essa variável o captcha fica desligado e o script do Turnstile nem é carregado.
3. Ponha a **chave secreta** no Supabase, em **Authentication > Bot and Abuse Protection** (provider Turnstile) e ative a proteção. O Supabase passa a exigir o token do captcha nessas chamadas.
4. Em desenvolvimento, use as chaves de teste da Cloudflare (site `1x00000000000000000000AA` sempre passa; segredo `1x0000000000000000000000000000000AA`), ou deixe `VITE_TURNSTILE_SITE_KEY` vazio para desligar o captcha.

Se o captcha não carregar (sem internet, bloqueador de anúncios), o formulário mostra "Não foi possível verificar que você não é um robô. Confira sua internet e tente de novo."

### Contas em observação

Uma conta que age de forma suspeita entra em **observação**, sem aviso: para ela tudo continua funcionando como antes, mas suas contribuições deixam de contar para publicar ou resolver um problema até um admin decidir. As regras:

- **Rajada:** muitas ações em poucos minutos.
- **Confirmações em massa:** muitas confirmações de conserto no mesmo dia.
- **Grupinho:** contas que agem sempre juntas nos mesmos problemas.
- **Contas em sequência:** várias contas novas que agiram no mesmo lugar logo depois de criadas.
- **Em análise:** se só contas novas fizeram um problema chegar ao limiar (e já existe base de contas antigas), o problema fica "em análise" até uma conta antiga contribuir ou um admin decidir.

A varredura de grupinho e de contas em sequência roda a cada 15 minutos pelo pg_cron (`call app.rodar_varredura()`); rajada e confirmações em massa são checadas na hora da ação.

### Ajustar as regras

Os números ficam na tabela `config`, com chaves `obs_*`. Clientes (anon e authenticated) **não conseguem lê-las**, para não revelar as regras. Altere pelo SQL Editor, como `postgres`:

```sql
update public.config set valor = 6 where chave = 'obs_rajada_acoes';
```

| Chave | Padrão | O que faz |
|---|---|---|
| `obs_rajada_acoes` | 5 | Ações (relatos, confirmações etc.) dentro da janela que disparam a regra de rajada |
| `obs_rajada_minutos` | 3 | Tamanho da janela da rajada, em minutos |
| `obs_confirmacoes_dia` | 5 | Confirmações de conserto no mesmo dia que disparam a regra de confirmações em massa |
| `obs_conta_nova_dias` | 7 | Idade (em dias) até a qual uma conta é "nova"; `0` desliga a regra de problemas em análise |
| `obs_base_contas_antigas` | 30 | Quantas contas antigas precisam existir para a regra de contas novas valer |
| `obs_grupo_problemas` | 3 | Problemas em que duas contas agem juntas para formar um grupinho |
| `obs_grupo_minutos` | 10 | Diferença máxima de tempo, em minutos, entre as ações de um grupinho |
| `obs_seq_contas` | 3 | Contas criadas em sequência que agiram no mesmo problema para disparar a regra |
| `obs_seq_minutos` | 10 | Na regra de contas em sequência: diferença máxima, em minutos, entre a criação da primeira conta da sequência e a das outras (as contribuições no mesmo problema precisam cair numa janela de 24 h) |
| `obs_janela_dias` | 30 | Quantos dias para trás a varredura olha |

### Painel de administração

Quem é admin (seção 8) acessa `#/admin` no site, e o endereço abre o painel novo (`admin.html`), com a mesma sessão. Sem sessão, abre a entrada do painel. As contas em observação e os problemas em análise ficam em **Moderação**.

A tela anterior continua em `#/admin?antigo`, só por enquanto: ela sai no lote 09 do painel, quando as métricas das perguntas passarem para ele. Ela mostra:

- **Contas em observação**, com o motivo de cada uma (regra e há quanto tempo). Cada conta tem os botões **Liberar** (volta ao normal) e **Banir**, ambos com confirmação.
- **Problemas em análise**, com **Publicar** ou **Resolver** (aceita) e **Recusar**.

Na tela anterior, quem não é admin vê apenas "Esta página é só para administradores." Digitar um desses endereços não dá acesso a nada: cada função de administração confere no banco se quem chama é admin.

## 9.1. Segurança das contas

### Verificação em duas etapas dos admins

Toda função de administração exige, além do login, um código de 6 dígitos de um aplicativo autenticador (Google Authenticator, Microsoft Authenticator etc.). Quem roubar só a senha de um admin não consegue fazer nada.

- No primeiro acesso ao painel (`#/admin`), a tela mostra um QR code para cadastrar o aplicativo. Nos acessos seguintes, pede só o código.
- No Supabase de produção, confirme em **Authentication > Multi-Factor** que **TOTP** está ativado.
- **Perdeu o celular?** Outro admin, ou o dono pelo SQL Editor, apaga o fator. Na próxima vez, a pessoa cadastra de novo:

```sql
delete from auth.mfa_factors where user_id = (select id from perfis where apelido = 'fulano');
```

- **Emergência** (nenhum admin consegue entrar): `update config set valor = 0 where chave = 'admin_exige_mfa';` desliga a exigência. Volte para 1 assim que resolver.

### Senhas

No Supabase de produção, em **Authentication > Providers > Email** (e **Policies**), configure os mesmos valores do ambiente local:

- **Minimum password length:** 8.
- **Password requirements:** letras e números (`letters_digits`).
- **Secure password change:** ligado. Quem está logado há mais de 24 horas precisa confirmar por e-mail antes de trocar a senha. Assim, quem pegar um celular desbloqueado com o app aberto não troca a senha do dono.

Contas antigas com senha curta continuam entrando; a regra vale para senhas novas.

### Cabeçalhos do site

- O build põe no `index.html` uma política de segurança de conteúdo (CSP), gerada por `web/src/csp.js` a partir das variáveis `VITE_*`. Ela só deixa rodar scripts do próprio site e do Turnstile, e só deixa falar com o Supabase.
- O arquivo `web/public/_headers` vale no Cloudflare Pages. Ele impede abrir o site dentro de outra página (golpe do clique escondido), restringe câmera e localização ao próprio site e força HTTPS.
- Se trocar o provedor de tiles ou de captcha, rode `npm run build` e confira no console do navegador se nada foi bloqueado.

## 10. Plano grátis do Supabase

Projetos no plano grátis são **pausados após 7 dias sem atividade**. Para reativar, abra o painel do projeto e clique em **Restore project**; os dados são mantidos por um período após a pausa, mas o site fica fora do ar enquanto isso. Uma visita ou consulta periódica evita a pausa.

## 11. Fontes e licenças

- Mapa e bairros: © colaboradores do [OpenStreetMap](https://www.openstreetmap.org/copyright), licença ODbL. A delimitação dos bairros é aproximada.
- Tiles: conforme o provedor escolhido (veja a atribuição em `VITE_TILE_ATTRIBUTION`).
- Biblioteca de mapas: [MapLibre GL JS](https://maplibre.org) (BSD-3-Clause) e [PMTiles](https://github.com/protomaps/PMTiles) (BSD-3-Clause).
