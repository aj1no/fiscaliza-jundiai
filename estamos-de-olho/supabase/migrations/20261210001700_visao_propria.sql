-- A pessoa em observação vê tudo normal: nos contadores, descrições e fotos que ela mesma
-- enxerga, a contribuição dela conta (para os outros, e para status/mapa/rankings, não conta).

-- A conta de quem está chamando está em observação (e não banida)?
create function app.e_observado_chamador() returns boolean
language sql stable
set search_path = public, pg_temp
as $$
  select exists (select 1 from public.perfis pf
                  where pf.id = auth.uid() and pf.em_observacao and not pf.banido)
$$;

-- A conta pode ser vista pelo chamador: é válida, ou é a do próprio chamador em observação.
create function app.visivel_ao_chamador(p_usuario uuid) returns boolean
language sql stable
set search_path = public, pg_temp
as $$
  select app.conta_valida(p_usuario)
      or (p_usuario = auth.uid() and app.e_observado_chamador())
$$;

-- Contadores "como o chamador vê": o valor oficial + 1 se o chamador está em observação e tem a
-- contribuição correspondente (a contagem oficial não inclui contas em observação).
create function app.relatores_validos_vis(p_problema uuid, p_ciclo int) returns int
language sql stable
set search_path = public, pg_temp
as $$
  select app.relatores_validos(p_problema, p_ciclo)
       + case when app.e_observado_chamador()
                and exists (select 1 from public.relatos r
                             where r.problema_id = p_problema and r.ciclo = p_ciclo
                               and r.usuario_id = auth.uid()) then 1 else 0 end
$$;

create function app.relatores_total_vis(p_problema uuid) returns int
language sql stable
set search_path = public, pg_temp
as $$
  select app.relatores_total(p_problema)
       + case when app.e_observado_chamador()
                and exists (select 1 from public.relatos r
                             where r.problema_id = p_problema and r.usuario_id = auth.uid())
              then 1 else 0 end
$$;

create function app.confirmacoes_validas_vis(p_problema uuid, p_ciclo int) returns int
language sql stable
set search_path = public, pg_temp
as $$
  select app.confirmacoes_validas(p_problema, p_ciclo)
       + case when app.e_observado_chamador()
                and exists (select 1 from public.confirmacoes_resolucao c
                             where c.problema_id = p_problema and c.ciclo = p_ciclo
                               and c.zerada_em is null and c.usuario_id = auth.uid())
              then 1 else 0 end
$$;

create function app.vistos_total_vis(p_problema uuid) returns int
language sql stable
set search_path = public, pg_temp
as $$
  select app.vistos_total(p_problema)
       + case when app.e_observado_chamador()
                and exists (select 1 from public.vistos v
                             where v.problema_id = p_problema and v.usuario_id = auth.uid())
              then 1 else 0 end
$$;

create or replace function public.detalhe_problema(
  p_id uuid,
  p_user_lat float8 default null,
  p_user_lng float8 default null
) returns jsonb
language plpgsql stable security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_pr public.problemas%rowtype;
  v_vis boolean;
  v_pos geography;
  v_pendente boolean;
  v_confirmacoes int;
begin
  select * into v_pr from public.problemas pr where pr.id = p_id;
  if not found or v_pr.status = 'expirado'
     or (v_pr.status = 'pendente' and not app.pode_ver_pendentes()) then
    raise exception 'nao_encontrado';
  end if;

  v_pendente := v_pr.status = 'pendente';
  v_vis := app.ponto_visivel(v_pr.status, v_pr.ponto, p_user_lat, p_user_lng);
  v_pos := case when v_vis then v_pr.ponto else app.centro_aproximado(v_pr.id, v_pr.ponto) end;
  v_confirmacoes := case when v_pr.status = 'aberto'
                         then app.confirmacoes_validas_vis(v_pr.id, v_pr.ciclo_atual) else 0 end;

  return jsonb_build_object(
    'id', v_pr.id,
    'categoria', v_pr.categoria,
    'status', v_pr.status,
    'bairro', (select b.nome from public.bairros b where b.id = v_pr.bairro_id),
    'lat', ST_Y(v_pos::geometry),
    'lng', ST_X(v_pos::geometry),
    'aproximado', not v_vis,
    'raio_m', case when v_vis then null else app.cfg('raio_area_pendente_m')::int end,
    'criado_em', v_pr.criado_em,
    'publicado_em', v_pr.publicado_em,
    'resolvido_em', v_pr.resolvido_em,
    'dias_aberto', coalesce(app.dias_aberto(v_pr.id), 0),
    'relatores_total', app.relatores_total_vis(v_pr.id),
    'relatores_ciclo', app.relatores_validos_vis(v_pr.id, v_pr.ciclo_atual),
    'limiar_publicacao', case when v_pendente then app.cfg('relatos_para_publicar')::int
                              else v_pr.limiar_publicacao end,
    'limiar_resolucao', case when v_pr.status = 'resolvido'
                             then (select c.limiar_resolucao from public.ciclos c
                                    where c.problema_id = v_pr.id and c.numero = v_pr.ciclo_atual)
                             else app.cfg('confirmacoes_para_resolver')::int end,
    'confirmacoes_pendentes', v_confirmacoes,
    'vistos_total', app.vistos_total_vis(v_pr.id),
    'visto_ultimo', (select max(v.criado_em) from public.vistos v
                      join public.perfis pf on pf.id = v.usuario_id
                     where v.problema_id = v_pr.id and app.visivel_ao_chamador(pf.id)),
    'fotos', case when v_pendente then '[]'::jsonb else
               coalesce((select jsonb_agg(jsonb_build_object('relato_id', r.id, 'path', r.foto_path)
                                          order by r.criado_em, r.ordem)
                           from public.relatos r
                           join public.perfis pf on pf.id = r.usuario_id
                          where r.problema_id = v_pr.id and r.foto_path is not null
                            and not r.oculto and app.visivel_ao_chamador(pf.id)), '[]'::jsonb) end,
    'descricoes', case when v_pendente then '[]'::jsonb else
               coalesce((select jsonb_agg(jsonb_build_object(
                                   'relato_id', r.id,
                                   'texto', r.descricao,
                                   'apelido', case when pf.excluido then 'conta excluída' else pf.apelido::text end,
                                   'criado_em', r.criado_em) order by r.criado_em, r.ordem)
                           from public.relatos r
                           join public.perfis pf on pf.id = r.usuario_id
                          where r.problema_id = v_pr.id and r.descricao is not null
                            and not r.oculto and app.visivel_ao_chamador(pf.id)), '[]'::jsonb) end,
    'linha_do_tempo', coalesce((select jsonb_agg(jsonb_build_object('tipo', e.tipo, 'em', e.criado_em)
                                                 order by e.criado_em, e.id)
                                  from public.eventos e where e.problema_id = v_pr.id), '[]'::jsonb),
    'ja_relatei_ciclo', v_uid is not null
                        and exists (select 1 from public.relatos r
                                     where r.problema_id = v_pr.id and r.ciclo = v_pr.ciclo_atual
                                       and r.usuario_id = v_uid),
    'ja_confirmei', v_uid is not null
                    and exists (select 1 from public.confirmacoes_resolucao c
                                 where c.problema_id = v_pr.id and c.ciclo = v_pr.ciclo_atual
                                   and c.usuario_id = v_uid and c.zerada_em is null),
    'pode_contestar_hoje', v_uid is not null and v_confirmacoes > 0
                           and not exists (select 1 from public.contestacoes ct
                                            where ct.problema_id = v_pr.id and ct.usuario_id = v_uid
                                              and ct.dia = app.hoje())
  );
end;
$$;

create or replace function public.eu_tambem_vi(p_problema_id uuid) returns int
language plpgsql security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_uid uuid;
  v_status public.status_problema;
begin
  v_uid := app.exigir_usuario_apto();
  -- serializa os vistos do usuário: o limite diário não pode ser furado por chamadas simultâneas
  perform pg_advisory_xact_lock(hashtext('eu_tambem_vi:' || v_uid::text));

  -- trava a linha do problema (mesma ordem de trava das outras ações; a conta que entrar em
  -- observação recalcula este problema com a trava já em mãos)
  select pr.status into v_status from public.problemas pr where pr.id = p_problema_id for update;
  if not found then
    raise exception 'nao_encontrado';
  end if;
  if v_status not in ('aberto', 'pendente') then
    raise exception 'status_invalido';
  end if;

  if exists (select 1 from public.vistos v
              where v.problema_id = p_problema_id and v.usuario_id = v_uid and v.dia = app.hoje()) then
    raise exception 'ja_viu_hoje';
  end if;
  if (select count(*) from public.vistos v where v.usuario_id = v_uid and v.dia = app.hoje())
     >= app.cfg('limite_vistos_dia') then
    raise exception 'limite_diario';
  end if;

  insert into public.vistos (problema_id, usuario_id, dia, criado_em)
  values (p_problema_id, v_uid, app.hoje(), app.agora());

  -- regras de observação (a ação já foi aceita; a trava deste problema está em mãos)
  perform app.checar_regras_na_hora(v_uid, p_problema_id);

  return app.vistos_total_vis(p_problema_id);
end;
$$;
