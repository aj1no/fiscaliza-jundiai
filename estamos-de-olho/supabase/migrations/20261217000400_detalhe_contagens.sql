-- detalhe_problema ganha ciclo_atual, reaberto_em e vistos_ciclo.
-- vistos_ciclo: pessoas distintas e válidas que marcaram "eu também vi" dentro do ciclo atual.

create function app.vistos_ciclo_vis(p_problema uuid, p_ciclo int) returns int
language sql stable
set search_path = public, pg_temp
as $$
  with c as (
    select inicio, fim from public.ciclos
     where problema_id = p_problema and numero = p_ciclo
  )
  select (select count(distinct v.usuario_id)::int
            from public.vistos v
            join public.perfis pf on pf.id = v.usuario_id
            join c on true
           where v.problema_id = p_problema and app.conta_valida(pf.id)
             and v.criado_em >= c.inicio and (c.fim is null or v.criado_em < c.fim))
       + case when app.e_observado_chamador()
                and exists (select 1 from public.vistos v
                              join c on true
                             where v.problema_id = p_problema and v.usuario_id = auth.uid()
                               and v.criado_em >= c.inicio and (c.fim is null or v.criado_em < c.fim))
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
  v_observado boolean := app.e_observado_chamador();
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
    -- validação por sorteio: "S de limiar" confirmações sorteadas (null com a regra antiga)
    'sorteadas_sim', case when app.cfg('validacao_sorteio') <> 0
                          then app.sorteadas_vis(v_pr.id, v_pr.ciclo_atual) end,
    'limiar_sorteado', case when app.cfg('validacao_sorteio') <> 0
                            then app.cfg('confirmacoes_sorteadas_publicar')::int end,
    -- em análise por verificação: o problema segue no mapa, com o aviso
    'em_verificacao', v_pr.em_analise and coalesce(v_pr.analise_motivo = 'verificacao', false),
    'vistos_total', app.vistos_total_vis(v_pr.id),
    'ciclo_atual', v_pr.ciclo_atual,
    'reaberto_em', case when v_pr.ciclo_atual > 1
                        then (select c.inicio from public.ciclos c
                               where c.problema_id = v_pr.id and c.numero = v_pr.ciclo_atual) end,
    'vistos_ciclo', app.vistos_ciclo_vis(v_pr.id, v_pr.ciclo_atual),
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
    -- para quem está em observação, as contestações dela que não geraram evento aparecem como
    -- se tivessem gerado (as que valeram já têm o evento, no mesmo instante)
    'linha_do_tempo', coalesce((select jsonb_agg(jsonb_build_object('tipo', t.tipo, 'em', t.em)
                                                 order by t.em, t.origem, t.id)
                                  from (select e.tipo, e.criado_em as em, 0 as origem, e.id
                                          from public.eventos e where e.problema_id = v_pr.id
                                        union all
                                        select 'contestado', ct.criado_em, 1, null
                                          from public.contestacoes ct
                                         where v_observado and ct.problema_id = v_pr.id
                                           and ct.usuario_id = v_uid
                                           and not exists (select 1 from public.eventos e
                                                            where e.problema_id = ct.problema_id
                                                              and e.ciclo = ct.ciclo
                                                              and e.tipo = 'contestado'
                                                              and e.criado_em = ct.criado_em)) t),
                               '[]'::jsonb),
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
