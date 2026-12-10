-- Base: extensões, schema app, config e relógio injetável.
create extension if not exists postgis with schema extensions;
create extension if not exists pg_cron;
create extension if not exists citext with schema extensions;
-- pgtap só serve para os testes
create extension if not exists pgtap with schema extensions;

create schema if not exists app;
revoke all on schema app from public, anon, authenticated;
alter default privileges in schema app revoke execute on functions from public, anon, authenticated;

create table public.config (
  chave text primary key,
  valor numeric not null
);
alter table public.config enable row level security;
revoke all on public.config from anon, authenticated;

insert into public.config (chave, valor) values
  ('relatos_para_publicar', 3),
  ('confirmacoes_para_resolver', 3),
  ('raio_agrupamento_m', 40),
  ('raio_presenca_m', 150),
  ('raio_ponto_exato_m', 300),
  ('raio_area_pendente_m', 200),
  ('dias_expirar_pendente', 60),
  ('dias_reabrir', 90),
  ('dias_estorno_confirmacao', 30),
  ('limite_relatos_dia', 10),
  ('limite_vistos_dia', 20),
  ('verificado_relatos', 20),
  ('verificado_dias', 30);

create function app.agora() returns timestamptz
language sql stable
as $$
  select coalesce(nullif(current_setting('app.agora_teste', true), '')::timestamptz, now())
$$;

create function app.hoje() returns date
language sql stable
as $$
  select (app.agora() at time zone 'America/Sao_Paulo')::date
$$;

create function app.cfg(p_chave text) returns numeric
language plpgsql stable security definer
set search_path = public, pg_temp
as $$
declare
  v numeric;
begin
  select valor into v from public.config where chave = p_chave;
  if not found then
    raise exception 'config_ausente';
  end if;
  return v;
end;
$$;
