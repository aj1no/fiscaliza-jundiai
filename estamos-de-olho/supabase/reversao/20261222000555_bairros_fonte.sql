-- Reversão de migrations/20261222000555_bairros_fonte.sql (não é migração: roda à mão ou por
-- scripts/admin-v1/reversao.mjs, só na pilha descartável). A fonte de cada bairro se perde.

create or replace function public.admin_bairros_contornos() returns jsonb
language plpgsql stable security definer
set search_path = public, app, extensions, pg_temp
as $$
begin
  perform app.exigir_permissao('mapa', 'r');
  return (
    select jsonb_build_object('type', 'FeatureCollection', 'features', coalesce(jsonb_agg(jsonb_build_object(
             'type', 'Feature',
             'properties', jsonb_build_object('bairro_id', b.id, 'nome', b.nome),
             'geometry', ST_AsGeoJSON(ST_SimplifyPreserveTopology(b.geom, 0.00005), 6)::jsonb) order by b.id), '[]'::jsonb))
      from public.bairros b where b.geom is not null);
end;
$$;

drop trigger if exists bairro_sem_fonte on public.bairros;
drop function if exists app.bairro_sem_fonte();
alter table public.bairros drop column if exists fonte;
