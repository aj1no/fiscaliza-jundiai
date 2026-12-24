-- Painel administrativo (lote 03): o Mapa. Pontos, agregados por bairro, contornos (D4) e a matriz
-- bairro × categoria, todos sobre app.admin_recorte. Ocorrência sem bairro entra numa linha com
-- bairro_id e nome nulos, para os totais fecharem.
-- Reversão: supabase/reversao/20261222000310_admin_mapa.sql.

-- O ponto é o real do problema (exige mapa R), nunca o centro do bairro. Nenhum dado de conta.
create function public.admin_mapa_pontos(p_filtros jsonb) returns jsonb
language plpgsql stable security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_f jsonb;
begin
  perform app.exigir_permissao('mapa', 'r');
  v_f := app.admin_filtros(p_filtros);
  return (
    select jsonb_build_object(
             'pontos', coalesce(jsonb_agg(jsonb_build_object(
                         'protocolo', r.protocolo, 'lat', ST_Y(r.ponto::geometry), 'lng', ST_X(r.ponto::geometry),
                         'categoria', r.categoria, 'situacao', r.situacao,
                         'bairro_id', r.bairro_id, 'bairro', b.nome)
                         order by r.protocolo desc), '[]'::jsonb), -- a mais nova primeiro: os grupos do mapa dependem da ordem
             'total', count(*))
      from app.admin_recorte(v_f) r left join public.bairros b on b.id = r.bairro_id);
end;
$$;

-- Todos os bairros, também os de total 0. O centro é o do cadastro e serve só à bolha agregada do minimapa.
create function public.admin_mapa_bairros(p_filtros jsonb, p_area text default 'mapa') returns jsonb
language plpgsql stable security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_f jsonb;
begin
  if p_area is null or p_area not in ('geral', 'mapa') then
    raise exception 'parametros_invalidos';
  end if;
  perform app.exigir_permissao(p_area, 'r');
  v_f := app.admin_filtros(p_filtros);
  return (
    with g as (
      select r.bairro_id, count(*)::int as n, (count(*) filter (where r.situacao = 'resolvido'))::int as resolvidos
        from app.admin_recorte(v_f) r group by 1
    ),
    linhas as (
      select b.id, b.nome, coalesce(g.n, 0) as n, coalesce(g.resolvidos, 0) as resolvidos, b.geom is not null as tem_contorno,
             case when b.centro is not null
                  then jsonb_build_object('lat', ST_Y(b.centro::geometry), 'lng', ST_X(b.centro::geometry)) end as centro
        from public.bairros b left join g on g.bairro_id = b.id
      union all
      select null, null, g.n, g.resolvidos, false, null from g where g.bairro_id is null
    )
    select coalesce(jsonb_agg(jsonb_build_object(
             'bairro_id', l.id, 'nome', l.nome, 'total', l.n, 'resolvidos', l.resolvidos,
             'tem_contorno', l.tem_contorno, 'centro', l.centro) order by l.n desc, app.sem_acento(l.nome)), '[]'::jsonb)
      from linhas l);
end;
$$;

-- Só os contornos que existem (D4). Quem não tem contorno aparece em admin_mapa_bairros.
create function public.admin_bairros_contornos() returns jsonb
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

-- Linhas e colunas com pelo menos uma ocorrência, da maior para a menor; cada linha traz todas as colunas.
create function app.admin_matriz(p jsonb) returns jsonb
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  with g as materialized (
    select r.bairro_id, r.categoria, count(*)::int as n from app.admin_recorte(p) r group by 1, 2
  ),
  cat as materialized (select g.categoria, sum(g.n)::int as n from g group by 1),
  bai as materialized (select g.bairro_id, sum(g.n)::int as n from g group by 1),
  linhas as (
    select b.bairro_id, b.n, jsonb_object_agg(c.categoria, coalesce(g.n, 0)) as celulas
      from bai b cross join cat c
      left join g on g.categoria = c.categoria and g.bairro_id is not distinct from b.bairro_id
     group by 1, 2
  )
  select jsonb_build_object(
    'categorias', (select coalesce(jsonb_agg(jsonb_build_object('categoria', c.categoria, 'total', c.n)
                                             order by c.n desc, c.categoria), '[]'::jsonb) from cat c),
    'linhas', (select coalesce(jsonb_agg(jsonb_build_object('bairro_id', l.bairro_id, 'nome', ba.nome, 'total', l.n, 'celulas', l.celulas)
                                         order by l.n desc, app.sem_acento(ba.nome)), '[]'::jsonb)
                 from linhas l left join public.bairros ba on ba.id = l.bairro_id),
    'total', (select coalesce(sum(b.n), 0) from bai b))
$$;

create function public.admin_matriz_bairro_categoria(p_filtros jsonb) returns jsonb
language plpgsql stable security definer
set search_path = public, app, extensions, pg_temp
as $$
begin
  perform app.exigir_permissao('mapa', 'r');
  return app.admin_matriz(app.admin_filtros(p_filtros));
end;
$$;

revoke all on function app.admin_matriz(jsonb) from public, anon, authenticated;
revoke all on function public.admin_mapa_pontos(jsonb), public.admin_mapa_bairros(jsonb, text),
  public.admin_bairros_contornos(), public.admin_matriz_bairro_categoria(jsonb) from public, anon;
grant execute on function public.admin_mapa_pontos(jsonb), public.admin_mapa_bairros(jsonb, text),
  public.admin_bairros_contornos(), public.admin_matriz_bairro_categoria(jsonb) to authenticated;
