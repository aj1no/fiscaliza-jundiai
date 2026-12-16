-- Mapa pela área visível (item 10).
-- problemas_na_area devolve os pinos de uma caixa (oeste, sul, leste, norte), com as mesmas
-- colunas e a mesma visibilidade de problemas_no_mapa. A caixa filtra pela posição mostrada:
-- o ponto real quando visível, o centro aproximado quando não. Assim o recorte nunca revela o
-- ponto real de um pendente aproximado (um pendente cujo ponto real está na caixa, mas o
-- centro aproximado não, fica de fora).
-- Ordem estável (criado_em desc, id) e até p_limite + 1 linhas: a linha a mais é o sinal de
-- que a área tem mais problemas do que o limite. p_limite fica entre 1 e 500.
-- problemas_no_mapa fica como está, para versões antigas do app.

create function public.problemas_na_area(
  p_oeste float8,
  p_sul float8,
  p_leste float8,
  p_norte float8,
  p_user_lat float8 default null,
  p_user_lng float8 default null,
  p_categorias public.categoria[] default null,
  p_status text default null,
  p_limite int default 500
) returns table (
  id uuid,
  categoria public.categoria,
  status public.status_problema,
  lat float8,
  lng float8,
  aproximado boolean,
  raio_m int,
  dias_aberto int,
  relatores int,
  vistos int,
  limiar_publicacao int
)
language plpgsql stable security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_status public.status_problema[];
  v_limite int := least(greatest(coalesce(p_limite, 500), 1), 500);
  v_caixa geometry;
  v_busca geography;
begin
  -- nulo, NaN, fora do globo, invertida, sem área ou com lado maior que 0,5°
  if p_oeste is null or p_sul is null or p_leste is null or p_norte is null
     or not (p_oeste between -180 and 180) or not (p_leste between -180 and 180)
     or not (p_sul between -90 and 90) or not (p_norte between -90 and 90)
     or p_oeste >= p_leste or p_sul >= p_norte
     or p_leste - p_oeste > 0.5 or p_norte - p_sul > 0.5 then
    raise exception 'area_invalida';
  end if;

  if p_status is null then
    v_status := case when not app.pode_ver_pendentes() then array['aberto', 'resolvido']
                     else array['pendente', 'aberto', 'resolvido'] end::public.status_problema[];
  elsif p_status = 'abertos' then
    v_status := array['aberto']::public.status_problema[];
  elsif p_status = 'resolvidos' then
    v_status := array['resolvido']::public.status_problema[];
  else
    raise exception 'status_invalido';
  end if;

  v_caixa := ST_MakeEnvelope(p_oeste, p_sul, p_leste, p_norte, 4326);
  -- Pré-filtro pelo índice do ponto real: a caixa com folga de 0,002° (mais de 200 m em
  -- Jundiaí) cobre todo centro aproximado (a menos de 100 m do ponto real). O filtro de verdade
  -- é o da posição mostrada, logo abaixo.
  -- Atenção: essa folga depende de app.centro_aproximado deslocar o ponto menos de 100 m. Na
  -- latitude de Jundiaí (~23° S), 0,002° de longitude são ~205 m e de latitude ~222 m. Se o
  -- deslocamento máximo crescer, ou a área atendida mudar para latitudes altas, aumente a folga.
  v_busca := ST_Expand(v_caixa, 0.002)::geography;

  return query
    select pr.id,
           pr.categoria,
           pr.status,
           ST_Y(pos::geometry),
           ST_X(pos::geometry),
           not vis,
           case when vis then null else app.cfg('raio_area_pendente_m')::int end,
           coalesce(app.dias_aberto(pr.id), 0),
           case when pr.status = 'pendente' then app.relatores_validos(pr.id, pr.ciclo_atual)
                else app.relatores_total(pr.id) end,
           app.vistos_total(pr.id),
           case when pr.status = 'pendente' then app.cfg('relatos_para_publicar')::int
                else pr.limiar_publicacao end
      from public.problemas pr
      cross join lateral (select app.ponto_visivel(pr.status, pr.ponto, p_user_lat, p_user_lng) as vis) v
      cross join lateral (select case when v.vis then pr.ponto
                                      else app.centro_aproximado(pr.id, pr.ponto) end as pos) c
     where pr.status = any (v_status)
       and (p_categorias is null or pr.categoria = any (p_categorias))
       and ST_Intersects(pr.ponto, v_busca)
       and ST_Intersects(c.pos::geometry, v_caixa)
     order by pr.criado_em desc, pr.id
     limit v_limite + 1;
end;
$$;

revoke all on function public.problemas_na_area(float8, float8, float8, float8, float8, float8, public.categoria[], text, int) from public;
grant execute on function public.problemas_na_area(float8, float8, float8, float8, float8, float8, public.categoria[], text, int) to anon, authenticated;
