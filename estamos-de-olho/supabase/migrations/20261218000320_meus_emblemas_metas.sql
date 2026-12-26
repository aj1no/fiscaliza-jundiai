-- meus_emblemas passa a devolver também as metas de cada emblema (metas jsonb: [[quantidade, variedade], ...],
-- um par por nível, em ordem). Uma só fonte da verdade: a tela dos degraus lê daqui e acompanha o admin
-- quando ele muda app.metas_especialidades.
drop function public.meus_emblemas();

create function public.meus_emblemas()
returns table (codigo text, nivel int, total int, variedade int,
               prox_quantidade int, prox_variedade int, conquistado_em timestamptz, metas jsonb)
language plpgsql stable security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'nao_autenticado';
  end if;
  return query
    select e.*,
           (select jsonb_agg(jsonb_build_array(m.quantidade, m.variedade) order by m.nivel)
              from app.metas_especialidades m where m.codigo = e.codigo)
      from app.emblemas_de(v_uid) e;
end;
$$;
revoke all on function public.meus_emblemas() from public, anon;
grant execute on function public.meus_emblemas() to authenticated;
