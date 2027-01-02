-- Painel administrativo (lote 07): as Estatísticas: indicadores com a referência, série, situação, bairros e categorias, dias e horários e a
-- exportação deles.
-- A coorte é a mesma da Visão geral e do Mapa (app.admin_recorte): a ocorrência, pela data do primeiro relato e pela situação de hoje, com os
-- recusados fora e o reaberto contado uma vez. O total vem de app.admin_indicadores; os recortes por bairro, categoria e intervalo, que ela
-- não faz, vêm de app.estatisticas_medidas, e o pgTAP 66 prova que as duas dizem o mesmo.
-- Participantes: as contas distintas com relato nas ocorrências da coorte, de qualquer data e ciclo. É só um número (D9). A conta excluída
-- fica fora: contada, ela deixaria ver que duas ocorrências são da mesma pessoa. A conta banida e o relato oculto entram.
-- Sem comparação (R85): a variação é nula e o motivo vem junto, nunca 0% nem infinito.
-- admin_metricas_perguntas (D21) não muda aqui: a migração 230 já a pôs em configuracoes R.
-- Reversão: supabase/reversao/20261222000700_admin_estatisticas.sql.

-- ===== a referência =====
-- p_filtros vem de app.admin_filtros. p_referencia: {modo: auto|manual|nenhum, de, ate}; ausente é auto.
--   auto: o mesmo período anterior da Visão geral (app.admin_filtros_anterior).
--   manual: começa em de, com a mesma duração do principal; ate é opcional e, se vier, tem de ser o fim dessa duração.
-- A que não serve volta com valida = false, sem datas e com o motivo; só o pedido malfeito é erro.
create function app.referencia_valida(p_filtros jsonb, p_referencia jsonb) returns jsonb
language plpgsql stable
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_modo text;
  v_de_txt text;
  v_ate_txt text;
  v_de date;
  v_ate date;
  v_ant jsonb;
  v_dias int := (p_filtros->>'ate')::date - (p_filtros->>'de')::date;
  v_motivo text;
begin
  if coalesce(jsonb_typeof(p_referencia), 'null') not in ('object', 'null') then
    raise exception 'parametros_invalidos';
  end if;
  v_modo := coalesce(nullif(p_referencia->>'modo', ''), 'auto');
  if v_modo not in ('auto', 'manual', 'nenhum') then
    raise exception 'parametros_invalidos';
  end if;

  if v_modo = 'nenhum' then
    v_motivo := 'desligada';
  elsif v_modo = 'auto' then
    v_ant := app.admin_filtros_anterior(p_filtros);
    v_de := v_ant->>'de';
    v_ate := v_ant->>'ate';
    v_motivo := case when v_ant is null then 'antes_do_inicio' end;
  else
    v_de_txt := nullif(p_referencia->>'de', '');
    v_ate_txt := nullif(p_referencia->>'ate', '');
    if v_de_txt is null then
      raise exception 'parametros_invalidos';
    end if;
    if v_de_txt !~ '^\d{4}-\d{2}-\d{2}$' or v_ate_txt !~ '^\d{4}-\d{2}-\d{2}$' then
      raise exception 'periodo_invalido';
    end if;
    begin
      v_de := v_de_txt::date;
      v_ate := coalesce(v_ate_txt::date, v_de + v_dias);
    exception when datetime_field_overflow or invalid_datetime_format then
      raise exception 'periodo_invalido';
    end;
    v_motivo := case when v_ate - v_de <> v_dias then 'duracao_diferente'
                     when v_ate >= (p_filtros->>'de')::date then 'sobreposta'
                     when v_de < app.hoje() - 364 then 'fora_dos_365_dias'
                     when app.inicio_dados() is null or v_de < app.inicio_dados() then 'antes_do_inicio' end;
  end if;
  return jsonb_build_object('modo', v_modo, 'valida', v_motivo is null, 'de', case when v_motivo is null then v_de end,
                            'ate', case when v_motivo is null then v_ate end, 'motivo', v_motivo);
end;
$$;

-- Os filtros do período de referência; nulo quando ela não vale (e o recorte de nulo não tem linha).
create function app.referencia_filtros(p_filtros jsonb, p_referencia jsonb) returns jsonb
language sql immutable
set search_path = public, app, extensions, pg_temp
as $$
  select case when (p_referencia->>'valida')::boolean
              then p_filtros || jsonb_build_object('de', p_referencia->'de', 'ate', p_referencia->'ate') end
$$;

-- ===== as medidas =====
-- Os nomes da tela a partir dos de app.admin_indicadores. A taxa inclui todas as situações: com filtro de situação ela não existe.
create function app.estatisticas_montar(p_indicadores jsonb, p_participantes int, p jsonb) returns jsonb
language sql immutable
set search_path = public, app, extensions, pg_temp
as $$
  select jsonb_build_object(
           'recebidos', coalesce((p_indicadores->>'recebidos')::int, 0),
           'taxa', case when p->>'situacao' is null
                        then round(100.0 * (p_indicadores->>'resolvidos')::int / nullif((p_indicadores->>'recebidos')::int, 0), 1) end,
           'mediana_dias', (p_indicadores->>'tempo_mediano')::numeric,
           'participantes', coalesce(p_participantes, 0),
           'media_dias', (p_indicadores->>'tempo_medio')::numeric,
           'abertos', coalesce((p_indicadores->>'abertos')::int, 0),
           'validacao', coalesce((p_indicadores->>'validacao')::int, 0),
           'resolvidos', coalesce((p_indicadores->>'resolvidos')::int, 0),
           'expirados', coalesce((p_indicadores->>'expirados')::int, 0))
$$;

-- Sem laço aninhado, aqui e em app.estatisticas_medidas: o planejador supõe uma linha no recorte (os filtros vêm em jsonb) e pode cruzar todos
-- os relatos com todas as ocorrências.
create function app.estatisticas_total(p jsonb) returns jsonb
language sql stable
set search_path = public, app, extensions, pg_temp
set enable_nestloop = off
as $$
  select case when p is not null then app.estatisticas_montar(
           app.admin_indicadores(p),
           (select count(distinct re.usuario_id)::int from app.admin_recorte(p) r
              join public.relatos re on re.problema_id = r.problema_id
             where re.usuario_id not in (select pf.id from public.perfis pf where pf.excluido)), p) end
$$;

-- As mesmas medidas por grupo. p_dimensao: bairro (chave nula: sem bairro), categoria ou intervalo (a caixa de p_passo dias, contada do fim
-- para trás, como em admin_painel_serie). Só os grupos com ocorrência.
create function app.estatisticas_medidas(p jsonb, p_dimensao text, p_passo int) returns table (chave text, medidas jsonb)
language sql stable
set search_path = public, app, extensions, pg_temp
set enable_nestloop = off
as $$
  with r as materialized (
    select case p_dimensao when 'bairro' then x.bairro_id::text when 'categoria' then x.categoria::text
                           else (((p->>'ate')::date - app.dia_local(x.criado_em)) / p_passo)::text end as g,
           x.problema_id, x.situacao, x.dias_conserto
      from app.admin_recorte(p) x
  ),
  m as (
    select r.g, jsonb_build_object(
             'recebidos', count(*),
             'abertos', count(*) filter (where r.situacao = 'aberto'),
             'validacao', count(*) filter (where r.situacao = 'validacao'),
             'resolvidos', count(*) filter (where r.situacao = 'resolvido'),
             'expirados', count(*) filter (where r.situacao = 'expirado'),
             'tempo_medio', round(avg(r.dias_conserto), 1),
             'tempo_mediano', round((percentile_cont(0.5) within group (order by r.dias_conserto))::numeric, 1)) as i
      from r group by 1
  ),
  q as materialized (
    select r.g, count(distinct re.usuario_id)::int as n
      from r join public.relatos re on re.problema_id = r.problema_id
     where re.usuario_id not in (select pf.id from public.perfis pf where pf.excluido)
     group by 1
  )
  select m.g, app.estatisticas_montar(m.i, q.n, p) from m left join q on q.g is not distinct from m.g
$$;

-- {variacao, motivos}. Taxa em pontos percentuais e tempos em dias, pela diferença dos valores mostrados; o resto em %, com uma casa.
-- Cada variação nula tem o seu motivo: base_zero ou sem_valor (o indicador não existe num dos lados). Sem referência, os motivos vêm
-- vazios: o motivo é o dela.
create function app.estatisticas_comparar(p_atual jsonb, p_anterior jsonb) returns jsonb
language sql immutable
set search_path = public, app, extensions, pg_temp
as $$
  with v as (
    select a.key as k, (a.value#>>'{}')::numeric as x, (p_anterior->>a.key)::numeric as y,
           a.key in ('taxa', 'mediana_dias', 'media_dias') as diferenca
      from jsonb_each(p_atual) a
  ),
  d as (select v.*, case when v.diferenca then v.x - v.y else round(100 * (v.x / nullif(v.y, 0) - 1), 1) end as var from v)
  select jsonb_build_object(
    'variacao', jsonb_object_agg(d.k, d.var),
    'motivos', coalesce(jsonb_object_agg(d.k, case when d.diferenca then 'sem_valor' else 'base_zero' end)
                          filter (where d.var is null and p_anterior is not null), '{}'::jsonb))
    from d
$$;

-- ===== grupos, série e horários =====
-- p_ant: os filtros da referência, ou nulo. Entra o grupo com ocorrência em qualquer um dos dois períodos.
-- Ordem: p_indicador do maior para o menor (sem valor no fim), depois recebidos e, no empate, o nome do bairro ou a ordem do catálogo.
create function app.estatisticas_grupos(p jsonb, p_ant jsonb, p_dimensao text, p_indicador text)
returns table (ordem bigint, chave text, nome text, atual jsonb, anterior jsonb, comparacao jsonb)
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  with a as materialized (select * from app.estatisticas_medidas(p, p_dimensao, null)),
  b as materialized (select * from app.estatisticas_medidas(p_ant, p_dimensao, null)),
  g as (select a.chave from a union select b.chave from b),
  x as (
    select g.chave, case p_dimensao when 'bairro' then ba.nome else g.chave end as nome,
           coalesce(a.medidas, app.estatisticas_montar('{}', 0, p)) as atual,
           case when p_ant is not null then coalesce(b.medidas, app.estatisticas_montar('{}', 0, p_ant)) end as anterior
      from g
      left join a on a.chave is not distinct from g.chave
      left join b on b.chave is not distinct from g.chave
      left join public.bairros ba on p_dimensao = 'bairro' and ba.id::text = g.chave
  )
  select row_number() over (order by (x.atual->>p_indicador)::numeric desc nulls last, (x.atual->>'recebidos')::int desc,
                                     case when p_dimensao = 'categoria' then x.chave::public.categoria end,
                                     app.sem_acento(x.nome), x.chave),
         x.chave, x.nome, x.atual, x.anterior, app.estatisticas_comparar(x.atual, x.anterior)
    from x
$$;

create function app.estatisticas_grupos_json(p jsonb, p_ant jsonb, p_dimensao text) returns jsonb
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  select coalesce(jsonb_agg(
           case p_dimensao when 'bairro' then jsonb_build_object('bairro_id', g.chave::int, 'nome', g.nome)
                           else jsonb_build_object('categoria', g.chave) end
           || jsonb_build_object('atual', g.atual, 'anterior', g.anterior) || g.comparacao order by g.ordem), '[]'::jsonb)
    from app.estatisticas_grupos(p, p_ant, case p_dimensao when 'bairro' then 'bairro' else 'categoria' end, 'recebidos') g
$$;

-- As caixas de admin_painel_serie, em ordem de data; as duas séries andam juntas, dia a dia, porque têm a mesma duração.
create function app.estatisticas_serie(p jsonb, p_ant jsonb, p_passo int)
returns table (ordem bigint, de date, ate date, parcial boolean, anterior_de date, anterior_ate date, atual jsonb, anterior jsonb)
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  with a as materialized (select * from app.estatisticas_medidas(p, 'intervalo', p_passo)),
  b as materialized (select * from app.estatisticas_medidas(p_ant, 'intervalo', p_passo)),
  c as (
    select g.i, greatest((p->>'de')::date, (p->>'ate')::date - (g.i + 1) * p_passo + 1) as de, (p->>'ate')::date - g.i * p_passo as ate,
           (p->>'ate')::date - (g.i + 1) * p_passo + 1 < (p->>'de')::date as parcial,
           (p->>'de')::date - (p_ant->>'de')::date as recuo
      from generate_series(0, ((p->>'ate')::date - (p->>'de')::date) / p_passo) g(i)
  )
  select row_number() over (order by c.i desc), c.de, c.ate, c.parcial, c.de - c.recuo, c.ate - c.recuo,
         coalesce(a.medidas, app.estatisticas_montar('{}', 0, p)),
         case when p_ant is not null then coalesce(b.medidas, app.estatisticas_montar('{}', 0, p_ant)) end
    from c
    left join a on a.chave = c.i::text
    left join b on b.chave = c.i::text
$$;

-- As 56 células: dia de 0 (segunda) a 6 (domingo) e faixa de 0 (0h a 3h) a 7 (21h a 24h), na hora de Jundiaí.
create function app.estatisticas_horarios(p jsonb, p_ant jsonb) returns table (dia int, faixa int, atual int, anterior int, variacao numeric)
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  with a as (
    select extract(isodow from h.t)::int - 1 as dia, floor(extract(hour from h.t) / 3)::int as faixa, count(*)::int as n
      from app.admin_recorte(p) r cross join lateral (select r.criado_em at time zone 'America/Sao_Paulo' as t) h group by 1, 2
  ),
  b as (
    select extract(isodow from h.t)::int - 1 as dia, floor(extract(hour from h.t) / 3)::int as faixa, count(*)::int as n
      from app.admin_recorte(p_ant) r cross join lateral (select r.criado_em at time zone 'America/Sao_Paulo' as t) h group by 1, 2
  )
  select d, f, coalesce(a.n, 0), case when p_ant is not null then coalesce(b.n, 0) end, round(100 * (coalesce(a.n, 0)::numeric / b.n - 1), 1)
    from generate_series(0, 6) d cross join generate_series(0, 7) f
    left join a on a.dia = d and a.faixa = f
    left join b on b.dia = d and b.faixa = f
$$;

-- ===== o que a tela chama =====
-- situacoes: as fatias do anel; com os expirados, a soma é o total. por_bairro e por_categoria trazem todos os grupos e todas as medidas:
-- trocar o indicador na tela não pede outra leitura.
create function public.admin_estatisticas(p_filtros jsonb, p_referencia jsonb, p_passo int) returns jsonb
language plpgsql stable security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_f jsonb;
  v_ref jsonb;
  v_ant_f jsonb;
  v_atual jsonb;
  v_ant jsonb;
  v_motivo text;
begin
  perform app.exigir_permissao('estatisticas', 'r');
  if p_passo is null or p_passo not in (1, 7, 30) then
    raise exception 'parametros_invalidos';
  end if;
  v_f := app.admin_filtros(p_filtros);
  v_ref := app.referencia_valida(v_f, p_referencia);
  v_ant_f := app.referencia_filtros(v_f, v_ref);
  v_atual := app.estatisticas_total(v_f);
  v_ant := app.estatisticas_total(v_ant_f);
  v_motivo := coalesce(v_ref->>'motivo', case when (v_ant->>'recebidos')::int = 0 then 'base_zero' end);
  return jsonb_build_object(
    'filtros', v_f, 'referencia', v_ref, 'atual', v_atual, 'anterior', v_ant,
    'comparavel', v_motivo is null, 'motivo_sem_comparacao', v_motivo,
    'passo', p_passo,
    'serie', (select jsonb_agg(jsonb_build_object('de', s.de, 'ate', s.ate, 'parcial', s.parcial, 'anterior_de', s.anterior_de, 'anterior_ate', s.anterior_ate,
                                                  'atual', s.atual, 'anterior', s.anterior) order by s.ordem)
                from app.estatisticas_serie(v_f, v_ant_f, p_passo) s),
    'situacoes', (select jsonb_agg(jsonb_build_object('situacao', x.s, 'total', (v_atual->>x.k)::int,
                                                      'pct', round(100.0 * (v_atual->>x.k)::int / nullif((v_atual->>'recebidos')::int, 0), 1)) order by x.o)
                    from (values (1, 'resolvido', 'resolvidos'), (2, 'aberto', 'abertos'), (3, 'validacao', 'validacao'), (4, 'expirado', 'expirados')) x(o, s, k)),
    'por_bairro', app.estatisticas_grupos_json(v_f, v_ant_f, 'bairro'),
    'por_categoria', app.estatisticas_grupos_json(v_f, v_ant_f, 'categoria'),
    'inicio_dados', app.inicio_dados()) || app.estatisticas_comparar(v_atual, v_ant);
end;
$$;

-- A tabela de uma dimensão: as mesmas linhas de admin_estatisticas.
create function public.admin_estatisticas_grupos(p_filtros jsonb, p_referencia jsonb, p_dimensao text) returns jsonb
language plpgsql stable security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_f jsonb;
  v_ref jsonb;
begin
  perform app.exigir_permissao('estatisticas', 'r');
  if p_dimensao is null or p_dimensao not in ('bairro', 'categoria') then
    raise exception 'parametros_invalidos';
  end if;
  v_f := app.admin_filtros(p_filtros);
  v_ref := app.referencia_valida(v_f, p_referencia);
  return jsonb_build_object('filtros', v_f, 'referencia', v_ref, 'dimensao', p_dimensao,
                            'grupos', app.estatisticas_grupos_json(v_f, app.referencia_filtros(v_f, v_ref), p_dimensao));
end;
$$;

create function public.admin_estatisticas_horarios(p_filtros jsonb, p_referencia jsonb) returns jsonb
language plpgsql stable security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_f jsonb;
  v_ref jsonb;
begin
  perform app.exigir_permissao('estatisticas', 'r');
  v_f := app.admin_filtros(p_filtros);
  v_ref := app.referencia_valida(v_f, p_referencia);
  return (
    select jsonb_build_object('filtros', v_f, 'referencia', v_ref,
             'total', sum(h.atual), 'total_anterior', sum(h.anterior),
             'celulas', jsonb_agg(jsonb_build_object('dia', h.dia, 'faixa', h.faixa, 'atual', h.atual, 'anterior', h.anterior, 'variacao', h.variacao)
                                  order by h.dia, h.faixa))
      from app.estatisticas_horarios(v_f, app.referencia_filtros(v_f, v_ref)) h);
end;
$$;

-- ===== exportação =====
-- Os filtros do recorte e mais: referencia (o pedido, trocado pela referência já resolvida, que continua valendo se o dia virar no meio),
-- passo e indicador.
create function app.estatisticas_filtros(p jsonb) returns jsonb
language plpgsql stable
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_f jsonb := app.admin_filtros(p);
  v_passo text := coalesce(nullif(p->>'passo', ''), '1');
  v_indicador text := coalesce(nullif(p->>'indicador', ''), 'recebidos');
begin
  if v_passo not in ('1', '7', '30') or not app.estatisticas_montar('{}', 0, '{}') ? v_indicador then
    raise exception 'parametros_invalidos';
  end if;
  return v_f || jsonb_build_object('referencia', app.referencia_valida(v_f, p->'referencia'), 'passo', v_passo::int, 'indicador', v_indicador);
end;
$$;

create function app.estatisticas_colunas(p_tipo text) returns jsonb
language sql immutable
set search_path = public, app, extensions, pg_temp
as $$
  select case p_tipo when 'insight-hours' then
           '[{"chave":"dia","rotulo":"Dia","tipo":"texto"},
             {"chave":"faixa","rotulo":"Faixa","tipo":"texto"},
             {"chave":"total","rotulo":"Ocorrências recebidas","tipo":"inteiro"},
             {"chave":"referencia","rotulo":"Referência","tipo":"inteiro"}]'::jsonb
         else
           case when p_tipo = 'insight-groups' then
             '[{"chave":"grupo","rotulo":"Grupo","tipo":"texto"},
               {"chave":"nome","rotulo":"Nome","tipo":"nome_do_grupo"}]'::jsonb else '[]'::jsonb end
           || '[{"chave":"indicador","rotulo":"Indicador","tipo":"indicador"},
                {"chave":"de","rotulo":"De","tipo":"data"},
                {"chave":"ate","rotulo":"Até","tipo":"data"},
                {"chave":"valor","rotulo":"Valor","tipo":"decimal"},
                {"chave":"referencia_de","rotulo":"Referência de","tipo":"data"},
                {"chave":"referencia_ate","rotulo":"Referência até","tipo":"data"},
                {"chave":"valor_referencia","rotulo":"Valor de referência","tipo":"decimal"},
                {"chave":"variacao","rotulo":"Variação","tipo":"variacao"}]'::jsonb end
$$;

create function app.estatisticas_linhas(p jsonb, p_tipo text) returns table (ordem bigint, linha jsonb)
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  with f as materialized (select app.referencia_filtros(p, p->'referencia') as ant),
  ind(o, k) as (values (1, 'recebidos'), (2, 'taxa'), (3, 'mediana_dias'), (4, 'participantes'), (5, 'media_dias'), (6, 'abertos'), (7, 'validacao'),
                       (8, 'resolvidos'), (9, 'expirados')),
  -- cada linha compara um indicador de dois pares de datas
  x as (
    select 1 as g, 1::bigint as o, '{}'::jsonb as nome, (p->>'de')::date as de, (p->>'ate')::date as ate, (f.ant->>'de')::date as ref_de, (f.ant->>'ate')::date as ref_ate,
           app.estatisticas_total(p) as atual, app.estatisticas_total(f.ant) as anterior
      from f where p_tipo = 'insight'
    union all
    select d.g, q.ordem, jsonb_build_object('grupo', d.rotulo, 'nome', q.nome), (p->>'de')::date, (p->>'ate')::date, (f.ant->>'de')::date, (f.ant->>'ate')::date, q.atual, q.anterior
      from f cross join (values (1, 'bairro', 'Bairro'), (2, 'categoria', 'Categoria')) d(g, dimensao, rotulo)
      cross join lateral app.estatisticas_grupos(p, f.ant, d.dimensao, p->>'indicador') q where p_tipo = 'insight-groups'
    union all
    select 1, s.ordem, '{}', s.de, s.ate, s.anterior_de, s.anterior_ate, s.atual, s.anterior
      from f cross join lateral app.estatisticas_serie(p, f.ant, (p->>'passo')::int) s where p_tipo = 'insight-days'
  )
  select row_number() over (order by x.g, x.o, ind.o),
         x.nome || jsonb_build_object('indicador', ind.k, 'de', x.de, 'ate', x.ate, 'valor', x.atual->ind.k,
                                      'referencia_de', x.ref_de, 'referencia_ate', x.ref_ate, 'valor_referencia', x.anterior->ind.k,
                                      'variacao', app.estatisticas_comparar(x.atual, x.anterior)->'variacao'->ind.k)
    from x cross join ind where p_tipo <> 'insight-days' or ind.k = p->>'indicador'
  union all
  select h.dia * 8 + h.faixa + 1,
         jsonb_build_object('dia', (array['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'])[h.dia + 1],
                            'faixa', h.faixa * 3 || 'h – ' || (h.faixa + 1) * 3 || 'h', 'total', h.atual, 'referencia', h.anterior)
    from f cross join lateral app.estatisticas_horarios(p, f.ant) h where p_tipo = 'insight-hours'
$$;

-- Uma página, no formato de admin_exportar (que confere permissão, pedido e página).
create function app.estatisticas_exportar(p jsonb, p_tipo text, p_pagina int, p_tamanho int) returns jsonb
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

revoke all on function app.referencia_valida(jsonb, jsonb), app.referencia_filtros(jsonb, jsonb), app.estatisticas_montar(jsonb, int, jsonb),
  app.estatisticas_total(jsonb), app.estatisticas_medidas(jsonb, text, int), app.estatisticas_comparar(jsonb, jsonb),
  app.estatisticas_grupos(jsonb, jsonb, text, text), app.estatisticas_grupos_json(jsonb, jsonb, text), app.estatisticas_serie(jsonb, jsonb, int),
  app.estatisticas_horarios(jsonb, jsonb), app.estatisticas_filtros(jsonb), app.estatisticas_colunas(text), app.estatisticas_linhas(jsonb, text),
  app.estatisticas_exportar(jsonb, text, int, int) from public, anon, authenticated;
revoke all on function public.admin_estatisticas(jsonb, jsonb, int), public.admin_estatisticas_grupos(jsonb, jsonb, text),
  public.admin_estatisticas_horarios(jsonb, jsonb) from public, anon;
grant execute on function public.admin_estatisticas(jsonb, jsonb, int), public.admin_estatisticas_grupos(jsonb, jsonb, text),
  public.admin_estatisticas_horarios(jsonb, jsonb) to authenticated;

-- ===== o que muda nas funções que já existiam =====
-- Entram os quatro tipos das Estatísticas e, como no kit, as ocorrências detalhadas (que exigem lista R).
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

-- Igual à do lote 06, com o desvio das Estatísticas.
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
  elsif p_area = 'estatisticas' and p_tipo <> 'all' then
    return app.estatisticas_exportar(v_f, p_tipo, p_pagina, p_tamanho);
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
