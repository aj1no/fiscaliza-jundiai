-- Reversão de migrations/20261222000600_admin_comunidade.sql (não é migração: roda à mão ou por
-- scripts/admin-v1/reversao.mjs, só na pilha descartável). Devolve as funções de exportação do lote 04 e admin_conta_atividade como eram e tira as da
-- Comunidade. As consultas e exportações já registradas na auditoria e as operações delas ficam.

create or replace function app.exportacoes_permitidas() returns table (area text, tipo text, detalhado boolean)
language sql immutable
set search_path = public, app, extensions, pg_temp
as $$
  select a.area, t.tipo, t.detalhado
    from (values ('geral'), ('mapa'), ('lista')) a(area)
   cross join (values ('all', true), ('matrix', false), ('d', false), ('c', false), ('b', false)) t(tipo, detalhado)
$$;

create or replace function app.exportacao_filtros(p_area text, p_filtros jsonb) returns jsonb
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  select case when p_area = 'lista' then app.admin_lista_filtros(p_filtros) else app.admin_filtros(p_filtros) end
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

create or replace function public.admin_conta_atividade(p_usuario uuid, p_grupo text, p_dias int default 365) returns jsonb
language plpgsql security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_conta jsonb;
  v_de timestamptz;
  v jsonb;
begin
  perform app.exigir_permissao('moderacao', 'r');
  if p_grupo is null or p_grupo not in ('tudo', 'relatos', 'confirmacoes', 'alerta') or p_dias is null or p_dias not between 1 and 365 then
    raise exception 'parametros_invalidos';
  end if;
  v_conta := app.conta_do_painel(p_usuario);
  if v_conta is null then
    raise exception 'nao_encontrado';
  end if;
  v_de := app.agora() - make_interval(days => p_dias);
  with t as materialized (select * from app.trechos(p_usuario, v_de, 'infinity')),
  e as materialized (
    select x.*, exists (select 1 from t where t.alerta and x.evento in (t.de_evento, t.ate_evento)) as alerta from app.eventos_da_conta(p_usuario, v_de, 'infinity') x
    union all
    select 'apoio:' || v.id, 'apoio', pr.id, pr.protocolo, pr.categoria, b.nome, null, v.criado_em, false
      from public.vistos v join public.problemas pr on pr.id = v.problema_id left join public.bairros b on b.id = pr.bairro_id
     where v.usuario_id = p_usuario and v.criado_em >= v_de
  ),
  g as materialized (
    select e.*, row_number() over (order by e.criado_em desc, e.evento desc) as pos from e
     where case p_grupo when 'tudo' then true when 'relatos' then e.tipo = 'relato' when 'confirmacoes' then e.tipo = 'confirmacao' else e.alerta end
  ),
  -- só da página, e de uma vez: a ocorrência, o relato da própria conta e, nos outros tipos, o primeiro que está à vista
  pg as materialized (
    select g.*, pr.criado_em as registrado_em, pr as problema from g join public.problemas pr on pr.id = g.problema_id where g.pos <= 500
  ),
  primeiro as materialized (
    select distinct on (r.problema_id) r.problema_id, r.descricao from public.relatos r
     where not r.oculto and r.problema_id in (select pg.problema_id from pg where pg.tipo <> 'relato')
     order by r.problema_id, r.criado_em, r.ordem
  )
  select jsonb_build_object(
    'conta', v_conta, 'grupo', p_grupo, 'dias', p_dias, 'agora', app.agora(),
    'contagens', (select jsonb_build_object('relatos', count(*) filter (where e.tipo = 'relato'), 'confirmacoes', count(*) filter (where e.tipo = 'confirmacao'),
                                            'apoios', count(*) filter (where e.tipo = 'apoio'), 'alertas', (select count(*) from t where t.alerta)) from e),
    'total', (select count(*) from g),
    'itens', (select coalesce(jsonb_agg(jsonb_build_object('evento', g.evento, 'tipo', g.tipo, 'problema_id', g.problema_id, 'protocolo', g.protocolo, 'categoria', g.categoria,
                                                           'bairro', g.bairro, 'criado_em', g.criado_em, 'dia', app.dia_local(g.criado_em), 'alerta', g.alerta,
                                                           'ponto', case when g.ponto is not null then jsonb_build_object('lat', ST_Y(g.ponto::geometry), 'lng', ST_X(g.ponto::geometry)) end,
                                                           'situacao', app.situacao_painel(g.problema), 'registrado_em', g.registrado_em,
                                                           'descricao', case when g.tipo = 'relato' then r.descricao else p.descricao end)
                                                        || case when g.tipo = 'relato' then jsonb_build_object('oculto', r.oculto) else '{}'::jsonb end
                                        order by g.pos), '[]'::jsonb) from pg g left join public.relatos r on g.tipo = 'relato' and r.id = app.uuid_ou_nulo(split_part(g.evento, ':', 2))
                      left join primeiro p on p.problema_id = g.problema_id),
    'alertas', (select coalesce(jsonb_agg(jsonb_build_object('dia', app.dia_local(e.criado_em), 'de_evento', t.de_evento, 'ate_evento', t.ate_evento,
                                                             'metros', round(t.metros), 'minutos', t.minutos, 'kmh_margem', app.velocidade_exibida(t.kmh_margem))
                                          order by e.criado_em desc, e.evento desc), '[]'::jsonb)
                  from t join e on e.evento = t.ate_evento where t.alerta))
    into v;
  perform app.auditar(null, 'consulta', 'moderacao', 'conta', p_usuario::text, null, null, null, null,
                      jsonb_build_object('origem', 'painel', 'rotulo', 'Abriu a atividade da conta', 'grupo', p_grupo));
  return v;
end;
$$;

select cron.unschedule('limpar-exportacoes');
-- os pedidos abertos da Comunidade não poderiam mais ser encerrados: nenhum fica com o texto da busca
select app.limpar_exportacoes(interval '0');

drop function public.admin_perfil_emblemas(uuid);
drop function public.admin_perfil_atividades(uuid, text, int);
drop function public.admin_perfil(uuid);
drop function public.admin_comunidade_bairros();
drop function public.admin_comunidade_listar(jsonb, text, int);
drop function public.admin_comunidade_resumo();
drop function app.limpar_exportacoes(interval);
drop function app.exportacao_filtros_guardados(text, jsonb);
drop function app.comunidade_exportar(jsonb, int, int);
drop function app.comunidade_moderacao(uuid);
drop function app.comunidade_atividades(uuid, text, bigint, int);
drop function app.comunidade_eventos(uuid, timestamptz);
drop function app.comunidade_top3(uuid);
drop function app.comunidade_emblemas(uuid);
drop function app.comunidade_banida(uuid);
drop function app.comunidade_casos();
drop function app.comunidade_contas(jsonb);
drop function app.comunidade_filtros(jsonb);
drop function app.comunidade_desde(int);
