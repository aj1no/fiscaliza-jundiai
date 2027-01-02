-- Fila de denúncias com decisão registrada. Uma denúncia aberta tem decisao nula; decidir fecha
-- todas as abertas do relato. Uma denúncia nova depois da decisão abre o item de novo. A fila
-- mostra no máximo 50 relatos (os de denúncia mais recente) e deixa de fora os já ocultos.
alter table public.denuncias
  add column decisao text null check (decisao in ('ocultado', 'dispensado')),
  add column decidido_em timestamptz null,
  add column decidido_por uuid null references public.perfis (id);

create index denuncias_abertas_idx on public.denuncias (relato_id) where decisao is null;

create function public.admin_listar_denuncias() returns jsonb
language plpgsql stable security definer
set search_path = public, app, extensions, pg_temp
as $$
begin
  perform app.exigir_admin();
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'relato_id', g.relato_id,
             'problema_id', g.problema_id,
             'categoria', g.categoria,
             'descricao', g.descricao,
             'foto_path', g.foto_path,
             'quantidade', g.quantidade,
             'motivos', g.motivos,
             'primeira', g.primeira,
             'ultima', g.ultima
           ) order by g.ultima desc, g.relato_id)
      from (
        select r.id as relato_id, r.problema_id, r.categoria, r.descricao, r.foto_path,
               count(*)::int as quantidade,
               (select coalesce(jsonb_agg(m.motivo order by m.criado_em desc, m.id), '[]'::jsonb)
                  from (select d2.motivo, d2.criado_em, d2.id
                          from public.denuncias d2
                         where d2.relato_id = r.id and d2.decisao is null
                         order by d2.criado_em desc, d2.id
                         limit 5) m) as motivos,
               min(d.criado_em) as primeira,
               max(d.criado_em) as ultima
          from public.denuncias d
          join public.relatos r on r.id = d.relato_id
         where d.decisao is null
           and not r.oculto
         group by r.id
         order by max(d.criado_em) desc, r.id
         limit 50
      ) g
  ), '[]'::jsonb);
end;
$$;

create function public.admin_decidir_denuncia(p_relato_id uuid, p_decisao text) returns void
language plpgsql security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_uid uuid;
  v_decisao text;
begin
  perform app.exigir_admin();
  v_uid := auth.uid();
  if p_decisao is null or p_decisao not in ('ocultar', 'dispensar') then
    raise exception 'parametros_invalidos';
  end if;
  v_decisao := case p_decisao when 'ocultar' then 'ocultado' else 'dispensado' end;
  -- trava o relato: duas decisões simultâneas sobre ele não passam juntas pela checagem abaixo
  perform 1 from public.relatos where id = p_relato_id for update;
  if not exists (select 1 from public.denuncias d where d.relato_id = p_relato_id and d.decisao is null) then
    raise exception 'nao_encontrado';
  end if;
  if p_decisao = 'ocultar' then
    update public.relatos set oculto = true where id = p_relato_id;
  end if;
  update public.denuncias
     set decisao = v_decisao, decidido_em = app.agora(), decidido_por = v_uid
   where relato_id = p_relato_id and decisao is null;
end;
$$;

revoke all on function public.admin_listar_denuncias() from public;
grant execute on function public.admin_listar_denuncias() to anon, authenticated;
revoke all on function public.admin_decidir_denuncia(uuid, text) from public;
grant execute on function public.admin_decidir_denuncia(uuid, text) to anon, authenticated;
