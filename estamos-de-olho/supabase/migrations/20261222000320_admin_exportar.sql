-- Painel administrativo (lote 03): exportações em páginas, sobre app.admin_recorte, e o registro das
-- três fases (solicitada, concluida, falhou) na auditoria com a mesma operação.
-- Reversão: supabase/reversao/20261222000320_admin_exportar.sql.

-- O que cada área exporta. detalhado = uma linha por ocorrência (exige também lista R). As áreas dos
-- lotes 04 a 08 entram aqui com os tipos delas.
create function app.exportacoes_permitidas() returns table (area text, tipo text, detalhado boolean)
language sql immutable
set search_path = public, app, extensions, pg_temp
as $$
  select a.area, t.tipo, t.detalhado
    from (values ('geral'), ('mapa')) a(area)
   cross join (values ('all', true), ('matrix', false), ('d', false), ('c', false), ('b', false)) t(tipo, detalhado)
$$;

-- X na área, tipo da área e, no detalhado, lista R.
create function app.exigir_exportacao(p_area text, p_tipo text) returns void
language plpgsql stable
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_detalhado boolean;
begin
  perform app.exigir_permissao(p_area, 'x');
  select e.detalhado into v_detalhado from app.exportacoes_permitidas() e where e.area = p_area and e.tipo = p_tipo;
  if not found then
    raise exception 'tipo_invalido';
  end if;
  if v_detalhado then
    perform app.exigir_permissao('lista', 'r');
  end if;
end;
$$;

-- Resumo por dia (d), categoria (c) ou bairro (b): uma linha por grupo, já na ordem da exportação.
-- Os consertos são os concluídos no período, de qualquer coorte: um grupo pode ter só consertos.
create function app.admin_resumo_grupos(p jsonb, p_tipo text) returns table (ordem bigint, linha jsonb)
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  with r as (
    select case p_tipo when 'd' then ((x.criado_em at time zone 'America/Sao_Paulo')::date)::text
                       when 'c' then x.categoria::text else x.bairro_id::text end as g,
           x.situacao, x.dias_conserto
      from app.admin_recorte(p) x
  ),
  coorte as (
    select r.g, count(*)::int as recebidos,
           (count(*) filter (where r.situacao = 'aberto'))::int as abertos,
           (count(*) filter (where r.situacao = 'validacao'))::int as validacao,
           (count(*) filter (where r.situacao = 'resolvido'))::int as resolvidos,
           (count(*) filter (where r.situacao = 'expirado'))::int as expirados,
           round(avg(r.dias_conserto), 1) as medio,
           round((percentile_cont(0.5) within group (order by r.dias_conserto))::numeric, 1) as mediano
      from r group by 1
  ),
  feitos as (
    select case p_tipo when 'd' then ((k.fim at time zone 'America/Sao_Paulo')::date)::text
                       when 'c' then k.categoria::text else k.bairro_id::text end as g, count(*)::int as n
      from app.admin_consertos(p) k group by 1
  ),
  grupos as (
    select c.g from coorte c union select f.g from feitos f
    union
    select ((p->>'de')::date + i)::text from generate_series(0, (p->>'ate')::date - (p->>'de')::date) i where p_tipo = 'd'
  )
  select row_number() over (order by case when p_tipo = 'd' then gr.g end, coalesce(c.recebidos, 0) desc,
                                  -- empate entre categorias: a ordem do catálogo, a mesma das telas
                                  case when p_tipo = 'c' then gr.g::public.categoria end, app.sem_acento(coalesce(ba.nome, gr.g))),
         jsonb_build_object(
           case p_tipo when 'd' then 'data' when 'c' then 'categoria' else 'bairro' end, case when p_tipo = 'b' then ba.nome else gr.g end,
           'recebidos', coalesce(c.recebidos, 0), 'abertos', coalesce(c.abertos, 0), 'validacao', coalesce(c.validacao, 0),
           'resolvidos', coalesce(c.resolvidos, 0), 'expirados', coalesce(c.expirados, 0), 'consertos', coalesce(f.n, 0))
         -- a taxa inclui todas as situações: com filtro de situação ela não existe
         || case when p_tipo = 'd' then '{}'::jsonb else jsonb_build_object(
              'taxa_resolucao', case when p->>'situacao' is null then round(100.0 * c.resolvidos / c.recebidos, 1) end,
              'tempo_medio', c.medio, 'tempo_mediano', c.mediano) end
    from grupos gr
    left join coorte c on c.g is not distinct from gr.g
    left join feitos f on f.g is not distinct from gr.g
    left join public.bairros ba on p_tipo = 'b' and ba.id::text = gr.g
$$;

-- colunas: {chave, rotulo, tipo}. Categoria e situação saem como código; o rótulo é o do catálogo do app
-- (também no cabeçalho da matriz, onde a coluna traz "catalogo": "categoria"). Nenhuma coluna de conta.
-- Nenhum dado sai sem rastro: p_operacao é uma exportação solicitada (admin_exportacao_registrar) por quem
-- chama, da mesma área e tipo, e ainda aberta. Os filtros são os guardados nela, já validados no pedido:
-- uma exportação que passa da meia-noite continua. A permissão é conferida em toda página.
-- Cada página lê o banco na hora dela. A ordem é por protocolo, mas uma ocorrência que sai do recorte entre
-- duas páginas puxa as seguintes e uma linha se perderia, mesmo com o total igual (se outra entrou). Por
-- isso toda página traz impressao: o resumo da lista inteira, na ordem e com os valores exportados. Se ela
-- mudar entre as páginas, quem exporta recomeça da primeira.
create function public.admin_exportar(p_operacao uuid, p_area text, p_tipo text, p_pagina int, p_tamanho int default 1000) returns jsonb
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

-- solicitada abre a operação; concluida (com o número de linhas) ou falhou a fecha. Repetir uma fase não
-- duplica. Os filtros guardados são os do pedido e valem até o fim: concluida e falhou ignoram p_filtros.
-- Repetir a solicitação com outros filtros é operacao_reutilizada; com o mesmo texto (guardado só como
-- md5) é a mesma, ainda que o dia tenha virado e os 30 dias padrão já fossem outros.
create function public.admin_exportacao_registrar(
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
      || jsonb_build_object('filtros', app.admin_filtros(p_filtros), 'pedido', v_md5));
  else
    if not v_op @> v_pedido or (p_fase <> 'solicitada' and v_op->>'fim' <> p_fase) then
      raise exception 'operacao_reutilizada';
    end if;
    if p_fase = 'solicitada' then
      if v_op->>'pedido' <> v_md5 and v_op->'filtros' <> app.admin_filtros(p_filtros) then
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

revoke all on function app.exportacoes_permitidas(), app.exigir_exportacao(text, text), app.admin_resumo_grupos(jsonb, text)
  from public, anon, authenticated;
revoke all on function public.admin_exportar(uuid, text, text, int, int),
  public.admin_exportacao_registrar(uuid, text, text, text, jsonb, text, int) from public, anon;
grant execute on function public.admin_exportar(uuid, text, text, int, int),
  public.admin_exportacao_registrar(uuid, text, text, text, jsonb, text, int) to authenticated;
