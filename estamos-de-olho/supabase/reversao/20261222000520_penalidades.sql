-- Reversão de migrations/20261222000520_penalidades.sql (não é migração: roda à mão ou por
-- scripts/admin-v1/reversao.mjs, só na pilha descartável). Devolve as funções antigas como eram e apaga as penalidades.
-- Perdem-se: as suspensões (as contas voltam a agir), os motivos e o que os banimentos em vigor derrubaram. Quem está banido continua
-- banido. A auditoria fica.

select cron.unschedule('encerrar-penalidades');
select cron.unschedule('revisar-banimentos');
drop function public.admin_penalidade_aplicar(uuid, text, int, text, uuid), public.admin_penalidade_reverter(bigint, text, int, uuid),
  public.admin_penalidades_listar(jsonb, int), public.admin_penalidade_detalhe(bigint);
drop function app.recalcular_problema(uuid);
alter function app.recalcular_problema_regra(uuid) rename to recalcular_problema;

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
  if v_perfil.excluido then
    raise exception 'conta_excluida';
  end if;
  if v_perfil.banido then
    raise exception 'conta_banida';
  end if;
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
     and exists (select 1 from public.perfis pf
                  where pf.id = p_usuario and pf.apelido is not null and not pf.em_observacao)
     and exists (select 1 from auth.users u
                  where u.id = p_usuario and u.email_confirmed_at is not null)
$function$;

CREATE OR REPLACE FUNCTION public.admin_banir(p_usuario uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'app', 'extensions', 'pg_temp'
AS $function$
declare
  v_problemas uuid[];
  v_problema uuid;
begin
  perform app.exigir_permissao('penalidades', 'w');
  if not exists (select 1 from public.perfis pf where pf.id = p_usuario) then
    raise exception 'nao_encontrado';
  end if;
  -- problemas primeiro (por id), depois a conta; a mesma lista é usada depois
  select coalesce(array_agg(t order by t), '{}') into v_problemas from app.problemas_tocados(p_usuario) t;
  foreach v_problema in array v_problemas loop
    perform 1 from public.problemas pr where pr.id = v_problema for update;
  end loop;
  update public.perfis set banido = true, em_observacao = false, recalculo_pendente = false
   where id = p_usuario;
  delete from public.pontos_lancamentos where usuario_id = p_usuario;
  foreach v_problema in array v_problemas loop
    perform app.recalcular_problema(v_problema);
  end loop;
  perform app.auditar(gen_random_uuid(), 'banimento', 'penalidades', 'conta', p_usuario::text, null, null,
                      jsonb_build_object('banido', true, 'problemas', cardinality(v_problemas)), p_motivo => null,
                      p_contexto => jsonb_build_object('origem', 'funcao_antiga', 'funcao', 'admin_banir', 'rotulo', 'Conta banida'));
end;
$function$;

CREATE OR REPLACE FUNCTION app.expirar_pendentes()
 RETURNS integer
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_n int;
begin
  with exp as (
    update public.problemas
       set status = 'expirado', em_analise = false, analise_motivo = null
     where status = 'pendente'
       and criado_em < app.agora() - make_interval(days => app.cfg('dias_expirar_pendente')::int)
    returning id, ciclo_atual
  ), ev as (
    insert into public.eventos (problema_id, ciclo, tipo, criado_em)
    select id, ciclo_atual, 'expirado', app.agora() from exp
  )
  select count(*)::int into v_n from exp;
  return v_n;
end;
$function$;
drop trigger penalidade_conta_excluida on public.perfis;
drop function app.penalidade_json(app.penalidades), app.aplicar_penalidade(uuid, text, int, text, uuid), app.penalidade_origem(uuid),
  app.encerrar_penalidades(), app.encerrar_penalidade(bigint), app.penalidade_conta_excluida(), app.revisar_banimentos(),
  app.restaurar_problema(uuid, uuid, timestamptz), app.reavaliar_problema(uuid), app.reabrir_em(uuid, timestamptz),
  app.queda_relato_novo(app.penalidade_quedas), app.relato_novo(uuid, int, timestamptz), app.valia_em(uuid, timestamptz), app.queda_refeita(app.penalidade_quedas), app.queda_outra_causa(app.penalidade_quedas),
  app.queda_vale(app.penalidade_quedas, boolean), app.conta_valida_sem_banimento(uuid), app.problema_tem_banida(uuid), app.conta_pode_agir(uuid), app.exigir_sem_sancao(uuid), app.penalidade_ativa(uuid);
drop index public.pontos_lancamentos_problema;
drop index public.eventos_problema;
drop table app.penalidade_pontos;
drop table app.penalidade_quedas;
drop table app.penalidades;
