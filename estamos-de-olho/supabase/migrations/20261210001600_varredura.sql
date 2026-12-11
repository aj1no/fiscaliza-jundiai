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

-- Candidatos da varredura (sem travas): uma linha por conta e regra, em ordem de id de conta.
create function app.candidatos_varredura()
returns table (conta uuid, regra text, detalhe jsonb)
language sql stable
set search_path = public, pg_temp
as $$
  with contrib as materialized (
    select x.usuario_id, x.problema_id, x.t, pf.criado_em
      from (
        select r.usuario_id, r.problema_id, r.criado_em as t from public.relatos r
        union all
        select c.usuario_id, c.problema_id, c.criado_em from public.confirmacoes_resolucao c
      ) x
      join public.perfis pf on pf.id = x.usuario_id
     where app.conta_valida(x.usuario_id)
       and x.t >= app.agora() - make_interval(days => app.cfg('obs_janela_dias')::int)
       and (pf.liberada_em is null or x.t > pf.liberada_em)
  ),
  grupos as (
    select a.usuario_id as ua, b.usuario_id as ub,
           to_jsonb(array_agg(distinct a.problema_id::text order by a.problema_id::text)) as problemas
      from contrib a
      join contrib b
        on a.problema_id = b.problema_id and a.usuario_id < b.usuario_id
       and abs(extract(epoch from a.t - b.t)) < app.cfg('obs_grupo_minutos') * 60
     group by a.usuario_id, b.usuario_id
    having count(distinct a.problema_id) >= app.cfg('obs_grupo_problemas')::int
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
  -- por problema: contas criadas até obs_seq_minutos depois da âncora (inclusive)
  janela_criacao as (
    select p.problema_id, p.usuario_id as ancora, p.criado_em as ancora_criado,
           q.usuario_id as membro, q.t
      from primeira p
      join primeira q
        on q.problema_id = p.problema_id
       and q.criado_em >= p.criado_em
       and q.criado_em <= p.criado_em + make_interval(mins => app.cfg('obs_seq_minutos')::int)
  ),
  -- dentro de cada janela de criação, janela deslizante de 24 h sobre a primeira contribuição
  subconjuntos as (
    select r.problema_id, r.ancora, r.ancora_criado, r.t as inicio,
           array_agg(m.membro order by m.membro) as contas
      from janela_criacao r
      join janela_criacao m
        on m.problema_id = r.problema_id and m.ancora = r.ancora
       and m.t >= r.t and m.t <= r.t + interval '24 hours'
     group by r.problema_id, r.ancora, r.ancora_criado, r.t
    having count(*) >= app.cfg('obs_seq_contas')::int
  ),
  sequencia as (
    select distinct on (c, s.problema_id)
           c as conta, 'contas_em_sequencia' as regra,
           jsonb_build_object('contas', to_jsonb(s.contas), 'problema', s.problema_id) as detalhe
      from subconjuntos s, unnest(s.contas) as c
     order by c, s.problema_id, s.ancora_criado, s.inicio, s.ancora
  )
  select t.conta, t.regra, t.detalhe
    from (select * from grupinho union all select * from sequencia) t
   order by t.conta, t.regra
$$;

-- Aplica um candidato, a menos que a mesma regra já tenha sinal para a mesma conta e o mesmo
-- problema(s). Devolve true se a conta entrou em observação agora.
create function app.aplicar_candidato(p_candidato jsonb) returns boolean
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_chave text := case p_candidato->>'regra' when 'grupinho' then 'problemas' else 'problema' end;
begin
  if exists (select 1 from public.sinais_suspeita s
              where s.usuario_id = (p_candidato->>'conta')::uuid and s.regra = p_candidato->>'regra'
                and s.detalhe -> v_chave = p_candidato->'detalhe' -> v_chave) then
    return false;
  end if;
  return app.colocar_em_observacao((p_candidato->>'conta')::uuid, p_candidato->>'regra',
                                   p_candidato->'detalhe');
end;
$$;

-- Devolve quantas contas entraram em observação. Tudo na mesma transação (usado nos testes).
create function app.varrer_suspeitas() returns int
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_candidatos jsonb;
  v_c jsonb;
  v_entraram int := 0;
begin
  select coalesce(jsonb_agg(to_jsonb(c)), '[]') into v_candidatos from app.candidatos_varredura() c;
  for v_c in select e from jsonb_array_elements(v_candidatos) e loop
    if app.aplicar_candidato(v_c) then
      v_entraram := v_entraram + 1;
    end if;
  end loop;
  return v_entraram;
end;
$$;

-- Entrada do cron: mesma varredura, mas com um COMMIT por conta, para soltar as travas de
-- problemas a cada conta (nenhuma conta espera por travas de outra).
-- (sem SET search_path: um procedimento com SET não pode fazer COMMIT; tudo aqui é qualificado)
create procedure app.rodar_varredura()
language plpgsql
as $$
declare
  v_candidatos jsonb;
  v_c jsonb;
begin
  perform app.processar_recalculos_pendentes();
  commit;
  select coalesce(jsonb_agg(to_jsonb(c)), '[]') into v_candidatos from app.candidatos_varredura() c;
  for v_c in select e from jsonb_array_elements(v_candidatos) e loop
    perform app.aplicar_candidato(v_c);
    commit;
  end loop;
end;
$$;

-- pg_cron roda em UTC. Idempotente em db reset.
select cron.unschedule(jobid) from cron.job where jobname = 'varrer-suspeitas';
select cron.schedule('varrer-suspeitas', '*/15 * * * *', 'call app.rodar_varredura()');
