-- Painel administrativo (lote 04): a exportação da lista de ocorrências, os nomes dos bairros para o filtro
-- dela e "em análise" na ficha. As exportações da Visão geral e do Mapa não mudam.
-- Reversão: supabase/reversao/20261222000420_admin_lista_exportar.sql.

-- ===== o que a lista exporta =====
-- As linhas da aba pedida: quem entra é decidido por app.admin_lista_ordenada, a função da própria lista, e os
-- outros campos vêm da mesma coorte. p vem de app.admin_lista_filtros.
create function app.admin_lista_recorte(p jsonb, p_membro uuid)
returns table (problema_id uuid, protocolo bigint, categoria public.categoria, bairro_id int, bairro text, situacao text, criado_em timestamptz,
               resolvido_em timestamptz, dias_conserto numeric, ponto extensions.geography, duracao_min int, acompanhando boolean)
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  -- materialized: sem isso, a coorte é refeita linha a linha (11 s em 12.527 ocorrências; a API corta em 8 s)
  with l as materialized (select * from app.admin_lista_ordenada(p, p_membro, 'registro', -1)),
       b as materialized (select * from app.admin_recorte_base(p))
  select l.problema_id, l.protocolo, l.categoria, b.bairro_id, l.bairro, l.situacao, l.criado_em,
         b.resolvido_em, b.dias_conserto, b.ponto, l.duracao_min, l.acompanhando
    from l join b on b.problema_id = l.problema_id
   where l.posicao is not null
$$;

-- Os filtros que cada área guarda no pedido.
create function app.exportacao_filtros(p_area text, p_filtros jsonb) returns jsonb
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  select case when p_area = 'lista' then app.admin_lista_filtros(p_filtros) else app.admin_filtros(p_filtros) end
$$;

-- Uma página da exportação da lista, no formato de admin_exportar (que confere permissão, pedido e página).
-- Diferenças das outras áreas: a lista tem as recusadas; os resumos não trazem os consertos do período, que são
-- de qualquer coorte e não seguem aba nem busca; a taxa é a da Visão geral (sem as recusadas) e não existe com
-- aba, situação ou dias sem resolução. A duração anda com o relógio enquanto a ocorrência não termina:
-- fica fora da impressão, senão a leitura recomeçaria sem nada ter mudado.
create function app.admin_lista_exportar(p_f jsonb, p_tipo text, p_pagina int, p_tamanho int) returns jsonb
language plpgsql stable
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_membro uuid := (app.membro_atual()).id;
  v_ponto boolean := app.membro_tem('mapa', 'r');
  v_taxa boolean := p_f->>'situacao' is null and p_f->>'aba' = 'todas' and (p_f->>'dias')::int = 0;
  v_pular bigint := (p_pagina - 1)::bigint * p_tamanho;
  v_colunas jsonb;
  v_linhas jsonb;
  v_total int;
  v_impressao text;
begin
  if p_tipo = 'all' then
    v_colunas := '[{"chave":"protocolo","rotulo":"Protocolo","tipo":"texto"},
                   {"chave":"registro","rotulo":"Registro","tipo":"datahora"},
                   {"chave":"categoria","rotulo":"Categoria","tipo":"categoria"},
                   {"chave":"bairro","rotulo":"Bairro","tipo":"texto"},
                   {"chave":"situacao","rotulo":"Situação","tipo":"situacao"},
                   {"chave":"resolvido_em","rotulo":"Data de resolução","tipo":"datahora"},
                   {"chave":"dias_conserto","rotulo":"Dias até a resolução","tipo":"decimal"},
                   {"chave":"em_analise","rotulo":"Em análise","tipo":"booleano"},
                   {"chave":"duracao_dias","rotulo":"Duração em dias","tipo":"decimal"},
                   {"chave":"apoios","rotulo":"Apoios","tipo":"inteiro"},
                   {"chave":"foto","rotulo":"Foto","tipo":"booleano"},
                   {"chave":"acompanhando","rotulo":"Acompanhando","tipo":"booleano"}]'::jsonb
      || case when v_ponto then '[{"chave":"latitude","rotulo":"Latitude","tipo":"coordenada"},
                                  {"chave":"longitude","rotulo":"Longitude","tipo":"coordenada"}]'::jsonb else '[]'::jsonb end;
    with r as materialized (select * from app.admin_lista_recorte(p_f, v_membro)),
    -- a conta de app.vistos_total, de uma vez só
    ap as materialized (
      select v.problema_id, count(distinct v.usuario_id)::int as n
        from public.vistos v
        join (select pf.id from public.perfis pf where app.conta_valida(pf.id)) ok on ok.id = v.usuario_id
       where v.problema_id in (select r.problema_id from r) group by 1
    ),
    l as materialized (
      select r.*, pr.em_analise, coalesce(ap.n, 0) as apoios, app.admin_tem_foto(r.problema_id) as foto,
             round(r.duracao_min / 1440.0, 1) as duracao_dias, row_number() over (order by r.protocolo) as ordem
        from r join public.problemas pr on pr.id = r.problema_id
        left join ap on ap.problema_id = r.problema_id
    )
    select (select count(*) from l),
           (select md5(coalesce(string_agg(row(l.protocolo, l.criado_em, l.categoria, l.bairro, l.situacao, l.resolvido_em, l.dias_conserto,
                     l.em_analise, l.apoios, l.foto, l.acompanhando,
                     case when v_ponto then l.ponto end)::text, ',' order by l.ordem), '')) from l),
           (select coalesce(jsonb_agg(
                     jsonb_build_object('protocolo', app.protocolo_texto(l.protocolo), 'registro', l.criado_em, 'categoria', l.categoria,
                                        'bairro', l.bairro, 'situacao', l.situacao, 'resolvido_em', l.resolvido_em,
                                        'dias_conserto', l.dias_conserto, 'em_analise', l.em_analise, 'duracao_dias', l.duracao_dias,
                                        'apoios', l.apoios, 'foto', l.foto, 'acompanhando', l.acompanhando)
                     || case when v_ponto then jsonb_build_object('latitude', ST_Y(l.ponto::geometry), 'longitude', ST_X(l.ponto::geometry))
                             else '{}'::jsonb end
                     order by l.ordem), '[]'::jsonb)
              from l where l.ordem > v_pular and l.ordem <= v_pular + p_tamanho)
      into v_total, v_impressao, v_linhas;

  elsif p_tipo = 'matrix' then
    -- como app.admin_matriz: linhas e colunas com pelo menos uma ocorrência, da maior para a menor
    with g as materialized (
      select r.bairro_id, r.bairro, r.categoria, count(*)::int as n from app.admin_lista_recorte(p_f, v_membro) r group by 1, 2, 3
    ),
    cat as materialized (select g.categoria, sum(g.n)::int as n from g group by 1),
    linhas as materialized (
      select b.bairro, b.n, row_number() over (order by b.n desc, app.sem_acento(b.bairro)) as ordem,
             jsonb_build_object('bairro', b.bairro, 'total', b.n) || jsonb_object_agg(c.categoria, coalesce(g.n, 0)) as linha
        from (select g.bairro_id, g.bairro, sum(g.n)::int as n from g group by 1, 2) b
       cross join cat c
        left join g on g.categoria = c.categoria and g.bairro_id is not distinct from b.bairro_id
       group by b.bairro_id, b.bairro, b.n
    )
    select '[{"chave":"bairro","rotulo":"Bairro","tipo":"texto"}]'::jsonb
           || (select coalesce(jsonb_agg(jsonb_build_object('chave', c.categoria, 'rotulo', c.categoria, 'tipo', 'inteiro', 'catalogo', 'categoria')
                                         order by c.n desc, c.categoria), '[]'::jsonb) from cat c)
           || '[{"chave":"total","rotulo":"Total","tipo":"inteiro"}]'::jsonb,
           (select count(*) from linhas),
           (select md5(coalesce(string_agg(l.linha::text, ',' order by l.ordem), '')) from linhas l),
           (select coalesce(jsonb_agg(l.linha order by l.ordem), '[]'::jsonb) from linhas l
             where l.ordem > v_pular and l.ordem <= v_pular + p_tamanho)
      into v_colunas, v_total, v_impressao, v_linhas;

  else
    v_colunas := case p_tipo when 'd' then '[{"chave":"data","rotulo":"Data","tipo":"data"}]'::jsonb
                             when 'c' then '[{"chave":"categoria","rotulo":"Categoria","tipo":"categoria"}]'::jsonb
                             else '[{"chave":"bairro","rotulo":"Bairro","tipo":"texto"}]'::jsonb end
      || '[{"chave":"recebidos","rotulo":"Recebidos","tipo":"inteiro"},
           {"chave":"abertos","rotulo":"Em aberto","tipo":"inteiro"},
           {"chave":"validacao","rotulo":"Em validação","tipo":"inteiro"},
           {"chave":"resolvidos","rotulo":"Resolvidos","tipo":"inteiro"},
           {"chave":"recusados","rotulo":"Recusados","tipo":"inteiro"},
           {"chave":"expirados","rotulo":"Expirados","tipo":"inteiro"}]'::jsonb
      || case when p_tipo = 'd' then '[]'::jsonb else
         '[{"chave":"taxa_resolucao","rotulo":"Taxa de resolução (%)","tipo":"decimal"},
           {"chave":"tempo_medio","rotulo":"Tempo médio (dias)","tipo":"decimal"},
           {"chave":"tempo_mediano","rotulo":"Tempo mediano (dias)","tipo":"decimal"}]'::jsonb end;
    with r as materialized (
      select case p_tipo when 'd' then ((x.criado_em at time zone 'America/Sao_Paulo')::date)::text
                         when 'c' then x.categoria::text else x.bairro_id::text end as g,
             x.bairro, x.situacao, x.dias_conserto
        from app.admin_lista_recorte(p_f, v_membro) x
    ),
    grupos as (
      select r.g, case when p_tipo = 'b' then r.bairro end as bairro, r.situacao, r.dias_conserto, 1 as n from r
      union all
      -- o dia sem ocorrência também tem linha
      select ((p_f->>'de')::date + i)::text, null, null, null, 0
        from generate_series(0, (p_f->>'ate')::date - (p_f->>'de')::date) i where p_tipo = 'd'
    ),
    soma as (
      select x.g, x.bairro, sum(x.n)::int as recebidos,
             (count(*) filter (where x.situacao = 'aberto'))::int as abertos,
             (count(*) filter (where x.situacao = 'validacao'))::int as validacao,
             (count(*) filter (where x.situacao = 'resolvido'))::int as resolvidos,
             (count(*) filter (where x.situacao = 'recusado'))::int as recusados,
             (count(*) filter (where x.situacao = 'expirado'))::int as expirados,
             round(avg(x.dias_conserto), 1) as medio,
             round((percentile_cont(0.5) within group (order by x.dias_conserto))::numeric, 1) as mediano
        from grupos x group by 1, 2
    ),
    l as materialized (
      select row_number() over (order by case when p_tipo = 'd' then s.g end, s.recebidos desc,
                                         case when p_tipo = 'c' then s.g::public.categoria end, app.sem_acento(coalesce(s.bairro, s.g))) as ordem,
             jsonb_build_object(
               case p_tipo when 'd' then 'data' when 'c' then 'categoria' else 'bairro' end, case when p_tipo = 'b' then s.bairro else s.g end,
               'recebidos', s.recebidos, 'abertos', s.abertos, 'validacao', s.validacao, 'resolvidos', s.resolvidos,
               'recusados', s.recusados, 'expirados', s.expirados)
             || case when p_tipo = 'd' then '{}'::jsonb else jsonb_build_object(
                  'taxa_resolucao', case when v_taxa then round(100.0 * s.resolvidos / nullif(s.recebidos - s.recusados, 0), 1) end,
                  'tempo_medio', s.medio, 'tempo_mediano', s.mediano) end as linha
        from soma s
    )
    select (select count(*) from l), (select md5(coalesce(string_agg(l.linha::text, ',' order by l.ordem), '')) from l),
           (select coalesce(jsonb_agg(l.linha order by l.ordem), '[]'::jsonb) from l where l.ordem > v_pular and l.ordem <= v_pular + p_tamanho)
      into v_total, v_impressao, v_linhas;
  end if;

  return jsonb_build_object('colunas', v_colunas, 'linhas', v_linhas, 'total', v_total, 'pagina', p_pagina,
                            'paginas', ceil(v_total::numeric / p_tamanho)::int, 'impressao', v_impressao);
end;
$$;

revoke all on function app.admin_lista_recorte(jsonb, uuid), app.exportacao_filtros(text, jsonb),
  app.admin_lista_exportar(jsonb, text, int, int) from public, anon, authenticated;

-- ===== o que muda nas funções que já existiam =====
-- A área lista entra, com os mesmos cinco tipos.
create or replace function app.exportacoes_permitidas() returns table (area text, tipo text, detalhado boolean)
language sql immutable
set search_path = public, app, extensions, pg_temp
as $$
  select a.area, t.tipo, t.detalhado
    from (values ('geral'), ('mapa'), ('lista')) a(area)
   cross join (values ('all', true), ('matrix', false), ('d', false), ('c', false), ('b', false)) t(tipo, detalhado)
$$;

-- Igual à do lote 03, com o desvio da lista depois de conferidos a permissão e o pedido.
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

-- Igual à do lote 03; os filtros guardados são os da área.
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
      if v_op->>'pedido' <> v_md5 and v_op->'filtros' <> app.exportacao_filtros(p_area, p_filtros) then
        raise exception 'operacao_reutilizada';
      end if;
      return;
    end if;
    if v_op->>'fim' = p_fase then
      return;
    end if;
    update app.admin_operacoes set resultado = v_op || jsonb_build_object('fim', p_fase) where operacao_id = p_operacao;
  end if;

  perform app.auditar(p_operacao, 'exportacao', p_area, 'exportacao', p_tipo, null, null, null, null,
                      jsonb_build_object('origem', 'painel',
                        'rotulo', case p_fase when 'solicitada' then 'Exportação solicitada'
                                              when 'concluida' then 'Exportação concluída' else 'Exportação falhou' end,
                        'alvo', p_area || ' · ' || p_tipo || ' · ' || upper(p_formato),
                        'tipo', p_tipo, 'formato', p_formato, 'filtros', v_op->'filtros', 'linhas', p_linhas),
                      p_fase);
end;
$$;

-- Com lista R, só o número e o nome de cada bairro, para o filtro da lista: nenhuma contagem e nenhum ponto.
create or replace function public.admin_mapa_bairros(p_filtros jsonb, p_area text default 'mapa') returns jsonb
language plpgsql stable security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_f jsonb;
begin
  if p_area is null or p_area not in ('geral', 'mapa', 'lista') then
    raise exception 'parametros_invalidos';
  end if;
  perform app.exigir_permissao(p_area, 'r');
  v_f := app.admin_filtros(p_filtros);
  if p_area = 'lista' then
    return (select coalesce(jsonb_agg(jsonb_build_object('bairro_id', b.id, 'nome', b.nome) order by app.sem_acento(b.nome)), '[]'::jsonb)
              from public.bairros b);
  end if;
  return (
    with g as (
      select r.bairro_id, count(*)::int as n, (count(*) filter (where r.situacao = 'resolvido'))::int as resolvidos
        from app.admin_recorte(v_f) r group by 1
    ),
    linhas as (
      select b.id, b.nome, coalesce(g.n, 0) as n, coalesce(g.resolvidos, 0) as resolvidos, b.geom is not null as tem_contorno,
             case when b.centro is not null
                  then jsonb_build_object('lat', ST_Y(b.centro::geometry), 'lng', ST_X(b.centro::geometry)) end as centro
        from public.bairros b left join g on g.bairro_id = b.id
      union all
      select null, null, g.n, g.resolvidos, false, null from g where g.bairro_id is null
    )
    select coalesce(jsonb_agg(jsonb_build_object(
             'bairro_id', l.id, 'nome', l.nome, 'total', l.n, 'resolvidos', l.resolvidos,
             'tem_contorno', l.tem_contorno, 'centro', l.centro) order by l.n desc, app.sem_acento(l.nome)), '[]'::jsonb)
      from linhas l);
end;
$$;

-- em_analise: espera a decisão da equipe; a comunidade não valida.
create or replace function public.admin_ocorrencia_ficha(p_problema uuid) returns jsonb
language plpgsql security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_pr public.problemas;
  v_membro uuid;
begin
  perform app.exigir_permissao('lista', 'r');
  select * into v_pr from public.problemas pr where pr.id = p_problema;
  if not found then
    raise exception 'nao_encontrado';
  end if;
  v_membro := (app.membro_atual()).id;
  perform app.auditar(null, 'consulta', 'lista', 'ficha', v_pr.id::text, v_pr.protocolo, null, null, null,
                      jsonb_build_object('origem', 'painel', 'rotulo', 'Abriu a ficha da ocorrência'));
  return jsonb_build_object(
    'protocolo', v_pr.protocolo,
    'categoria', v_pr.categoria,
    'bairro', (select b.nome from public.bairros b where b.id = v_pr.bairro_id),
    'situacao', app.situacao_painel(v_pr),
    'em_analise', v_pr.em_analise,
    'registrado_em', v_pr.criado_em,
    'apoios', app.vistos_total(v_pr.id),
    'ponto', jsonb_build_object('lat', ST_Y(v_pr.ponto::geometry), 'lng', ST_X(v_pr.ponto::geometry)),
    'relatos', (select coalesce(jsonb_agg(jsonb_build_object(
                         'relato_id', r.id,
                         'autor', case when pf.excluido then jsonb_build_object('excluida', true)
                                       else jsonb_build_object('conta_id', pf.id, 'apelido', pf.apelido) end,
                         'descricao', r.descricao,
                         'foto_path', case when not pf.excluido then r.foto_path end,
                         'oculto', r.oculto,
                         'criado_em', r.criado_em) order by r.criado_em, r.ordem), '[]'::jsonb)
                  from public.relatos r join public.perfis pf on pf.id = r.usuario_id where r.problema_id = v_pr.id),
    'linha_do_tempo', jsonb_build_object(
      'eventos', (select coalesce(jsonb_agg(jsonb_build_object('tipo', e.tipo, 'ciclo', e.ciclo, 'criado_em', e.criado_em)
                                            order by e.criado_em, e.id), '[]'::jsonb)
                    from public.eventos e where e.problema_id = v_pr.id),
      'ciclos', (select coalesce(jsonb_agg(jsonb_build_object('numero', c.numero, 'inicio', c.inicio, 'fim', c.fim) order by c.numero), '[]'::jsonb)
                   from public.ciclos c where c.problema_id = v_pr.id),
      -- ator_nome nulo = sistema
      'decisoes', (select coalesce(jsonb_agg(jsonb_build_object(
                            'acao', a.acao, 'rotulo', a.contexto->>'rotulo', 'ator_nome', a.ator_nome, 'criado_em', a.criado_em,
                            'motivo', a.motivo, 'de', a.antes->>'status', 'para', a.depois->>'status', 'decisao', a.depois->>'decisao',
                            'relato_id', case when a.objeto_tipo = 'relato' then a.objeto_id end) order by a.criado_em, a.id), '[]'::jsonb)
                     from app.admin_auditoria a
                    where a.protocolo = v_pr.protocolo and a.fase = 'concluida' and a.objeto_tipo in ('problema', 'relato')
                      and a.acao in ('aprovacao', 'recusa', 'decisao'))),
    'notas', (select coalesce(jsonb_agg(app.admin_nota_json(n) order by n.id desc), '[]'::jsonb)
                from app.admin_notas n where n.problema_id = v_pr.id),
    'acompanhando', exists (select 1 from app.admin_acompanhamentos a where a.membro_id = v_membro and a.problema_id = v_pr.id),
    'moderacao', null, -- lote 05
    -- só contexto (D17): mesma categoria, até 100 m, aberta ou pendente
    'possiveis_duplicatas', (select coalesce(jsonb_agg(jsonb_build_object(
                                      'problema_id', o.id, 'protocolo', o.protocolo, 'situacao', app.situacao_painel(o),
                                      'registrado_em', o.criado_em, 'distancia_m', round(ST_Distance(o.ponto, v_pr.ponto))::int)
                                      order by ST_Distance(o.ponto, v_pr.ponto), o.protocolo desc), '[]'::jsonb)
                               from public.problemas o
                              where o.id <> v_pr.id and o.categoria = v_pr.categoria and o.status in ('aberto', 'pendente')
                                and ST_DWithin(o.ponto, v_pr.ponto, 100)));
end;
$$;
