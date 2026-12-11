-- Varredura a cada 15 minutos: grupinho (pares que agem juntos) e contas em sequência.
-- Só contam contribuições (relatos e confirmações de resolução) de contas válidas, dentro da
-- janela configurada e depois da última liberação da conta.

-- Mesmo comportamento de antes, mas as marcas são limpas em um único update no fim.
create or replace function app.processar_recalculos_pendentes() returns int
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_contas uuid[];
  v_conta uuid;
  v_problema uuid;
begin
  select coalesce(array_agg(pf.id order by pf.id), '{}') into v_contas
    from public.perfis pf where pf.recalculo_pendente;
  foreach v_conta in array v_contas loop
    for v_problema in select app.problemas_tocados(v_conta) loop
      perform app.recalcular_problema(v_problema);
    end loop;
  end loop;
  update public.perfis set recalculo_pendente = false where id = any (v_contas);
  return coalesce(array_length(v_contas, 1), 0);
end;
$$;

-- Devolve quantas contas entraram em observação.
-- Primeiro reúne todos os candidatos (sem travas); depois chama colocar_em_observacao em ordem de
-- id de conta, e cada chamada cuida das próprias travas.
create function app.varrer_suspeitas() returns int
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_agora timestamptz := app.agora();
  v_janela timestamptz := v_agora - make_interval(days => app.cfg('obs_janela_dias')::int);
  v_grupo_prob int := app.cfg('obs_grupo_problemas')::int;
  v_grupo_seg numeric := app.cfg('obs_grupo_minutos') * 60;
  v_seq_contas int := app.cfg('obs_seq_contas')::int;
  v_seq_int interval := make_interval(mins => app.cfg('obs_seq_minutos')::int);
  v_candidatos jsonb;
  v_c jsonb;
  v_chave text;
  v_entraram int := 0;
begin
  with contrib as materialized (
    select x.usuario_id, x.problema_id, x.t, pf.criado_em
      from (
        select r.usuario_id, r.problema_id, r.criado_em as t from public.relatos r
        union all
        select c.usuario_id, c.problema_id, c.criado_em from public.confirmacoes_resolucao c
      ) x
      join public.perfis pf on pf.id = x.usuario_id
     where app.conta_valida(x.usuario_id)
       and x.t >= v_janela
       and (pf.liberada_em is null or x.t > pf.liberada_em)
  ),
  grupos as (
    select a.usuario_id as ua, b.usuario_id as ub,
           to_jsonb(array_agg(distinct a.problema_id::text order by a.problema_id::text)) as problemas
      from contrib a
      join contrib b
        on a.problema_id = b.problema_id and a.usuario_id < b.usuario_id
       and abs(extract(epoch from a.t - b.t)) < v_grupo_seg
     group by a.usuario_id, b.usuario_id
    having count(distinct a.problema_id) >= v_grupo_prob
  ),
  grupinho as (
    select ua as conta, 'grupinho' as regra,
           jsonb_build_object('com', ub, 'problemas', problemas) as detalhe from grupos
    union all
    select ub, 'grupinho', jsonb_build_object('com', ua, 'problemas', problemas) from grupos
  ),
  primeira as (
    select usuario_id, problema_id, criado_em, min(t) as t
      from contrib group by usuario_id, problema_id, criado_em
  ),
  janelas as (
    select p.problema_id, p.usuario_id as ancora,
           array_agg(q.usuario_id order by q.usuario_id) as contas,
           max(q.t) - min(q.t) as extensao
      from primeira p
      join primeira q
        on q.problema_id = p.problema_id
       and q.criado_em >= p.criado_em and q.criado_em <= p.criado_em + v_seq_int
     group by p.problema_id, p.usuario_id
    having count(*) >= v_seq_contas
  ),
  sequencia as (
    select distinct on (conta, j.problema_id)
           conta, 'contas_em_sequencia' as regra,
           jsonb_build_object('contas', to_jsonb(j.contas), 'problema', j.problema_id) as detalhe
      from janelas j, unnest(j.contas) as conta
     where j.extensao <= interval '24 hours'
     order by conta, j.problema_id, j.ancora
  )
  select coalesce(jsonb_agg(jsonb_build_object('conta', conta, 'regra', regra, 'detalhe', detalhe)
                            order by conta, regra), '[]')
    into v_candidatos
    from (select * from grupinho union all select * from sequencia) t;

  for v_c in select e from jsonb_array_elements(v_candidatos) e loop
    v_chave := case v_c->>'regra' when 'grupinho' then 'problemas' else 'problema' end;
    if exists (select 1 from public.sinais_suspeita s
                where s.usuario_id = (v_c->>'conta')::uuid and s.regra = v_c->>'regra'
                  and s.detalhe -> v_chave = v_c->'detalhe' -> v_chave) then
      continue;
    end if;
    if app.colocar_em_observacao((v_c->>'conta')::uuid, v_c->>'regra', v_c->'detalhe') then
      v_entraram := v_entraram + 1;
    end if;
  end loop;
  return v_entraram;
end;
$$;

-- pg_cron roda em UTC. Recálculos pendentes primeiro, depois a varredura. Idempotente em db reset.
select cron.unschedule(jobid) from cron.job where jobname = 'varrer-suspeitas';
select cron.schedule('varrer-suspeitas', '*/15 * * * *',
  'select app.processar_recalculos_pendentes(); select app.varrer_suspeitas();');
