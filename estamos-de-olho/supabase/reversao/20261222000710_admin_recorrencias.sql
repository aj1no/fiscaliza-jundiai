-- Reversão de migrations/20261222000710_admin_recorrencias.sql (não é migração: roda à mão ou por
-- scripts/admin-v1/reversao.mjs, só na pilha descartável). Devolve as funções de exportação da migração 700 como eram e tira as das
-- recorrências. As exportações já registradas na auditoria e as operações delas ficam.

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
    from (values ('insight', false), ('insight-groups', false), ('insight-days', false), ('insight-hours', false), ('all', true)) t(tipo, detalhado)
$$;

create or replace function app.exportacao_filtros(p_area text, p_filtros jsonb) returns jsonb
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  select case p_area when 'lista' then app.admin_lista_filtros(p_filtros) when 'comunidade' then app.comunidade_filtros(p_filtros)
                     when 'estatisticas' then app.estatisticas_filtros(p_filtros) else app.admin_filtros(p_filtros) end
$$;

create or replace function app.estatisticas_exportar(p jsonb, p_tipo text, p_pagina int, p_tamanho int) returns jsonb
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  with l as materialized (select * from app.estatisticas_linhas(p, p_tipo))
  select jsonb_build_object(
    'colunas', app.estatisticas_colunas(p_tipo),
    'linhas', (select coalesce(jsonb_agg(l.linha order by l.ordem), '[]'::jsonb) from l
                where l.ordem > (p_pagina - 1)::bigint * p_tamanho and l.ordem <= p_pagina::bigint * p_tamanho),
    'total', (select count(*) from l), 'pagina', p_pagina, 'paginas', (select ceil(count(*)::numeric / p_tamanho)::int from l),
    'impressao', (select md5(coalesce(string_agg(l.linha::text, ',' order by l.ordem), '')) from l))
$$;

drop function public.admin_recorrencia_candidatos(uuid);
drop function public.admin_recorrencias(jsonb, int, text, text, int, int, jsonb);
drop function app.recorrencias_linhas(jsonb);
drop function app.recorrencias_colunas();
drop function app.recorrencias_filtros(jsonb);
drop function app.recorrencia_conserto(uuid, int, timestamptz, boolean);
drop function app.recorrencia_ponta(uuid, boolean);
drop function app.recorrencia_contagens(bigint, bigint);
drop function app.recorrencia_lista(jsonb, int, text, text);
drop function app.recorrencia_pares(jsonb, int);
drop function app.recorrencia_xyz(extensions.geography);
drop function app.recorrencia_candidatos(uuid);
