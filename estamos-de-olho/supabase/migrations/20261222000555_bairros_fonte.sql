-- De onde vem cada bairro do cadastro, para o crédito do mapa do painel ser verdadeiro (lote 05, parte C3).
-- O cadastro (20261210000310_bairros_dados.sql) é todo do OpenStreetMap, sob a ODbL. Os bairros de teste da pilha descartável
-- (ids a partir de 9001, scripts/admin-v1/semear.mjs) têm o contorno do kit, que é do GeoJundiaí.
-- `fonte` só diz a origem. Não afirma licença nem permissão. Nula: não informada. Bairro novo não herda a fonte do cadastro, e
-- contorno trocado sem dizer a fonte fica sem ela: um dado de outra origem nunca sai como OpenStreetMap por omissão.
-- Reversão: supabase/reversao/20261222000555_bairros_fonte.sql.

alter table public.bairros add column fonte text check (fonte in ('osm', 'geojundiai'));
update public.bairros set fonte = 'osm'; -- os da 0310, os únicos que há até aqui

-- Para trocar o contorno por outro da mesma fonte, a fonte é gravada depois, em outro comando.
create function app.bairro_sem_fonte() returns trigger
language plpgsql
set search_path = public, app, extensions, pg_temp
as $$
begin
  new.fonte := null;
  return new;
end;
$$;
revoke all on function app.bairro_sem_fonte() from public, anon, authenticated;
create trigger bairro_sem_fonte before update of geom on public.bairros for each row
  when (new.geom is not null and new.geom::text is distinct from old.geom::text and new.fonte is not distinct from old.fonte)
  execute function app.bairro_sem_fonte();

-- Como na 0310 do painel, com `fontes`: as dos contornos que saem na resposta.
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
             'geometry', ST_AsGeoJSON(ST_SimplifyPreserveTopology(b.geom, 0.00005), 6)::jsonb) order by b.id), '[]'::jsonb),
             'fontes', coalesce(jsonb_agg(distinct coalesce(b.fonte, 'nao_informada')), '[]'::jsonb))
      from public.bairros b where b.geom is not null);
end;
$$;
