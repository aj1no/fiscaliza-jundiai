-- Painel administrativo (lote 06): a tela Comunidade: indicadores, diretório, bairros, perfil, atividades, emblemas e a exportação
-- do diretório. Do cidadão, só apelido e número interno, e a conta excluída não entra em nenhuma leitura (D9). O bairro em que a
-- pessoa mais participa não existe em nenhuma resposta (D8).
-- "Últimos N dias" são N dias inteiros de America/Sao_Paulo, contando hoje.
-- Reversão: supabase/reversao/20261222000600_admin_comunidade.sql.

-- ===== leitura comum =====
-- O começo do primeiro dos últimos p_dias dias.
create function app.comunidade_desde(p_dias int) returns timestamptz
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  select ((app.hoje() - (p_dias - 1))::timestamp at time zone 'America/Sao_Paulo')
$$;

-- Os filtros conferidos: {busca, conta, bairro, situacao}. "#" seguido do começo do número procura só pelo número; o resto é texto do
-- apelido, sem acento e sem curinga, e um número inteiro (ou os oito primeiros dígitos) também vale sem o "#".
create function app.comunidade_filtros(p jsonb) returns jsonb
language plpgsql stable
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_busca text;
  v_conta text;
  v_bairro int;
  v_situacao text;
begin
  if coalesce(jsonb_typeof(p), 'null') not in ('object', 'null') then
    raise exception 'parametros_invalidos';
  end if;
  p := case when jsonb_typeof(p) = 'object' then p else '{}'::jsonb end;
  v_busca := nullif(app.sem_acento(btrim(normalize(coalesce(p->>'busca', '')))), '');
  v_situacao := nullif(p->>'situacao', '');
  if char_length(v_busca) > 100 or v_situacao not in ('regular', 'em_analise', 'em_observacao', 'suspensa', 'banida')
     or nullif(p->>'bairro', '') !~ '^[0-9]{1,9}$' then
    raise exception 'parametros_invalidos';
  end if;
  v_bairro := nullif(p->>'bairro', '')::int;
  if v_bairro is not null and not exists (select 1 from public.bairros b where b.id = v_bairro) then
    raise exception 'parametros_invalidos';
  end if;
  if v_busca ~ '^#[0-9a-f-]+$' then
    v_conta := substr(v_busca, 2);
    v_busca := null;
  end if;
  return jsonb_build_object('busca', v_busca, 'conta', v_conta, 'bairro', v_bairro, 'situacao', v_situacao);
end;
$$;

-- Uma linha por conta que passa nos filtros. Lista, perfil e exportação leem daqui, para dizerem sempre o mesmo.
-- Situação (R64): o banimento é o de perfis, que o aplicativo usa; a suspensão é a que vale nesta hora do servidor; "em análise" é ter
-- alerta sem revisão. Contagens dos últimos 365 dias; a última atividade é a de verdade, de qualquer data.
create function app.comunidade_contas(p jsonb)
returns table (conta_id uuid, apelido text, criado_em timestamptz, situacao text, relatos int, apoios int, consertos int, emblemas int,
               penalidades int, ultima_em timestamptz)
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  with f as materialized (
    select p->>'busca' as busca, p->>'conta' as conta, (p->>'bairro')::int as bairro, p->>'situacao' as situacao, app.comunidade_desde(365) as desde
  ),
  pen as materialized (
    select x.usuario_id, x.n, (app.penalidade_ativa(x.usuario_id)).tipo as ativa
      from (select a.usuario_id, count(*)::int as n from app.penalidades a group by 1) x
  ),
  alerta as materialized (select distinct s.usuario_id from app.sinais_pendentes() s),
  emb as materialized (select e.usuario_id, count(*)::int as n from app.emblemas_nivel e group by 1),
  no_bairro as materialized (
    select distinct r.usuario_id from f join public.problemas pr on pr.bairro_id = f.bairro
      join public.relatos r on r.problema_id = pr.id and r.criado_em >= f.desde
  ),
  c as materialized (
    select pf.id, pf.apelido::text as apelido, pf.criado_em, coalesce(pen.n, 0) as penalidades, coalesce(emb.n, 0) as emblemas, f.desde,
           case when pf.banido or pen.ativa = 'banimento' then 'banida' when pen.ativa = 'suspensao' then 'suspensa'
                when pf.em_observacao then 'em_observacao' when alerta.usuario_id is not null then 'em_analise' else 'regular' end as situacao
      from f join public.perfis pf on not pf.excluido
      left join pen on pen.usuario_id = pf.id
      left join alerta on alerta.usuario_id = pf.id
      left join emb on emb.usuario_id = pf.id
     where (f.conta is null or starts_with(pf.id::text, f.conta))
       and (f.busca is null or strpos(app.sem_acento(normalize(pf.apelido::text)), f.busca) > 0
            or f.busca ~ '^[0-9a-f]{8}$' and starts_with(pf.id::text, f.busca) or f.busca = pf.id::text)
       and (f.bairro is null or pf.id in (select n.usuario_id from no_bairro n))
  )
  select c.id, c.apelido, c.criado_em, c.situacao, r.n, v.n, k.n, c.emblemas, c.penalidades, greatest(r.em, v.em, k.em)
    from c
    cross join lateral (select (count(*) filter (where x.criado_em >= c.desde))::int as n, max(x.criado_em) as em from public.relatos x where x.usuario_id = c.id) r
    cross join lateral (select (count(*) filter (where x.criado_em >= c.desde))::int as n, max(x.criado_em) as em from public.vistos x where x.usuario_id = c.id) v
    cross join lateral (select (count(*) filter (where x.criado_em >= c.desde))::int as n, max(x.criado_em) as em from public.confirmacoes_resolucao x where x.usuario_id = c.id) k
   where (select f.situacao from f) is null or c.situacao = (select f.situacao from f)
$$;

-- Os 13 emblemas de uma conta, dos mais altos para os mais baixos. O nível é o guardado (app.emblemas_nivel, sem linhas para a conta
-- banida); total e variedade são os da página Eu (app.emblemas_de), que contam o "Fiscal do bairro" num bairro só, e não dizem qual.
create function app.comunidade_emblemas(p_usuario uuid)
returns table (codigo text, nivel int, total int, variedade int, proxima jsonb, pos bigint)
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  select d.codigo, coalesce(n.nivel, 0)::int, d.total, d.variedade,
         (select jsonb_build_object('q', m.quantidade, 'v', m.variedade) from app.metas_especialidades m where m.codigo = d.codigo and m.nivel = coalesce(n.nivel, 0) + 1),
         row_number() over (order by coalesce(n.nivel, 0) desc, d.total desc, e.ordem)
    from app.emblemas_de(p_usuario) d
    join app.especialidades e on e.codigo = d.codigo
    left join app.emblemas_nivel n on n.usuario_id = p_usuario and n.codigo = d.codigo
$$;

create function app.comunidade_top3(p_usuario uuid) returns jsonb
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  select coalesce(jsonb_agg(jsonb_build_object('codigo', x.codigo, 'nivel', x.nivel) order by x.pos), '[]'::jsonb)
    from app.comunidade_emblemas(p_usuario) x where x.pos <= 3 and x.nivel > 0
$$;

-- Relatos, apoios e consertos confirmados da conta desde p_desde, sem nenhum ponto do mapa.
create function app.comunidade_eventos(p_usuario uuid, p_desde timestamptz)
returns table (evento text, tipo text, problema_id uuid, criado_em timestamptz)
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  select 'relato:' || r.id, 'relato', r.problema_id, r.criado_em from public.relatos r where r.usuario_id = p_usuario and r.criado_em >= p_desde
  union all
  select 'apoio:' || v.id, 'apoio', v.problema_id, v.criado_em from public.vistos v where v.usuario_id = p_usuario and v.criado_em >= p_desde
  union all
  select 'confirmacao:' || c.id, 'confirmacao', c.problema_id, c.criado_em from public.confirmacoes_resolucao c where c.usuario_id = p_usuario and c.criado_em >= p_desde
$$;

-- Um trecho da lista de atividades, da mais nova para a mais antiga. A foto só vai para quem pode abri-la (lista R): no relato, a da
-- própria pessoa; nos outros, a do primeiro relato com foto. Nunca a de um relato oculto nem a de uma conta excluída.
create function app.comunidade_atividades(p_usuario uuid, p_tipo text, p_pular bigint, p_quantos int) returns jsonb
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  with pg as materialized (
    select e.*, row_number() over (order by e.criado_em desc, e.evento desc) as pos
      from app.comunidade_eventos(p_usuario, app.comunidade_desde(365)) e
     where p_tipo = 'tudo' or e.tipo = case p_tipo when 'relatos' then 'relato' when 'apoios' then 'apoio' else 'confirmacao' end
     order by e.criado_em desc, e.evento desc offset p_pular limit p_quantos
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'evento', pg.evento, 'tipo', pg.tipo, 'problema_id', pr.id, 'protocolo', pr.protocolo, 'categoria', pr.categoria, 'bairro', b.nome, 'criado_em', pg.criado_em,
           'foto_path', case when m.pode then
                          case when pg.tipo = 'relato' then (select r.foto_path from public.relatos r where r.id = app.uuid_ou_nulo(split_part(pg.evento, ':', 2)) and not r.oculto)
                               else (select r.foto_path from public.relatos r join public.perfis pf on pf.id = r.usuario_id
                                      where r.problema_id = pr.id and r.foto_path is not null and not r.oculto and not pf.excluido
                                      order by r.criado_em, r.ordem limit 1) end end) order by pg.pos), '[]'::jsonb)
    from pg join public.problemas pr on pr.id = pg.problema_id
    left join public.bairros b on b.id = pr.bairro_id
    cross join (select app.membro_tem('lista', 'r') as pode) m
$$;

-- O bloco de moderação do perfil. alertas: os sem revisão, no formato da Moderação. item_fila: o item que admin_sinal_detalhe abre; o da
-- conta quando ela tem um, ou o da ocorrência citada. pendente falso: conta mantida em observação, sem nada a decidir.
create function app.comunidade_moderacao(p_usuario uuid) returns jsonb
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  with s as materialized (select x.* from app.sinais_pendentes() x where x.usuario_id = p_usuario),
  item as (
    select i.item, i.tipo, i.causa, true as pendente, i.data_fila, 1 as ordem from app.fila_itens() i where i.item = 'conta:' || p_usuario
    union all
    select i.item, i.tipo, i.causa, true, i.data_fila, 2 from app.fila_itens() i
     where i.tipo = 'fraude' and i.problema_id in (select u from s cross join lateral unnest(app.sinal_problemas(s.regra, s.detalhe)) u)
    union all
    select 'conta:' || c.usuario_id, 'conta', c.causa, false, c.desde, 3 from app.contas_observacao_sem_sinal() c where c.usuario_id = p_usuario
  )
  select jsonb_build_object(
    'alertas', (select coalesce(jsonb_agg(a.x - 'do_item' order by a.o), '[]'::jsonb)
                  from jsonb_array_elements(app.fila_conta_json(p_usuario, '{}')->'sinais') with ordinality a(x, o)),
    'item_fila', (select jsonb_build_object('item', i.item, 'tipo', i.tipo, 'causa', i.causa, 'causa_rotulo', app.fila_causa_texto(i.causa), 'pendente', i.pendente)
                         || case when i.tipo = 'conta' and i.causa = 'deslocamento'
                                 then coalesce((select jsonb_build_object('deslocamento', d.deslocamento) from app.fila_deslocamentos(array[p_usuario]) d), '{}'::jsonb) else '{}'::jsonb end
                    from item i order by i.ordem, i.data_fila desc, i.item limit 1),
    'ultima_revisao', app.conta_ultima_revisao(p_usuario))
$$;

-- ===== o que a tela chama =====
create function public.admin_comunidade_resumo() returns jsonb
language plpgsql stable security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_30 timestamptz := app.comunidade_desde(30);
  v_365 timestamptz := app.comunidade_desde(365);
begin
  perform app.exigir_permissao('comunidade', 'r');
  return (
    with vivos as materialized (select pf.id from public.perfis pf where not pf.excluido)
    select jsonb_build_object(
      'contas', (select count(*) from vivos),
      'ativos_30d', (select count(*) from vivos v
                      where exists (select 1 from public.relatos r where r.usuario_id = v.id and r.criado_em >= v_30)
                         or exists (select 1 from public.vistos s where s.usuario_id = v.id and s.criado_em >= v_30)
                         or exists (select 1 from public.confirmacoes_resolucao c where c.usuario_id = v.id and c.criado_em >= v_30)),
      'confirmacoes_365d', (select count(*) from public.confirmacoes_resolucao c join vivos v on v.id = c.usuario_id where c.criado_em >= v_365),
      'com_emblemas', (select count(distinct e.usuario_id) from app.emblemas_nivel e join vivos v on v.id = e.usuario_id)));
end;
$$;

create function public.admin_comunidade_listar(p_filtros jsonb, p_ordem text, p_pagina int) returns jsonb
language plpgsql stable security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_f jsonb;
begin
  perform app.exigir_permissao('comunidade', 'r');
  if p_ordem is null or p_ordem not in ('recente', 'participativos', 'emblemas', 'penalidades') or p_pagina is null or p_pagina < 1 then
    raise exception 'parametros_invalidos';
  end if;
  v_f := app.comunidade_filtros(p_filtros);
  return (
    with c as materialized (select x.* from app.comunidade_contas(v_f) x),
    o as (
      select c.*, row_number() over (order by case when p_ordem = 'recente' then c.ultima_em end desc nulls last,
                                              case p_ordem when 'emblemas' then c.emblemas when 'penalidades' then c.penalidades end desc nulls last,
                                              c.relatos + c.apoios + c.consertos desc, c.conta_id) as pos
        from c
    ),
    pg as materialized (select o.* from o where o.pos > (p_pagina - 1)::bigint * 10 and o.pos <= p_pagina::bigint * 10)
    select jsonb_build_object(
      'itens', (select coalesce(jsonb_agg(jsonb_build_object(
                         'conta_id', pg.conta_id, 'apelido', pg.apelido, 'criado_em', pg.criado_em, 'situacao', pg.situacao,
                         'relatos', pg.relatos, 'apoios', pg.apoios, 'consertos', pg.consertos, 'emblemas', pg.emblemas, 'penalidades', pg.penalidades,
                         'top3', app.comunidade_top3(pg.conta_id),
                         'ultima_atividade', case when pg.ultima_em is not null then jsonb_build_object('em', pg.ultima_em, 'bairro',
                            (select b.nome from app.comunidade_eventos(pg.conta_id, pg.ultima_em) e join public.problemas pr on pr.id = e.problema_id
                               left join public.bairros b on b.id = pr.bairro_id order by e.criado_em desc, e.evento desc limit 1)) end)
                         order by pg.pos), '[]'::jsonb) from pg),
      'total', (select count(*) from c),
      'agora', app.agora()));
end;
$$;

-- Quem relatou em cada bairro nos últimos 365 dias. Só os bairros com relato; a ocorrência sem bairro fica no fim, com ele nulo.
create function public.admin_comunidade_bairros() returns jsonb
language plpgsql stable security definer
set search_path = public, app, extensions, pg_temp
as $$
begin
  perform app.exigir_permissao('comunidade', 'r');
  return (
    with g as (
      select pr.bairro_id, count(*)::int as relatos, count(distinct r.usuario_id)::int as autores
        from public.relatos r
        join public.perfis pf on pf.id = r.usuario_id and not pf.excluido
        join public.problemas pr on pr.id = r.problema_id
       where r.criado_em >= app.comunidade_desde(365)
       group by 1
    )
    select coalesce(jsonb_agg(jsonb_build_object('bairro_id', g.bairro_id, 'bairro', b.nome, 'autores', g.autores, 'relatos', g.relatos,
                                                 'media', round(g.relatos::numeric / g.autores, 1))
                              order by g.bairro_id is null, g.relatos desc, app.sem_acento(b.nome)), '[]'::jsonb)
      from g left join public.bairros b on b.id = g.bairro_id);
end;
$$;

-- A mesma leitura da lista para uma conta, as cinco atividades mais novas e, com a permissão de cada área, moderação e penalidades.
create function public.admin_perfil(p_usuario uuid) returns jsonb
language plpgsql security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_c record;
  v jsonb;
begin
  perform app.exigir_permissao('comunidade', 'r');
  select x.* into v_c from app.comunidade_contas(jsonb_build_object('conta', coalesce(p_usuario::text, '-'))) x;
  if not found then
    raise exception 'nao_encontrado';
  end if;
  v := jsonb_build_object(
    'conta_id', v_c.conta_id, 'apelido', v_c.apelido, 'criado_em', v_c.criado_em, 'situacao', v_c.situacao,
    'contagens', jsonb_build_object('relatos', v_c.relatos, 'apoios', v_c.apoios, 'consertos', v_c.consertos, 'emblemas', v_c.emblemas),
    'recentes', app.comunidade_atividades(p_usuario, 'tudo', 0, 5),
    'conquistas', app.comunidade_top3(p_usuario),
    'agora', app.agora());
  if app.membro_tem('moderacao', 'r') then
    v := v || jsonb_build_object('moderacao', app.comunidade_moderacao(p_usuario));
  end if;
  if app.membro_tem('penalidades', 'r') then
    v := v || (
      with j as materialized (select p.id, app.penalidade_json(p) - 'conta' as x from app.penalidades p where p.usuario_id = p_usuario)
      select jsonb_build_object('penalidades', jsonb_build_object('total', count(*), 'em_vigor', count(*) filter (where j.x->>'situacao' = 'ativa'),
                                                                  'itens', coalesce(jsonb_agg(j.x order by j.id desc), '[]'::jsonb))) from j);
  end if;
  perform app.auditar(null, 'consulta', 'comunidade', 'perfil', p_usuario::text, null, null, null, null,
                      jsonb_build_object('origem', 'painel', 'rotulo', 'Consultou o perfil na Comunidade'));
  return v;
end;
$$;

create function public.admin_perfil_atividades(p_usuario uuid, p_tipo text, p_pagina int) returns jsonb
language plpgsql stable security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_n jsonb;
begin
  perform app.exigir_permissao('comunidade', 'r');
  if p_tipo is null or p_tipo not in ('tudo', 'relatos', 'apoios', 'consertos') or p_pagina is null or p_pagina < 1 then
    raise exception 'parametros_invalidos';
  end if;
  if not exists (select 1 from public.perfis pf where pf.id = p_usuario and not pf.excluido) then
    raise exception 'nao_encontrado';
  end if;
  select jsonb_build_object('tudo', count(*), 'relatos', count(*) filter (where e.tipo = 'relato'), 'apoios', count(*) filter (where e.tipo = 'apoio'),
                            'consertos', count(*) filter (where e.tipo = 'confirmacao'))
    into v_n from app.comunidade_eventos(p_usuario, app.comunidade_desde(365)) e;
  return jsonb_build_object('itens', app.comunidade_atividades(p_usuario, p_tipo, (p_pagina - 1)::bigint * 20, 20), 'total', v_n->p_tipo,
                            'pagina', p_pagina, 'tamanho', 20, 'contagens', v_n, 'agora', app.agora());
end;
$$;

create function public.admin_perfil_emblemas(p_usuario uuid) returns jsonb
language plpgsql stable security definer
set search_path = public, app, extensions, pg_temp
as $$
begin
  perform app.exigir_permissao('comunidade', 'r');
  if not exists (select 1 from public.perfis pf where pf.id = p_usuario and not pf.excluido) then
    raise exception 'nao_encontrado';
  end if;
  return (select jsonb_agg(jsonb_build_object('codigo', x.codigo, 'nivel', x.nivel, 'total', x.total, 'variedade', x.variedade, 'proxima', x.proxima) order by x.pos)
            from app.comunidade_emblemas(p_usuario) x);
end;
$$;

-- ===== exportação do diretório =====
-- Uma página, no formato de admin_exportar (que confere permissão, pedido e página). Da conta mais antiga para a mais nova.
create function app.comunidade_exportar(p_f jsonb, p_pagina int, p_tamanho int) returns jsonb
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  with l as materialized (select x.*, row_number() over (order by x.criado_em, x.conta_id) as ordem from app.comunidade_contas(p_f) x)
  select jsonb_build_object(
    'colunas', '[{"chave":"conta","rotulo":"Conta","tipo":"texto"},
                 {"chave":"apelido","rotulo":"Apelido","tipo":"texto"},
                 {"chave":"cadastro","rotulo":"Cadastro","tipo":"datahora"},
                 {"chave":"ultima_atividade","rotulo":"Última atividade","tipo":"datahora"},
                 {"chave":"relatos","rotulo":"Relatos","tipo":"inteiro"},
                 {"chave":"apoios","rotulo":"Apoios","tipo":"inteiro"},
                 {"chave":"consertos","rotulo":"Consertos confirmados","tipo":"inteiro"},
                 {"chave":"emblemas","rotulo":"Emblemas","tipo":"inteiro"},
                 {"chave":"situacao","rotulo":"Situação","tipo":"situacao_conta"},
                 {"chave":"penalidades","rotulo":"Penalidades","tipo":"inteiro"}]'::jsonb,
    'linhas', (select coalesce(jsonb_agg(jsonb_build_object('conta', l.conta_id, 'apelido', l.apelido, 'cadastro', l.criado_em, 'ultima_atividade', l.ultima_em,
                                                            'relatos', l.relatos, 'apoios', l.apoios, 'consertos', l.consertos, 'emblemas', l.emblemas,
                                                            'situacao', l.situacao, 'penalidades', l.penalidades) order by l.ordem), '[]'::jsonb)
                 from l where l.ordem > (p_pagina - 1)::bigint * p_tamanho and l.ordem <= p_pagina::bigint * p_tamanho),
    'total', (select count(*) from l), 'pagina', p_pagina, 'paginas', (select ceil(count(*)::numeric / p_tamanho)::int from l),
    'impressao', (select md5(coalesce(string_agg(l::text, ',' order by l.ordem), '')) from l))
$$;

-- Os filtros que ficam gravados para sempre (auditoria e pedido encerrado). A busca da Comunidade pode ser um apelido, que some com a
-- conta (D9): fica só que houve busca.
create function app.exportacao_filtros_guardados(p_area text, p_filtros jsonb) returns jsonb
language sql immutable
set search_path = public, app, extensions, pg_temp
as $$
  select case when p_area = 'comunidade' then p_filtros - 'busca' || jsonb_build_object('com_busca', p_filtros->>'busca' is not null) else p_filtros end
$$;

revoke all on function app.comunidade_desde(int), app.comunidade_filtros(jsonb), app.comunidade_contas(jsonb), app.comunidade_emblemas(uuid),
  app.comunidade_top3(uuid), app.comunidade_eventos(uuid, timestamptz), app.comunidade_atividades(uuid, text, bigint, int), app.comunidade_moderacao(uuid),
  app.comunidade_exportar(jsonb, int, int), app.exportacao_filtros_guardados(text, jsonb) from public, anon, authenticated;
revoke all on function public.admin_comunidade_resumo(), public.admin_comunidade_listar(jsonb, text, int), public.admin_comunidade_bairros(),
  public.admin_perfil(uuid), public.admin_perfil_atividades(uuid, text, int), public.admin_perfil_emblemas(uuid) from public, anon;
grant execute on function public.admin_comunidade_resumo(), public.admin_comunidade_listar(jsonb, text, int), public.admin_comunidade_bairros(),
  public.admin_perfil(uuid), public.admin_perfil_atividades(uuid, text, int), public.admin_perfil_emblemas(uuid) to authenticated;

-- ===== o que muda nas funções que já existiam =====
-- Entra o diretório da Comunidade. Ele não exige lista R: não traz ocorrência nenhuma.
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

-- Igual à do lote 04, com o desvio da Comunidade.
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

-- Igual à do lote 04; a auditoria e o pedido encerrado guardam app.exportacao_filtros_guardados.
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
    update app.admin_operacoes
       set resultado = v_op || jsonb_build_object('fim', p_fase, 'filtros', app.exportacao_filtros_guardados(p_area, v_op->'filtros')) where operacao_id = p_operacao;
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
