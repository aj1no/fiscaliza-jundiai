-- Painel administrativo (lote 05): penalidades (D6). Suspensão de 1 a 365 dias e banimento, com motivo, término do
-- servidor, reversão e expiração. O efeito segue a hora do servidor; o cron só registra o fim.
--   suspensão: impede ações novas. Perfil, emblemas e o que a conta já fez ficam como estão.
--   banimento: o que já acontecia (perfis.banido), sem apagar os pontos da conta. Quando uma ocorrência perde a publicação
--   ou o conserto por causa dele, o estado e os pontos dela ficam guardados, e a reversão os devolve.
-- Travas: a operação, a penalidade da conta, as ocorrências por id e, por fim, a conta ("for no key update").
-- Reversão: supabase/reversao/20261222000520_penalidades.sql.

create table app.penalidades (
  id bigint generated always as identity primary key,
  usuario_id uuid not null references public.perfis (id) on delete cascade,
  tipo text not null check (tipo in ('suspensao', 'banimento')),
  dias int check (dias between 1 and 365),
  inicio timestamptz not null,
  termina_em timestamptz,
  motivo text not null check (char_length(btrim(motivo)) between 1 and 500),
  aplicada_por uuid,
  origem_item text,
  revertida_em timestamptz,
  revertida_por uuid,
  motivo_reversao text check (char_length(btrim(motivo_reversao)) between 1 and 500),
  encerrada_em timestamptz,
  encerrada_motivo text check (encerrada_motivo in ('expirou', 'substituida', 'revertida')),
  -- o banimento encerra a observação; a reversão a devolve, para banir e reverter não liberar a conta
  observacao_antes boolean not null default false,
  observacao_desde_antes timestamptz,
  -- app.revisar_banimentos já passou por ele
  revisado_em timestamptz,
  versao int not null default 1,
  check ((tipo = 'suspensao') = (dias is not null and termina_em is not null)),
  check ((encerrada_em is null) = (encerrada_motivo is null)),
  check ((revertida_em is not null) = (encerrada_motivo is not distinct from 'revertida'))
);
-- uma só em aberto por conta: a última barreira contra duas sanções simultâneas
create unique index penalidades_aberta on app.penalidades (usuario_id) where encerrada_em is null;
create index penalidades_usuario on app.penalidades (usuario_id, id);
alter table app.penalidades enable row level security;
revoke all on app.penalidades from public, anon, authenticated;

-- O que a regra de sempre derrubou por causa de um banimento: a publicação ou o conserto de uma ocorrência, com as datas,
-- o mínimo em vigor então e os eventos apagados. É por ocorrência, e não por banimento: com duas banidas, fica guardado até
-- sair a última que a derruba. Sem o ponto do mapa.
create table app.penalidade_quedas (
  id bigint generated always as identity primary key,
  problema_id uuid not null references public.problemas (id) on delete cascade,
  parte text not null check (parte in ('publicacao', 'resolucao')),
  ciclo int not null,
  em timestamptz,
  fim timestamptz,
  limiar int,
  sorteio_limiar int,
  sorteio_admin boolean not null default false,
  eventos jsonb not null,
  caiu_em timestamptz not null,
  -- venceu por idade enquanto estava caída
  expirada_em timestamptz,
  unique (problema_id, parte, ciclo)
);
alter table app.penalidade_quedas enable row level security;
revoke all on app.penalidade_quedas from public, anon, authenticated;

-- As linhas de pontos_lancamentos que saíram com cada queda, de todas as pessoas.
create table app.penalidade_pontos (
  lancamento_id uuid primary key,
  queda_id bigint not null references app.penalidade_quedas (id) on delete cascade,
  usuario_id uuid not null references public.perfis (id) on delete cascade,
  problema_id uuid not null,
  ciclo int not null,
  tipo text not null,
  pontos int not null,
  criado_em timestamptz not null,
  relato_oculto boolean not null default false,
  unique (queda_id, usuario_id, tipo)
);
create index penalidade_pontos_usuario on app.penalidade_pontos (usuario_id);
alter table app.penalidade_pontos enable row level security;
revoke all on app.penalidade_pontos from public, anon, authenticated;
-- a regra de sempre e a cópia leem os pontos e os eventos de cada ocorrência da conta; sem eles, cada leitura percorre a tabela inteira
create index pontos_lancamentos_problema on public.pontos_lancamentos (problema_id);
create index eventos_problema on public.eventos (problema_id);

-- Quem já estava banido entra na lista, para poder ser revertido. Os pontos apagados pela função antiga não voltam.
insert into app.penalidades (usuario_id, tipo, inicio, motivo, aplicada_por)
select pf.id, 'banimento', coalesce(a.criado_em, app.agora()), 'Banimento anterior à central de penalidades', a.ator
  from public.perfis pf
  left join lateral (select x.criado_em, x.ator from app.admin_auditoria x
                      where x.objeto_tipo = 'conta' and x.objeto_id = pf.id::text and x.acao = 'banimento' order by x.id desc limit 1) a on true
 where pf.banido and not pf.excluido;

-- ===== o que vale agora =====
create function app.penalidade_ativa(p_usuario uuid) returns app.penalidades
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  select p.* from app.penalidades p
   where p.usuario_id = p_usuario and p.revertida_em is null and (p.termina_em is null or p.termina_em > app.agora())
     and p.encerrada_motivo is distinct from 'substituida'
   order by p.id desc limit 1
$$;

-- A conta punida ou excluída não age. O detalhe da suspensão é o término na hora de Jundiaí, que o app mostra.
create function app.exigir_sem_sancao(p_usuario uuid) returns void
language plpgsql stable
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_pf public.perfis;
  v_pen app.penalidades;
begin
  select * into v_pf from public.perfis pf where pf.id = p_usuario;
  if v_pf.excluido then
    raise exception 'conta_excluida';
  end if;
  v_pen := app.penalidade_ativa(p_usuario);
  if v_pf.banido or v_pen.tipo = 'banimento' then
    raise exception 'conta_banida';
  end if;
  if v_pen.tipo = 'suspensao' then
    raise exception 'conta_suspensa' using detail = to_char(v_pen.termina_em at time zone 'America/Sao_Paulo', 'YYYY-MM-DD"T"HH24:MI');
  end if;
end;
$$;

create function app.conta_pode_agir(p_usuario uuid) returns boolean
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  select exists (select 1 from public.perfis pf where pf.id = p_usuario and not pf.excluido and not pf.banido)
     and (app.penalidade_ativa(p_usuario)).id is null
$$;

-- ===== o que cai por causa de um banimento =====
-- Conta sem levar em conta um banimento que ainda pode ser revertido: a que já estava em observação continua sem valer.
create function app.conta_valida_sem_banimento(p_usuario uuid) returns boolean
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  select exists (select 1 from public.perfis pf where pf.id = p_usuario and not pf.em_observacao)
     and not coalesce((app.penalidade_ativa(p_usuario)).observacao_antes, false)
$$;

create function app.problema_tem_banida(p_problema uuid) returns boolean
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  select exists (select 1 from public.perfis pf
                  where pf.banido and pf.id in (select r.usuario_id from public.relatos r where r.problema_id = p_problema
                                                union all select c.usuario_id from public.confirmacoes_resolucao c where c.problema_id = p_problema
                                                union all select s.usuario_id from public.sorteios s where s.problema_id = p_problema and s.sorteada and s.resposta is not null))
$$;

-- A publicação ou o conserto se sustenta com o mínimo guardado? É a conta de app.recalcular_problema_regra. Com
-- p_sem_banimento, as contas banidas também valem: é o que haveria se ninguém tivesse sido banido.
create function app.queda_vale(q app.penalidade_quedas, p_sem_banimento boolean) returns boolean
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  with v as materialized (
    select x.tipo, x.usuario_id
      from (select distinct 'relato' as tipo, r.usuario_id from public.relatos r where q.parte = 'publicacao' and r.problema_id = q.problema_id and r.ciclo = 1
            union all
            select distinct s.resposta, s.usuario_id from public.sorteios s
             where q.parte = 'publicacao' and q.sorteio_limiar is not null and s.problema_id = q.problema_id and s.ciclo = 1 and s.tipo = 'publicar'
               and s.sorteada and s.resposta in ('sim', 'nao')
            union all
            select 'confirmacao', c.usuario_id from public.confirmacoes_resolucao c
             where q.parte = 'resolucao' and c.problema_id = q.problema_id and c.ciclo = q.ciclo and c.zerada_em is null) x
     where case when p_sem_banimento then app.conta_valida_sem_banimento(x.usuario_id) else app.conta_valida(x.usuario_id) end
  ),
  n as (
    select count(*) filter (where v.tipo = 'relato') as relatos, count(*) filter (where v.tipo = 'sim') as sim,
           count(*) filter (where v.tipo = 'nao') as nao, count(*) filter (where v.tipo = 'confirmacao') as confirmacoes from v
  )
  select case when q.parte = 'resolucao' then n.confirmacoes >= q.limiar
              when q.sorteio_limiar is null then n.relatos >= q.limiar
              else n.relatos >= 1 and n.sim >= q.sorteio_limiar and (q.sorteio_admin or n.sim > n.nao) end
    from n
$$;

-- O corpo de sempre passa a se chamar app.recalcular_problema_regra. Em volta dele, guarda-se o que ele derrubar por
-- causa de um banimento, também se quem o chamou foi a varredura ou uma observação. Se cairia mesmo sem banimento, nada é
-- guardado, e o que já estava guardado se perde: outra causa o teria derrubado.
alter function app.recalcular_problema(uuid) rename to recalcular_problema_regra;

create function app.recalcular_problema(p_problema uuid) returns void
language plpgsql
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_pr public.problemas;
  v_ci public.ciclos;
  v_status public.status_problema;
  v_linhas jsonb;
  v_eventos jsonb;
  v_parte text;
  q app.penalidade_quedas;
begin
  select * into v_pr from public.problemas where id = p_problema for update;
  if not found then
    return;
  end if;
  if not app.problema_tem_banida(p_problema) then
    perform app.recalcular_problema_regra(p_problema);
    return;
  end if;
  select * into v_ci from public.ciclos c where c.problema_id = p_problema and c.numero = v_pr.ciclo_atual;
  select coalesce(jsonb_agg(to_jsonb(l)), '[]'::jsonb) into v_linhas from public.pontos_lancamentos l where l.problema_id = p_problema;
  select coalesce(jsonb_agg(to_jsonb(e)), '[]'::jsonb) into v_eventos from public.eventos e where e.problema_id = p_problema;
  perform app.recalcular_problema_regra(p_problema);
  select pr.status into v_status from public.problemas pr where pr.id = p_problema;

  foreach v_parte in array array['publicacao', 'resolucao'] loop
    continue when not case v_parte when 'publicacao' then v_pr.status in ('aberto', 'resolvido') and v_status = 'pendente'
                                   else v_pr.status = 'resolvido' and v_status <> 'resolvido' end;
    -- a queda mais antiga ainda guardada é a que vale; os pontos dados depois dela se juntam aos dela
    insert into app.penalidade_quedas (problema_id, parte, ciclo, em, fim, limiar, sorteio_limiar, sorteio_admin, eventos, caiu_em)
    select p_problema, v_parte, v_pr.ciclo_atual,
           case v_parte when 'publicacao' then v_pr.publicado_em else v_pr.resolvido_em end, case v_parte when 'resolucao' then v_ci.fim end,
           case v_parte when 'publicacao' then v_pr.limiar_publicacao else v_ci.limiar_resolucao end,
           case v_parte when 'publicacao' then v_pr.publicado_sorteio_limiar end, v_parte = 'publicacao' and v_pr.publicado_sorteio_admin,
           (select coalesce(jsonb_agg(e), '[]'::jsonb) from jsonb_array_elements(v_eventos) e
             where e->>'tipo' = case v_parte when 'publicacao' then 'publicado' else 'resolvido' end and not exists (select 1 from public.eventos x where x.id = (e->>'id')::bigint)),
           app.agora()
    on conflict (problema_id, parte, ciclo) do nothing;
    select * into q from app.penalidade_quedas x where x.problema_id = p_problema and x.parte = v_parte and x.ciclo = v_pr.ciclo_atual;
    insert into app.penalidade_pontos (lancamento_id, queda_id, usuario_id, problema_id, ciclo, tipo, pontos, criado_em, relato_oculto)
    select x.id, q.id, x.usuario_id, x.problema_id, x.ciclo, x.tipo, x.pontos, x.criado_em,
           exists (select 1 from public.relatos r where r.problema_id = p_problema and r.usuario_id = x.usuario_id and r.oculto)
      from jsonb_populate_recordset(null::public.pontos_lancamentos, v_linhas) x
      join public.perfis pf on pf.id = x.usuario_id and not pf.excluido
     where (x.tipo in ('relato', 'pioneiro', 'confirmacao_sorteada')) = (v_parte = 'publicacao')
       and not exists (select 1 from public.pontos_lancamentos l where l.id = x.id)
    on conflict do nothing;
  end loop;
  delete from app.penalidade_quedas x where x.problema_id = p_problema and not app.queda_vale(x, true);
end;
$$;

-- A de antes, que também marca o que venceu por idade enquanto estava caído (a reversão desfaz só esse fim) e trava na
-- ordem das ocorrências, a mesma dos banimentos.
create or replace function app.expirar_pendentes() returns int
language plpgsql
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_ids uuid[];
begin
  select coalesce(array_agg(x.id), '{}') into v_ids
    from (select pr.id from public.problemas pr
           where pr.status = 'pendente' and pr.criado_em < app.agora() - make_interval(days => app.cfg('dias_expirar_pendente')::int)
           order by pr.id for update) x;
  update public.problemas set status = 'expirado', em_analise = false, analise_motivo = null where id = any (v_ids);
  insert into public.eventos (problema_id, ciclo, tipo, criado_em)
  select pr.id, pr.ciclo_atual, 'expirado', app.agora() from public.problemas pr where pr.id = any (v_ids);
  update app.penalidade_quedas set expirada_em = app.agora() where problema_id = any (v_ids);
  return cardinality(v_ids);
end;
$$;

-- ===== o que a reversão devolve =====
-- A conta estava fora de observação naquela hora? O perfil só guarda a última observação.
create function app.valia_em(p_usuario uuid, p_em timestamptz) returns boolean
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  select case when pf.observacao_desde is null then not pf.em_observacao
              else p_em <= pf.observacao_desde or (pf.liberada_em >= pf.observacao_desde and pf.liberada_em <= p_em) is true end
    from public.perfis pf where pf.id = p_usuario
$$;

-- O primeiro relato do ciclo, depois de p_desde, que reabriria uma ocorrência resolvida: visível, e de conta que valia
-- quando ele chegou. Se ela foi punida ou observada depois, a reabertura já teria acontecido.
create function app.relato_novo(p_problema uuid, p_ciclo int, p_desde timestamptz) returns timestamptz
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  select min(r.criado_em) from public.relatos r
   where r.problema_id = p_problema and r.ciclo = p_ciclo and not r.oculto and r.criado_em > p_desde and app.valia_em(r.usuario_id, r.criado_em)
$$;

-- O relato novo que chegou enquanto o conserto guardado estava caído. A folga é de uma ação que esperou o banimento terminar:
-- ela é gravada depois da queda com a hora em que começou.
create function app.queda_relato_novo(q app.penalidade_quedas) returns timestamptz
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  select case when q.parte = 'resolucao' then app.relato_novo(q.problema_id, q.ciclo, greatest(q.em, q.caiu_em - interval '1 minute')) end
$$;

-- Reabre uma ocorrência resolvida como se fosse na hora p_em, a do relato novo. Quem reabre é app.reabrir, de sempre: aqui
-- só se acertam as datas, inclusive a do prazo do estorno, e o que chegou de p_em em diante passa para o ciclo novo.
create function app.reabrir_em(p_problema uuid, p_em timestamptz) returns void
language plpgsql
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_ciclo int;
begin
  select pr.ciclo_atual into v_ciclo from public.problemas pr where pr.id = p_problema;
  -- confirmação posterior ao relato não vale para este ciclo
  delete from public.pontos_lancamentos l
   where l.problema_id = p_problema and l.ciclo = v_ciclo and l.tipo in ('confirmacao', 'verificacao_sorteada') and l.criado_em >= p_em;
  update public.problemas set resolvido_em = resolvido_em + (app.agora() - p_em) where id = p_problema;
  perform app.reabrir(p_problema);
  update public.ciclos set inicio = p_em where problema_id = p_problema and numero = v_ciclo + 1;
  update public.eventos set criado_em = p_em where problema_id = p_problema and ciclo = v_ciclo + 1 and tipo = 'reaberto';
  update public.pontos_lancamentos set criado_em = p_em where problema_id = p_problema and ciclo = v_ciclo and tipo = 'estorno_confirmacao';

  update public.pontos_lancamentos set ciclo = v_ciclo + 1 where problema_id = p_problema and ciclo = v_ciclo and tipo = 'relato' and criado_em >= p_em;
  update public.relatos set ciclo = v_ciclo + 1 where problema_id = p_problema and ciclo = v_ciclo and criado_em >= p_em;
  update public.confirmacoes_resolucao set ciclo = v_ciclo + 1 where problema_id = p_problema and ciclo = v_ciclo and criado_em >= p_em;
  update public.contestacoes set ciclo = v_ciclo + 1 where problema_id = p_problema and ciclo = v_ciclo and criado_em >= p_em;
  update public.eventos set ciclo = v_ciclo + 1 where problema_id = p_problema and ciclo = v_ciclo and tipo = 'contestado' and criado_em >= p_em;
  -- a pergunta ainda sem resposta também, para poder ser respondida
  update public.sorteios set ciclo = v_ciclo + 1
   where problema_id = p_problema and ciclo = v_ciclo and tipo = 'continua' and (criado_em >= p_em or respondida_em >= p_em or (sorteada and resposta is null));
end;
$$;

-- A regra de sempre sobre uma ocorrência que pode ter voltado a ter contribuições bastantes (a de app.liberar_interna),
-- em passos: a que volta a ser publicada pode também voltar a resolvida, ou à verificação que o banimento cancelou.
-- O conserto leva a data da confirmação que o completou, e um relato mais novo do que ela o reabre.
create function app.reavaliar_problema(p_problema uuid) returns void
language plpgsql
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_pr public.problemas;
  v_em timestamptz;
  v_novo timestamptz;
begin
  select * into v_pr from public.problemas pr where pr.id = p_problema;
  if v_pr.status = 'pendente' then
    if app.cfg('validacao_sorteio') <> 0 then
      perform app.avaliar_pendente(p_problema);
    elsif app.relatores_validos(p_problema, v_pr.ciclo_atual) >= app.cfg('relatos_para_publicar') then
      perform app.tentar_publicar(p_problema);
    end if;
    select * into v_pr from public.problemas pr where pr.id = p_problema;
  end if;
  -- se a equipe disse que continua, ou se alguém relatou de novo, enquanto o conserto guardado estava caído, as confirmações
  -- antigas não o refazem
  if v_pr.status = 'aberto' and app.confirmacoes_validas(p_problema, v_pr.ciclo_atual) >= app.cfg('confirmacoes_para_resolver')
     and not exists (select 1 from app.penalidade_quedas x where x.problema_id = p_problema and x.parte = 'resolucao' and x.ciclo = v_pr.ciclo_atual
                        and (app.queda_outra_causa(x) or app.queda_relato_novo(x) is not null))
     and app.tentar_resolver(p_problema) then
    select t.em into v_em
      from (select case when app.valia_em(c.usuario_id, c.criado_em) then c.criado_em else greatest(c.criado_em, pf.liberada_em) end as em
              from public.confirmacoes_resolucao c join public.perfis pf on pf.id = c.usuario_id
             where c.problema_id = p_problema and c.ciclo = v_pr.ciclo_atual and c.zerada_em is null and app.conta_valida(c.usuario_id)) t
     order by t.em offset app.cfg('confirmacoes_para_resolver')::int - 1 limit 1;
    v_em := greatest(v_em, v_pr.publicado_em, v_pr.analise_recusada_em, v_pr.verificacao_zerada_em);
    update public.problemas set resolvido_em = v_em where id = p_problema;
    update public.ciclos set fim = v_em where problema_id = p_problema and numero = v_pr.ciclo_atual;
    update public.eventos set criado_em = v_em where problema_id = p_problema and ciclo = v_pr.ciclo_atual and tipo = 'resolvido';
    update public.pontos_lancamentos set criado_em = v_em
     where problema_id = p_problema and ciclo = v_pr.ciclo_atual and tipo in ('confirmacao', 'verificacao_sorteada');
    v_novo := app.relato_novo(p_problema, v_pr.ciclo_atual, v_em);
    if v_novo is not null then
      -- quem confirmou depois do relato confirmou o ciclo novo
      delete from public.pontos_lancamentos l
       where l.problema_id = p_problema and l.ciclo = v_pr.ciclo_atual and l.tipo = 'confirmacao'
         and exists (select 1 from public.confirmacoes_resolucao c where c.problema_id = p_problema and c.ciclo = l.ciclo and c.usuario_id = l.usuario_id
                        and c.zerada_em is null and c.criado_em >= v_novo);
      perform app.reabrir_em(p_problema, v_novo);
      perform app.reavaliar_problema(p_problema);
      return;
    end if;
  end if;
  if app.cfg('validacao_sorteio') <> 0 then
    perform app.avaliar_aberto(p_problema);
  end if;
end;
$$;

-- Outra causa encerrou a ocorrência depois da queda: os "não" dos cidadãos ou a equipe (falso, recusa, "continua").
create function app.queda_outra_causa(q app.penalidade_quedas) returns boolean
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  select (pr.status = 'expirado' and q.expirada_em is null)
      or (pr.status = case q.parte when 'publicacao' then 'pendente' else 'aberto' end::public.status_problema and pr.analise_recusada_em >= q.caiu_em)
      or (q.parte = 'resolucao' and pr.verificacao_zerada_em >= q.caiu_em)
    from public.problemas pr where pr.id = q.problema_id
$$;

-- A publicação ou o conserto de que os pontos dependem está de pé? Conserto reaberto conta, se a reabertura não o estornou.
create function app.queda_refeita(q app.penalidade_quedas) returns boolean
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  select case when q.parte = 'publicacao' then pr.status in ('aberto', 'resolvido')
              when pr.ciclo_atual = q.ciclo then pr.status = 'resolvido'
              else pr.status in ('aberto', 'resolvido')
                   and not exists (select 1 from public.pontos_lancamentos l where l.problema_id = pr.id and l.ciclo = q.ciclo and l.tipo = 'estorno_confirmacao') end
    from public.problemas pr where pr.id = q.problema_id
$$;

-- Depois que o banimento de p_usuario (em vigor desde p_desde) saiu; a ocorrência está travada. Primeiro volta o estado
-- guardado que se sustenta hoje, com as datas e os eventos de antes. Depois, a regra de sempre. Por fim, os pontos: voltam se
-- e só se a publicação ou o conserto deles está de pé. O que ainda depende de outro banimento fica guardado.
create function app.restaurar_problema(p_problema uuid, p_usuario uuid, p_desde timestamptz) returns void
language plpgsql
set search_path = public, app, extensions, pg_temp
as $$
declare
  q app.penalidade_quedas;
  v_pr public.problemas;
  v_refeito boolean;
  v_pioneiros uuid[];
  v_desde timestamptz;
  v_novo timestamptz;
begin
  select coalesce(array_agg(l.id), '{}') into v_pioneiros from public.pontos_lancamentos l where l.problema_id = p_problema and l.tipo = 'pioneiro';
  for q in select * from app.penalidade_quedas x where x.problema_id = p_problema order by x.parte loop
    continue when app.queda_outra_causa(q) or not app.queda_vale(q, false);
    select * into v_pr from public.problemas pr where pr.id = p_problema;
    if q.parte = 'publicacao' then
      update public.problemas
         set publicado_em = q.em, limiar_publicacao = q.limiar, publicado_sorteio_limiar = q.sorteio_limiar, publicado_sorteio_admin = q.sorteio_admin,
             status = case when status in ('pendente', 'expirado') then 'aberto' else status end,
             em_analise = em_analise and status not in ('pendente', 'expirado'),
             analise_motivo = case when status not in ('pendente', 'expirado') then analise_motivo end
       where id = p_problema;
      delete from public.eventos e where e.problema_id = p_problema
         and (e.tipo = 'publicado' or (v_pr.status = 'expirado' and e.tipo = 'expirado' and e.criado_em = q.expirada_em));
      -- era publicada por relatos e voltou pelas respostas: a publicação que vale não depende delas
      if q.sorteio_limiar is null then
        delete from public.pontos_lancamentos l where l.problema_id = p_problema and l.tipo = 'confirmacao_sorteada';
      end if;
    else
      -- já resolvida pela equipe, ou já em outro ciclo: o que veio depois fica
      continue when v_pr.ciclo_atual <> q.ciclo or v_pr.status not in ('aberto', 'resolvido')
                 or (v_pr.status = 'resolvido' and (select c.resolvido_verificacao from public.ciclos c where c.problema_id = p_problema and c.numero = q.ciclo));
      update public.problemas set status = 'resolvido', resolvido_em = q.em, em_analise = false, analise_motivo = null where id = p_problema;
      update public.ciclos set fim = q.fim, limiar_resolucao = q.limiar where problema_id = p_problema and numero = q.ciclo;
      delete from public.eventos e where e.problema_id = p_problema and e.ciclo = q.ciclo and e.tipo = 'resolvido';
      v_novo := app.queda_relato_novo(q);
    end if;
    insert into public.eventos select * from jsonb_populate_recordset(null::public.eventos, q.eventos);
  end loop;
  perform app.reavaliar_problema(p_problema);

  for q in select * from app.penalidade_quedas x where x.problema_id = p_problema order by x.parte loop
    v_refeito := app.queda_refeita(q);
    if v_refeito then
      v_desde := least(v_desde, q.caiu_em);
      -- relato ocultado depois da queda: o ponto dele não volta. O trinco da exclusão de conta pode ter deixado uma cópia
      delete from app.penalidade_pontos c
       where c.queda_id = q.id
         and (exists (select 1 from public.perfis pf where pf.id = c.usuario_id and pf.excluido)
              or (c.tipo in ('relato', 'pioneiro') and not c.relato_oculto
                  and exists (select 1 from public.relatos r where r.problema_id = p_problema and r.usuario_id = c.usuario_id and r.oculto)));
      -- o mesmo crédito dado de novo no meio cede o lugar ao original, e o pioneiro que a reavaliação acabou de dar também
      delete from public.pontos_lancamentos l using app.penalidade_pontos c
       where c.queda_id = q.id and l.problema_id = p_problema and l.tipo = c.tipo
         and ((l.usuario_id = c.usuario_id and (l.ciclo = c.ciclo or l.tipo in ('relato', 'pioneiro')))
              or (l.tipo = 'pioneiro' and l.id <> all (v_pioneiros)));
      insert into public.pontos_lancamentos (id, usuario_id, problema_id, ciclo, tipo, pontos, criado_em)
      select c.lancamento_id, c.usuario_id, c.problema_id, c.ciclo, c.tipo, c.pontos, c.criado_em from app.penalidade_pontos c where c.queda_id = q.id;
    end if;
    delete from app.penalidade_quedas x where x.id = q.id and (v_refeito or app.queda_outra_causa(q) or not app.queda_vale(q, true));
  end loop;

  -- o conserto voltou, mas alguém relatou o problema de novo depois da queda: com os pontos já no lugar, reabre
  if v_novo is not null then
    perform app.reabrir_em(p_problema, v_novo);
    perform app.reavaliar_problema(p_problema);
  end if;

  -- quem relatou enquanto ela estava caída, e a própria conta no que foi publicado ou resolvido durante o banimento, recebem
  -- o que teriam recebido na hora. Confirmação e resposta feitas com ela caída não: sem o banimento, teriam sido recusadas
  insert into public.pontos_lancamentos (usuario_id, problema_id, ciclo, tipo, pontos, criado_em)
  select x.usuario_id, p_problema, x.ciclo, x.tipo, x.pontos, greatest(x.em, x.base)
    from public.problemas pr
   cross join lateral (
      select r.usuario_id, r.ciclo, 'relato' as tipo, 10 as pontos, r.criado_em as em, pr.publicado_em as base
        from public.relatos r where r.problema_id = pr.id and r.ciclo = pr.ciclo_atual and not r.oculto
      union all
      select distinct on (s.usuario_id) s.usuario_id, 1, 'confirmacao_sorteada', 5, s.respondida_em, pr.publicado_em
        from public.sorteios s where s.problema_id = pr.id and s.ciclo = 1 and s.tipo = 'publicar' and s.sorteada and s.resposta = 'sim' and pr.publicado_sorteio_limiar is not null
      union all
      select c.usuario_id, c.ciclo, 'confirmacao', 5, c.criado_em, pr.resolvido_em
        from public.confirmacoes_resolucao c where c.problema_id = pr.id and c.ciclo = pr.ciclo_atual and c.zerada_em is null and pr.status = 'resolvido') x
    join public.perfis pf on pf.id = x.usuario_id and not pf.excluido
   where pr.id = p_problema and pr.status in ('aberto', 'resolvido')
     and case when x.usuario_id = p_usuario and x.base >= p_desde then app.conta_valida(x.usuario_id)
              else x.tipo = 'relato' and x.em >= v_desde and app.valia_em(x.usuario_id, x.em) end
     and not exists (select 1 from public.pontos_lancamentos l where l.problema_id = p_problema and l.usuario_id = x.usuario_id and l.tipo = x.tipo
                        and (x.tipo = 'relato' or l.ciclo = x.ciclo))
  on conflict do nothing;
end;
$$;

-- Quem exclui a conta leva a cópia dos próprios pontos. Não espera por uma reversão em curso: o que estiver travado o
-- cron apaga depois.
create function app.penalidade_conta_excluida() returns trigger
language plpgsql security definer
set search_path = public, app, extensions, pg_temp
as $$
begin
  delete from app.penalidade_pontos c where c.lancamento_id in
    (select x.lancamento_id from app.penalidade_pontos x where x.usuario_id = new.id for update skip locked);
  return null;
end;
$$;
create trigger penalidade_conta_excluida after update of excluido on public.perfis
  for each row when (new.excluido and not old.excluido) execute function app.penalidade_conta_excluida();

-- ===== encerrar pela hora =====
-- Registra o fim de uma suspensão vencida. A linha e a conta já estão travadas por quem chama. A auditoria de conta
-- excluída não diz de quem era (D9).
create function app.encerrar_penalidade(p_penalidade bigint) returns void
language plpgsql
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_p app.penalidades;
  v_excluido boolean;
begin
  update app.penalidades set encerrada_em = termina_em, encerrada_motivo = 'expirou', versao = versao + 1
   where id = p_penalidade and encerrada_em is null and termina_em <= app.agora()
  returning * into v_p;
  if not found then
    return;
  end if;
  select pf.excluido into v_excluido from public.perfis pf where pf.id = v_p.usuario_id;
  insert into app.admin_auditoria (operacao_id, ator, ator_nome, acao, area, objeto_tipo, objeto_id, antes, depois, contexto, fase)
  values (null, null, null, 'expiracao', 'penalidades', 'conta', case when not v_excluido then v_p.usuario_id::text end,
          jsonb_build_object('tipo', v_p.tipo, 'dias', v_p.dias), jsonb_build_object('tipo', null, 'termina_em', v_p.termina_em),
          jsonb_strip_nulls(jsonb_build_object('origem', 'sistema', 'rotulo', 'Suspensão encerrada no prazo',
                                               'penalidade_id', case when not v_excluido then v_p.id end)), 'concluida');
end;
$$;

-- O cron. Só registra: quem está no meio de outra operação (linha travada) fica para o minuto seguinte. Também apaga a
-- cópia de pontos que um banimento tenha feito enquanto a dona dela excluía a conta.
create function app.encerrar_penalidades() returns int
language plpgsql
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_id bigint;
  v_n int := 0;
begin
  for v_id in
    select p.id from app.penalidades p join public.perfis pf on pf.id = p.usuario_id
     where p.encerrada_em is null and p.termina_em <= app.agora()
     order by p.usuario_id
       for no key update of p, pf skip locked
  loop
    perform app.encerrar_penalidade(v_id);
    v_n := v_n + 1;
  end loop;
  delete from app.penalidade_pontos c where c.lancamento_id in
    (select x.lancamento_id from app.penalidade_pontos x join public.perfis pf on pf.id = x.usuario_id and pf.excluido for update of x skip locked);
  return v_n;
end;
$$;
select cron.schedule('encerrar-penalidades', '* * * * *', 'select app.encerrar_penalidades()');

-- Uma ação que já tinha passado da checagem quando o banimento foi gravado ainda pode publicar ou resolver contando com a
-- conta. Um minuto depois (nenhum pedido dura tanto: o limite é de 8 s), refaz só as ocorrências da conta que foram
-- publicadas, resolvidas ou postas em análise desde então. Uma vez por banimento.
create function app.revisar_banimentos() returns int
language plpgsql
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_penalidades bigint[];
  v_problemas uuid[];
  v_problema uuid;
begin
  select coalesce(array_agg(p.id), '{}') into v_penalidades from app.penalidades p
   where p.tipo = 'banimento' and p.encerrada_em is null and p.revisado_em is null and p.inicio <= app.agora() - interval '1 minute';
  select coalesce(array_agg(distinct pr.id order by pr.id), '{}') into v_problemas
    from app.penalidades p
   cross join lateral app.problemas_tocados(p.usuario_id) t
    join public.problemas pr on pr.id = t
   where p.id = any (v_penalidades)
     and (pr.publicado_em >= p.inicio - interval '1 minute' or pr.resolvido_em >= p.inicio - interval '1 minute' or pr.em_analise);
  foreach v_problema in array v_problemas loop
    perform app.recalcular_problema(v_problema);
  end loop;
  update app.penalidades set revisado_em = app.agora() where id = any (v_penalidades);
  return cardinality(v_problemas);
end;
$$;
select cron.schedule('revisar-banimentos', '* * * * *', 'select app.revisar_banimentos()');

-- ===== aplicar =====
-- O item da fila de que a sanção trata, para o histórico da Moderação: o da conta, ou o da ocorrência citada pelo sinal
-- mais recente. Nulo se a conta não tem sinal esperando revisão.
create function app.penalidade_origem(p_usuario uuid) returns jsonb
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  select case when s.em_observacao or s.regra = 'deslocamento' then jsonb_build_object('item', 'conta:' || p_usuario, 'tipo', 'conta', 'causa', s.regra)
              when cardinality(app.sinal_problemas(s.regra, s.detalhe)) > 0
                then jsonb_build_object('item', 'fraude:' || (app.sinal_problemas(s.regra, s.detalhe))[1], 'tipo', 'fraude', 'causa', s.regra) end
    from app.sinais_pendentes() s where s.usuario_id = p_usuario
   order by s.criado_em desc, s.sinal_id limit 1
$$;

-- Devolve {resposta, antes, depois, motivo, contexto}: quem chama grava a auditoria, com a origem. Operação repetida traz só a resposta.
create function app.aplicar_penalidade(p_usuario uuid, p_tipo text, p_dias int, p_motivo text, p_operacao uuid) returns jsonb
language plpgsql
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_motivo text;
  v_pedido jsonb;
  v_res jsonb;
  v_pf public.perfis;
  v_ativa app.penalidades;
  v_nova app.penalidades;
  v_problemas uuid[] := '{}';
  v_problema uuid;
  v_situacoes jsonb;
  v_item jsonb;
  v_mudaram int := 0;
  v_agora timestamptz := app.agora();
begin
  if p_tipo is null or p_tipo not in ('suspensao', 'banimento') then
    raise exception 'parametros_invalidos';
  end if;
  if (p_tipo = 'suspensao' and coalesce(p_dias, 0) not between 1 and 365) or (p_tipo = 'banimento' and p_dias is not null) then
    raise exception 'dias_invalidos';
  end if;
  v_motivo := app.exigir_motivo(p_motivo);
  v_pedido := jsonb_build_object('usuario', p_usuario, 'tipo', p_tipo, 'dias', p_dias, 'motivo', v_motivo);
  v_res := app.decisao_repetida(p_operacao, 'penalidade_aplicar', v_pedido);
  if v_res is not null then
    return jsonb_build_object('resposta', v_res);
  end if;

  perform pg_advisory_xact_lock(hashtextextended('penalidade:' || p_usuario, 0));
  if p_tipo = 'banimento' then
    select coalesce(array_agg(t order by t), '{}') into v_problemas from app.problemas_tocados(p_usuario) t;
    foreach v_problema in array v_problemas loop
      perform 1 from public.problemas pr where pr.id = v_problema for update;
    end loop;
  end if;
  select * into v_pf from public.perfis pf where pf.id = p_usuario for no key update;
  if not found or v_pf.excluido then
    raise exception 'nao_encontrado';
  end if;
  if app.conta_da_equipe(p_usuario) then
    raise exception 'alvo_da_equipe';
  end if;
  -- a conta entrou em outra ocorrência enquanto esperávamos: ela não está travada
  if p_tipo = 'banimento' and v_problemas is distinct from (select coalesce(array_agg(t order by t), '{}') from app.problemas_tocados(p_usuario) t) then
    raise exception 'estado_mudou';
  end if;
  perform app.encerrar_penalidade(p.id) from app.penalidades p where p.usuario_id = p_usuario and p.encerrada_em is null and p.termina_em <= v_agora;
  v_ativa := app.penalidade_ativa(p_usuario);
  if v_pf.banido or v_ativa.tipo = 'banimento' or (v_ativa.id is not null and p_tipo = 'suspensao') then
    raise exception 'ja_penalizada';
  end if;
  v_item := app.penalidade_origem(p_usuario);
  if v_ativa.id is not null then
    update app.penalidades set encerrada_em = v_agora, encerrada_motivo = 'substituida', versao = versao + 1 where id = v_ativa.id;
  end if;
  insert into app.penalidades (usuario_id, tipo, dias, inicio, termina_em, motivo, aplicada_por, origem_item, observacao_antes, observacao_desde_antes)
  values (p_usuario, p_tipo, p_dias, v_agora, v_agora + make_interval(days => p_dias), v_motivo, auth.uid(), v_item->>'item',
          p_tipo = 'banimento' and v_pf.em_observacao, case when p_tipo = 'banimento' and v_pf.em_observacao then v_pf.observacao_desde end)
  returning * into v_nova;

  if p_tipo = 'banimento' then
    select jsonb_object_agg(pr.id, app.situacao_painel(pr)) into v_situacoes from public.problemas pr where pr.id = any (v_problemas);
    update public.perfis set banido = true, em_observacao = false, recalculo_pendente = false where id = p_usuario;
    foreach v_problema in array v_problemas loop
      perform app.recalcular_problema(v_problema);
    end loop;
    -- os níveis são refeitos no commit, pelos gatilhos, em ordem de conta
    if v_problemas is distinct from (select coalesce(array_agg(t order by t), '{}') from app.problemas_tocados(p_usuario) t) then
      raise exception 'estado_mudou';
    end if;
    select count(*) into v_mudaram from public.problemas pr where pr.id = any (v_problemas) and app.situacao_painel(pr) <> v_situacoes->>pr.id::text;
  end if;

  v_res := jsonb_build_object('penalidade_id', v_nova.id, 'conta_id', p_usuario, 'tipo', p_tipo, 'dias', p_dias, 'inicio', v_nova.inicio, 'termina_em', v_nova.termina_em,
                              'agora', v_agora, 'versao', v_nova.versao, 'problemas_mudaram', v_mudaram);
  perform app.operacao_concluir(p_operacao, 'penalidade_aplicar', jsonb_build_object('pedido', md5(v_pedido::text), 'resultado', v_res));
  return jsonb_build_object(
    'resposta', v_res, 'motivo', v_motivo,
    'antes', jsonb_strip_nulls(jsonb_build_object('banido', false, 'em_observacao', v_pf.em_observacao, 'suspensao_substituida', v_ativa.id)),
    'depois', jsonb_strip_nulls(jsonb_build_object('banido', p_tipo = 'banimento', 'tipo', p_tipo, 'dias', p_dias, 'termina_em', v_nova.termina_em,
                                                   'problemas', case when p_tipo = 'banimento' then cardinality(v_problemas) end,
                                                   'problemas_mudaram', case when p_tipo = 'banimento' then v_mudaram end)),
    'contexto', jsonb_build_object('rotulo', case p_tipo when 'suspensao' then 'Conta suspensa' else 'Conta banida' end, 'penalidade_id', v_nova.id)
                || coalesce(v_item, '{}'::jsonb));
end;
$$;

create function public.admin_penalidade_aplicar(p_usuario uuid, p_tipo text, p_dias int, p_motivo text, p_operacao uuid) returns jsonb
language plpgsql security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v jsonb;
begin
  perform app.exigir_permissao('penalidades', 'w');
  v := app.aplicar_penalidade(p_usuario, p_tipo, p_dias, p_motivo, p_operacao);
  if v ? 'contexto' then
    perform app.auditar(p_operacao, p_tipo, 'penalidades', 'conta', p_usuario::text, null, v->'antes', v->'depois', v->>'motivo',
                        v->'contexto' || '{"origem":"painel"}');
  end if;
  return v->'resposta';
end;
$$;

-- A função antiga: o mesmo contrato. Banir quem já está banido continua sem erro, e agora sem repetir o registro.
create or replace function public.admin_banir(p_usuario uuid) returns void
language plpgsql security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_operacao uuid := gen_random_uuid();
  v jsonb;
begin
  perform app.exigir_permissao('penalidades', 'w');
  v := app.aplicar_penalidade(p_usuario, 'banimento', null, 'Função antiga, sem motivo informado', v_operacao);
  perform app.auditar(v_operacao, 'banimento', 'penalidades', 'conta', p_usuario::text, null, v->'antes', v->'depois', v->>'motivo',
                      v->'contexto' || '{"origem":"funcao_antiga","funcao":"admin_banir"}');
exception when raise_exception then
  if sqlerrm <> 'ja_penalizada' then
    raise;
  end if;
end;
$$;

-- ===== reverter =====
create function public.admin_penalidade_reverter(p_penalidade bigint, p_motivo text, p_versao int, p_operacao uuid) returns jsonb
language plpgsql security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_motivo text;
  v_pedido jsonb;
  v_res jsonb;
  v_usuario uuid;
  v_tipo text;
  v_pf public.perfis;
  v_p app.penalidades;
  v_problemas uuid[] := '{}';
  v_problema uuid;
  v_situacoes jsonb;
  v_mudaram int := 0;
  v_agora timestamptz := app.agora();
begin
  perform app.exigir_permissao('penalidades', 'w');
  v_motivo := app.exigir_motivo(p_motivo);
  v_pedido := jsonb_build_object('penalidade', p_penalidade, 'motivo', v_motivo, 'versao', p_versao);
  v_res := app.decisao_repetida(p_operacao, 'penalidade_reverter', v_pedido);
  if v_res is not null then
    return v_res;
  end if;
  select p.usuario_id, p.tipo into v_usuario, v_tipo from app.penalidades p where p.id = p_penalidade;
  if not found then
    raise exception 'nao_encontrado';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('penalidade:' || v_usuario, 0));
  if v_tipo = 'banimento' then
    select coalesce(array_agg(t order by t), '{}') into v_problemas from app.problemas_tocados(v_usuario) t;
    foreach v_problema in array v_problemas loop
      perform 1 from public.problemas pr where pr.id = v_problema for update;
    end loop;
  end if;
  select * into v_pf from public.perfis pf where pf.id = v_usuario for no key update;
  if v_pf.excluido then
    raise exception 'nao_encontrado';
  end if;
  -- quem foi punido e depois entrou na equipe não desfaz a própria punição
  if v_usuario = auth.uid() then
    raise exception 'alvo_da_equipe';
  end if;
  select * into v_p from app.penalidades p where p.id = p_penalidade for update;
  if v_p.encerrada_em is not null or v_p.termina_em <= v_agora or v_p.versao is distinct from p_versao then
    raise exception 'penalidade_mudou';
  end if;
  if v_problemas is distinct from (select coalesce(array_agg(t order by t), '{}') from app.problemas_tocados(v_usuario) t where v_tipo = 'banimento') then
    raise exception 'estado_mudou';
  end if;

  update app.penalidades set revertida_em = v_agora, revertida_por = auth.uid(), motivo_reversao = v_motivo,
                             encerrada_em = v_agora, encerrada_motivo = 'revertida', versao = versao + 1
   where id = p_penalidade returning * into v_p;
  if v_tipo = 'banimento' then
    select jsonb_object_agg(pr.id, app.situacao_painel(pr)) into v_situacoes from public.problemas pr where pr.id = any (v_problemas);
    update public.perfis set banido = false, em_observacao = v_p.observacao_antes,
                             observacao_desde = case when v_p.observacao_antes then v_p.observacao_desde_antes else observacao_desde end
     where id = v_usuario;
    foreach v_problema in array v_problemas loop
      perform app.restaurar_problema(v_problema, v_usuario, v_p.inicio);
    end loop;
    select count(*) into v_mudaram from public.problemas pr where pr.id = any (v_problemas) and app.situacao_painel(pr) <> v_situacoes->>pr.id::text;
  end if;

  v_res := jsonb_build_object('penalidade_id', p_penalidade, 'conta_id', v_usuario, 'tipo', v_tipo, 'revertida_em', v_agora, 'agora', v_agora,
                              'versao', v_p.versao, 'em_observacao', v_p.observacao_antes or (v_tipo = 'suspensao' and v_pf.em_observacao), 'problemas_mudaram', v_mudaram);
  perform app.auditar(p_operacao, 'reversao', 'penalidades', 'conta', v_usuario::text, null,
                      jsonb_strip_nulls(jsonb_build_object('banido', v_tipo = 'banimento', 'tipo', v_tipo, 'dias', v_p.dias, 'termina_em', v_p.termina_em)),
                      jsonb_strip_nulls(jsonb_build_object('banido', false, 'em_observacao', v_res->'em_observacao',
                                                           'problemas_mudaram', case when v_tipo = 'banimento' then v_mudaram end)), v_motivo,
                      jsonb_build_object('origem', 'painel', 'rotulo', case v_tipo when 'suspensao' then 'Suspensão revertida' else 'Banimento revertido' end, 'penalidade_id', p_penalidade));
  perform app.operacao_concluir(p_operacao, 'penalidade_reverter', jsonb_build_object('pedido', md5(v_pedido::text), 'resultado', v_res));
  return v_res;
end;
$$;

-- ===== leitura =====
-- situacao pela hora do servidor: a vencida já aparece encerrada antes de o cron passar.
create function app.penalidade_json(p app.penalidades) returns jsonb
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  select jsonb_build_object(
    'penalidade_id', p.id, 'conta', (select jsonb_build_object('conta_id', pf.id, 'apelido', pf.apelido) from public.perfis pf where pf.id = p.usuario_id),
    'tipo', p.tipo, 'dias', p.dias, 'inicio', p.inicio, 'termina_em', p.termina_em, 'motivo', p.motivo,
    'situacao', case when p.revertida_em is not null then 'revertida' when p.encerrada_em is not null or p.termina_em <= app.agora() then 'encerrada' else 'ativa' end,
    'encerrada_em', coalesce(p.encerrada_em, case when p.termina_em <= app.agora() then p.termina_em end),
    'encerrada_motivo', coalesce(p.encerrada_motivo, case when p.termina_em <= app.agora() then 'expirou' end),
    'revertida_em', p.revertida_em, 'motivo_reversao', p.motivo_reversao,
    'aplicada_por_nome', (select e.nome from app.admin_equipe e where e.usuario_id = p.aplicada_por),
    'revertida_por_nome', (select e.nome from app.admin_equipe e where e.usuario_id = p.revertida_por),
    'versao', p.versao)
$$;

-- p_filtros {busca, aba, ordem}. aba: ativas (padrão), suspensas, banidas, expiram_24h, encerradas (todas as que já não
-- valem, também as revertidas) e revertidas. ordem: recentes (padrão) ou vencimento. busca: "#" e o número da conta como a tela
-- mostra (os 8 primeiros) ou inteiro, exato; senão, apelido, motivo ou motivo da reversão, sem acento. contagens segue a
-- busca e ignora a aba. Página de 10. Conta excluída não entra.
create function public.admin_penalidades_listar(p_filtros jsonb, p_pagina int) returns jsonb
language plpgsql stable security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_f jsonb := case when coalesce(jsonb_typeof(p_filtros), 'null') = 'null' then '{}'::jsonb else p_filtros end;
  v_aba text;
  v_ordem text;
  v_busca text;
  v_agora timestamptz := app.agora();
begin
  perform app.exigir_permissao('penalidades', 'r');
  if jsonb_typeof(v_f) <> 'object' then
    raise exception 'parametros_invalidos';
  end if;
  v_aba := coalesce(v_f->>'aba', 'ativas');
  v_ordem := coalesce(v_f->>'ordem', 'recentes');
  v_busca := nullif(app.sem_acento(btrim(normalize(coalesce(v_f->>'busca', '')))), '');
  if v_aba not in ('ativas', 'suspensas', 'banidas', 'encerradas', 'expiram_24h', 'revertidas') or v_ordem not in ('recentes', 'vencimento')
     or char_length(v_busca) > 100 or p_pagina is null or p_pagina < 1 then
    raise exception 'parametros_invalidos';
  end if;
  return (
    with l as materialized (
      select p as pen, p.id, p.tipo, p.inicio, p.termina_em, p.revertida_em is not null as revertida,
             p.encerrada_em is null and (p.termina_em is null or p.termina_em > v_agora) as ativa
        from app.penalidades p join public.perfis pf on pf.id = p.usuario_id and not pf.excluido
       where v_busca is null
          or case when v_busca ~ '^#' then substr(v_busca, 2) in (pf.id::text, left(pf.id::text, 8))
                  else strpos(app.sem_acento(pf.apelido::text), v_busca) > 0 or strpos(app.sem_acento(normalize(p.motivo)), v_busca) > 0
                       or strpos(app.sem_acento(normalize(p.motivo_reversao)), v_busca) > 0 end
    ),
    a as (
      select l.*, l.ativa and l.termina_em <= v_agora + interval '24 hours' as expira from l
    ),
    o as (
      select a.*, case v_ordem when 'recentes' then row_number() over (order by a.inicio desc, a.id desc)
                               else row_number() over (order by a.ativa desc, a.termina_em nulls last, a.id desc) end as pos
        from a
       where case v_aba when 'ativas' then a.ativa when 'suspensas' then a.ativa and a.tipo = 'suspensao' when 'banidas' then a.ativa and a.tipo = 'banimento'
                        when 'encerradas' then not a.ativa when 'expiram_24h' then a.expira else a.revertida end
    )
    select jsonb_build_object(
      'itens', (select coalesce(jsonb_agg(app.penalidade_json(o.pen) order by o.pos), '[]'::jsonb) from o
                 where o.pos > (p_pagina - 1)::bigint * 10 and o.pos <= p_pagina::bigint * 10),
      'total', (select count(*) from o),
      'contagens', (select jsonb_build_object('ativas', count(*) filter (where a.ativa), 'suspensas', count(*) filter (where a.ativa and a.tipo = 'suspensao'),
                                              'banidas', count(*) filter (where a.ativa and a.tipo = 'banimento'), 'encerradas', count(*) filter (where not a.ativa),
                                              'expiram_24h', count(*) filter (where a.expira), 'revertidas', count(*) filter (where a.revertida)) from a),
      'agora', v_agora));
end;
$$;

-- Uma penalidade, com a história dela. Cada abertura fica na auditoria.
create function public.admin_penalidade_detalhe(p_penalidade bigint) returns jsonb
language plpgsql security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_p app.penalidades;
  v jsonb;
begin
  perform app.exigir_permissao('penalidades', 'r');
  select p.* into v_p from app.penalidades p join public.perfis pf on pf.id = p.usuario_id and not pf.excluido where p.id = p_penalidade;
  if not found then
    raise exception 'nao_encontrado';
  end if;
  v := app.penalidade_json(v_p);
  v := v || jsonb_build_object(
    'origem_item', v_p.origem_item,
    'pode_reverter', v->>'situacao' = 'ativa' and v_p.usuario_id <> auth.uid() and app.membro_tem('penalidades', 'w'),
    'historico', (select coalesce(jsonb_agg(jsonb_build_object('acao', a.acao, 'rotulo', a.contexto->>'rotulo', 'ator_nome', a.ator_nome, 'motivo', a.motivo,
                                                               'criado_em', a.criado_em) order by a.id), '[]'::jsonb)
                    from app.admin_auditoria a
                   where a.objeto_tipo = 'conta' and a.objeto_id = v_p.usuario_id::text and a.acao <> 'consulta' and a.contexto->>'penalidade_id' = v_p.id::text),
    'outras', (select coalesce(jsonb_agg(app.penalidade_json(o) - 'conta' order by o.id desc), '[]'::jsonb)
                 from app.penalidades o where o.usuario_id = v_p.usuario_id and o.id <> v_p.id),
    'agora', app.agora());
  perform app.auditar(null, 'consulta', 'penalidades', 'conta', v_p.usuario_id::text, null, null, null, null,
                      jsonb_build_object('origem', 'painel', 'rotulo', 'Abriu a penalidade da conta', 'penalidade_id', v_p.id));
  return v;
end;
$$;

-- ===== as ações do cidadão recusam a conta punida =====
-- Iguais às de antes, com a checagem. As ações que passam por app.exigir_usuario_apto a herdam; responder pergunta e
-- enviar foto não passavam.
CREATE OR REPLACE FUNCTION app.exigir_usuario_apto()
 RETURNS uuid
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_uid uuid := auth.uid();
  v_perfil public.perfis%rowtype;
begin
  if v_uid is null then
    raise exception 'nao_autenticado';
  end if;
  select * into v_perfil from public.perfis where id = v_uid;
  if not found then
    raise exception 'nao_autenticado';
  end if;
  -- excluída, banida ou suspensa
  perform app.exigir_sem_sancao(v_uid);
  if not exists (select 1 from auth.users u where u.id = v_uid and u.email_confirmed_at is not null) then
    raise exception 'email_nao_confirmado';
  end if;
  if v_perfil.apelido is null then
    raise exception 'sem_apelido';
  end if;
  return v_uid;
end;
$function$;

CREATE OR REPLACE FUNCTION public.responder_pergunta(p_sorteio_id uuid, p_resposta text, p_user_lat double precision, p_user_lng double precision)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'app', 'extensions', 'pg_temp'
AS $function$
declare
  v_uid uuid := auth.uid();
  v_s public.sorteios%rowtype;
  v_pr public.problemas%rowtype;
begin
  if v_uid is null then
    raise exception 'nao_autenticado';
  end if;
  perform app.exigir_sem_sancao(v_uid);
  if not coalesce(app.dentro_da_area(app.ponto_de(p_user_lat, p_user_lng)), false) then
    raise exception 'fora_da_area';
  end if;
  if app.cfg('validacao_sorteio') = 0 then
    raise exception 'status_invalido';
  end if;

  select * into v_s from public.sorteios s
   where s.id = p_sorteio_id and s.usuario_id = v_uid and s.sorteada;
  if v_s.id is null then
    raise exception 'nao_encontrado';
  end if;

  -- a mesma trava de eu_tambem_vi, antes da do problema (mesma ordem): o visto de um Sim
  -- continua não fura o limite diário de vistos
  perform pg_advisory_xact_lock(hashtext('eu_tambem_vi:' || v_uid::text));

  -- trava o problema antes da pergunta (mesma ordem de quem mexe no problema), depois relê a
  -- pergunta travada: duas respostas simultâneas não passam juntas
  select * into v_pr from public.problemas pr where pr.id = v_s.problema_id for update;
  select * into v_s from public.sorteios s where s.id = p_sorteio_id for update;

  if v_s.resposta is not null then
    raise exception 'ja_respondida';
  end if;
  if v_s.expira_em is null or v_s.expira_em <= app.agora() then
    raise exception 'pergunta_expirada';
  end if;
  if p_resposta is null or p_resposta not in ('sim', 'nao', 'nao_sei') then
    raise exception 'resposta_invalida';
  end if;
  perform app.exigir_presenca(v_pr.ponto, p_user_lat, p_user_lng);

  if v_s.tipo = 'publicar'
     and (v_pr.status <> 'pendente' or v_pr.em_analise or v_pr.ciclo_atual <> v_s.ciclo) then
    raise exception 'status_invalido';
  end if;
  if v_s.tipo = 'continua'
     and (v_pr.status <> 'aberto' or v_pr.analise_motivo is not distinct from 'verificacao'
          or v_pr.ciclo_atual <> v_s.ciclo) then
    raise exception 'status_invalido';
  end if;

  update public.sorteios set resposta = p_resposta, respondida_em = app.agora()
   where id = v_s.id;

  if v_s.tipo = 'publicar' then
    perform app.avaliar_pendente(v_pr.id);
  else
    if p_resposta = 'sim'
       and not exists (select 1 from public.vistos v
                        where v.problema_id = v_pr.id and v.usuario_id = v_uid and v.dia = app.hoje())
       and (select count(*) from public.vistos v where v.usuario_id = v_uid and v.dia = app.hoje())
           < app.cfg('limite_vistos_dia') then
      insert into public.vistos (problema_id, usuario_id, dia, criado_em)
      values (v_pr.id, v_uid, app.hoje(), app.agora())
      on conflict do nothing;
    end if;
    perform app.avaliar_aberto(v_pr.id);
  end if;

  -- regras de observação (a resposta já foi aceita; a trava deste problema está em mãos)
  perform app.checar_regras_na_hora(v_uid, v_pr.id);

  return jsonb_build_object('status', (select pr.status from public.problemas pr where pr.id = v_pr.id));
end;
$function$;

CREATE OR REPLACE FUNCTION public.foto_envio_permitido(p_name text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'app', 'extensions', 'pg_temp'
AS $function$
  select auth.uid() is not null
     and app.conta_pode_agir(auth.uid())
     and p_name ~ '^[0-9a-f-]{36}\.jpg$'
     and (select count(*) from storage.objects o
           where o.bucket_id = 'fotos'
             and o.owner_id = auth.uid()::text
             and o.created_at > now() - interval '24 hours') < app.cfg('fotos_por_dia')
$function$;

CREATE OR REPLACE FUNCTION app.conta_elegivel_sorteio(p_usuario uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'app', 'pg_temp'
AS $function$
  select app.conta_valida(p_usuario)
     -- suspensa continua válida (o que já fez conta), mas não poderia responder
     and app.conta_pode_agir(p_usuario)
     and exists (select 1 from public.perfis pf
                  where pf.id = p_usuario and pf.apelido is not null and not pf.em_observacao)
     and exists (select 1 from auth.users u
                  where u.id = p_usuario and u.email_confirmed_at is not null)
$function$;
revoke all on function app.penalidade_ativa(uuid), app.exigir_sem_sancao(uuid), app.conta_pode_agir(uuid), app.problema_tem_banida(uuid), app.recalcular_problema(uuid),
  app.conta_valida_sem_banimento(uuid), app.queda_vale(app.penalidade_quedas, boolean), app.queda_outra_causa(app.penalidade_quedas),
  app.queda_refeita(app.penalidade_quedas), app.valia_em(uuid, timestamptz), app.relato_novo(uuid, int, timestamptz),
  app.queda_relato_novo(app.penalidade_quedas), app.reabrir_em(uuid, timestamptz), app.reavaliar_problema(uuid), app.restaurar_problema(uuid, uuid, timestamptz), app.revisar_banimentos(), app.penalidade_conta_excluida(), app.encerrar_penalidade(bigint), app.encerrar_penalidades(),
  app.penalidade_origem(uuid), app.aplicar_penalidade(uuid, text, int, text, uuid), app.penalidade_json(app.penalidades) from public, anon, authenticated;
revoke all on function public.admin_penalidade_aplicar(uuid, text, int, text, uuid), public.admin_penalidade_reverter(bigint, text, int, uuid),
  public.admin_penalidades_listar(jsonb, int), public.admin_penalidade_detalhe(bigint) from public, anon;
grant execute on function public.admin_penalidade_aplicar(uuid, text, int, text, uuid), public.admin_penalidade_reverter(bigint, text, int, uuid),
  public.admin_penalidades_listar(jsonb, int), public.admin_penalidade_detalhe(bigint) to authenticated;
