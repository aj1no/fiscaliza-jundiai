# Estamos de olho

## 1. O que é

Mapa colaborativo de problemas de zeladoria urbana de Jundiaí (buracos, mato alto, iluminação, lixo etc.). Um problema só aparece no mapa depois de relatado por várias pessoas diferentes e só vira "resolvido" quando várias pessoas, no local, confirmam. Projeto independente, sem vínculo com a Prefeitura.

Especificação: [`docs/superpowers/specs/2026-12-10-estamos-de-olho-design.md`](../docs/superpowers/specs/2026-12-10-estamos-de-olho-design.md).

Estrutura: `web/` (site estático: Vite, JavaScript puro, Leaflet, supabase-js) e `supabase/` (migrations, testes SQL e scripts). Interface 100% em português do Brasil.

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

## 3. Criar o projeto no Supabase

1. Em https://supabase.com crie um projeto no plano grátis, região **South America (São Paulo)**.
2. A partir de `estamos-de-olho/`: `npx supabase login`, depois `npx supabase link --project-ref <ref-do-projeto>`.
3. `npx supabase db push` aplica as migrations no projeto remoto.
4. O `db push` já habilita o **pg_cron** (a migration faz `create extension`) e agenda a expiração diária de pendentes (03h15 em São Paulo). Confira em Database > Extensions que `pg_cron` está ativo e, se a migration não tiver conseguido habilitá-lo, ative-o ali e rode o `db push` de novo.
5. Em Project Settings > API, anote a URL e a chave `anon` para as variáveis `VITE_*`.

**Cuidado com o sal da posição aproximada.** Pendentes aparecem no mapa só como um círculo aproximado, deslocado por um sal guardado em `app.segredos` (chave `sal_centro_aproximado`), gerado pela própria migration. Nunca refaça o seed nem reinicialize o banco de produção: um novo sal move todos os círculos dos pendentes.

### Bairros

Os bairros vêm do OpenStreetMap, que tem só 1 polígono e cerca de 446 pontos de vizinhança para Jundiaí. Por isso a atribuição de bairro é **aproximada** (centro mais próximo, até 3 km). Se você tiver um GeoJSON oficial, o importador o aceita como primeiro argumento:

```bash
node supabase/scripts/importar_bairros.mjs <arquivo.geojson> > supabase/migrations/20261210000310_bairros_dados.sql
```

Sem argumento, ele consulta a Overpass API. Regenerar essa migration só faz sentido antes do primeiro `db push`.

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

## 9. Plano grátis do Supabase

Projetos no plano grátis são **pausados após 7 dias sem atividade**. Para reativar, abra o painel do projeto e clique em **Restore project**; os dados são mantidos por um período após a pausa, mas o site fica fora do ar enquanto isso. Uma visita ou consulta periódica evita a pausa.

## 10. Fontes e licenças

- Mapa e bairros: © colaboradores do [OpenStreetMap](https://www.openstreetmap.org/copyright), licença ODbL. A delimitação dos bairros é aproximada.
- Tiles: conforme o provedor escolhido (veja a atribuição em `VITE_TILE_ATTRIBUTION`).
- Biblioteca de mapas: [Leaflet](https://leafletjs.com) (BSD-2-Clause).
