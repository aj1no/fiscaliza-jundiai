-- Reversão de migrations/20261222000810_admin_exportar_moderacao.sql (não é migração: roda à mão ou por
-- scripts/admin-v1/reversao.mjs, só na pilha descartável). Devolve admin_penalidades_listar da migração 520, as funções de registro da 600 e as
-- da 800 como eram e tira as desta. As exportações já registradas na auditoria e as operações delas ficam.

create or replace function public.admin_penalidades_listar(p_filtros jsonb, p_pagina int) returns jsonb
language plpgsql stable security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_f jsonb := case when coalesce(jsonb_typeof(p_filtros), 'null') = 'null' then '{}'::jsonb else p_filtros end;
  v_aba text;
  v_ordem text;
  v_busca text;
  v_agora timestamptz := app.agora();
begin
  perform app.exigir_permissao('penalidades', 'r');
  if jsonb_typeof(v_f) <> 'object' then
    raise exception 'parametros_invalidos';
  end if;
  v_aba := coalesce(v_f->>'aba', 'ativas');
  v_ordem := coalesce(v_f->>'ordem', 'recentes');
  v_busca := nullif(app.sem_acento(btrim(normalize(coalesce(v_f->>'busca', '')))), '');
  if v_aba not in ('ativas', 'suspensas', 'banidas', 'encerradas', 'expiram_24h', 'revertidas') or v_ordem not in ('recentes', 'vencimento')
     or char_length(v_busca) > 100 or p_pagina is null or p_pagina < 1 then
    raise exception 'parametros_invalidos';
  end if;
  return (
    with l as materialized (
      select p as pen, p.id, p.tipo, p.inicio, p.termina_em, p.revertida_em is not null as revertida,
             p.encerrada_em is null and (p.termina_em is null or p.termina_em > v_agora) as ativa
        from app.penalidades p join public.perfis pf on pf.id = p.usuario_id and not pf.excluido
       where v_busca is null
          or case when v_busca ~ '^#' then substr(v_busca, 2) in (pf.id::text, left(pf.id::text, 8))
                  else strpos(app.sem_acento(pf.apelido::text), v_busca) > 0 or strpos(app.sem_acento(normalize(p.motivo)), v_busca) > 0
                       or strpos(app.sem_acento(normalize(p.motivo_reversao)), v_busca) > 0 end
    ),
    a as (
      select l.*, l.ativa and l.termina_em <= v_agora + interval '24 hours' as expira from l
    ),
    o as (
      select a.*, case v_ordem when 'recentes' then row_number() over (order by a.inicio desc, a.id desc)
                               else row_number() over (order by a.ativa desc, a.termina_em nulls last, a.id desc) end as pos
        from a
       where case v_aba when 'ativas' then a.ativa when 'suspensas' then a.ativa and a.tipo = 'suspensao' when 'banidas' then a.ativa and a.tipo = 'banimento'
                        when 'encerradas' then not a.ativa when 'expiram_24h' then a.expira else a.revertida end
    )
    select jsonb_build_object(
      'itens', (select coalesce(jsonb_agg(app.penalidade_json(o.pen) order by o.pos), '[]'::jsonb) from o
                 where o.pos > (p_pagina - 1)::bigint * 10 and o.pos <= p_pagina::bigint * 10),
      'total', (select count(*) from o),
      'contagens', (select jsonb_build_object('ativas', count(*) filter (where a.ativa), 'suspensas', count(*) filter (where a.ativa and a.tipo = 'suspensao'),
                                              'banidas', count(*) filter (where a.ativa and a.tipo = 'banimento'), 'encerradas', count(*) filter (where not a.ativa),
                                              'expiram_24h', count(*) filter (where a.expira), 'revertidas', count(*) filter (where a.revertida)) from a),
      'agora', v_agora));
end;
$$;

create or replace function app.exportacao_filtros_guardados(p_area text, p_filtros jsonb) returns jsonb
language sql immutable
set search_path = public, app, extensions, pg_temp
as $$
  select case when p_area = 'comunidade' then p_filtros - 'busca' || jsonb_build_object('com_busca', p_filtros->>'busca' is not null) else p_filtros end
$$;

create or replace function app.limpar_exportacoes(p_idade interval default interval '1 day') returns int
language plpgsql security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_n int;
begin
  update app.admin_operacoes o
     set resultado = (o.resultado - 'pedido') || jsonb_build_object('fim', 'abandonada', 'filtros', app.exportacao_filtros_guardados('comunidade', o.resultado->'filtros'))
   where o.acao = 'exportacao' and o.resultado @> '{"area":"comunidade"}' and not o.resultado ? 'fim' and o.criado_em <= app.agora() - p_idade;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

create or replace function public.admin_exportacao_registrar(
  p_operacao uuid, p_area text, p_tipo text, p_formato text, p_filtros jsonb, p_fase text, p_linhas int
) returns void
language plpgsql security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_op jsonb;
  v_pedido jsonb;
  v_md5 text := md5(coalesce(p_filtros, 'null'::jsonb)::text);
begin
  perform app.exigir_exportacao(p_area, p_tipo);
  if p_formato is null or p_formato not in ('csv', 'json', 'pdf', 'xlsx')
     or p_fase is null or p_fase not in ('solicitada', 'concluida', 'falhou')
     or p_linhas < 0 or (p_fase = 'concluida' and p_linhas is null) then
    raise exception 'parametros_invalidos';
  end if;
  v_pedido := jsonb_build_object('area', p_area, 'tipo', p_tipo, 'formato', p_formato);

  v_op := app.operacao_anterior(p_operacao, 'exportacao');
  if v_op is null then
    if p_fase <> 'solicitada' then
      raise exception 'nao_encontrado';
    end if;
    v_op := app.operacao_concluir(p_operacao, 'exportacao', v_pedido
      || jsonb_build_object('filtros', app.exportacao_filtros(p_area, p_filtros), 'pedido', v_md5));
  else
    if not v_op @> v_pedido or (p_fase <> 'solicitada' and v_op->>'fim' <> p_fase) then
      raise exception 'operacao_reutilizada';
    end if;
    if p_fase = 'solicitada' then
      if v_op->>'pedido' is distinct from v_md5
         and v_op->'filtros' <> (case when v_op ? 'fim' then app.exportacao_filtros_guardados(p_area, app.exportacao_filtros(p_area, p_filtros))
                                     else app.exportacao_filtros(p_area, p_filtros) end) then
        raise exception 'operacao_reutilizada';
      end if;
      return;
    end if;
    if v_op->>'fim' = p_fase then
      return;
    end if;
    update app.admin_operacoes
       set resultado = case when p_area = 'comunidade' then v_op - 'pedido' else v_op end
                       || jsonb_build_object('fim', p_fase, 'filtros', app.exportacao_filtros_guardados(p_area, v_op->'filtros')) where operacao_id = p_operacao;
  end if;

  perform app.auditar(p_operacao, 'exportacao', p_area, 'exportacao', p_tipo, null, null, null, null,
                      jsonb_build_object('origem', 'painel',
                        'rotulo', case p_fase when 'solicitada' then 'Exportação solicitada'
                                              when 'concluida' then 'Exportação concluída' else 'Exportação falhou' end,
                        'alvo', p_area || ' · ' || p_tipo || ' · ' || upper(p_formato),
                        'tipo', p_tipo, 'formato', p_formato, 'filtros', app.exportacao_filtros_guardados(p_area, v_op->'filtros'), 'linhas', p_linhas),
                      p_fase);
end;
$$;

create or replace function app.exportacoes_permitidas() returns table (area text, tipo text, detalhado boolean)
language sql immutable
set search_path = public, app, extensions, pg_temp
as $$
  select a.area, t.tipo, t.detalhado
    from (values ('geral'), ('mapa'), ('lista')) a(area)
   cross join (values ('all', true), ('matrix', false), ('d', false), ('c', false), ('b', false)) t(tipo, detalhado)
  union all
  select 'comunidade', 'diretorio', false
  union all
  select 'estatisticas', t.tipo, t.detalhado
    from (values ('insight', false), ('insight-groups', false), ('insight-days', false), ('insight-hours', false), ('insight-points', true), ('all', true)) t(tipo, detalhado)
  union all
  select 'relatorios', t.tipo, t.detalhado from (values ('relatorio', false), ('ocorrencias', true)) t(tipo, detalhado)
$$;

create or replace function app.exportacao_filtros(p_area text, p_filtros jsonb) returns jsonb
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  select case p_area when 'lista' then app.admin_lista_filtros(p_filtros) when 'comunidade' then app.comunidade_filtros(p_filtros)
                     when 'estatisticas' then app.estatisticas_filtros(p_filtros) || app.recorrencias_filtros(p_filtros)
                     when 'relatorios' then app.relatorio_filtros(p_filtros) else app.admin_filtros(p_filtros) end
$$;

create or replace function app.exportar_da_area(p_area text, p_tipo text, p_f jsonb, p_pagina int, p_tamanho int) returns jsonb
language plpgsql stable
set search_path = public, app, extensions, pg_temp
as $$
begin
  if p_area = 'lista' then
    return app.admin_lista_exportar(p_f, p_tipo, p_pagina, p_tamanho);
  elsif p_area = 'comunidade' then
    return app.comunidade_exportar(p_f, p_pagina, p_tamanho);
  elsif p_area = 'estatisticas' and p_tipo <> 'all' then
    return app.estatisticas_exportar(p_f, p_tipo, p_pagina, p_tamanho);
  elsif p_area = 'relatorios' then
    if p_tipo <> 'ocorrencias' then
      raise exception 'tipo_invalido';
    end if;
    return app.relatorio_exportar(p_f, p_pagina, p_tamanho);
  end if;
  return null;
end;
$$;

drop function app.exportacao_com_busca(text);
drop function app.penalidades_exportar(jsonb, int, int);
drop function app.penalidades_lista(jsonb);
drop function app.penalidades_filtros(jsonb);
drop function app.moderacao_exportar(jsonb, int, int);
drop function app.moderacao_linhas(jsonb);
drop function app.moderacao_exportar_filtros(jsonb);
