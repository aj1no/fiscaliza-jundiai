-- Reversão de migrations/20261222000560_devolver_banimento.sql (não é migração: roda à mão ou por
-- scripts/admin-v1/reversao.mjs, só na pilha descartável). As devoluções já feitas ficam como estão; o que ainda não foi
-- devolvido continua guardado. A reversão de penalidades volta ao corpo da 0520.

drop function public.admin_devolver_banimento(uuid, uuid, text, text, uuid), public.admin_devolucao_ocorrencia(uuid);
drop function app.devolucao_estado(uuid, bigint), app.devolucao_caso(uuid, uuid), app.devolucao_quedas(uuid, bigint),
  app.devolucao_ponto(public.pontos_lancamentos);

create or replace function public.admin_penalidade_reverter(p_penalidade bigint, p_motivo text, p_versao int, p_operacao uuid) returns jsonb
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

drop function app.desfazer_penalidade(bigint, text, uuid[]), app.travar_penalidade(bigint, int, boolean);
alter table app.penalidades drop column caso;
