-- Reversão de migrations/20261222000540_admin_fila_causa.sql (não é migração: roda à mão ou por
-- scripts/admin-v1/reversao.mjs, só na pilha descartável). As causas gravadas se perdem; as análises continuam abertas.

create or replace function app.tentar_publicar(p_problema uuid) returns boolean
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_recusada timestamptz;
begin
  select pr.analise_recusada_em into v_recusada from public.problemas pr where pr.id = p_problema;
  if v_recusada is not null and not app.contribuicao_apos_recusa(p_problema, 'publicacao') then
    return false;
  end if;
  if app.regra_conta_nova_ativa() and app.so_contas_novas(p_problema, 'publicacao') then
    update public.problemas set em_analise = true, analise_motivo = 'publicacao' where id = p_problema;
    return false;
  end if;
  update public.problemas set em_analise = false, analise_motivo = null where id = p_problema;
  perform app.publicar(p_problema);
  return true;
end;
$$;

create or replace function app.avaliar_pendente(p_problema uuid) returns void
language plpgsql
set search_path = public, app, pg_temp
as $$
declare
  v_pr public.problemas%rowtype;
  v_s int;
  v_n int;
begin
  select * into v_pr from public.problemas pr where pr.id = p_problema;
  if v_pr.id is null or v_pr.status <> 'pendente' or v_pr.em_analise then
    return;
  end if;

  v_s := app.sorteadas(p_problema, v_pr.ciclo_atual, 'sim');
  v_n := app.sorteadas(p_problema, v_pr.ciclo_atual, 'nao');

  if v_s >= app.cfg('confirmacoes_sorteadas_publicar') and v_s > v_n
     and app.relatores_validos(p_problema, v_pr.ciclo_atual) >= 1 then
    -- tentar_publicar mantém as regras de em análise (contas novas) e de recusa anterior
    if app.tentar_publicar(p_problema) then
      update public.problemas set publicado_sorteio_limiar = app.cfg('confirmacoes_sorteadas_publicar')::int
       where id = p_problema;
      perform app.pontuar_sorteadas(p_problema, 'sim');
    end if;
    return;
  end if;

  if v_s >= 2 and v_n >= 2 then
    -- um empate já recusado pelo admin só volta à fila com relato novo (como em tentar_publicar)
    if v_pr.analise_recusada_em is null or app.contribuicao_apos_recusa(p_problema, 'publicacao') then
      update public.problemas set em_analise = true, analise_motivo = 'publicacao' where id = p_problema;
    end if;
    return;
  end if;

  if v_n >= app.cfg('nao_para_descartar') and v_s = 0 then
    update public.problemas set status = 'expirado', em_analise = false, analise_motivo = null
     where id = p_problema;
    insert into public.eventos (problema_id, ciclo, tipo, criado_em)
    values (p_problema, v_pr.ciclo_atual, 'expirado', app.agora());
    perform app.pontuar_sorteadas(p_problema, 'nao');
  end if;
end;
$$;

create or replace function app.fila_causa_texto(p_causa text) returns text
language sql immutable
set search_path = public, app, extensions, pg_temp
as $$
  select case p_causa
    when 'publicacao' then 'Publicação em análise'
    when 'resolucao' then 'Conserto em análise'
    when 'verificacao' then 'Verificação em análise'
    when 'denuncia' then 'Denúncia da comunidade'
    when 'rajada' then 'Ações em sequência'
    when 'confirmacao_em_massa' then 'Confirmações em massa'
    when 'grupinho' then 'Atuação em grupo'
    when 'contas_em_sequencia' then 'Contas criadas em sequência'
    when 'problema_falso' then 'Ocorrência marcada como falsa'
    when 'deslocamento' then 'Deslocamento atípico'
    when 'decisao_equipe' then 'Colocada em observação pela equipe'
  end
$$;

create or replace function app.fila_explicacao(p_causa text) returns text
language sql immutable
set search_path = public, app, extensions, pg_temp
as $$
  select case p_causa
    when 'publicacao' then 'As contribuições vieram só de contas novas ou as respostas se dividiram. A equipe decide se a ocorrência é publicada.'
    when 'resolucao' then 'As confirmações do conserto vieram só de contas novas. A equipe decide se o conserto vale.'
    when 'verificacao' then 'Moradores responderam que o problema não está mais no local. A equipe confere.'
    when 'denuncia' then 'Moradores denunciaram este relato. Confira o texto, a foto e o local antes de decidir.'
    when 'rajada' then 'Várias ações em poucos minutos.'
    when 'confirmacao_em_massa' then 'Muitas confirmações de conserto no mesmo dia.'
    when 'grupinho' then 'As mesmas contas agiram juntas em várias ocorrências.'
    when 'contas_em_sequencia' then 'Contas criadas em sequência contribuíram na mesma ocorrência.'
    when 'problema_falso' then 'A conta relatou ou confirmou uma ocorrência que a equipe marcou como falsa.'
    when 'deslocamento' then 'O intervalo entre dois locais é curto para a distância. É um sinal para conferir, não uma prova.'
    when 'decisao_equipe' then 'Uma pessoa da equipe colocou a conta em observação.'
  end
$$;

create or replace function app.fila_itens()
returns table (item text, tipo text, objeto_tipo text, objeto_id text, problema_id uuid, usuario_id uuid, causa text,
               data_fila timestamptz, prioridade int)
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  with s as materialized (select * from app.sinais_pendentes()),
  citadas as materialized (
    select s.sinal_id, s.usuario_id, s.regra, s.criado_em, pr.id as problema_id, u.o
      from s cross join lateral unnest(app.sinal_problemas(s.regra, s.detalhe)) with ordinality u(id, o)
      join public.problemas pr on pr.id = u.id
  ),
  contas as (
    select s.usuario_id, max(s.criado_em) as em, (array_agg(s.regra order by s.criado_em desc, s.sinal_id))[1] as regra
      from s where s.em_observacao or s.regra = 'deslocamento' group by 1
  )
  select 'problema:' || pr.id || ':' || pr.analise_motivo, 'validacao', 'problema', pr.id::text, pr.id, null::uuid, pr.analise_motivo, pr.criado_em, 1
    from public.problemas pr
   where app.em_analise_decidivel(pr)
  union all
  select 'relato:' || r.id, 'denuncia', 'relato', r.id::text, r.problema_id, null, 'denuncia', min(d.criado_em), 2
    from public.relatos r join public.denuncias d on d.relato_id = r.id and d.decisao is null
   where not r.oculto
   group by r.id
  union all
  select 'fraude:' || c.problema_id, 'fraude', 'problema', c.problema_id::text, c.problema_id, null,
         (array_agg(c.regra order by c.criado_em desc, c.sinal_id))[1], max(c.criado_em), 3
    from citadas c group by c.problema_id
  union all
  select 'conta:' || k.usuario_id, 'conta', 'conta', k.usuario_id::text,
         coalesce((select c.problema_id from citadas c where c.usuario_id = k.usuario_id order by c.criado_em desc, c.sinal_id, c.o limit 1),
                  (select r.problema_id from public.relatos r where r.usuario_id = k.usuario_id and r.criado_em <= k.em order by r.criado_em desc, r.ordem desc limit 1),
                  (select c.problema_id from public.confirmacoes_resolucao c where c.usuario_id = k.usuario_id and c.criado_em <= k.em order by c.criado_em desc, c.problema_id limit 1)),
         k.usuario_id, k.regra, k.em, 4
    from contas k
$$;

create or replace function app.fila_filtrada(p jsonb)
returns table (item text, tipo text, objeto_tipo text, objeto_id text, problema_id uuid, usuario_id uuid, causa text,
               data_fila timestamptz, prioridade int)
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  select i.*
    from app.fila_itens() i
    left join public.problemas pr on pr.id = i.problema_id
    left join public.bairros b on b.id = pr.bairro_id
    left join public.perfis pf on pf.id = i.usuario_id
   where (p->>'bairro' is null or pr.bairro_id = (p->>'bairro')::int)
     and (p->>'categoria' is null or pr.categoria = (p->>'categoria')::public.categoria)
     and (p->>'protocolo' is null or pr.protocolo = (p->>'protocolo')::bigint)
     and (p->>'conta' is null or starts_with(i.usuario_id::text, p->>'conta'))
     and (p->>'busca' is null
          or strpos(app.sem_acento(app.fila_causa_texto(i.causa)), p->>'busca') > 0
          or strpos(app.sem_acento(b.nome), p->>'busca') > 0
          or strpos(app.sem_acento(pf.apelido::text), p->>'busca') > 0
          or (i.tipo = 'denuncia' and exists (select 1 from public.denuncias d
                where d.relato_id = i.objeto_id::uuid and d.decisao is null
                  and strpos(app.sem_acento(normalize(d.motivo)), p->>'busca') > 0)))
$$;

create or replace function app.sinal_evidencia(p_regra text, p_detalhe jsonb) returns jsonb
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'acoes', p_detalhe->'acoes', 'minutos', p_detalhe->'minutos', 'confirmacoes', p_detalhe->'confirmacoes', 'metros', p_detalhe->'metros',
    'contas', case when p_detalhe ? 'contas' then cardinality(app.contas_visiveis(p_detalhe->'contas')) end,
    'ocorrencias', case when p_regra = 'grupinho' then nullif(cardinality(app.sinal_problemas(p_regra, p_detalhe)), 0) end))
$$;

create or replace function app.contas_observacao_sem_sinal() returns table (usuario_id uuid, desde timestamptz, causa text)
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  select pf.id, pf.observacao_desde,
         (select s.regra from public.sinais_suspeita s where s.usuario_id = pf.id order by s.criado_em desc, s.id limit 1)
    from public.perfis pf
   where pf.em_observacao and not pf.excluido and not pf.banido
     and not exists (select 1 from app.sinais_pendentes() p where p.usuario_id = pf.id)
$$;

create or replace function app.fila_item_json(p_item text, p_tipo text, p_objeto_tipo text, p_objeto_id text, p_problema uuid, p_usuario uuid,
                                   p_causa text, p_data timestamptz, p_prioridade int) returns jsonb
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  select jsonb_build_object(
    'item', p_item, 'tipo', p_tipo, 'objeto_tipo', p_objeto_tipo, 'objeto_id', p_objeto_id,
    'causa', p_causa, 'causa_rotulo', app.fila_causa_texto(p_causa), 'explicacao', app.fila_explicacao(p_causa),
    'data_fila', p_data, 'prioridade', p_prioridade, 'pendente', true,
    'problema', app.fila_problema_json(p_problema),
    'motivo_fila', case when p_tipo = 'validacao' then p_causa end,
    'decisoes_permitidas', case when p_tipo in ('validacao', 'denuncia')
       then app.decisoes_permitidas(p_causa, (select pr.status from public.problemas pr where pr.id = p_problema)) else '[]'::jsonb end,
    'estado_esperado', case p_tipo
       when 'validacao' then (select app.problema_estado(pr) from public.problemas pr where pr.id = p_problema)
       when 'denuncia' then (select jsonb_build_object('denuncias', coalesce(jsonb_agg(d.id order by d.id), '[]'::jsonb))
                               from public.denuncias d where d.relato_id = p_objeto_id::uuid and d.decisao is null) end,
    'contas', case p_tipo
       when 'conta' then jsonb_build_array(app.fila_conta_json(p_usuario,
         (select array_agg(s.sinal_id) from app.sinais_pendentes() s where s.usuario_id = p_usuario and (s.em_observacao or s.regra = 'deslocamento'))))
       when 'fraude' then
         (select coalesce(jsonb_agg(app.fila_conta_json(g.usuario_id, g.sinais) order by g.em, g.usuario_id), '[]'::jsonb)
            from (select s.usuario_id, array_agg(s.sinal_id) as sinais, min(s.criado_em) as em from app.sinais_pendentes() s
                   where p_problema = any (app.sinal_problemas(s.regra, s.detalhe)) group by 1) g)
       else '[]'::jsonb end,
    'relato', case when p_tipo = 'denuncia' then
       (select jsonb_build_object('relato_id', r.id, 'descricao', r.descricao, 'criado_em', r.criado_em,
                 'autor', case when pf.excluido then jsonb_build_object('excluida', true) else jsonb_build_object('conta_id', pf.id, 'apelido', pf.apelido) end)
          from public.relatos r join public.perfis pf on pf.id = r.usuario_id where r.id = p_objeto_id::uuid) end,
    'denuncias', case when p_tipo = 'denuncia' then
       (select jsonb_build_object('quantidade', count(*), 'motivos', coalesce(jsonb_agg(jsonb_build_object('denuncia_id', d.id, 'motivo', d.motivo, 'criado_em', d.criado_em)
                                    order by d.criado_em desc, d.id), '[]'::jsonb))
          from public.denuncias d where d.relato_id = p_objeto_id::uuid and d.decisao is null) end,
    'fotos', (select coalesce(jsonb_agg(r.foto_path order by r.criado_em, r.ordem), '[]'::jsonb)
                from public.relatos r join public.perfis pf on pf.id = r.usuario_id
               where r.problema_id = p_problema and r.foto_path is not null and not pf.excluido and app.membro_tem('lista', 'r')
                 and (p_tipo <> 'denuncia' or r.id::text = p_objeto_id) and (p_tipo <> 'conta' or r.usuario_id = p_usuario)))
$$;

create or replace function app.fila_historico(p jsonb)
returns table (id bigint, tipo text, objeto_tipo text, objeto_id text, item text, protocolo bigint, conta uuid, apelido text,
               acao text, antes jsonb, depois jsonb, motivo text, rotulo text, causa text, ator_nome text, criado_em timestamptz)
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  with a as (
    select a.*, coalesce(a.contexto->>'tipo', case a.objeto_tipo when 'problema' then 'validacao' when 'relato' then 'denuncia' else 'conta' end) as t,
           coalesce(a.contexto->>'causa', a.antes->>'analise_motivo', case when a.objeto_tipo = 'relato' then 'denuncia' end) as c
      from app.admin_auditoria a
     where a.fase = 'concluida' and a.objeto_tipo in ('problema', 'relato', 'conta')
       and ((a.area = 'moderacao' and a.acao in ('aprovacao', 'recusa', 'decisao'))
            or (a.acao in ('suspensao', 'banimento') and a.contexto->>'item' is not null))
       and a.criado_em >= ((p->>'de')::date)::timestamp at time zone 'America/Sao_Paulo'
       and a.criado_em < ((p->>'ate')::date + 1)::timestamp at time zone 'America/Sao_Paulo'
  )
  select a.id, a.t, a.objeto_tipo, case when a.objeto_tipo <> 'conta' or pf.id is not null then a.objeto_id end,
         case when a.objeto_tipo <> 'conta' or pf.id is not null then a.contexto->>'item' end,
         a.protocolo, pf.id, pf.apelido::text, a.acao, a.antes, a.depois, a.motivo, a.contexto->>'rotulo', a.c, a.ator_nome, a.criado_em
    from a
    left join public.problemas pr on pr.protocolo = a.protocolo
    left join public.bairros b on b.id = pr.bairro_id
    left join public.perfis pf on a.objeto_tipo = 'conta' and pf.id = app.uuid_ou_nulo(a.objeto_id) and not pf.excluido
   where (p->>'bairro' is null or pr.bairro_id = (p->>'bairro')::int)
     and (p->>'categoria' is null or pr.categoria = (p->>'categoria')::public.categoria)
     and (p->>'protocolo' is null or a.protocolo = (p->>'protocolo')::bigint)
     and (p->>'conta' is null or starts_with(pf.id::text, p->>'conta'))
     and (p->>'busca' is null
          or strpos(app.sem_acento(normalize(a.motivo)), p->>'busca') > 0
          or strpos(app.sem_acento(a.contexto->>'rotulo'), p->>'busca') > 0
          or strpos(app.sem_acento(app.fila_causa_texto(a.c)), p->>'busca') > 0
          or strpos(app.sem_acento(b.nome), p->>'busca') > 0
          or strpos(app.sem_acento(pf.apelido::text), p->>'busca') > 0)
$$;

create or replace function public.admin_fila_listar(p_filtros jsonb, p_aba text, p_tipo text, p_ordem text, p_pagina int) returns jsonb
language plpgsql stable security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_f jsonb;
  v_pular bigint;
begin
  perform app.exigir_permissao('moderacao', 'r');
  if p_aba is null or p_aba not in ('pendentes', 'historico') or p_tipo not in ('validacao', 'conta', 'denuncia', 'fraude')
     or p_ordem is null or p_ordem not in ('recentes', 'antigas') or p_pagina is null or p_pagina < 1 then
    raise exception 'parametros_invalidos';
  end if;
  v_f := app.fila_filtros(p_filtros, p_aba = 'historico');
  v_pular := (p_pagina - 1)::bigint * 10;
  if p_aba = 'pendentes' then
    return (
      with f as materialized (select * from app.fila_filtrada(v_f)),
      o as (
        select f.*, case when p_ordem = 'recentes' then row_number() over (order by f.data_fila desc, f.prioridade, f.item)
                         else row_number() over (order by f.data_fila, f.prioridade desc, f.item desc) end as pos
          from f where p_tipo is null or f.tipo = p_tipo
      )
      select jsonb_build_object(
        'itens', (select coalesce(jsonb_agg(jsonb_build_object(
                           'item', o.item, 'tipo', o.tipo, 'objeto_tipo', o.objeto_tipo, 'objeto_id', o.objeto_id,
                           'causa', o.causa, 'causa_rotulo', app.fila_causa_texto(o.causa), 'data_fila', o.data_fila, 'prioridade', o.prioridade,
                           'problema', app.fila_problema_json(o.problema_id),
                           'conta', (select jsonb_build_object('conta_id', pf.id, 'apelido', pf.apelido) from public.perfis pf where pf.id = o.usuario_id))
                           order by o.pos), '[]'::jsonb)
                    from o where o.pos > v_pular and o.pos <= v_pular + 10),
        'total', (select count(*) from o),
        'contagens', (select jsonb_build_object('validacao', count(*) filter (where f.tipo = 'validacao'), 'conta', count(*) filter (where f.tipo = 'conta'),
                                                'denuncia', count(*) filter (where f.tipo = 'denuncia'), 'fraude', count(*) filter (where f.tipo = 'fraude')) from f)));
  end if;
  return (
    with f as materialized (select * from app.fila_historico(v_f)),
    o as (
      select f.*, case when p_ordem = 'recentes' then row_number() over (order by f.criado_em desc, f.id desc)
                       else row_number() over (order by f.criado_em, f.id) end as pos
        from f where p_tipo is null or f.tipo = p_tipo
    )
    select jsonb_build_object(
      'itens', (select coalesce(jsonb_agg(jsonb_build_object(
                         'id', o.id, 'item', o.item, 'tipo', o.tipo, 'objeto_tipo', o.objeto_tipo, 'objeto_id', o.objeto_id,
                         'acao', o.acao, 'decisao', o.depois->>'decisao', 'rotulo', o.rotulo, 'motivo', o.motivo,
                         'causa', o.causa, 'causa_rotulo', app.fila_causa_texto(o.causa), 'ator_nome', o.ator_nome, 'criado_em', o.criado_em,
                         'antes', o.antes, 'depois', o.depois,
                         'problema', (select app.fila_problema_json(pr.id) from public.problemas pr where pr.protocolo = o.protocolo),
                         'conta', case when o.objeto_tipo <> 'conta' then null
                                       when o.conta is null then jsonb_build_object('excluida', true)
                                       else jsonb_build_object('conta_id', o.conta, 'apelido', o.apelido) end) order by o.pos), '[]'::jsonb)
                  from o where o.pos > v_pular and o.pos <= v_pular + 10),
      'total', (select count(*) from o),
      'contagens', (select jsonb_build_object('validacao', count(*) filter (where f.tipo = 'validacao'), 'conta', count(*) filter (where f.tipo = 'conta'),
                                              'denuncia', count(*) filter (where f.tipo = 'denuncia'), 'fraude', count(*) filter (where f.tipo = 'fraude')) from f)));
end;
$$;

create or replace function public.admin_decidir_problema(p_problema uuid, p_motivo_fila text, p_decisao text, p_motivo text, p_estado_esperado jsonb, p_operacao uuid) returns jsonb
language plpgsql security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_motivo text;
  v_pedido jsonb;
  v_res jsonb;
  v_pr public.problemas;
  v_dep public.problemas;
  v_estado jsonb;
  v_antes jsonb;
  v_depois jsonb;
  v_sit_antes text;
  v_sit_depois text;
  v_mudou boolean;
  v_rotulo text;
begin
  perform app.exigir_permissao('moderacao', 'w');
  v_motivo := app.exigir_motivo(p_motivo);
  v_pedido := jsonb_build_object('problema', p_problema, 'motivo_fila', p_motivo_fila, 'decisao', p_decisao, 'motivo', v_motivo, 'estado', p_estado_esperado);
  v_res := app.decisao_repetida(p_operacao, 'decisao_problema', v_pedido);
  if v_res is not null then
    return v_res;
  end if;
  if (p_motivo_fila in ('publicacao', 'resolucao') and p_decisao in ('aprovar', 'recusar')) is not true
     and (p_motivo_fila = 'verificacao' and p_decisao in ('continua', 'resolvido', 'falso')) is not true then
    raise exception 'decisao_invalida';
  end if;
  if jsonb_typeof(p_estado_esperado) is distinct from 'object' then
    raise exception 'parametros_invalidos';
  end if;

  -- a trava vem antes de ler o estado: a segunda decisão simultânea espera e lê o que a primeira deixou
  select * into v_pr from public.problemas pr where pr.id = p_problema for update;
  if not found then
    raise exception 'nao_encontrado';
  end if;
  v_estado := app.problema_estado(v_pr);
  if exists (select 1 from jsonb_object_keys(v_estado) k where not p_estado_esperado ? k) then
    raise exception 'parametros_invalidos';
  end if;
  if exists (select 1 from jsonb_each(v_estado) e where e.value is distinct from p_estado_esperado->e.key) then
    raise exception 'estado_mudou';
  end if;
  v_antes := jsonb_build_object('status', v_pr.status, 'em_analise', v_pr.em_analise, 'analise_motivo', v_pr.analise_motivo, 'ciclo_atual', v_pr.ciclo_atual);
  if not app.em_analise_decidivel(v_pr) or v_pr.analise_motivo <> p_motivo_fila then
    raise exception 'nao_elegivel';
  end if;
  v_sit_antes := app.situacao_painel(v_pr);

  if p_motivo_fila = 'verificacao' then
    perform app.decidir_verificacao_interna(p_problema, p_decisao);
  else
    perform app.decidir_analise_interna(p_problema, p_decisao = 'aprovar');
  end if;

  select * into v_dep from public.problemas pr where pr.id = p_problema;
  v_mudou := v_dep.status <> v_pr.status;
  v_depois := jsonb_build_object('status', v_dep.status, 'em_analise', v_dep.em_analise, 'analise_motivo', v_dep.analise_motivo, 'ciclo_atual', v_dep.ciclo_atual);
  -- app.situacao_painel lê a linha de auditoria que ainda vai ser gravada. Num problema pendente, a recusa da publicação
  -- é Recusado por definição (D13), e a do conserto não é
  v_sit_depois := case when p_decisao = 'recusar' and v_dep.status = 'pendente'
                       then case p_motivo_fila when 'publicacao' then 'recusado' else 'validacao' end
                       else app.situacao_painel(v_dep) end;
  v_rotulo := case p_motivo_fila || ' ' || p_decisao
    when 'publicacao aprovar' then case when v_mudou then 'Publicação aprovada' else 'Publicação aprovada, sem atingir o mínimo' end
    when 'publicacao recusar' then 'Publicação recusada'
    when 'resolucao aprovar' then case when v_mudou then 'Conserto aprovado' else 'Conserto aprovado, sem atingir o mínimo' end
    when 'resolucao recusar' then 'Conserto recusado'
    when 'verificacao continua' then 'Verificação: continua aberto'
    when 'verificacao resolvido' then 'Verificação: resolvido pela equipe'
    when 'verificacao falso' then 'Verificação: marcado como falso' end;

  perform app.auditar(p_operacao, case p_decisao when 'aprovar' then 'aprovacao' when 'recusar' then 'recusa' else 'decisao' end, 'moderacao',
                      'problema', p_problema::text, v_pr.protocolo,
                      v_antes || jsonb_build_object('situacao', v_sit_antes),
                      v_depois || jsonb_build_object('situacao', v_sit_depois, 'decisao', p_decisao), v_motivo,
                      jsonb_build_object('origem', 'painel', 'rotulo', v_rotulo, 'tipo', 'validacao', 'causa', p_motivo_fila,
                                         'item', 'problema:' || p_problema || ':' || p_motivo_fila));
  v_res := jsonb_build_object('antes', v_antes, 'depois', v_depois, 'situacao_painel_antes', v_sit_antes, 'situacao_painel_depois', v_sit_depois,
                              'publicado', v_pr.status = 'pendente' and v_dep.status = 'aberto', 'resolvido', v_mudou and v_dep.status = 'resolvido');
  perform app.operacao_concluir(p_operacao, 'decisao_problema', jsonb_build_object('pedido', md5(v_pedido::text), 'resultado', v_res));
  return v_res;
end;
$$;

create or replace function public.admin_decidir_conta(p_usuario uuid, p_decisao text, p_motivo text, p_sinais uuid[], p_estado_esperado jsonb, p_operacao uuid) returns jsonb
language plpgsql security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_motivo text;
  v_pedido jsonb;
  v_res jsonb;
  v_sinais uuid[];
  v_pendentes uuid[];
  v_pf public.perfis;
  v_estado jsonb;
  v_problemas uuid[];
  v_problema uuid;
  v_situacoes jsonb;
  v_caso text;
  v_causa text;
  v_da_conta boolean;
  v_mudaram int := 0;
  v_rotulo text;
  v_efeito text;
begin
  perform app.exigir_permissao('moderacao', 'w');
  v_motivo := app.exigir_motivo(p_motivo);
  select coalesce(array_agg(distinct x order by x), '{}') into v_sinais from unnest(p_sinais) x where x is not null;
  v_pedido := jsonb_build_object('usuario', p_usuario, 'decisao', p_decisao, 'motivo', v_motivo, 'sinais', v_sinais, 'estado', p_estado_esperado);
  v_res := app.decisao_repetida(p_operacao, 'decisao_conta', v_pedido);
  if v_res is not null then
    return v_res;
  end if;
  if p_decisao is null or p_decisao not in ('liberar', 'manter') then
    raise exception 'decisao_invalida';
  end if;
  if jsonb_typeof(p_estado_esperado) is distinct from 'object' then
    raise exception 'parametros_invalidos';
  end if;

  -- a ordem de travas do resto do sistema: problemas por id, depois a conta
  select coalesce(array_agg(t order by t), '{}') into v_problemas from app.problemas_tocados(p_usuario) t;
  foreach v_problema in array v_problemas loop
    perform 1 from public.problemas pr where pr.id = v_problema for update;
  end loop;
  -- "no key": a varredura grava o sinal, que segura a chave desta linha, antes de pedir as ocorrências. Um "for update"
  -- esperaria por ela enquanto ela espera por nós
  select * into v_pf from public.perfis pf where pf.id = p_usuario for no key update;
  if not found or v_pf.excluido then
    raise exception 'nao_encontrado';
  end if;
  -- a conta entrou em outra ocorrência enquanto esperávamos: ela não está travada, e o efeito não a contaria
  if v_problemas is distinct from (select coalesce(array_agg(t order by t), '{}') from app.problemas_tocados(p_usuario) t) then
    raise exception 'estado_mudou';
  end if;
  v_estado := app.conta_estado(v_pf);
  if exists (select 1 from jsonb_object_keys(v_estado) k where not p_estado_esperado ? k) then
    raise exception 'parametros_invalidos';
  end if;
  if v_pf.banido or exists (select 1 from jsonb_each(v_estado) e where e.value is distinct from p_estado_esperado->e.key) then
    raise exception 'estado_mudou';
  end if;
  if exists (select 1 from unnest(v_sinais) x where not exists (select 1 from public.sinais_suspeita s where s.id = x and s.usuario_id = p_usuario)) then
    raise exception 'parametros_invalidos';
  end if;
  select coalesce(array_agg(s.sinal_id order by s.sinal_id), '{}') into v_pendentes from app.sinais_pendentes() s where s.usuario_id = p_usuario;

  v_caso := case when v_pf.em_observacao then case p_decisao when 'liberar' then 'liberada' else 'mantida' end
                 else case p_decisao when 'liberar' then 'sem_restricao' else 'colocada' end end;
  if not v_sinais <@ v_pendentes or (v_caso <> 'sem_restricao' and not v_pendentes <@ v_sinais) then
    raise exception 'estado_mudou';
  end if;
  if cardinality(v_sinais) = 0 and v_caso <> 'liberada' then
    raise exception 'nao_elegivel';
  end if;
  if v_caso = 'colocada' and app.conta_da_equipe(p_usuario) then
    raise exception 'alvo_da_equipe';
  end if;
  select (array_agg(s.regra order by s.criado_em desc, s.id))[1], bool_or(s.regra = 'deslocamento') into v_causa, v_da_conta
    from public.sinais_suspeita s where s.id = any (v_sinais);
  v_da_conta := v_pf.em_observacao or coalesce(v_da_conta, false);

  -- a situação do painel, e não só o status: um Recusado pode voltar a Em validação
  select jsonb_object_agg(pr.id, app.situacao_painel(pr)) into v_situacoes from public.problemas pr where pr.id = any (v_problemas);
  insert into app.sinais_revisao (sinal_id, decisao, ator, motivo) select x, v_caso, auth.uid(), v_motivo from unnest(v_sinais) x;
  if v_caso = 'liberada' then
    perform app.liberar_interna(p_usuario);
  elsif v_caso = 'colocada' then
    perform app.colocar_em_observacao(p_usuario, 'decisao_equipe', '{}'::jsonb);
    -- o sinal que a função interna acabou de gravar já nasce revisado: ele é a própria decisão
    insert into app.sinais_revisao (sinal_id, decisao, ator, motivo)
    select s.id, v_caso, auth.uid(), v_motivo from public.sinais_suspeita s
     where s.usuario_id = p_usuario and s.regra = 'decisao_equipe' and not exists (select 1 from app.sinais_revisao v where v.sinal_id = s.id);
  end if;
  -- uma contribuição da conta não espera a nossa trava: se uma entrou depois da releitura, a função interna a tratou sem
  -- a ordem de travas e a conta abaixo não a veria. Desfaz tudo
  if v_problemas is distinct from (select coalesce(array_agg(t order by t), '{}') from app.problemas_tocados(p_usuario) t) then
    raise exception 'estado_mudou';
  end if;
  select count(*) into v_mudaram from public.problemas pr where pr.id = any (v_problemas) and app.situacao_painel(pr) <> v_situacoes->>pr.id::text;

  v_rotulo := case v_caso when 'liberada' then 'Conta liberada' when 'mantida' then 'Observação mantida'
                          when 'sem_restricao' then 'Sinal revisado, sem restrição' else 'Conta colocada em observação' end;
  v_efeito := case v_caso
      when 'mantida' then 'A conta continua em observação. Nenhum problema mudou.'
      when 'sem_restricao' then 'Os sinais foram revisados. A conta e os problemas não mudaram.'
      else case v_caso when 'liberada' then 'A conta foi liberada, e as ações dela voltam a contar. '
                       else 'A conta está em observação, e as ações dela deixam de contar até a equipe liberar. ' end
        || case v_mudaram when 0 then 'Nenhum problema mudou de situação.'
                          when 1 then 'Pela regra automática, 1 problema mudou de situação.'
                          else 'Pela regra automática, ' || v_mudaram || ' problemas mudaram de situação.' end end;
  v_res := jsonb_build_object('conta_id', p_usuario, 'decisao', p_decisao, 'caso', v_caso, 'rotulo', v_rotulo, 'efeito', v_efeito,
                              'em_observacao_antes', v_pf.em_observacao, 'em_observacao_depois', v_caso in ('mantida', 'colocada'),
                              'sinais_revisados', cardinality(v_sinais), 'problemas_mudaram', v_mudaram);
  -- sem protocolo nem ocorrência: a conta pode ser excluída depois, e a auditoria não se apaga (D9)
  perform app.auditar(p_operacao, 'decisao', 'moderacao', 'conta', p_usuario::text, null,
                      jsonb_build_object('em_observacao', v_pf.em_observacao),
                      jsonb_build_object('em_observacao', v_res->'em_observacao_depois', 'decisao', v_caso, 'sinais_revisados', cardinality(v_sinais), 'problemas_mudaram', v_mudaram), v_motivo,
                      jsonb_build_object('origem', 'painel', 'rotulo', v_rotulo, 'tipo', case when v_da_conta then 'conta' else 'fraude' end, 'causa', v_causa)
                      || case when v_da_conta then jsonb_build_object('item', 'conta:' || p_usuario) else '{}'::jsonb end);
  perform app.operacao_concluir(p_operacao, 'decisao_conta', jsonb_build_object('pedido', md5(v_pedido::text), 'resultado', v_res));
  return v_res;
end;
$$;

create or replace function app.penalidade_origem(p_usuario uuid) returns jsonb
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  select case when s.em_observacao or s.regra = 'deslocamento' then jsonb_build_object('item', 'conta:' || p_usuario, 'tipo', 'conta', 'causa', s.regra)
              when cardinality(app.sinal_problemas(s.regra, s.detalhe)) > 0
                then jsonb_build_object('item', 'fraude:' || (app.sinal_problemas(s.regra, s.detalhe))[1], 'tipo', 'fraude', 'causa', s.regra) end
    from app.sinais_pendentes() s where s.usuario_id = p_usuario
   order by s.criado_em desc, s.sinal_id limit 1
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
  g as (
    select e.*, row_number() over (order by e.criado_em desc, e.evento desc) as pos from e
     where case p_grupo when 'tudo' then true when 'relatos' then e.tipo = 'relato' when 'confirmacoes' then e.tipo = 'confirmacao' else e.alerta end
  )
  select jsonb_build_object(
    'conta', v_conta, 'grupo', p_grupo, 'dias', p_dias, 'agora', app.agora(),
    'contagens', (select jsonb_build_object('relatos', count(*) filter (where e.tipo = 'relato'), 'confirmacoes', count(*) filter (where e.tipo = 'confirmacao'),
                                            'apoios', count(*) filter (where e.tipo = 'apoio'), 'alertas', (select count(*) from t where t.alerta)) from e),
    'total', (select count(*) from g),
    'itens', (select coalesce(jsonb_agg(jsonb_build_object('evento', g.evento, 'tipo', g.tipo, 'problema_id', g.problema_id, 'protocolo', g.protocolo, 'categoria', g.categoria,
                                                           'bairro', g.bairro, 'criado_em', g.criado_em, 'dia', app.dia_local(g.criado_em), 'alerta', g.alerta,
                                                           'ponto', case when g.ponto is not null then jsonb_build_object('lat', ST_Y(g.ponto::geometry), 'lng', ST_X(g.ponto::geometry)) end)
                                        order by g.pos), '[]'::jsonb) from g where g.pos <= 500),
    'alertas', (select coalesce(jsonb_agg(jsonb_build_object('dia', app.dia_local(e.criado_em), 'de_evento', t.de_evento, 'ate_evento', t.ate_evento,
                                                             'metros', round(t.metros), 'minutos', t.minutos, 'kmh_margem', round(t.kmh_margem, 1))
                                          order by e.criado_em desc, e.evento desc), '[]'::jsonb)
                  from t join e on e.evento = t.ate_evento where t.alerta))
    into v;
  perform app.auditar(null, 'consulta', 'moderacao', 'conta', p_usuario::text, null, null, null, null,
                      jsonb_build_object('origem', 'painel', 'rotulo', 'Abriu a atividade da conta', 'grupo', p_grupo));
  return v;
end;
$$;

create or replace function public.admin_conta_trechos(p_usuario uuid, p_dia date) returns jsonb
language plpgsql security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_conta jsonb;
  v_ate timestamptz := (p_dia + 1)::timestamp at time zone 'America/Sao_Paulo';
  v jsonb;
begin
  perform app.exigir_permissao('moderacao', 'r');
  if p_dia is null or not isfinite(p_dia) then
    raise exception 'parametros_invalidos';
  end if;
  v_conta := app.conta_do_painel(p_usuario);
  if v_conta is null then
    raise exception 'nao_encontrado';
  end if;
  with e as materialized (
    select x.*, app.dia_local(x.criado_em) = p_dia as do_dia from app.eventos_da_conta(p_usuario, v_ate - interval '365 days', v_ate) x
  ),
  t as materialized (
    select t.*, e.criado_em from app.trechos(p_usuario, v_ate - interval '365 days', v_ate) t join e on e.evento = t.ate_evento and e.do_dia
  )
  select jsonb_build_object(
    'conta', v_conta, 'dia', p_dia,
    'pontos', (select coalesce(jsonb_agg(jsonb_build_object('evento', e.evento, 'tipo', e.tipo, 'problema_id', e.problema_id, 'protocolo', e.protocolo, 'categoria', e.categoria,
                                                            'bairro', e.bairro, 'criado_em', e.criado_em, 'do_dia', e.do_dia, 'lat', ST_Y(e.ponto::geometry), 'lng', ST_X(e.ponto::geometry))
                                         order by e.criado_em, e.evento), '[]'::jsonb) from e where e.do_dia or e.evento in (select t.de_evento from t)),
    'trechos', (select coalesce(jsonb_agg(jsonb_build_object('de_evento', t.de_evento, 'ate_evento', t.ate_evento, 'metros', round(t.metros), 'minutos', t.minutos,
                                                             'kmh', round(t.metros * 0.06 / nullif(t.minutos, 0), 1), 'kmh_margem', round(t.kmh_margem, 1), 'alerta', t.alerta)
                                          order by t.criado_em, t.ate_evento), '[]'::jsonb) from t),
    'incerteza_m', (2 * (app.cfg('raio_presenca_m') + app.cfg('precisao_max_m')))::int)
    into v;
  perform app.auditar(null, 'consulta', 'moderacao', 'trecho', p_usuario::text, null, null, null, null,
                      jsonb_build_object('origem', 'painel', 'rotulo', 'Abriu o trecho da conta', 'dia', p_dia));
  return v;
end;
$$;

drop trigger esquecer_analise_causa on public.problemas;
drop function app.fila_deslocamentos(uuid[]), app.gravar_analise_causa(uuid, text), app.esquecer_analise_causa(), app.causa_da_conta(text[]), app.velocidade_exibida(numeric);
drop table app.analise_causa;
