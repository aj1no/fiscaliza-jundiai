-- Painel administrativo (lote 06): a tela Comunidade: indicadores, diretório, bairros, perfil, atividades, emblemas e a exportação
-- do diretório. Do cidadão, só apelido e número interno, e a conta excluída não entra em nenhuma leitura (D9). O bairro em que a
-- pessoa mais participa não existe em nenhuma resposta (D8).
-- "Últimos N dias" são N dias inteiros de America/Sao_Paulo, contando hoje.
-- As contagens são do que a pessoa fez (R71): entram o relato oculto, a ação em ocorrência recusada ou marcada como falsa e a confirmação
-- depois anulada por contestação. Quem confirma, é contestado e confirma de novo soma duas confirmações.
-- Conta banida (R70): emblemas, níveis, totais e metas vêm nulos, porque o cálculo do aplicativo pula a conta enquanto ela está banida.
-- Os pontos seguem guardados, e tudo volta se o banimento for revertido: zero diria que ela nunca conquistou nada.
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

-- Os casos abertos de cada conta na fila da Moderação (app.fila_itens): o da própria conta (ordem 1) e o das ocorrências que um alerta sem
-- revisão dela cita (ordem 2). O alerta que não abriu caso não aparece aqui: a situação da conta e o perfil perguntam à mesma função.
create function app.comunidade_casos() returns table (usuario_id uuid, item text, tipo text, causa text, data_fila timestamptz, ordem int)
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  with i as materialized (select x.* from app.fila_itens() x where x.tipo in ('conta', 'fraude'))
  select i.usuario_id, i.item, i.tipo, i.causa, i.data_fila, 1 from i where i.tipo = 'conta'
  union all
  select c.usuario_id, i.item, i.tipo, i.causa, i.data_fila, 2
    from (select distinct s.usuario_id, u.id from app.sinais_pendentes() s cross join lateral unnest(app.sinal_problemas(s.regra, s.detalhe)) u(id)) c
    join i on i.tipo = 'fraude' and i.problema_id = c.id
$$;

-- Uma linha por conta que passa nos filtros. Lista, perfil e exportação leem daqui, para dizerem sempre o mesmo.
-- Situação (R64): o banimento é o de perfis, que o aplicativo usa; a suspensão é a que vale nesta hora do servidor; "em análise" é ter
-- caso aberto na fila (app.comunidade_casos), e não só um alerta sem revisão. emblemas é nulo na conta banida (R70). Contagens dos últimos 365 dias; a última atividade é a de verdade, de qualquer data.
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
  caso as materialized (select distinct k.usuario_id from app.comunidade_casos() k),
  emb as materialized (select e.usuario_id, count(*)::int as n from app.emblemas_nivel e group by 1),
  no_bairro as materialized (
    select distinct r.usuario_id from f join public.problemas pr on pr.bairro_id = f.bairro
      join public.relatos r on r.problema_id = pr.id and r.criado_em >= f.desde
  ),
  c as materialized (
    select pf.id, pf.apelido::text as apelido, pf.criado_em, coalesce(pen.n, 0) as penalidades, coalesce(emb.n, 0) as emblemas, f.desde,
           case when pf.banido or pen.ativa = 'banimento' then 'banida' when pen.ativa = 'suspensao' then 'suspensa'
                when pf.em_observacao then 'em_observacao' when caso.usuario_id is not null then 'em_analise' else 'regular' end as situacao
      from f join public.perfis pf on not pf.excluido
      left join pen on pen.usuario_id = pf.id
      left join caso on caso.usuario_id = pf.id
      left join emb on emb.usuario_id = pf.id
     where (f.conta is null or starts_with(pf.id::text, f.conta))
       and (f.busca is null or strpos(app.sem_acento(normalize(pf.apelido::text)), f.busca) > 0
            or f.busca ~ '^[0-9a-f]{8}$' and starts_with(pf.id::text, f.busca) or f.busca = pf.id::text)
       and (f.bairro is null or pf.id in (select n.usuario_id from no_bairro n))
  )
  select c.id, c.apelido, c.criado_em, c.situacao, r.n, v.n, k.n, case when c.situacao <> 'banida' then c.emblemas end, c.penalidades, greatest(r.em, v.em, k.em)
    from c
    cross join lateral (select (count(*) filter (where x.criado_em >= c.desde))::int as n, max(x.criado_em) as em from public.relatos x where x.usuario_id = c.id) r
    cross join lateral (select (count(*) filter (where x.criado_em >= c.desde))::int as n, max(x.criado_em) as em from public.vistos x where x.usuario_id = c.id) v
    cross join lateral (select (count(*) filter (where x.criado_em >= c.desde))::int as n, max(x.criado_em) as em from public.confirmacoes_resolucao x where x.usuario_id = c.id) k
   where (select f.situacao from f) is null or c.situacao = (select f.situacao from f)
$$;

-- A mesma regra de "banida" de app.comunidade_contas, para uma conta.
create function app.comunidade_banida(p_usuario uuid) returns boolean
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  select coalesce((select pf.banido from public.perfis pf where pf.id = p_usuario), false) or coalesce((app.penalidade_ativa(p_usuario)).tipo = 'banimento', false)
$$;

-- Os 13 emblemas de uma conta, dos mais altos para os mais baixos. O nível é o guardado (app.emblemas_nivel); total e variedade são os da
-- página Eu (app.emblemas_de), que contam o "Fiscal do bairro" num bairro só, e não dizem qual. Conta banida: os 13 códigos, sem valores.
create function app.comunidade_emblemas(p_usuario uuid)
returns table (codigo text, nivel int, total int, variedade int, proxima jsonb, pos bigint)
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  with x as (
    select d.codigo, e.ordem, coalesce(n.nivel, 0)::int as nivel, d.total, d.variedade
      from app.emblemas_de(p_usuario) d
      join app.especialidades e on e.codigo = d.codigo
      left join app.emblemas_nivel n on n.usuario_id = p_usuario and n.codigo = d.codigo
     where not app.comunidade_banida(p_usuario)
    union all
    select e.codigo, e.ordem, null, null, null from app.especialidades e where app.comunidade_banida(p_usuario)
  )
  select x.codigo, x.nivel, x.total, x.variedade,
         (select jsonb_build_object('q', m.quantidade, 'v', m.variedade) from app.metas_especialidades m where m.codigo = x.codigo and m.nivel = x.nivel + 1),
         row_number() over (order by x.nivel desc, x.total desc, x.ordem)
    from x
$$;

-- Os três primeiros já conquistados; nulo na conta banida.
create function app.comunidade_top3(p_usuario uuid) returns jsonb
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  select case when not app.comunidade_banida(p_usuario) then coalesce(jsonb_agg(jsonb_build_object('codigo', x.codigo, 'nivel', x.nivel) order by x.pos), '[]'::jsonb) end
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
  with item as (
    select k.item, k.tipo, k.causa, true as pendente, k.data_fila, k.ordem from app.comunidade_casos() k where k.usuario_id = p_usuario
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
-- com_emblemas: contas com pelo menos um emblema agora. A banida fica fora, mesmo com pontos guardados: o cálculo a pula enquanto dura o
-- banimento, e não se sabe quantos ela teria.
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
    with vivos as materialized (select pf.id, pf.banido from public.perfis pf where not pf.excluido),
    banidas as materialized (select distinct a.usuario_id from app.penalidades a where a.tipo = 'banimento' and app.comunidade_banida(a.usuario_id))
    select jsonb_build_object(
      'contas', (select count(*) from vivos),
      'ativos_30d', (select count(*) from vivos v
                      where exists (select 1 from public.relatos r where r.usuario_id = v.id and r.criado_em >= v_30)
                         or exists (select 1 from public.vistos s where s.usuario_id = v.id and s.criado_em >= v_30)
                         or exists (select 1 from public.confirmacoes_resolucao c where c.usuario_id = v.id and c.criado_em >= v_30)),
      'confirmacoes_365d', (select count(*) from public.confirmacoes_resolucao c join vivos v on v.id = c.usuario_id where c.criado_em >= v_365),
      'com_emblemas', (select count(distinct e.usuario_id) from app.emblemas_nivel e join vivos v on v.id = e.usuario_id where not v.banido and v.id not in (select b.usuario_id from banidas b))));
end;
$$;

-- Na ordem por emblemas, a conta banida (sem número) vem depois das outras.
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

-- O pedido da Comunidade que ninguém terminou nem deu por falho (a aba foi fechada) guarda o texto da busca. Com p_idade, ele é encerrado
-- como 'abandonada', sem o texto e sem a impressão dele: não se lê mais, e a auditoria continua só com "solicitada", que é o que se sabe.
-- O mais novo que isso pode estar em andamento e não é tocado.
create function app.limpar_exportacoes(p_idade interval default interval '1 day') returns int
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
select cron.schedule('limpar-exportacoes', '40 6 * * *', 'select app.limpar_exportacoes()');

revoke all on function app.comunidade_desde(int), app.comunidade_banida(uuid), app.comunidade_casos(), app.limpar_exportacoes(interval), app.comunidade_filtros(jsonb), app.comunidade_contas(jsonb), app.comunidade_emblemas(uuid),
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

-- Igual à do lote 04; a auditoria e o pedido encerrado guardam app.exportacao_filtros_guardados, e o da Comunidade perde também a impressão
-- (md5) dos filtros, que confirmaria um palpite do texto. Para as outras áreas nada muda.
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

-- Igual à do lote 05, com o mesmo começo de dia da Comunidade: a aba Mapa do perfil e a lista contam a mesma janela.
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
  v_de := app.comunidade_desde(p_dias);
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
