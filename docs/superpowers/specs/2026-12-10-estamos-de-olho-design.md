# Estamos de olho — design

> Nome anterior: "Tem Buraco Aí?" (spec de 2026-12-05). Renomeado em 2026-12-10 pelo dono.
> Pasta do projeto: `estamos-de-olho/`. Título no app: **Estamos de olho**.
> Design e protótipo (https://claude.ai/artifact/J5R6yGe7ztwwa5YnGy2UqQ) aprovados pelo dono em 2026-12-10.

## 1. Intenção e porquê

Mapa colaborativo e público de problemas de zeladoria urbana de Jundiaí/SP
(buraco, mato alto, iluminação, lixo/entulho etc.), no espírito do Waze.

O objetivo é **pressão pública sobre a prefeitura**, não ser um canal oficial
de chamados. O mapa mostra problemas confirmados pela comunidade, há quanto
tempo estão abertos e quanto tempo a cidade leva para resolvê-los, por bairro e
por categoria. Esse dado precisa ser confiável para virar argumento (post,
matéria, cobrança de vereador), por isso nada vai a público com um único relato.

Projeto independente de interesse cidadão, sem vínculo com a Prefeitura, como o
Fiscaliza Jundiaí.

## 2. Metas, não-metas, anti-metas

**Metas**
- Qualquer pessoa vê o mapa de problemas confirmados sem login.
- Usuário logado (Google ou e-mail/senha) relata problemas com localização e foto opcional.
- Um problema só fica público com relatos de 3 pessoas diferentes; só vira resolvido com 3 confirmações de resolução.
- Contador de dias em aberto bem visível; tempo de resolução registrado.
- Ranking de bairros/categorias e ranking de cidadãos; selos e status de verificado.
- Hospedagem com custo ~zero no início.

**Não-metas (agora)**
- Enviar chamados à prefeitura / integrar com 156 ou Colab.
- Apps nativos em loja (Apple/Google). É um site responsivo instalável (PWA).
- Outras cidades além de Jundiaí.
- Painel de moderação elaborado (ver §9).
- Notificações push.

**Anti-metas (seria fracasso mesmo funcionando)**
- Mapa poluído por trote/spam ou por uma única pessoa.
- Alguém conseguir "zerar" problemas marcando-os resolvidos sozinho.
- Expor nome, e-mail ou localização de casa de quem relata.
- Ficar caro ou trabalhoso de manter a ponto de ser abandonado.

## 3. Abordagens consideradas

| Abordagem | Prós | Contras | Decisão |
|---|---|---|---|
| **A. Supabase + site estático** | Auth Google/e-mail pronta e segura (confirmação, reset de senha); Postgres+PostGIS para consultas por distância; Storage para fotos; regras no banco (RLS + funções); custo R$ 0; sem servidor | Dependência do Supabase; plano grátis pausa o projeto após 7 dias sem atividade | **Escolhida pelo usuário** |
| B. FastAPI + SQLite em VPS | Controle total, mesma linguagem do Fiscaliza | Escrever OAuth, e-mail e reset do zero; VPS ~R$30/mês; backups por conta própria | Descartada |
| C. Firebase | Auth fácil | Consultas geográficas e agregações (ranking por bairro) desajeitadas no Firestore | Descartada |
| Reusar stack do Fiscaliza (Postgres+Redis+Celery, 5 containers) | Já existe | Oposto de leve | Descartada |

## 4. Restrições

- Leve para hospedar: front estático (Cloudflare Pages/Netlify/GitHub Pages) + Supabase plano grátis.
- Código numa pasta nova `estamos-de-olho/` neste repositório, independente do backend Python existente.
- Mobile-first: a maior parte do uso é na rua, pelo celular.
- Interface em português do Brasil.
- LGPD: dados pessoais mínimos; apelido público; e-mail nunca exposto.
- Tiles do mapa: OpenStreetMap tem política de uso que não admite tráfego pesado; o provedor de tiles deve ser trocável por configuração.

## 5. Decisões do usuário

1. Propósito: mapa público de pressão, com status "resolvido".
2. Login com Google e cadastro por e-mail/senha.
3. Problema só vai a público após relatos de várias pessoas (3).
4. Resolução pelo mesmo mecanismo: 3 pessoas diferentes confirmam resolvido; se voltar, reabre.
5. Selos e verificação para quem mais contribui.
6. "Eu também vi": um toque, **não vale como validação**, apenas mostra que o problema está lá.
7. Contestar resolução: botão próprio "Ainda não foi resolvido", só no local, zera confirmações de resolução pendentes (opção A).
8. Abordagem A (Supabase + site estático).
9. Nome do app: **Estamos de olho** (pasta `estamos-de-olho/`).
10. Os limiares de publicar e de resolver começam em 3 e podem ser aumentados pelo admin com o tempo (§6.3.1).

## 6. Conceitos e regras

### 6.1 Entidades
- **Usuário (perfil)**: apelido público (único), data de cadastro, pontos, selos, flag verificado. E-mail fica só no Supabase Auth.
- **Problema**: categoria, localização (ponto), bairro, status, datas (criado, publicado, resolvido, reaberto), contadores. Agrupa relatos.
- **Relato**: um usuário afirmando "há este problema aqui". Categoria, localização do relato, descrição opcional, foto opcional. Pertence a um problema.
- **Confirmação de resolução**: um usuário afirmando "isto foi resolvido".
- **"Eu também vi"**: sinal leve de um usuário sobre um problema.
- **Selo**: conquista atribuída a um usuário.

### 6.2 Categorias
Buraco na via, Mato alto, Iluminação pública, Lixo/entulho, Calçada danificada,
Sinalização, Árvore (queda/risco/poda), Vazamento/esgoto, Outros.

### 6.3 Ciclo de vida do problema

```
           3 relatos de usuários distintos
PENDENTE ───────────────────────────────────► ABERTO (público)
                                                │  ▲
                3 confirmações de resolução     │  │ novo relato após resolvido
                de usuários distintos           ▼  │
                                              RESOLVIDO
```

- **Pendente**: criado no primeiro relato. Visível apenas a usuários logados, apagado, com indicação "aguardando confirmação (1/3)".
- **Aberto**: publicado ao atingir 3 relatores distintos. `publicado_em` = momento do 3º relato; o contador de dias em aberto conta a partir do **primeiro relato**.
- **Resolvido**: ao atingir 3 confirmações de resolução distintas. Guarda `resolvido_em` e tempo de resolução.
- **Reaberto**: um novo relato sobre um problema resolvido **há até 90 dias** (mesma categoria, dentro do raio) volta o problema a Aberto **imediatamente** e inicia um novo ciclo. O contador de dias continua de onde parou e o histórico de reaberturas fica registrado. Resolvido há mais de 90 dias não absorve relatos: nasce um problema novo. *(Chamada do redator.)*
- **Ciclos**: cada período Aberto→Resolvido é um ciclo, guardado numa tabela de períodos (`inicio`, `fim`). O 1º ciclo começa no primeiro relato; os seguintes, no relato que reabriu.
  - "Aberto há N dias" = soma da duração de todos os ciclos (o atual conta até agora).
  - **Tempo de resolução** (usado no ranking) = duração de cada ciclo encerrado, contado por ciclo.
  *(Chamada do redator.)*
- Pendente que não chega a 3 relatos em **60 dias** expira (some do mapa, não conta pontos). *(Chamada do redator; ajustável.)*

Limiares (3 para publicar, 3 para resolver, 40 m, 150 m, 300 m, 60 dias, 90 dias, 30 dias, limites diários) ficam numa tabela de configuração, ajustáveis sem mudar código.

### 6.3.1 Limiares crescentes (decisão do dono, 2026-12-10)
Começa com 3 para publicar e 3 para resolver, porque no início poucas pessoas
usam. Conforme o uso crescer, o admin sobe esses números (por exemplo para 5,
depois 7), um de cada vez, sem mudar código. Regras de transição:
- **Só para a frente:** o limiar novo vale para as próximas checagens. Problema
  já aberto continua aberto; problema já resolvido continua resolvido.
- **Pendentes:** passam a precisar do limiar novo. Um pendente com 3 de 3
  relatos já publicou; um com 2 relatos agora mostra "2/5".
- **Resolução em andamento:** confirmações já feitas continuam valendo; o ciclo
  passa a precisar do limiar novo para virar resolvido.
- **Ao baixar o limiar:** pendentes e resoluções em andamento que já atingem o
  número novo são publicados/resolvidos na hora.
- **Registro:** cada problema guarda com qual limiar foi publicado e cada ciclo
  com qual limiar foi resolvido, e toda mudança de limiar fica num histórico
  (quem, quando, valor antigo e novo). Assim as estatísticas continuam
  honestas ("publicado com 3 relatos" vs "com 5").
- O app sempre mostra o limiar atual ("aguardando confirmação (2/5)"), lido do
  banco, nunca fixo no front.
- Subir automaticamente conforme o número de usuários ativos fica fora do
  escopo por ora; a mudança é manual, feita pelo admin.

### 6.4 Agrupamento
Um novo relato se junta a um problema existente (pendente, aberto ou resolvido
há até 90 dias) da **mesma categoria** cujo ponto esteja a **até 40 m**. Havendo
mais de um, o mais próximo. Caso contrário, cria um problema novo. O ponto do
problema é o do primeiro relato (não se move).

Na tela de relato, ao escolher local e categoria, o app mostra problemas
próximos existentes para o usuário poder "relatar este também" em vez de criar
duplicado.

### 6.5 Relatar vs "Eu também vi"
- **Relatar** (valida): exige que a localização do celular (GPS) esteja a até
  **150 m** do ponto marcado. O usuário pode ajustar o pino, mas só dentro desse
  raio. Um usuário conta **uma vez por ciclo**. Conta para os 3.
  *A checagem de GPS é feita no navegador e pode ser burlada; é uma barreira
  contra trote casual, não uma garantia. A garantia real vem de exigir 3 contas
  distintas.*
- **Confirmar resolvido**: mesmas exigências de presença (150 m) e uma vez por
  usuário por ciclo de abertura.
- **"Ainda não foi resolvido"** (contestação): botão que só aparece quando o
  problema aberto tem confirmações de resolução em andamento (1 ou 2 de 3).
  Exige presença (GPS a até 150 m). Um toque **zera as confirmações de
  resolução pendentes** daquele ciclo e fica registrado na linha do tempo. Quem
  confirmou e foi zerado não ganha pontos por aquela confirmação. Limite: uma
  contestação por usuário por problema por dia. Não conta como relato nem dá pontos.
- **"Eu também vi"** (não valida): um toque, de qualquer lugar, em problema
  aberto (ou pendente, para logados). Um por usuário por dia por problema.
  Exibido como "visto por N pessoas · última vez há X dias". Não conta para
  publicação nem para resolução e não dá pontos.

### 6.6 Antiabuso
- Um voto por conta por problema por ciclo (restrição no banco).
- Cadastro por e-mail exige confirmação de e-mail antes de relatar.
- Limite de **10 relatos por conta por dia** e 20 "eu também vi" por dia. *(Chamada do redator.)*
- Quem relatou pode confirmar a resolução do mesmo problema. *(Chamada do redator.)*
- **Conta banida**: as contribuições dela deixam de contar. O sistema recalcula status e pontos dos problemas afetados (ação rara, feita por admin). *(Chamada do redator.)*
- **Conta excluída pelo usuário**: o perfil vira "conta excluída", sem apelido, e o e-mail é apagado do Auth. O id é mantido para que relatos e confirmações continuem contando. Recadastrar com o mesmo e-mail gera uma conta nova; risco aceito. *(Chamada do redator.)*
- Toda regra de contagem roda no banco (funções/RLS), nunca confiando no cliente.

## 7. Pontos, selos e verificação

Pontos só por contribuição que se provou certa:
- Relato em problema que virou **aberto**: +10 (para cada relator, inclusive os que relataram depois de aberto). **Uma vez por usuário por problema**. *(Chamada do redator.)*
- Confirmação de resolução em problema que virou **resolvido**: +5.
- Primeiro relator de um problema que virou aberto: +5 extra.
- "Eu também vi": 0 pontos.

Pontos de relatos pendentes ficam "a confirmar" e só entram quando o problema é publicado.

Pontos ficam num **extrato** (lançamentos), não num contador, para poderem ser estornados. Se um problema resolvido for reaberto em até 30 dias, quem confirmou a resolução perde os +5 daquele ciclo, e a confirmação deixa de contar para o selo "Confirmador". *(Chamada do redator.)*

Selos iniciais (lista ajustável):
- **Primeiro relato** — 1º relato confirmado.
- **Caçador de buracos** — 10 relatos confirmados de Buraco.
- **Olho no mato** — 10 relatos confirmados de Mato alto.
- **Fiscal do bairro** — 10 relatos confirmados no mesmo bairro (o selo **não** mostra qual bairro).
- **Confirmador** — 10 confirmações de resolução corretas.
- **Pioneiro** — primeiro relator de 10 problemas que viraram abertos.

**Verificado**: 20 relatos confirmados e ao menos 30 dias de conta. Selo visível
ao lado do apelido. Por ora só reconhecimento; não dá peso extra no voto.

Ranking de cidadãos: por pontos, geral e do mês.

## 8. Telas (mobile-first)

```
┌──────────────────────────────┐
│ Estamos de olho    [Entrar]  │
│ [Todos▾] [Abertos|Resolvidos]│
│                              │
│      🗺  mapa de Jundiaí     │
│   ● ● (cor por categoria)    │
│   ◌ (pendente, só logado)    │
│                              │
│                    ( + )     │  ← relatar
├──────────────────────────────┤
│ Mapa │ Ranking │ Eu          │
└──────────────────────────────┘
```

1. **Mapa** (público): pinos por categoria; filtro por categoria e status;
   pendentes só para logados. Toque no pino abre o detalhe.
   **Pendentes aparecem como área aproximada** (círculo de ~200 m, sem foto nem
   descrição) e só mostram o ponto exato a quem está a até 300 m dele. A
   filtragem é feita no banco (RPC recebe a posição do usuário), não no cliente.
   *(Chamada do redator.)*
2. **Detalhe do problema**: categoria, foto(s), bairro, "aberto há 147 dias",
   "confirmado por 12 pessoas", "visto por 48 · última vez há 2 dias",
   linha do tempo (relatado, publicado, resolvido, reaberto). Botões:
   "Relatar este também" / "Eu também vi" / "Foi resolvido" / "Ainda não foi
   resolvido" (só com confirmações pendentes), conforme status e distância.
   Botão de compartilhar (link direto do problema).
3. **Relatar**: GPS → pino ajustável → categoria → problemas próximos iguais
   ("é este?") → foto opcional → descrição opcional → enviar.
4. **Ranking**: aba Bairros (abertos, mais antigos, tempo médio de resolução),
   aba Categorias, aba Cidadãos (pontos).
5. **Perfil "Eu"**: apelido, selos, pontos, verificado, meus relatos e status.
   Perfil público de outro usuário mostra apelido, selos e pontos.
6. **Entrar/Cadastrar**: Google; e-mail+senha; confirmação de e-mail; esqueci a
   senha. No primeiro login, escolher apelido.
7. **Sobre**: como funciona (regra dos 3), aviso de independência, privacidade.

Visual: preto asfalto + amarelo sinalização, conforme o protótipo.

## 9. Privacidade e moderação

- Públicos: apelido, selos, pontos, relatos agregados por problema. Nunca e-mail ou nome do Google.
- A localização exibida é a do problema, não a do usuário; o GPS do usuário só é usado para a checagem de distância e não é armazenado. *(Chamada do redator.)*
- Fotos: aviso no envio para evitar rostos e placas. Remoção de metadados EXIF (inclui GPS) no navegador ao comprimir.
- Moderação mínima: botão "denunciar" em fotos/descrições; um papel de admin (flag no perfil) pode ocultar foto/descrição e banir conta, pelo painel do Supabase ou por uma tela simples.
- Exclusão de conta: remove perfil e dados pessoais; relatos ficam anonimizados.

## 10. Arquitetura

```
Navegador (PWA estático: HTML/JS + Leaflet)
   │  supabase-js
   ▼
Supabase
 ├─ Auth (Google OAuth, e-mail/senha com confirmação)
 ├─ Postgres + PostGIS
 │   ├─ tabelas: perfis, problemas, ciclos, relatos, confirmacoes_resolucao,
 │   │           contestacoes, vistos, pontos_lancamentos, selos,
 │   │           selos_usuario, bairros, denuncias, config
 │   ├─ funções RPC: relatar(), confirmar_resolucao(),
 │   │   contestar_resolucao(), eu_tambem_vi(), problemas_no_mapa()
 │   ├─ RLS: leitura pública só de problemas abertos/resolvidos;
 │   │        pendentes só para autenticados; escrita só via RPC
 │   └─ views: ranking_bairros, ranking_categorias, ranking_cidadaos
 └─ Storage: bucket público de fotos (já comprimidas no cliente)
```

- **Bairro**: ponto dentro de polígono, com polígonos de bairros de Jundiaí (oficiais se houver; senão OpenStreetMap). Fonte a definir na implementação.
- **Expiração de pendentes**: job diário (pg_cron).
- **Front**: módulos JS + Leaflet + supabase-js, Vite, PWA com manifest e service worker simples.
- **Configuração** (URL/chave pública do Supabase, provedor de tiles) em arquivo de config do front.
- **Migrations SQL** em `estamos-de-olho/supabase/migrations/`.
- **Testes**: regras de negócio testadas contra Postgres local (Supabase CLI ou container postgis).

## 11. Deixado para o construtor

- Fonte dos polígonos de bairros de Jundiaí e como importá-los.
- Host estático e provedor de tiles (respeitando a política do OSM).
- Estrutura interna do front (módulos, roteamento por hash).
- Compressão de imagem (resolução alvo, qualidade).
- Paleta/ícones por categoria.
- Como rodar o Supabase local para desenvolvimento e testes.
- README de deploy em `estamos-de-olho/`, incluindo configurar o Google OAuth no Supabase.
