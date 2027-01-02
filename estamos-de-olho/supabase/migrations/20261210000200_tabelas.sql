-- Tabelas, RLS e perfil automático.
-- Todas as tabelas têm RLS ligada e nenhuma policy (exceto leitura de config e selos):
-- o acesso de anon/authenticated é só por RPC (security definer) e views.

create type public.categoria as enum (
  'buraco','mato_alto','iluminacao','lixo_entulho','calcada','sinalizacao','arvore','vazamento_esgoto','outros'
);
create type public.status_problema as enum ('pendente','aberto','resolvido','expirado');

-- Sem FK para auth.users: o id sobrevive à exclusão da conta.
create table public.perfis (
  id uuid primary key,
  apelido extensions.citext unique null,
  criado_em timestamptz not null,
  admin boolean not null default false,
  banido boolean not null default false,
  excluido boolean not null default false
);

create table public.bairros (
  id serial primary key,
  nome text not null,
  geom extensions.geometry(MultiPolygon, 4326) null,
  centro extensions.geography(Point, 4326) null
);

create table public.problemas (
  id uuid primary key default gen_random_uuid(),
  categoria public.categoria not null,
  ponto extensions.geography(Point, 4326) not null,
  bairro_id int null references public.bairros (id),
  status public.status_problema not null,
  criado_em timestamptz not null default app.agora(),
  publicado_em timestamptz null,
  resolvido_em timestamptz null,
  ciclo_atual int not null default 1,
  limiar_publicacao int null -- limiar em vigor quando o problema foi publicado
);
create index problemas_ponto_gist on public.problemas using gist (ponto);

create table public.ciclos (
  problema_id uuid not null references public.problemas (id) on delete cascade,
  numero int not null,
  inicio timestamptz not null default app.agora(),
  fim timestamptz null,
  limiar_resolucao int null, -- limiar em vigor quando o ciclo foi resolvido
  primary key (problema_id, numero)
);

create table public.config_historico (
  id bigserial primary key,
  chave text not null,
  valor_antigo numeric,
  valor_novo numeric,
  alterado_por uuid null,
  alterado_em timestamptz not null default app.agora()
);

create table public.relatos (
  id uuid primary key default gen_random_uuid(),
  problema_id uuid not null references public.problemas (id) on delete cascade,
  ciclo int not null,
  usuario_id uuid not null references public.perfis (id),
  categoria public.categoria not null,
  ponto extensions.geography(Point, 4326) not null,
  descricao text null check (char_length(descricao) <= 500),
  foto_path text null,
  oculto boolean not null default false,
  criado_em timestamptz not null default app.agora(),
  unique (problema_id, ciclo, usuario_id)
);

create table public.confirmacoes_resolucao (
  id uuid primary key default gen_random_uuid(),
  problema_id uuid not null references public.problemas (id) on delete cascade,
  ciclo int not null,
  usuario_id uuid not null references public.perfis (id),
  criado_em timestamptz not null default app.agora(),
  zerada_em timestamptz null
);
-- depois de uma contestação, quem foi zerado pode confirmar de novo
create unique index confirmacoes_resolucao_ativa
  on public.confirmacoes_resolucao (problema_id, ciclo, usuario_id) where zerada_em is null;

create table public.contestacoes (
  id uuid primary key default gen_random_uuid(),
  problema_id uuid not null references public.problemas (id) on delete cascade,
  ciclo int not null,
  usuario_id uuid not null references public.perfis (id),
  dia date not null,
  criado_em timestamptz not null default app.agora(),
  unique (problema_id, usuario_id, dia)
);

create table public.vistos (
  id uuid primary key default gen_random_uuid(),
  problema_id uuid not null references public.problemas (id) on delete cascade,
  usuario_id uuid not null references public.perfis (id),
  dia date not null,
  criado_em timestamptz not null default app.agora(),
  unique (problema_id, usuario_id, dia)
);

create table public.pontos_lancamentos (
  id uuid primary key default gen_random_uuid(),
  usuario_id uuid not null references public.perfis (id),
  problema_id uuid not null references public.problemas (id) on delete cascade,
  ciclo int not null,
  tipo text not null check (tipo in ('relato','pioneiro','confirmacao','estorno_confirmacao')),
  pontos int not null,
  criado_em timestamptz not null default app.agora()
);
create unique index pontos_lancamentos_relato_pioneiro
  on public.pontos_lancamentos (usuario_id, problema_id, tipo) where tipo in ('relato','pioneiro');
create unique index pontos_lancamentos_confirmacao
  on public.pontos_lancamentos (usuario_id, problema_id, ciclo, tipo)
  where tipo in ('confirmacao','estorno_confirmacao');

create table public.eventos (
  id bigserial primary key,
  problema_id uuid not null references public.problemas (id) on delete cascade,
  ciclo int not null,
  tipo text not null check (tipo in ('relatado','publicado','resolvido','reaberto','contestado','expirado')),
  criado_em timestamptz not null default app.agora()
);

create table public.denuncias (
  id uuid primary key default gen_random_uuid(),
  relato_id uuid not null references public.relatos (id) on delete cascade,
  usuario_id uuid not null references public.perfis (id),
  motivo text not null,
  criado_em timestamptz not null default app.agora()
);

create table public.selos (
  codigo text primary key,
  nome text not null,
  descricao text not null
);
insert into public.selos (codigo, nome, descricao) values
  ('primeiro_relato', 'Primeiro relato', 'Fez o primeiro relato de um problema na cidade.'),
  ('cacador_buracos', 'Caçador de buracos', 'Relatou vários buracos que viraram problemas publicados.'),
  ('olho_no_mato', 'Olho no mato', 'Relatou vários casos de mato alto que viraram problemas publicados.'),
  ('fiscal_do_bairro', 'Fiscal do bairro', 'Relatou vários problemas publicados no mesmo bairro.'),
  ('confirmador', 'Confirmador', 'Confirmou a resolução de vários problemas.'),
  ('pioneiro', 'Pioneiro', 'Foi a primeira pessoa a relatar problemas que depois foram publicados.');

-- RLS ligada em tudo; config e selos só têm leitura pública.
alter table public.perfis enable row level security;
alter table public.bairros enable row level security;
alter table public.problemas enable row level security;
alter table public.ciclos enable row level security;
alter table public.config_historico enable row level security;
alter table public.relatos enable row level security;
alter table public.confirmacoes_resolucao enable row level security;
alter table public.contestacoes enable row level security;
alter table public.vistos enable row level security;
alter table public.pontos_lancamentos enable row level security;
alter table public.eventos enable row level security;
alter table public.denuncias enable row level security;
alter table public.selos enable row level security;
-- public.config já tem RLS ligada (base)

create policy config_leitura on public.config for select to anon, authenticated using (true);
create policy selos_leitura on public.selos for select to anon, authenticated using (true);

grant usage on schema public to anon, authenticated;
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
-- tabelas futuras não herdam grants automáticos do Supabase
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
grant select on public.config, public.selos to anon, authenticated;

-- Perfil automático ao criar usuário (apelido nasce nulo; é escolhido depois).
create function app.criar_perfil() returns trigger
language plpgsql security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.perfis (id, criado_em) values (new.id, new.created_at);
  return new;
end;
$$;

create trigger auth_users_criar_perfil
  after insert on auth.users
  for each row execute function app.criar_perfil();
