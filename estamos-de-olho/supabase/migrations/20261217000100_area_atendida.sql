-- Área atendida: contorno do município. O servidor só aceita ações dentro dela.
-- Dados na migration seguinte (gerados por supabase/scripts/importar_area.mjs).
create table public.areas_atendidas (
  id serial primary key,
  nome text not null,
  geom extensions.geometry(MultiPolygon, 4326) not null
);
create index areas_atendidas_geom_idx on public.areas_atendidas using gist (geom);

-- RLS ligada, sem policies e sem grants: só funções security definer leem.
alter table public.areas_atendidas enable row level security;
revoke all on public.areas_atendidas from anon, authenticated;
revoke all on sequence public.areas_atendidas_id_seq from anon, authenticated;

create function app.dentro_da_area(p_ponto extensions.geography) returns boolean
language sql stable security definer
set search_path = public, app, extensions, pg_temp
as $$
  select exists (
    select 1 from public.areas_atendidas a
    where ST_Covers(a.geom::geography, p_ponto)
  )
$$;
