-- Painel administrativo (lote 08): os Relatórios: os números do editor, da prévia e do arquivo, e a lista de ocorrências dele.
-- Nada é contado aqui. O total, o anterior, os grupos, a série e os horários saem das funções das Estatísticas (migração 700), sobre o recorte
-- da Visão geral; o pgTAP 68 prova que os mesmos filtros dão os mesmos números nas telas. O que muda é o recorte aceitar vários bairros e
-- várias categorias, que só o relatório pede.
-- O relatório circula fora do painel: não traz rua, conta, apelido nem o número de participantes, e o ponto exato só vai a quem tem mapa R.
-- Reversão: supabase/reversao/20261222000800_admin_relatorio.sql.

-- ===== o recorte com várias escolhas =====
-- Igual à da migração 300, com bairros e categorias (listas; ausente ou nulo: todos). Com bairros escolhidos, a ocorrência sem bairro fica
-- fora. Os filtros das outras telas passam por app.admin_filtros, que não devolve essas chaves: para elas nada muda.
create or replace function app.admin_recorte_base(p jsonb)
returns table (problema_id uuid, protocolo bigint, categoria public.categoria, bairro_id int, situacao text,
               criado_em timestamptz, resolvido_em timestamptz, dias_conserto numeric, ponto extensions.geography)
language sql stable
as $$
  select pr.id, pr.protocolo, pr.categoria, pr.bairro_id,
         app.situacao_regra(pr.status, pr.id, pr.analise_recusada_em, pr.publicado_em),
         pr.criado_em, pr.resolvido_em,
         case when pr.status = 'resolvido'::public.status_problema
              then round((extract(epoch from (c.fim - c.inicio)) / 86400)::numeric, 1) end,
         pr.ponto
    from public.problemas pr
    left join public.ciclos c on c.problema_id = pr.id and c.numero = pr.ciclo_atual
   where pr.criado_em >= ((p->>'de')::date)::timestamp at time zone 'America/Sao_Paulo'
     and pr.criado_em < ((p->>'ate')::date + 1)::timestamp at time zone 'America/Sao_Paulo'
     and (p->>'bairro' is null or pr.bairro_id = (p->>'bairro')::int)
     and (p->>'categoria' is null or pr.categoria = (p->>'categoria')::public.categoria)
     and (p->>'bairros' is null or p->'bairros' @> to_jsonb(pr.bairro_id))
     and (p->>'categorias' is null or p->'categorias' ? pr.categoria::text)
$$;

-- Os filtros conferidos: {de, ate, bairros, categorias, situacao}. Lista vazia é o mesmo que nenhuma escolha. bairro e categoria, os nomes das
-- outras telas, são recusados: ignorados, dariam um relatório da cidade inteira a quem pediu um bairro.
create function app.relatorio_filtros(p jsonb) returns jsonb
language plpgsql stable
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_f jsonb := app.admin_filtros(p) - 'bairro' - 'categoria';
  v_bairros jsonb;
  v_categorias jsonb;
begin
  if nullif(p->>'bairro', '') is not null or nullif(p->>'categoria', '') is not null
     or coalesce(jsonb_typeof(p->'bairros'), 'null') not in ('array', 'null') or coalesce(jsonb_typeof(p->'categorias'), 'null') not in ('array', 'null') then
    raise exception 'parametros_invalidos';
  end if;
  v_bairros := case when jsonb_typeof(p->'bairros') = 'array' then p->'bairros' else '[]'::jsonb end;
  v_categorias := case when jsonb_typeof(p->'categorias') = 'array' then p->'categorias' else '[]'::jsonb end;
  if exists (select 1 from jsonb_array_elements(v_bairros) x where jsonb_typeof(x) <> 'number' or not exists (select 1 from public.bairros b where to_jsonb(b.id) = x))
     or exists (select 1 from jsonb_array_elements(v_categorias) x where jsonb_typeof(x) <> 'string' or x#>>'{}' <> all (enum_range(null::public.categoria)::text[])) then
    raise exception 'parametros_invalidos';
  end if;
  return v_f || jsonb_build_object(
    'bairros', (select jsonb_agg(distinct x) from jsonb_array_elements(v_bairros) x),
    'categorias', (select jsonb_agg(c order by c) from unnest(enum_range(null::public.categoria)) c where v_categorias ? c::text));
end;
$$;

-- ===== o que a tela chama =====
-- p_secoes: as seções escolhidas, com os códigos do editor. Cada uma traz só as suas chaves; as de sempre são filtros, secoes, gerado_em,
-- inicio_dados, total e atual. overview não acrescenta nada: mostra atual.
-- As medidas são as das Estatísticas, sem participantes. O anterior é o da Visão geral (app.referencia_valida, automática): quando não vale vem
-- nulo, com o motivo. Intervalos da tendência: um dia até 45 dias, 7 até 180 e 14 acima, contados do fim, como nas outras telas.
create function public.admin_relatorio_dados(p_filtros jsonb, p_secoes text[]) returns jsonb
language plpgsql stable security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_ordem constant text[] := array['overview', 'map', 'trend', 'categories', 'districts', 'compare', 'hours'];
  v_f jsonb;
  v_atual jsonb;
  v_ref jsonb;
  v_ant jsonb;
  v_motivo text;
  v_bairros jsonb;
  v_ponto boolean;
  v_dias int;
  v_passo int;
  v jsonb;
begin
  perform app.exigir_permissao('relatorios', 'r');
  if p_secoes is null or not p_secoes <@ v_ordem then
    raise exception 'parametros_invalidos';
  end if;
  v_f := app.relatorio_filtros(p_filtros);
  v_atual := app.estatisticas_total(v_f) - 'participantes';
  v := jsonb_build_object(
    'filtros', v_f, 'secoes', (select coalesce(jsonb_agg(s order by o), '[]'::jsonb) from unnest(v_ordem) with ordinality t(s, o) where s = any (p_secoes)),
    'gerado_em', app.agora(), 'inicio_dados', app.inicio_dados(), 'total', v_atual->'recebidos', 'atual', v_atual);

  if 'compare' = any (p_secoes) then
    v_ref := app.referencia_valida(v_f, null);
    v_ant := app.estatisticas_total(app.referencia_filtros(v_f, v_ref)) - 'participantes';
    v_motivo := coalesce(v_ref->>'motivo', case when (v_ant->>'recebidos')::int = 0 then 'base_zero' end);
    v := v || jsonb_build_object('referencia', v_ref, 'anterior', v_ant, 'comparavel', v_motivo is null, 'motivo_sem_comparacao', v_motivo)
           || app.estatisticas_comparar(v_atual, v_ant);
  end if;

  if p_secoes && array['districts', 'map'] then
    select coalesce(jsonb_agg(jsonb_build_object('bairro_id', g.chave::int, 'nome', g.nome, 'atual', g.atual - 'participantes') order by g.ordem), '[]'::jsonb)
      into v_bairros from app.estatisticas_grupos(v_f, null, 'bairro', 'recebidos') g;
  end if;
  if 'districts' = any (p_secoes) then
    v := v || jsonb_build_object('por_bairro', v_bairros);
  end if;
  if 'map' = any (p_secoes) then
    v_ponto := app.membro_tem('mapa', 'r');
    v := v || jsonb_build_object('mapa', jsonb_build_object(
      'bairros', (select coalesce(jsonb_agg(jsonb_build_object('bairro_id', b->'bairro_id', 'nome', b->'nome', 'recebidos', b->'atual'->'recebidos', 'taxa', b->'atual'->'taxa') order by o), '[]'::jsonb)
                    from jsonb_array_elements(v_bairros) with ordinality t(b, o)),
      'com_pontos', v_ponto,
      'pontos', case when v_ponto then
        (select coalesce(jsonb_agg(jsonb_build_array(ST_X(r.ponto::geometry), ST_Y(r.ponto::geometry)) order by r.protocolo), '[]'::jsonb) from app.admin_recorte(v_f) r) end));
  end if;

  if 'categories' = any (p_secoes) then
    v := v || jsonb_build_object('por_categoria',
      (select coalesce(jsonb_agg(jsonb_build_object('categoria', g.chave, 'atual', g.atual - 'participantes') order by g.ordem), '[]'::jsonb)
         from app.estatisticas_grupos(v_f, null, 'categoria', 'recebidos') g));
  end if;
  if 'trend' = any (p_secoes) then
    v_dias := (v_f->>'ate')::date - (v_f->>'de')::date + 1;
    v_passo := case when v_dias > 180 then 14 when v_dias > 45 then 7 else 1 end;
    v := v || jsonb_build_object('passo', v_passo, 'tendencia',
      (select jsonb_agg(jsonb_build_object('de', s.de, 'ate', s.ate, 'parcial', s.parcial, 'atual', s.atual - 'participantes') order by s.ordem)
         from app.estatisticas_serie(v_f, null, v_passo) s));
  end if;
  if 'hours' = any (p_secoes) then
    v := v || jsonb_build_object('horarios',
      (select jsonb_agg(jsonb_build_object('dia', h.dia, 'faixa', h.faixa, 'atual', h.atual) order by h.dia, h.faixa) from app.estatisticas_horarios(v_f, null) h));
  end if;
  return v;
end;
$$;

-- ===== a lista de ocorrências do arquivo =====
-- Uma página, no formato de admin_exportar (que confere permissão, pedido e página), com as colunas do kit. O dia e a hora são os de Jundiaí.
-- As linhas só viram JSON na página pedida; a impressão é do período inteiro.
create function app.relatorio_exportar(p jsonb, p_pagina int, p_tamanho int) returns jsonb
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  with m as materialized (select app.membro_tem('mapa', 'r') as ponto),
  l as materialized (
    select row_number() over (order by r.protocolo) as ordem, r.protocolo, r.criado_em, b.nome as bairro, r.categoria, r.situacao, r.dias_conserto,
           case when m.ponto then r.ponto end as ponto
      from m cross join app.admin_recorte(p) r left join public.bairros b on b.id = r.bairro_id
  )
  select jsonb_build_object(
    'colunas', '[{"chave":"protocolo","rotulo":"Protocolo","tipo":"texto"},
                 {"chave":"data","rotulo":"Data","tipo":"data"},
                 {"chave":"horario","rotulo":"Horário","tipo":"texto"},
                 {"chave":"bairro","rotulo":"Bairro","tipo":"texto"},
                 {"chave":"categoria","rotulo":"Categoria","tipo":"categoria"},
                 {"chave":"situacao","rotulo":"Situação","tipo":"situacao"},
                 {"chave":"dias_conserto","rotulo":"Dias até conserto","tipo":"decimal"}]'::jsonb
               || case when (select m.ponto from m) then '[{"chave":"latitude","rotulo":"Latitude","tipo":"coordenada"},
                                                           {"chave":"longitude","rotulo":"Longitude","tipo":"coordenada"}]'::jsonb else '[]'::jsonb end,
    'linhas', (select coalesce(jsonb_agg(
                 jsonb_build_object('protocolo', app.protocolo_texto(l.protocolo), 'data', app.dia_local(l.criado_em),
                                    'horario', to_char(l.criado_em at time zone 'America/Sao_Paulo', 'HH24:MI'), 'bairro', l.bairro, 'categoria', l.categoria,
                                    'situacao', l.situacao, 'dias_conserto', l.dias_conserto)
                 || case when m.ponto then jsonb_build_object('latitude', ST_Y(l.ponto::geometry), 'longitude', ST_X(l.ponto::geometry)) else '{}'::jsonb end
                 order by l.ordem), '[]'::jsonb) from l cross join m
                where l.ordem > (p_pagina - 1)::bigint * p_tamanho and l.ordem <= p_pagina::bigint * p_tamanho),
    'total', (select count(*) from l), 'pagina', p_pagina, 'paginas', (select ceil(count(*)::numeric / p_tamanho)::int from l),
    'impressao', (select md5(coalesce(string_agg(l::text, ',' order by l.ordem), '')) from l))
$$;

-- As áreas com formato próprio, num lugar só. Nulo: os tipos comuns, que admin_exportar mesma monta.
create function app.exportar_da_area(p_area text, p_tipo text, p_f jsonb, p_pagina int, p_tamanho int) returns jsonb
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

revoke all on function app.relatorio_filtros(jsonb), app.relatorio_exportar(jsonb, int, int), app.exportar_da_area(text, text, jsonb, int, int) from public, anon, authenticated;
revoke all on function public.admin_relatorio_dados(jsonb, text[]) from public, anon;
grant execute on function public.admin_relatorio_dados(jsonb, text[]) to authenticated;

-- ===== o que muda nas funções que já existiam =====
-- relatorio: o PDF, ou o Excel sem a lista. Só deixa o rastro das três fases; os números são os de admin_relatorio_dados. ocorrencias: o Excel com
-- a aba Ocorrências, uma linha por ocorrência, e por isso exige lista R.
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

-- Igual à da migração 700, com o desvio por área em app.exportar_da_area. A lista de ocorrências do relatório aceita até 10.000 linhas por
-- página: cada página refaz a conta do período inteiro, e com páginas de 1.000 um ano cheio recomeçaria a cada mudança.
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
  if p_pagina is null or p_pagina < 1 or p_tamanho is null or p_tamanho < 1
     or p_tamanho > (case when p_area = 'relatorios' and p_tipo = 'ocorrencias' then 10000 else 1000 end) then
    raise exception 'parametros_invalidos';
  end if;
  select o.resultado->'filtros' into v_f from app.admin_operacoes o
   where o.operacao_id = p_operacao and o.acao = 'exportacao' and o.ator = auth.uid()
     and o.resultado @> jsonb_build_object('area', p_area, 'tipo', p_tipo) and not o.resultado ? 'fim';
  if not found then
    raise exception 'exportacao_nao_registrada';
  end if;
  -- as áreas com formato próprio; nulo: os cinco tipos comuns, abaixo
  v_linhas := app.exportar_da_area(p_area, p_tipo, v_f, p_pagina, p_tamanho);
  if v_linhas is not null then
    return v_linhas;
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
