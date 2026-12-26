-- Painel administrativo (lote 05): deslocamento atípico (D3, D16). Só relatos e confirmações de conserto, que tiveram a
-- presença conferida; nunca apoios nem perguntas sorteadas, e nada novo é coletado. O alerta entra na fila de contas e
-- não restringe ninguém: não chama app.colocar_em_observacao nem aplica penalidade.
-- As ações do cidadão só anotam a conta em app.deslocamentos_pendentes; a conta é feita pelo cron, a cada 5 minutos.
-- O histórico anterior a esta migração só é avaliado quando a conta agir de novo.
-- Reversão: supabase/reversao/20261222000530_deslocamentos.sql.

alter table public.sinais_suspeita drop constraint sinais_suspeita_regra_check;
alter table public.sinais_suspeita add constraint sinais_suspeita_regra_check
  check (regra in ('rajada', 'confirmacao_em_massa', 'grupinho', 'contas_em_sequencia', 'problema_falso', 'decisao_equipe', 'deslocamento'));
-- um sinal por trecho, para sempre: o já revisado não volta
create unique index sinais_deslocamento_unico on public.sinais_suspeita (usuario_id, (detalhe->>'de_evento'), (detalhe->>'ate_evento'))
  where regra = 'deslocamento';

-- ===== a conta do contrato =====
-- metros × 0,06 / (minutos + 1): km/h em linha reta, com um minuto de margem porque os horários aparecem sem segundos.
create function app.deslocamento_kmh(p_metros numeric, p_minutos int) returns numeric
language sql immutable
as $$
  select p_metros * 0.06 / (p_minutos + 1)
$$;

create function app.deslocamento_atipico(p_metros numeric, p_minutos int) returns boolean
language sql immutable
as $$
  select p_metros * 0.06 / (p_minutos + 1) > 120
$$;

create function app.eventos_da_conta(p_usuario uuid, p_de timestamptz, p_ate timestamptz)
returns table (evento text, tipo text, problema_id uuid, protocolo bigint, categoria public.categoria, bairro text, ponto geography, criado_em timestamptz)
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  select x.evento, x.tipo, pr.id, pr.protocolo, pr.categoria, b.nome, coalesce(x.ponto, pr.ponto), x.criado_em
    from (select 'relato:' || r.id as evento, 'relato' as tipo, r.problema_id, r.ponto, r.criado_em
            from public.relatos r where r.usuario_id = p_usuario and r.criado_em >= p_de and r.criado_em < p_ate
          union all
          select 'confirmacao:' || c.id, 'confirmacao', c.problema_id, null, c.criado_em
            from public.confirmacoes_resolucao c where c.usuario_id = p_usuario and c.criado_em >= p_de and c.criado_em < p_ate) x
    join public.problemas pr on pr.id = x.problema_id
    left join public.bairros b on b.id = pr.bairro_id
   order by x.criado_em, x.evento
$$;

-- Pares seguidos, também de um dia para o outro. Refeitos a cada leitura: um evento atrasado muda os vizinhos dele.
create function app.trechos(p_usuario uuid, p_de timestamptz, p_ate timestamptz)
returns table (de_evento text, ate_evento text, metros numeric, minutos int, kmh_margem numeric, alerta boolean)
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  select p.de, p.evento, p.metros, p.minutos, app.deslocamento_kmh(p.metros, p.minutos), app.deslocamento_atipico(p.metros, p.minutos)
    from (select e.evento, e.criado_em, lag(e.evento) over w as de, ST_Distance(lag(e.ponto) over w, e.ponto)::numeric as metros,
                 (abs(extract(epoch from date_trunc('minute', e.criado_em) - date_trunc('minute', lag(e.criado_em) over w))) / 60)::int as minutos
            from app.eventos_da_conta(p_usuario, p_de, p_ate) e
          window w as (order by e.criado_em, e.evento)) p
   where p.de is not null
   order by p.criado_em, p.evento
$$;

-- ===== do evento ao sinal =====
-- Sem chave única nem referência: gravar aqui nunca espera outra transação.
create table app.deslocamentos_pendentes (
  id bigint generated always as identity primary key,
  usuario_id uuid not null
);
alter table app.deslocamentos_pendentes enable row level security;
revoke all on app.deslocamentos_pendentes from public, anon, authenticated;

create function app.enfileirar_deslocamento() returns trigger
language plpgsql security definer
set search_path = public, app, extensions, pg_temp
as $$
begin
  insert into app.deslocamentos_pendentes (usuario_id) select distinct l.usuario_id from linhas l;
  return null;
exception when others then
  -- o relato vale mais que o sinal: a conta será avaliada na próxima ação dela
  return null;
end;
$$;
create trigger enfileirar_deslocamento after insert on public.relatos
  referencing new table as linhas for each statement execute function app.enfileirar_deslocamento();
create trigger enfileirar_deslocamento after insert on public.confirmacoes_resolucao
  referencing new table as linhas for each statement execute function app.enfileirar_deslocamento();

-- Quem deixa de estar banido volta a ser avaliado: enquanto esteve, não foi.
create function app.enfileirar_deslocamento_revertida() returns trigger
language plpgsql security definer
set search_path = public, app, extensions, pg_temp
as $$
begin
  insert into app.deslocamentos_pendentes (usuario_id) values (new.id);
  return null;
end;
$$;
create trigger enfileirar_deslocamento_revertida after update of banido on public.perfis
  for each row when (old.banido and not new.banido) execute function app.enfileirar_deslocamento_revertida();

-- Grava os trechos em alerta do último ano que ainda não têm sinal, e tira o sinal sem revisão cujo par um evento atrasado
-- desfez. A conta fica travada antes de tirar, como nas decisões da equipe, para não apagar um sinal sendo decidido. Fica de fora o que terminou antes da última
-- liberação da conta, como na varredura das outras regras.
create function app.avaliar_deslocamentos(p_usuario uuid) returns int
language plpgsql
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_liberada timestamptz;
  v_de timestamptz := app.agora() - interval '365 days';
  v_velhos uuid[];
  v_n int;
begin
  select coalesce(pf.liberada_em, '-infinity') into v_liberada from public.perfis pf where pf.id = p_usuario and not pf.excluido and not pf.banido;
  if not found then
    return 0;
  end if;
  select array_agg(s.id) into v_velhos from public.sinais_suspeita s
   where s.usuario_id = p_usuario and s.regra = 'deslocamento'
     and (select count(*) from app.eventos_da_conta(p_usuario, v_de, 'infinity') e where e.evento in (s.detalhe->>'de_evento', s.detalhe->>'ate_evento')) = 2
     and not exists (select 1 from app.trechos(p_usuario, v_de, 'infinity') t where t.alerta and t.de_evento = s.detalhe->>'de_evento' and t.ate_evento = s.detalhe->>'ate_evento');
  if v_velhos is not null then
    perform 1 from public.perfis pf where pf.id = p_usuario for no key update;
    delete from public.sinais_suspeita s where s.id = any (v_velhos) and not exists (select 1 from app.sinais_revisao v where v.sinal_id = s.id);
  end if;
  insert into public.sinais_suspeita (usuario_id, regra, detalhe, criado_em)
  select p_usuario, 'deslocamento', jsonb_build_object('de_evento', t.de_evento, 'ate_evento', t.ate_evento, 'metros', round(t.metros), 'minutos', t.minutos), app.agora()
    from app.trechos(p_usuario, v_de, 'infinity') t
    join app.eventos_da_conta(p_usuario, v_de, 'infinity') e on e.evento = t.ate_evento
   where t.alerta and e.criado_em > v_liberada
  on conflict do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

-- O cron. Até 500 contas por vez, em ordem; uma conta com defeito não segura as outras e volta para o fim da fila.
create function app.varrer_deslocamentos() returns int
language plpgsql
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_contas uuid[];
  v_conta uuid;
  v_n int := 0;
begin
  select coalesce(array_agg(distinct x.usuario_id order by x.usuario_id), '{}') into v_contas
    from (select p.usuario_id from app.deslocamentos_pendentes p group by 1 order by min(p.id) limit 500) x;
  -- sai da fila antes da leitura: o que chegar depois deixa linha nova
  delete from app.deslocamentos_pendentes p where p.id in
    (select q.id from app.deslocamentos_pendentes q where q.usuario_id = any (v_contas) for update skip locked);
  foreach v_conta in array v_contas loop
    begin
      v_n := v_n + app.avaliar_deslocamentos(v_conta);
    exception when others then
      raise warning 'deslocamentos: uma conta não pôde ser avaliada (%)', sqlstate;
      insert into app.deslocamentos_pendentes (usuario_id) values (v_conta);
    end;
  end loop;
  return v_n;
end;
$$;
select cron.schedule('varrer-deslocamentos', '*/5 * * * *', 'select app.varrer_deslocamentos()');

-- ===== leituras (moderação R, registradas na auditoria) =====
-- A conta como o painel a mostra. A penalidade em vigor vem sem o motivo, que é da área Penalidades. Nulo se excluída.
create function app.conta_do_painel(p_usuario uuid) returns jsonb
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  select jsonb_build_object('conta_id', pf.id, 'apelido', pf.apelido, 'criada_em', pf.criado_em, 'em_observacao', pf.em_observacao, 'banida', pf.banido,
                            'da_equipe', app.conta_da_equipe(pf.id),
                            'penalidade', (select jsonb_build_object('tipo', p.tipo, 'termina_em', p.termina_em) from app.penalidade_ativa(pf.id) p where p.id is not null))
    from public.perfis pf where pf.id = p_usuario and not pf.excluido
$$;

create function app.dia_local(p timestamptz) returns date
language sql immutable
as $$
  select (p at time zone 'America/Sao_Paulo')::date
$$;

-- p_grupo: tudo (com "Eu também vi", que tem hora e não tem ponto), relatos, confirmacoes ou alerta (os eventos dos
-- trechos em alerta). Os 500 mais recentes; total diz quantos há. alertas: os trechos em alerta, com o dia em que terminam.
create function public.admin_conta_atividade(p_usuario uuid, p_grupo text, p_dias int default 365) returns jsonb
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

-- Os trechos que terminam no dia (de Jundiaí). O evento anterior ao primeiro do dia entra em pontos com do_dia falso, para
-- o par que cruza a meia-noite não sumir. kmh: a média teórica sem a margem, nula no mesmo minuto. incerteza_m: cada ponta
-- pode errar o raio de presença mais o GPS.
create function public.admin_conta_trechos(p_usuario uuid, p_dia date) returns jsonb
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

revoke all on function app.deslocamento_kmh(numeric, int), app.deslocamento_atipico(numeric, int), app.eventos_da_conta(uuid, timestamptz, timestamptz),
  app.trechos(uuid, timestamptz, timestamptz), app.enfileirar_deslocamento(), app.enfileirar_deslocamento_revertida(), app.avaliar_deslocamentos(uuid), app.varrer_deslocamentos(),
  app.conta_do_painel(uuid), app.dia_local(timestamptz) from public, anon, authenticated;
revoke all on function public.admin_conta_atividade(uuid, text, int), public.admin_conta_trechos(uuid, date) from public, anon;
grant execute on function public.admin_conta_atividade(uuid, text, int), public.admin_conta_trechos(uuid, date) to authenticated;
