-- Reversão de migrations/20261222000700_admin_estatisticas.sql (não é migração: roda à mão ou por
-- scripts/admin-v1/reversao.mjs, só na pilha descartável). Devolve as funções de exportação do lote 06 como eram e tira as das
-- Estatísticas. As exportações já registradas na auditoria e as operações delas ficam.

create or replace function app.exportacoes_permitidas() returns table (area text, tipo text, detalhado boolean)
language sql immutable
set search_path = public, app, extensions, pg_temp
as $$
  select a.area, t.tipo, t.detalhado
    from (values ('geral'), ('mapa'), ('lista')) a(area)
   cross join (values ('all', true), ('matrix', false), ('d', false), ('c', false), ('b', false)) t(tipo, detalhado)
  union all
  select 'comunidade', 'diretorio', false
$$;

create or replace function app.exportacao_filtros(p_area text, p_filtros jsonb) returns jsonb
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  select case p_area when 'lista' then app.admin_lista_filtros(p_filtros) when 'comunidade' then app.comunidade_filtros(p_filtros) else app.admin_filtros(p_filtros) end
$$;

create or replace function public.admin_exportar(p_operacao uuid, p_area text, p_tipo text, p_pagina int, p_tamanho int default 1000) returns jsonb
language plpgsql stable security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_f jsonb;
  v_ponto boolean;
  v_matriz jsonb;
  v_pular bigint;
  v_colunas jsonb;
  v_linhas jsonb;
  v_total int;
  v_impressao text;
begin
  perform app.exigir_exportacao(p_area, p_tipo);
  if p_pagina is null or p_pagina < 1 or p_tamanho is null or p_tamanho not between 1 and 1000 then
    raise exception 'parametros_invalidos';
  end if;
  select o.resultado->'filtros' into v_f from app.admin_operacoes o
   where o.operacao_id = p_operacao and o.acao = 'exportacao' and o.ator = auth.uid()
     and o.resultado @> jsonb_build_object('area', p_area, 'tipo', p_tipo) and not o.resultado ? 'fim';
  if not found then
    raise exception 'exportacao_nao_registrada';
  end if;
  if p_area = 'lista' then
    return app.admin_lista_exportar(v_f, p_tipo, p_pagina, p_tamanho);
  elsif p_area = 'comunidade' then
    return app.comunidade_exportar(v_f, p_pagina, p_tamanho);
  end if;
  v_pular := (p_pagina - 1)::bigint * p_tamanho;

  if p_tipo = 'all' then
    v_ponto := app.membro_tem('mapa', 'r');
    v_colunas := '[{"chave":"protocolo","rotulo":"Protocolo","tipo":"texto"},
                   {"chave":"registro","rotulo":"Registro","tipo":"datahora"},
                   {"chave":"categoria","rotulo":"Categoria","tipo":"categoria"},
                   {"chave":"bairro","rotulo":"Bairro","tipo":"texto"},
                   {"chave":"situacao","rotulo":"Situação","tipo":"situacao"},
                   {"chave":"resolvido_em","rotulo":"Data de resolução","tipo":"datahora"},
                   {"chave":"dias_conserto","rotulo":"Dias até a resolução","tipo":"decimal"},
                   {"chave":"em_analise","rotulo":"Em análise","tipo":"booleano"}]'::jsonb
      || case when v_ponto then '[{"chave":"latitude","rotulo":"Latitude","tipo":"coordenada"},
                                  {"chave":"longitude","rotulo":"Longitude","tipo":"coordenada"}]'::jsonb else '[]'::jsonb end;
    select count(*), md5(coalesce(string_agg(row(r.protocolo, r.criado_em, r.categoria, b.nome, r.situacao, r.resolvido_em,
             r.dias_conserto, pr.em_analise, case when v_ponto then r.ponto end)::text, ',' order by r.protocolo), ''))
      into v_total, v_impressao
      from app.admin_recorte(v_f) r
      join public.problemas pr on pr.id = r.problema_id
      left join public.bairros b on b.id = r.bairro_id;
    select coalesce(jsonb_agg(
             jsonb_build_object('protocolo', app.protocolo_texto(g.protocolo), 'registro', g.criado_em, 'categoria', g.categoria,
                                'bairro', b.nome, 'situacao', g.situacao, 'resolvido_em', g.resolvido_em,
                                'dias_conserto', g.dias_conserto, 'em_analise', pr.em_analise)
             || case when v_ponto then jsonb_build_object('latitude', ST_Y(g.ponto::geometry), 'longitude', ST_X(g.ponto::geometry))
                     else '{}'::jsonb end
             order by g.protocolo), '[]'::jsonb)
      into v_linhas
      from (select r.* from app.admin_recorte(v_f) r order by r.protocolo offset v_pular limit p_tamanho) g
      join public.problemas pr on pr.id = g.problema_id
      left join public.bairros b on b.id = g.bairro_id;

  elsif p_tipo = 'matrix' then
    v_matriz := app.admin_matriz(v_f);
    select '[{"chave":"bairro","rotulo":"Bairro","tipo":"texto"}]'::jsonb
           || coalesce(jsonb_agg(jsonb_build_object('chave', c->>'categoria', 'rotulo', c->>'categoria', 'tipo', 'inteiro', 'catalogo', 'categoria') order by o), '[]'::jsonb)
           || '[{"chave":"total","rotulo":"Total","tipo":"inteiro"}]'::jsonb
      into v_colunas from jsonb_array_elements(v_matriz->'categorias') with ordinality t(c, o);
    v_total := jsonb_array_length(v_matriz->'linhas');
    v_impressao := md5(v_matriz::text);
    select coalesce(jsonb_agg(jsonb_build_object('bairro', l->'nome', 'total', l->'total') || (l->'celulas') order by o), '[]'::jsonb)
      into v_linhas from jsonb_array_elements(v_matriz->'linhas') with ordinality t(l, o)
     where o > v_pular and o <= v_pular + p_tamanho;

  else
    v_colunas := case p_tipo when 'd' then '[{"chave":"data","rotulo":"Data","tipo":"data"}]'::jsonb
                             when 'c' then '[{"chave":"categoria","rotulo":"Categoria","tipo":"categoria"}]'::jsonb
                             else '[{"chave":"bairro","rotulo":"Bairro","tipo":"texto"}]'::jsonb end
      || '[{"chave":"recebidos","rotulo":"Recebidos","tipo":"inteiro"},
           {"chave":"abertos","rotulo":"Em aberto","tipo":"inteiro"},
           {"chave":"validacao","rotulo":"Em validação","tipo":"inteiro"},
           {"chave":"resolvidos","rotulo":"Resolvidos","tipo":"inteiro"},
           {"chave":"expirados","rotulo":"Expirados","tipo":"inteiro"}]'::jsonb
      || case when p_tipo = 'd' then '[]'::jsonb else
         '[{"chave":"taxa_resolucao","rotulo":"Taxa de resolução (%)","tipo":"decimal"},
           {"chave":"tempo_medio","rotulo":"Tempo médio (dias)","tipo":"decimal"},
           {"chave":"tempo_mediano","rotulo":"Tempo mediano (dias)","tipo":"decimal"}]'::jsonb end
      || '[{"chave":"consertos","rotulo":"Consertos concluídos no período","tipo":"inteiro"}]'::jsonb;
    with g as materialized (select * from app.admin_resumo_grupos(v_f, p_tipo))
    select (select count(*) from g), (select md5(coalesce(string_agg(g.linha::text, ',' order by g.ordem), '')) from g),
           (select coalesce(jsonb_agg(g.linha order by g.ordem), '[]'::jsonb) from g
             where g.ordem > v_pular and g.ordem <= v_pular + p_tamanho)
      into v_total, v_impressao, v_linhas;
  end if;

  return jsonb_build_object('colunas', v_colunas, 'linhas', v_linhas, 'total', v_total, 'pagina', p_pagina,
                            'paginas', ceil(v_total::numeric / p_tamanho)::int, 'impressao', v_impressao);
end;
$$;

drop function public.admin_estatisticas_horarios(jsonb, jsonb);
drop function public.admin_estatisticas_grupos(jsonb, jsonb, text);
drop function public.admin_estatisticas(jsonb, jsonb, int);
drop function app.estatisticas_exportar(jsonb, text, int, int);
drop function app.estatisticas_linhas(jsonb, text);
drop function app.estatisticas_colunas(text);
drop function app.estatisticas_filtros(jsonb);
drop function app.estatisticas_horarios(jsonb, jsonb);
drop function app.estatisticas_serie(jsonb, jsonb, int);
drop function app.estatisticas_grupos_json(jsonb, jsonb, text);
drop function app.estatisticas_grupos(jsonb, jsonb, text, text);
drop function app.estatisticas_comparar(jsonb, jsonb);
drop function app.estatisticas_medidas(jsonb, text, int);
drop function app.estatisticas_total(jsonb);
drop function app.estatisticas_montar(jsonb, int, jsonb);
drop function app.referencia_filtros(jsonb, jsonb);
drop function app.referencia_valida(jsonb, jsonb);
