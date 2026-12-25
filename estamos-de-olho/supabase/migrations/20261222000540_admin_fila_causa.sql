-- Painel administrativo (lote 05, parte C2A): o que a linha da fila do kit mostra e o servidor não dizia.
-- 1. Por que a publicação foi para análise: só contas novas, ou respostas divididas no sorteio. O motivo gravado no
--    problema ('publicacao') e todas as regras do aplicativo continuam iguais. A causa é gravada na entrada da análise e
--    sai quando ela termina. Análise aberta antes desta migração fica sem causa: nada é recalculado.
-- 2. Deslocamento na linha: distância, tempo, dia do trecho e os outros sinais da mesma conta.
-- causa_detalhe e deslocamento só existem na resposta quando há o que dizer.
-- Reversão: supabase/reversao/20261222000540_admin_fila_causa.sql.

-- Tabela à parte, e não coluna de problemas: nenhuma função do aplicativo a lê, então nada vaza para o cidadão.
create table app.analise_causa (
  problema_id uuid primary key references public.problemas on delete cascade,
  causa text not null check (causa in ('contas_novas', 'respostas_divididas')),
  criado_em timestamptz not null default app.agora()
);
alter table app.analise_causa enable row level security;
revoke all on app.analise_causa from public, anon, authenticated;

create function app.gravar_analise_causa(p_problema uuid, p_causa text) returns void
language sql
set search_path = public, app, extensions, pg_temp
as $$
  insert into app.analise_causa (problema_id, causa) values (p_problema, p_causa)
  on conflict (problema_id) do update set causa = excluded.causa, criado_em = excluded.criado_em
$$;

-- A análise termina em muitas funções (decisão, publicação, recálculo, vencimento, reversão de banimento): o gatilho vale
-- para todas, também para as que vierem depois.
create function app.esquecer_analise_causa() returns trigger
language plpgsql security definer
set search_path = public, app, extensions, pg_temp
as $$
begin
  delete from app.analise_causa c where c.problema_id = new.id;
  return null;
end;
$$;
create trigger esquecer_analise_causa after update of em_analise, analise_motivo on public.problemas
  for each row when (old.em_analise and old.analise_motivo = 'publicacao' and (not new.em_analise or new.analise_motivo is distinct from 'publicacao'))
  execute function app.esquecer_analise_causa();

-- ===== a entrada da análise: os dois únicos lugares que gravam 'publicacao' =====
-- Igual à de 20261210001300. Se a análise já estava aberta, a causa dela não muda.
create or replace function app.tentar_publicar(p_problema uuid) returns boolean
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_recusada timestamptz;
  v_ja boolean;
begin
  select pr.analise_recusada_em, pr.em_analise and pr.analise_motivo is not distinct from 'publicacao' into v_recusada, v_ja
    from public.problemas pr where pr.id = p_problema;
  if v_recusada is not null and not app.contribuicao_apos_recusa(p_problema, 'publicacao') then
    return false;
  end if;
  if app.regra_conta_nova_ativa() and app.so_contas_novas(p_problema, 'publicacao') then
    update public.problemas set em_analise = true, analise_motivo = 'publicacao' where id = p_problema;
    if not v_ja then
      perform app.gravar_analise_causa(p_problema, 'contas_novas');
    end if;
    return false;
  end if;
  update public.problemas set em_analise = false, analise_motivo = null where id = p_problema;
  perform app.publicar(p_problema);
  return true;
end;
$$;

-- Igual à de 20261216000200. Aqui a análise nunca está aberta: a função sai antes.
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
      perform app.gravar_analise_causa(p_problema, 'respostas_divididas');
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

-- ===== textos =====
create or replace function app.fila_causa_texto(p_causa text) returns text
language sql immutable
set search_path = public, app, extensions, pg_temp
as $$
  select case p_causa
    when 'publicacao' then 'Publicação em análise'
    when 'contas_novas' then 'Só contas novas'
    when 'respostas_divididas' then 'Respostas divididas'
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
    when 'contas_novas' then 'Os relatos que contam vieram só de contas novas. A equipe decide se a ocorrência é publicada.'
    when 'respostas_divididas' then 'As respostas dos moradores sorteados se dividiram entre Sim e Não. A equipe decide se a ocorrência é publicada.'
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

-- ===== a fila =====
-- Igual à de 20261222000500, menos na causa da conta: com deslocamento pendente, é ele, como no kit. Os outros sinais vêm
-- em "Também". A data continua a do último alerta.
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
    select s.usuario_id, max(s.criado_em) as em, (array_agg(s.regra order by s.regra = 'deslocamento' desc, s.criado_em desc, s.sinal_id))[1] as regra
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

-- O trecho mais recente em alerta de cada conta e os outros motivos pendentes dela, para a página toda de uma vez.
-- dia: o do fim do trecho, para abrir no lugar certo; nulo se o evento não existe mais.
create function app.fila_deslocamentos(p_contas uuid[]) returns table (usuario_id uuid, deslocamento jsonb)
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  with s as materialized (select p.* from app.sinais_pendentes() p where p.usuario_id = any (p_contas)),
  e as (
    select s.*, coalesce(r.criado_em, c.criado_em) as fim
      from s
      left join public.relatos r on s.detalhe->>'ate_evento' = 'relato:' || r.id and r.id = app.uuid_ou_nulo(split_part(s.detalhe->>'ate_evento', ':', 2))
      left join public.confirmacoes_resolucao c on s.detalhe->>'ate_evento' = 'confirmacao:' || c.id and c.id = app.uuid_ou_nulo(split_part(s.detalhe->>'ate_evento', ':', 2))
     where s.regra = 'deslocamento'
  ),
  outros as (
    select x.usuario_id, jsonb_agg(app.fila_causa_texto(x.regra) order by x.em desc, x.regra) as rotulos
      from (select s.usuario_id, s.regra, max(s.criado_em) as em from s where s.regra <> 'deslocamento' group by 1, 2) x group by 1
  )
  select distinct on (e.usuario_id) e.usuario_id,
         jsonb_build_object('metros', e.detalhe->'metros', 'minutos', e.detalhe->'minutos', 'dia', app.dia_local(e.fim),
                            'de_evento', e.detalhe->'de_evento', 'ate_evento', e.detalhe->'ate_evento', 'tambem', coalesce(o.rotulos, '[]'::jsonb))
    from e left join outros o on o.usuario_id = e.usuario_id
   order by e.usuario_id, e.criado_em desc, e.fim desc nulls last, e.sinal_id
$$;

-- Igual à de 20261222000500, e a busca também acha pela causa específica e pelos outros motivos da conta.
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
    left join app.analise_causa ac on i.causa = 'publicacao' and ac.problema_id = i.problema_id
   where (p->>'bairro' is null or pr.bairro_id = (p->>'bairro')::int)
     and (p->>'categoria' is null or pr.categoria = (p->>'categoria')::public.categoria)
     and (p->>'protocolo' is null or pr.protocolo = (p->>'protocolo')::bigint)
     and (p->>'conta' is null or starts_with(i.usuario_id::text, p->>'conta'))
     and (p->>'busca' is null
          or strpos(app.sem_acento(concat_ws(' · ', app.fila_causa_texto(i.causa), app.fila_causa_texto(ac.causa))), p->>'busca') > 0
          or (i.causa = 'deslocamento' and exists (select 1 from app.sinais_pendentes() s
                where s.usuario_id = i.usuario_id and strpos(app.sem_acento(app.fila_causa_texto(s.regra)), p->>'busca') > 0))
          or strpos(app.sem_acento(b.nome), p->>'busca') > 0
          or strpos(app.sem_acento(pf.apelido::text), p->>'busca') > 0
          or (i.tipo = 'denuncia' and exists (select 1 from public.denuncias d
                where d.relato_id = i.objeto_id::uuid and d.decisao is null
                  and strpos(app.sem_acento(normalize(d.motivo)), p->>'busca') > 0)))
$$;

-- Igual à de 20261222000500, com a causa específica no rótulo, na explicação e em causa_detalhe. motivo_fila e
-- estado_esperado, que voltam na decisão, não mudam.
create or replace function app.fila_item_json(p_item text, p_tipo text, p_objeto_tipo text, p_objeto_id text, p_problema uuid, p_usuario uuid,
                                   p_causa text, p_data timestamptz, p_prioridade int) returns jsonb
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  select jsonb_build_object(
    'item', p_item, 'tipo', p_tipo, 'objeto_tipo', p_objeto_tipo, 'objeto_id', p_objeto_id,
    'causa', p_causa, 'causa_rotulo', app.fila_causa_texto(coalesce(ac.causa, p_causa)), 'explicacao', app.fila_explicacao(coalesce(ac.causa, p_causa)),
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
    || case when ac.causa is not null then jsonb_build_object('causa_detalhe', ac.causa) else '{}'::jsonb end
    from (select 1) u left join app.analise_causa ac on p_causa = 'publicacao' and ac.problema_id = p_problema
$$;

-- Igual à de 20261222000500, com causa_detalhe e deslocamento.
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
      ),
      g as materialized (select o.* from o where o.pos > v_pular and o.pos <= v_pular + 10),
      d as materialized (select x.* from app.fila_deslocamentos((select array_agg(g.usuario_id) from g where g.causa = 'deslocamento')) x)
      select jsonb_build_object(
        'itens', (select coalesce(jsonb_agg(jsonb_build_object(
                           'item', g.item, 'tipo', g.tipo, 'objeto_tipo', g.objeto_tipo, 'objeto_id', g.objeto_id,
                           'causa', g.causa, 'causa_rotulo', app.fila_causa_texto(coalesce(ac.causa, g.causa)), 'data_fila', g.data_fila, 'prioridade', g.prioridade,
                           'problema', app.fila_problema_json(g.problema_id),
                           'conta', (select jsonb_build_object('conta_id', pf.id, 'apelido', pf.apelido) from public.perfis pf where pf.id = g.usuario_id))
                           || case when ac.causa is not null then jsonb_build_object('causa_detalhe', ac.causa) else '{}'::jsonb end
                           || case when d.usuario_id is not null then jsonb_build_object('deslocamento', d.deslocamento) else '{}'::jsonb end
                           order by g.pos), '[]'::jsonb)
                    from g left join d on d.usuario_id = g.usuario_id
                    left join app.analise_causa ac on g.causa = 'publicacao' and ac.problema_id = g.problema_id),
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

revoke all on function app.gravar_analise_causa(uuid, text), app.esquecer_analise_causa(), app.fila_deslocamentos(uuid[]) from public, anon, authenticated;
