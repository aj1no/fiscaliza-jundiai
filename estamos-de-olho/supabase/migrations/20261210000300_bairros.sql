-- Atribuição de bairro por geometria (interna: só chamada por funções security definer).
create index bairros_geom_idx on public.bairros using gist (geom);
create index bairros_centro_idx on public.bairros using gist (centro);

create function app.bairro_de(p_ponto geography) returns int
language sql stable
set search_path = public, extensions, pg_temp
as $$
  select coalesce(
    (select b.id from public.bairros b
      where b.geom is not null and ST_Covers(b.geom::geography, p_ponto)
      order by ST_Area(b.geom::geography) asc, b.id
      limit 1),
    (select b.id from public.bairros b
      where b.centro is not null and ST_DWithin(b.centro, p_ponto, 3000)
      order by ST_Distance(b.centro, p_ponto), b.id
      limit 1)
  );
$$;
