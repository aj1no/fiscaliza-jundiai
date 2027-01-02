-- Painel administrativo (lote 08): a exportação da Moderação e de Penalidades, aprovada pelo proprietário em 25/12/2026.
-- Um arquivo por tela, com o que a tela mostra naquele filtro, em todas as páginas e na mesma ordem. Da conta, só o número interno e o apelido
-- (D9); a excluída não tem nenhum dos dois. O motivo escrito pela equipe sai só em Penalidades, como no kit. A Moderação leva a causa do
-- alerta e o nome da decisão, e não o texto do motivo nem o das denúncias. Quem decidiu não sai em nenhum.
-- Reversão: supabase/reversao/20261222000810_admin_exportar_moderacao.sql.

-- ===== Moderação =====
-- Os filtros de app.fila_filtros e mais aba (pendentes, o padrão, ou historico), tipo e ordem (recentes, o padrão, ou antigas), como em
-- admin_fila_listar. O período só existe no histórico.
create function app.moderacao_exportar_filtros(p jsonb) returns jsonb
language plpgsql stable
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_aba text := coalesce(nullif(p->>'aba', ''), 'pendentes');
  v_tipo text := nullif(p->>'tipo', '');
  v_ordem text := coalesce(nullif(p->>'ordem', ''), 'recentes');
begin
  if v_aba not in ('pendentes', 'historico') or v_tipo not in ('validacao', 'conta', 'denuncia', 'fraude') or v_ordem not in ('recentes', 'antigas') then
    raise exception 'parametros_invalidos';
  end if;
  return app.fila_filtros(p, v_aba = 'historico') || jsonb_build_object('aba', v_aba, 'tipo', v_tipo, 'ordem', v_ordem);
end;
$$;

-- As linhas de admin_fila_listar, das mesmas fontes (app.fila_filtrada e app.fila_historico) e na mesma ordem; o pgTAP 69 compara as duas.
-- Decisão sem nome gravado: o que a tela escreve pela ação (ACOES, em moderacao.js).
-- bairro é nulo na ocorrência sem bairro e vazio quando não há ocorrência ligada.
create function app.moderacao_linhas(p jsonb) returns table (ordem bigint, linha jsonb)
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  with x as (
    select case when p->>'ordem' = 'recentes' then row_number() over (order by f.data_fila desc, f.prioridade, f.item)
                else row_number() over (order by f.data_fila, f.prioridade desc, f.item desc) end as pos,
           f.problema_id, pf.id::text as conta, pf.apelido::text as apelido, coalesce(ac.causa, f.causa) as causa,
           jsonb_build_object('data_fila', app.dia_local(f.data_fila)) as entrada, 'Pendente' as decisao, null::timestamptz as decidido_em
      from app.fila_filtrada(p) f
      left join public.perfis pf on pf.id = f.usuario_id
      left join app.analise_causa ac on f.causa = 'publicacao' and ac.problema_id = f.problema_id
     where p->>'aba' = 'pendentes' and (p->>'tipo' is null or f.tipo = p->>'tipo')
    union all
    select case when p->>'ordem' = 'recentes' then row_number() over (order by h.criado_em desc, h.id desc)
                else row_number() over (order by h.criado_em, h.id) end,
           pr.id, case when h.objeto_tipo = 'conta' then coalesce(h.conta::text, 'Conta excluída') end, h.apelido, h.causa,
           '{}'::jsonb,
           coalesce(h.rotulo, case h.acao when 'aprovacao' then 'Aprovado' when 'recusa' then 'Recusado' when 'suspensao' then 'Conta suspensa' when 'banimento' then 'Conta banida' else 'Decisão da equipe' end), h.criado_em
      from app.fila_historico(p) h
      left join public.problemas pr on pr.protocolo = h.protocolo
     where p->>'aba' = 'historico' and (p->>'tipo' is null or h.tipo = p->>'tipo')
  )
  select x.pos,
         jsonb_build_object('protocolo', app.protocolo_texto(pr.protocolo), 'conta', x.conta, 'apelido', x.apelido, 'categoria', pr.categoria,
                            'bairro', case when pr.id is null then '' else b.nome end, 'situacao', app.situacao_painel(pr),
                            'causa', app.fila_causa_texto(x.causa), 'decisao', x.decisao, 'decidido_em', x.decidido_em) || x.entrada
    from x
    left join public.problemas pr on pr.id = x.problema_id
    left join public.bairros b on b.id = pr.bairro_id
$$;

-- Uma página, no formato de admin_exportar (que confere permissão, pedido e página). O histórico não tem a data da entrada na fila, que não
-- é gravada na decisão.
create function app.moderacao_exportar(p jsonb, p_pagina int, p_tamanho int) returns jsonb
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  with l as materialized (select * from app.moderacao_linhas(p))
  select jsonb_build_object(
    'colunas', '[{"chave":"protocolo","rotulo":"Protocolo","tipo":"texto"},
                 {"chave":"conta","rotulo":"Conta","tipo":"texto"},
                 {"chave":"apelido","rotulo":"Apelido","tipo":"texto"}]'::jsonb
               || case when p->>'aba' = 'pendentes' then '[{"chave":"data_fila","rotulo":"Data do alerta ou do registro","tipo":"data"}]'::jsonb else '[]'::jsonb end
               || '[{"chave":"categoria","rotulo":"Categoria","tipo":"categoria"},
                    {"chave":"bairro","rotulo":"Bairro","tipo":"texto"},
                    {"chave":"situacao","rotulo":"Situação","tipo":"situacao"},
                    {"chave":"causa","rotulo":"Motivo do alerta","tipo":"texto"},
                    {"chave":"decisao","rotulo":"Decisão","tipo":"texto"},
                    {"chave":"decidido_em","rotulo":"Data da decisão","tipo":"datahora"}]'::jsonb,
    'linhas', (select coalesce(jsonb_agg(l.linha order by l.ordem), '[]'::jsonb) from l
                where l.ordem > (p_pagina - 1)::bigint * p_tamanho and l.ordem <= p_pagina::bigint * p_tamanho),
    'total', (select count(*) from l), 'pagina', p_pagina, 'paginas', (select ceil(count(*)::numeric / p_tamanho)::int from l),
    'impressao', (select md5(coalesce(string_agg(l.linha::text, ',' order by l.ordem), '')) from l))
$$;

-- ===== Penalidades =====
-- {busca, conta, aba, ordem}, com as regras de admin_penalidades_listar: "#" e o número da conta como a tela mostra (os 8 primeiros) ou
-- inteiro procura só por ele; "#" e outra coisa não acha ninguém, e não se guarda (podia ser um apelido); o resto é texto.
create function app.penalidades_filtros(p jsonb) returns jsonb
language plpgsql stable
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_f jsonb := case when coalesce(jsonb_typeof(p), 'null') = 'null' then '{}'::jsonb else p end;
  v_aba text;
  v_ordem text;
  v_busca text;
begin
  if jsonb_typeof(v_f) <> 'object' then
    raise exception 'parametros_invalidos';
  end if;
  v_aba := coalesce(v_f->>'aba', 'ativas');
  v_ordem := coalesce(v_f->>'ordem', 'recentes');
  v_busca := nullif(app.sem_acento(btrim(normalize(coalesce(v_f->>'busca', '')))), '');
  if v_aba not in ('ativas', 'suspensas', 'banidas', 'encerradas', 'expiram_24h', 'revertidas') or v_ordem not in ('recentes', 'vencimento') or char_length(v_busca) > 100 then
    raise exception 'parametros_invalidos';
  end if;
  return jsonb_build_object('aba', v_aba, 'ordem', v_ordem, 'busca', case when v_busca !~ '^#' then v_busca end,
    'conta', case when v_busca ~ '^#([0-9a-f]{8}|[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12})$' then substr(v_busca, 2) when v_busca ~ '^#' then '' end);
end;
$$;

-- As penalidades que passam na busca. pos: o lugar na aba pedida; nulo em quem é de outra aba e só entra nas contagens. Conta excluída fica fora.
create function app.penalidades_lista(p jsonb) returns table (pen app.penalidades, ativa boolean, expira boolean, pos bigint)
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  with l as (
    select x as pen, x.encerrada_em is null and (x.termina_em is null or x.termina_em > app.agora()) as ativa
      from app.penalidades x join public.perfis pf on pf.id = x.usuario_id and not pf.excluido
     where (p->>'conta' is null or p->>'conta' in (pf.id::text, left(pf.id::text, 8)))
       and (p->>'busca' is null or strpos(app.sem_acento(pf.apelido::text), p->>'busca') > 0 or strpos(app.sem_acento(normalize(x.motivo)), p->>'busca') > 0
            or strpos(app.sem_acento(normalize(x.motivo_reversao)), p->>'busca') > 0)
  ),
  a as (select l.*, l.ativa and coalesce((l.pen).termina_em <= app.agora() + interval '24 hours', false) as expira from l),
  o as (
    select a.*, case p->>'aba' when 'ativas' then a.ativa when 'suspensas' then a.ativa and (a.pen).tipo = 'suspensao' when 'banidas' then a.ativa and (a.pen).tipo = 'banimento'
                               when 'encerradas' then not a.ativa when 'expiram_24h' then a.expira else (a.pen).revertida_em is not null end as na_aba
      from a
  )
  select o.pen, o.ativa, o.expira,
         case when o.na_aba then
           case p->>'ordem' when 'recentes' then row_number() over (partition by o.na_aba order by (o.pen).inicio desc, (o.pen).id desc)
                            else row_number() over (partition by o.na_aba order by o.ativa desc, (o.pen).termina_em nulls last, (o.pen).id desc) end end
    from o
$$;

-- O mesmo contrato da migração 520; a busca, a aba e a ordem foram para app.penalidades_lista, que a exportação também lê.
create or replace function public.admin_penalidades_listar(p_filtros jsonb, p_pagina int) returns jsonb
language plpgsql stable security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_f jsonb;
begin
  perform app.exigir_permissao('penalidades', 'r');
  if p_pagina is null or p_pagina < 1 then
    raise exception 'parametros_invalidos';
  end if;
  v_f := app.penalidades_filtros(p_filtros);
  return (
    with l as materialized (select * from app.penalidades_lista(v_f))
    select jsonb_build_object(
      'itens', (select coalesce(jsonb_agg(app.penalidade_json(l.pen) order by l.pos), '[]'::jsonb) from l
                 where l.pos > (p_pagina - 1)::bigint * 10 and l.pos <= p_pagina::bigint * 10),
      'total', (select count(l.pos) from l),
      'contagens', (select jsonb_build_object('ativas', count(*) filter (where l.ativa), 'suspensas', count(*) filter (where l.ativa and (l.pen).tipo = 'suspensao'),
                                              'banidas', count(*) filter (where l.ativa and (l.pen).tipo = 'banimento'), 'encerradas', count(*) filter (where not l.ativa),
                                              'expiram_24h', count(*) filter (where l.expira), 'revertidas', count(*) filter (where (l.pen).revertida_em is not null)) from l),
      'agora', app.agora()));
end;
$$;

-- Fim previsto: nulo no banimento, que não tem prazo. Encerrada junta a que venceu e a que um banimento substituiu, como no kit.
create function app.penalidades_exportar(p jsonb, p_pagina int, p_tamanho int) returns jsonb
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  with l as materialized (
    select o.pos as ordem,
           jsonb_build_object('conta', j->'conta'->'conta_id', 'apelido', j->'conta'->'apelido',
                              'penalidade', case j->>'tipo' when 'suspensao' then 'Suspensão' else 'Banimento' end, 'motivo', j->'motivo', 'inicio', j->'inicio',
                              'termina_em', j->'termina_em', 'situacao', case j->>'situacao' when 'ativa' then 'Ativa' when 'revertida' then 'Revertida' else 'Encerrada' end,
                              'revertida_em', j->'revertida_em', 'motivo_reversao', j->'motivo_reversao') as linha
      from app.penalidades_lista(p) o cross join lateral app.penalidade_json(o.pen) j where o.pos is not null
  )
  select jsonb_build_object(
    'colunas', '[{"chave":"conta","rotulo":"Conta","tipo":"texto"},
                 {"chave":"apelido","rotulo":"Apelido","tipo":"texto"},
                 {"chave":"penalidade","rotulo":"Penalidade","tipo":"texto"},
                 {"chave":"motivo","rotulo":"Motivo","tipo":"texto"},
                 {"chave":"inicio","rotulo":"Aplicada em","tipo":"datahora"},
                 {"chave":"termina_em","rotulo":"Fim previsto","tipo":"prazo"},
                 {"chave":"situacao","rotulo":"Situação","tipo":"texto"},
                 {"chave":"revertida_em","rotulo":"Revertida em","tipo":"datahora"},
                 {"chave":"motivo_reversao","rotulo":"Motivo da reversão","tipo":"texto"}]'::jsonb,
    'linhas', (select coalesce(jsonb_agg(l.linha order by l.ordem), '[]'::jsonb) from l
                where l.ordem > (p_pagina - 1)::bigint * p_tamanho and l.ordem <= p_pagina::bigint * p_tamanho),
    'total', (select count(*) from l), 'pagina', p_pagina, 'paginas', (select ceil(count(*)::numeric / p_tamanho)::int from l),
    'impressao', (select md5(coalesce(string_agg(l.linha::text, ',' order by l.ordem), '')) from l))
$$;

-- ===== a busca não fica guardada =====
-- As áreas em que o texto da busca pode ser um apelido (ou um motivo), que some com a conta: na auditoria e no pedido encerrado fica só que
-- houve busca. Na migração 600 era só a Comunidade.
-- conta vazia é "#" e um texto que não é número de conta: também foi uma busca.
create function app.exportacao_com_busca(p_area text) returns boolean
language sql immutable
set search_path = public, app, extensions, pg_temp
as $$ select coalesce(p_area in ('comunidade', 'moderacao', 'penalidades'), false) $$;

revoke all on function app.moderacao_exportar_filtros(jsonb), app.moderacao_linhas(jsonb), app.moderacao_exportar(jsonb, int, int), app.penalidades_filtros(jsonb),
  app.penalidades_lista(jsonb), app.penalidades_exportar(jsonb, int, int), app.exportacao_com_busca(text) from public, anon, authenticated;

-- ===== o que muda nas funções que já existiam =====
-- Iguais às das migrações 600, 710 e 800, com as duas áreas. A fila traz protocolos: exige lista R, que toda matriz com Moderação já tem.
create or replace function app.exportacao_filtros_guardados(p_area text, p_filtros jsonb) returns jsonb
language sql immutable
set search_path = public, app, extensions, pg_temp
as $$
  select case when app.exportacao_com_busca(p_area) then p_filtros - 'busca' || jsonb_build_object('com_busca', p_filtros->>'busca' is not null or coalesce(p_filtros->>'conta', '-') = '') else p_filtros end
$$;

create or replace function app.limpar_exportacoes(p_idade interval default interval '1 day') returns int
language plpgsql security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_n int;
begin
  update app.admin_operacoes o
     set resultado = (o.resultado - 'pedido') || jsonb_build_object('fim', 'abandonada', 'filtros', app.exportacao_filtros_guardados(o.resultado->>'area', o.resultado->'filtros'))
   where o.acao = 'exportacao' and app.exportacao_com_busca(o.resultado->>'area') and not o.resultado ? 'fim' and o.criado_em <= app.agora() - p_idade;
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
       set resultado = case when app.exportacao_com_busca(p_area) then v_op - 'pedido' else v_op end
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
  select v.area, v.tipo, v.detalhado from (values ('comunidade', 'diretorio', false), ('moderacao', 'fila', true), ('penalidades', 'penalidades', false)) v(area, tipo, detalhado)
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
                     when 'relatorios' then app.relatorio_filtros(p_filtros) when 'moderacao' then app.moderacao_exportar_filtros(p_filtros)
                     when 'penalidades' then app.penalidades_filtros(p_filtros) else app.admin_filtros(p_filtros) end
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
  elsif p_area = 'moderacao' then
    return app.moderacao_exportar(p_f, p_pagina, p_tamanho);
  elsif p_area = 'penalidades' then
    return app.penalidades_exportar(p_f, p_pagina, p_tamanho);
  elsif p_area = 'relatorios' then
    if p_tipo <> 'ocorrencias' then
      raise exception 'tipo_invalido';
    end if;
    return app.relatorio_exportar(p_f, p_pagina, p_tamanho);
  end if;
  return null;
end;
$$;
