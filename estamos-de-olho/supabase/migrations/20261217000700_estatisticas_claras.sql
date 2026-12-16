-- Números claros (item 08): contagens absolutas com unidade e período, sem percentual enganoso.
-- estatisticas ganha referencia, periodo_inicio, publicados, consertos e publicados_resolvidos (no total
-- e por categoria); todos os campos antigos continuam com o mesmo valor.
-- Exclusões: pendentes e expirados não entram em nada; ciclo sem fim (problema aberto/reaberto) não
-- entra em consertos nem no tempo médio.
-- publicados = IDs distintos publicados no período; consertos = ciclos encerrados no período (um problema
-- resolvido duas vezes dá 2); publicados_resolvidos = dos publicados no período, os resolvidos hoje.
-- detalhe_problema ganha ciclo_inicio: o início do ciclo atual (o tempo total segue em dias_aberto).

create or replace function public.estatisticas(p_periodo text) returns jsonb
language plpgsql stable security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_inicio timestamptz;
  v_res jsonb;
begin
  v_inicio := case p_periodo
    when '30d' then app.agora() - interval '30 days'
    when '12m' then app.agora() - interval '12 months'
    else null
  end;
  if p_periodo is null or p_periodo not in ('30d', '12m', 'tudo') then
    raise exception 'periodo_invalido';
  end if;

  with pub as (
    select p.id, p.categoria, p.status, p.bairro_id, p.publicado_em
      from public.problemas p
     where p.status in ('aberto', 'resolvido')
  ),
  fechados as (
    select pub.categoria, extract(epoch from c.fim - c.inicio) / 86400 as dias
      from public.ciclos c
      join pub on pub.id = c.problema_id
     where c.fim is not null and (v_inicio is null or c.fim >= v_inicio)
  ),
  cat as (
    select e.categoria,
           (select count(*) from pub where pub.categoria = e.categoria
               and (v_inicio is null or pub.publicado_em >= v_inicio))::int as relatados,
           (select count(*) from fechados f where f.categoria = e.categoria)::int as consertados,
           (select count(*) from pub where pub.categoria = e.categoria and pub.status = 'aberto')::int as abertos,
           (select count(*) from pub where pub.categoria = e.categoria and pub.status = 'resolvido'
               and (v_inicio is null or pub.publicado_em >= v_inicio))::int as pub_resolvidos,
           (select round(avg(f.dias)::numeric, 1) from fechados f where f.categoria = e.categoria) as tempo
      from unnest(enum_range(null::public.categoria)) as e(categoria)
  ),
  bai as (
    select coalesce(b.nome, 'Sem bairro') as bairro, count(*)::int as abertos
      from pub
      left join public.bairros b on b.id = pub.bairro_id
     where pub.status = 'aberto'
     group by 1
     order by 2 desc, 1
     limit 5
  )
  select jsonb_build_object(
    'referencia', app.agora(),
    'periodo_inicio', v_inicio,
    'relatados', (select count(*) from pub where v_inicio is null or pub.publicado_em >= v_inicio)::int,
    'publicados', (select count(*) from pub where v_inicio is null or pub.publicado_em >= v_inicio)::int,
    'consertados', (select count(*) from fechados)::int,
    'consertos', (select count(*) from fechados)::int,
    'publicados_resolvidos', (select count(*) from pub where pub.status = 'resolvido'
                                 and (v_inicio is null or pub.publicado_em >= v_inicio))::int,
    'abertos', (select count(*) from pub where pub.status = 'aberto')::int,
    'tempo_medio_dias', (select round(avg(dias)::numeric, 1) from fechados),
    'por_categoria', (select coalesce(jsonb_agg(jsonb_build_object(
                         'categoria', cat.categoria, 'relatados', cat.relatados,
                         'publicados', cat.relatados,
                         'consertados', cat.consertados, 'consertos', cat.consertados,
                         'publicados_resolvidos', cat.pub_resolvidos,
                         'abertos', cat.abertos,
                         'tempo_medio_dias', cat.tempo)
                       order by cat.relatados desc, cat.categoria::text), '[]'::jsonb) from cat),
    'bairros', (select coalesce(jsonb_agg(jsonb_build_object('bairro', bai.bairro, 'abertos', bai.abertos)
                       order by bai.abertos desc, bai.bairro), '[]'::jsonb) from bai),
    'moradores', (select count(*) from (
                    select pl.usuario_id
                      from public.pontos_lancamentos pl
                      join public.perfis pf on pf.id = pl.usuario_id
                     where not pf.banido and not pf.excluido
                       and (v_inicio is null or pl.criado_em >= v_inicio)
                     group by pl.usuario_id
                    having sum(pl.pontos) > 0) m)::int
  ) into v_res;
  return v_res;
end;
$$;

revoke all on function public.estatisticas(text) from public;
grant execute on function public.estatisticas(text) to anon, authenticated;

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
    'ciclo_inicio', (select c.inicio from public.ciclos c
                      where c.problema_id = v_pr.id and c.numero = v_pr.ciclo_atual),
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
