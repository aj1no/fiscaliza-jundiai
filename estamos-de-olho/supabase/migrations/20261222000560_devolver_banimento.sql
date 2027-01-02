-- Painel administrativo (lote 05, parte C3): a conta banida por engano que se excluiu. Nada recria a conta nem lhe devolve
-- algo: a ação devolve às outras pessoas os pontos e as ocorrências que caíram com aquele banimento (aprovado em 24/12/2026).
-- O que caiu já ficava guardado depois da exclusão (0520), sem os pontos da própria conta. Nada novo passa a ser guardado dela.
-- A lógica é a da reversão, separada em travar e desfazer, que as duas ações usam.
-- D9: nenhuma resposta diz de quem era a conta, qual é a penalidade, quando ela foi aplicada, nem que outras ocorrências são do
-- mesmo banimento. Por isso não há lista das ocorrências à espera, e o código e o estado de cada caso são outros em cada ocorrência.
-- Reversão: supabase/reversao/20261222000560_devolver_banimento.sql.

-- Só para o código que a tela recebe, diferente em cada ocorrência. Nunca sai em resposta nenhuma.
alter table app.penalidades add column caso uuid not null default gen_random_uuid();

-- ===== o que as duas reversões dividem =====
-- Trava na ordem da 0520 (a penalidade da conta, as ocorrências por id e a conta) e confere que ela ainda está em aberto.
-- p_excluida: a conta tem de existir (reversão) ou já ter sido excluída (devolução). Devolve as ocorrências travadas.
create function app.travar_penalidade(p_penalidade bigint, p_versao int, p_excluida boolean) returns uuid[]
language plpgsql
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_usuario uuid;
  v_tipo text;
  v_p app.penalidades;
  v_problemas uuid[] := '{}';
  v_problema uuid;
begin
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
  perform 1 from public.perfis pf where pf.id = v_usuario and pf.excluido = p_excluida for no key update;
  if not found then
    raise exception 'nao_encontrado';
  end if;
  -- quem foi punido e depois entrou na equipe não desfaz a própria punição
  if v_usuario = auth.uid() then
    raise exception 'alvo_da_equipe';
  end if;
  select * into v_p from app.penalidades p where p.id = p_penalidade for update;
  if v_p.encerrada_em is not null or v_p.termina_em <= app.agora() or v_p.versao is distinct from p_versao then
    raise exception 'penalidade_mudou';
  end if;
  if v_problemas is distinct from (select coalesce(array_agg(t order by t), '{}') from app.problemas_tocados(v_usuario) t where v_tipo = 'banimento') then
    raise exception 'estado_mudou';
  end if;
  return v_problemas;
end;
$$;

-- Encerra a penalidade já travada e, no banimento, restaura as ocorrências. Devolve quantas mudaram de situação.
create function app.desfazer_penalidade(p_penalidade bigint, p_motivo text, p_problemas uuid[]) returns int
language plpgsql
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_p app.penalidades;
  v_problema uuid;
  v_situacoes jsonb;
  v_mudaram int;
begin
  update app.penalidades set revertida_em = app.agora(), revertida_por = auth.uid(), motivo_reversao = p_motivo,
                             encerrada_em = app.agora(), encerrada_motivo = 'revertida', versao = versao + 1
   where id = p_penalidade returning * into v_p;
  if v_p.tipo <> 'banimento' then
    return 0;
  end if;
  select jsonb_object_agg(pr.id, app.situacao_painel(pr)) into v_situacoes from public.problemas pr where pr.id = any (p_problemas);
  update public.perfis set banido = false, em_observacao = v_p.observacao_antes,
                           observacao_desde = case when v_p.observacao_antes then v_p.observacao_desde_antes else observacao_desde end
   where id = v_p.usuario_id;
  foreach v_problema in array p_problemas loop
    perform app.restaurar_problema(v_problema, v_p.usuario_id, v_p.inicio);
  end loop;
  select count(*) into v_mudaram from public.problemas pr where pr.id = any (p_problemas) and app.situacao_painel(pr) <> v_situacoes->>pr.id::text;
  return v_mudaram;
end;
$$;

-- O mesmo contrato, as mesmas recusas e a mesma auditoria da 0520.
create or replace function public.admin_penalidade_reverter(p_penalidade bigint, p_motivo text, p_versao int, p_operacao uuid) returns jsonb
language plpgsql security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_motivo text;
  v_pedido jsonb;
  v_res jsonb;
  v_problemas uuid[];
  v_mudaram int;
  v_p app.penalidades;
begin
  perform app.exigir_permissao('penalidades', 'w');
  v_motivo := app.exigir_motivo(p_motivo);
  v_pedido := jsonb_build_object('penalidade', p_penalidade, 'motivo', v_motivo, 'versao', p_versao);
  v_res := app.decisao_repetida(p_operacao, 'penalidade_reverter', v_pedido);
  if v_res is not null then
    return v_res;
  end if;
  v_problemas := app.travar_penalidade(p_penalidade, p_versao, false);
  v_mudaram := app.desfazer_penalidade(p_penalidade, v_motivo, v_problemas);
  select * into v_p from app.penalidades p where p.id = p_penalidade;

  v_res := jsonb_build_object('penalidade_id', p_penalidade, 'conta_id', v_p.usuario_id, 'tipo', v_p.tipo, 'revertida_em', v_p.revertida_em, 'agora', v_p.revertida_em,
                              'versao', v_p.versao, 'em_observacao', (select pf.em_observacao from public.perfis pf where pf.id = v_p.usuario_id), 'problemas_mudaram', v_mudaram);
  perform app.auditar(p_operacao, 'reversao', 'penalidades', 'conta', v_p.usuario_id::text, null,
                      jsonb_strip_nulls(jsonb_build_object('banido', v_p.tipo = 'banimento', 'tipo', v_p.tipo, 'dias', v_p.dias, 'termina_em', v_p.termina_em)),
                      jsonb_strip_nulls(jsonb_build_object('banido', false, 'em_observacao', v_res->'em_observacao',
                                                           'problemas_mudaram', case when v_p.tipo = 'banimento' then v_mudaram end)), v_motivo,
                      jsonb_build_object('origem', 'painel', 'rotulo', case v_p.tipo when 'suspensao' then 'Suspensão revertida' else 'Banimento revertido' end, 'penalidade_id', p_penalidade));
  perform app.operacao_concluir(p_operacao, 'penalidade_reverter', jsonb_build_object('pedido', md5(v_pedido::text), 'resultado', v_res));
  return v_res;
end;
$$;

-- ===== o que há a devolver =====
-- As quedas guardadas em que uma conta banida e já excluída contava, e que ninguém decidiu depois. p_problema nulo: todas.
-- Quem já estava em observação antes do banimento não contava, nem a resposta de quem foi perguntado sobre uma publicação feita só por relatos.
create function app.devolucao_quedas(p_problema uuid default null, p_penalidade bigint default null)
returns table (penalidade_id bigint, queda_id bigint, problema_id uuid, parte text)
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  select distinct p.id, q.id, q.problema_id, q.parte
    from app.penalidades p
    join public.perfis pf on pf.id = p.usuario_id and pf.excluido
   cross join lateral (select r.problema_id, 'publicacao' as parte, 1 as ciclo, false as por_resposta from public.relatos r where r.usuario_id = p.usuario_id and r.ciclo = 1
                       union
                       select s.problema_id, 'publicacao', 1, true from public.sorteios s
                        where s.usuario_id = p.usuario_id and s.ciclo = 1 and s.tipo = 'publicar' and s.sorteada and s.resposta in ('sim', 'nao')
                       union
                       select c.problema_id, 'resolucao', c.ciclo, false from public.confirmacoes_resolucao c where c.usuario_id = p.usuario_id and c.zerada_em is null) v
    join app.penalidade_quedas q on q.problema_id = v.problema_id and q.parte = v.parte and q.ciclo = v.ciclo and (not v.por_resposta or q.sorteio_limiar is not null)
   where p.tipo = 'banimento' and p.encerrada_em is null and not p.observacao_antes and app.queda_outra_causa(q) is not true
     and (p_problema is null or q.problema_id = p_problema) and (p_penalidade is null or p.id = p_penalidade)
$$;

-- O código do caso nesta ocorrência. Não serve em outra nem leva à penalidade.
create function app.devolucao_caso(p_problema uuid, p_caso uuid) returns uuid
language sql immutable
as $$
  select md5(p_problema::text || p_caso::text)::uuid
$$;

-- Muda quando muda, em qualquer ocorrência que caiu com o banimento, a situação dela, quem contribuiu, o que foi ocultado ou quem
-- está banido ou em observação. Nulo sem nada a devolver aqui. É outro em cada ocorrência: igual, ligaria as do mesmo banimento.
create function app.devolucao_estado(p_problema uuid, p_penalidade bigint) returns text
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  select case when bool_or(d.problema_id = p_problema) then
           md5(p_problema::text || (select p.caso::text || p.versao from app.penalidades p where p.id = p_penalidade)
               || string_agg(concat_ws(' ', d.queda_id, pr.status, pr.ciclo_atual, pr.em_analise, app.instante_texto(pr.analise_recusada_em),
                                       app.instante_texto(pr.verificacao_zerada_em), c.n, r.n, r.ocultos, k.n, s.n, f.n), ',' order by d.queda_id)) end
    from app.devolucao_quedas(null, p_penalidade) d
    join public.problemas pr on pr.id = d.problema_id
   cross join lateral (select count(*) as n from app.penalidade_pontos x join public.perfis pf on pf.id = x.usuario_id and not pf.excluido where x.queda_id = d.queda_id) c
   cross join lateral (select count(*) as n, count(*) filter (where x.oculto) as ocultos from public.relatos x where x.problema_id = pr.id) r
   cross join lateral (select count(*) as n from public.confirmacoes_resolucao x where x.problema_id = pr.id and x.zerada_em is null) k
   cross join lateral (select count(*) as n from public.sorteios x where x.problema_id = pr.id and x.sorteada and x.resposta is not null) s
   cross join lateral (select count(*) as n from public.perfis pf where (pf.banido or pf.em_observacao) and pf.id in
                         (select x.usuario_id from public.relatos x where x.problema_id = pr.id
                          union all select x.usuario_id from public.confirmacoes_resolucao x where x.problema_id = pr.id
                          union all select x.usuario_id from public.sorteios x where x.problema_id = pr.id and x.sorteada and x.resposta is not null)) f
$$;

-- A ficha da ocorrência: os casos dela, sem dizer de quem era a conta. pessoas e pontos são das outras pessoas e só daqui;
-- outras, se o mesmo banimento derrubou mais ocorrências; outro_banimento, se há mais uma conta banida nesta, que pode mantê-la fora.
create function public.admin_devolucao_ocorrencia(p_problema uuid) returns jsonb
language plpgsql stable security definer
set search_path = public, app, extensions, pg_temp
as $$
begin
  perform app.exigir_permissao('penalidades', 'r');
  if not exists (select 1 from public.problemas pr where pr.id = p_problema) then
    raise exception 'nao_encontrado';
  end if;
  return jsonb_build_object(
    'pode_devolver', app.membro_tem('penalidades', 'w'),
    'casos', (
      with d as materialized (select * from app.devolucao_quedas(p_problema)),
      c as (select d.penalidade_id, bool_or(d.parte = 'publicacao') as publicacao, bool_or(d.parte = 'resolucao') as conserto, array_agg(d.queda_id) as quedas
              from d group by d.penalidade_id)
      select coalesce(jsonb_agg(jsonb_build_object(
               'caso', app.devolucao_caso(p_problema, p.caso), 'estado', app.devolucao_estado(p_problema, p.id),
               'publicacao', c.publicacao, 'conserto', c.conserto,
               'pessoas', x.pessoas, 'pontos', x.pontos,
               'outras', exists (select 1 from app.devolucao_quedas(null, p.id) o where o.problema_id <> p_problema),
               'outro_banimento', exists (select 1 from public.perfis pf where pf.banido and pf.id <> p.usuario_id and pf.id in
                                            (select r.usuario_id from public.relatos r where r.problema_id = p_problema
                                             union all select k.usuario_id from public.confirmacoes_resolucao k where k.problema_id = p_problema
                                             union all select s.usuario_id from public.sorteios s where s.problema_id = p_problema and s.sorteada and s.resposta is not null)))
             order by app.devolucao_caso(p_problema, p.caso)), '[]'::jsonb) -- e não pela ordem dos banimentos
        from c join app.penalidades p on p.id = c.penalidade_id
       cross join lateral (select count(distinct l.usuario_id) as pessoas, coalesce(sum(l.pontos), 0) as pontos
                             from app.penalidade_pontos l join public.perfis pf on pf.id = l.usuario_id and not pf.excluido where l.queda_id = any (c.quedas)) x));
end;
$$;

-- ===== devolver =====
-- O que distingue um ponto de outro, como nos índices únicos da tabela: relato e pioneiro são um por ocorrência; os demais, um por ciclo.
create function app.devolucao_ponto(l public.pontos_lancamentos) returns text
language sql immutable
as $$
  select concat_ws(' ', l.usuario_id, l.problema_id, l.tipo, case when l.tipo not in ('relato', 'pioneiro') then l.ciclo end)
$$;

-- p_caso e p_estado vêm de admin_devolucao_ocorrencia. Desfaz o banimento inteiro, uma vez só: as outras ocorrências dele também.
-- A resposta e a auditoria falam só da ocorrência em que a pessoa estava, e do total.
create function public.admin_devolver_banimento(p_problema uuid, p_caso uuid, p_motivo text, p_estado text, p_operacao uuid) returns jsonb
language plpgsql security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_motivo text;
  v_pedido jsonb;
  v_res jsonb;
  v_p app.penalidades;
  v_problemas uuid[];
  v_antes jsonb;
  v_tinham text[];
  v_situacao text;
  v_protocolo bigint;
  v_mudaram int;
  v_pessoas int;
  v_pontos int;
begin
  perform app.exigir_permissao('penalidades', 'w');
  v_motivo := app.exigir_motivo(p_motivo);
  v_pedido := jsonb_build_object('problema', p_problema, 'caso', p_caso, 'motivo', v_motivo, 'estado', p_estado);
  v_res := app.decisao_repetida(p_operacao, 'banimento_devolver', v_pedido);
  if v_res is not null then
    return v_res;
  end if;
  select p.* into v_p from app.penalidades p join public.perfis pf on pf.id = p.usuario_id and pf.excluido
   where p.tipo = 'banimento' and app.devolucao_caso(p_problema, p.caso) = p_caso and p_problema in (select app.problemas_tocados(p.usuario_id));
  if not found then
    raise exception 'nao_encontrado';
  end if;
  begin
    v_problemas := app.travar_penalidade(v_p.id, v_p.versao, true);
  exception when raise_exception then
    -- quem decide aqui não vê a penalidade: para essa pessoa, é o caso que mudou
    if sqlerrm = 'penalidade_mudou' then
      raise exception 'estado_mudou';
    end if;
    raise;
  end;
  if app.devolucao_estado(p_problema, v_p.id) is distinct from p_estado or p_estado is null then
    raise exception 'estado_mudou';
  end if;

  select pr.protocolo, app.situacao_painel(pr) into v_protocolo, v_situacao from public.problemas pr where pr.id = p_problema;
  select coalesce(jsonb_object_agg(x.usuario_id, x.n), '{}'::jsonb) into v_antes
    from (select l.usuario_id, sum(l.pontos) as n from public.pontos_lancamentos l where l.problema_id = any (v_problemas) group by 1) x;
  select coalesce(array_agg(app.devolucao_ponto(l)), '{}') into v_tinham from public.pontos_lancamentos l where l.problema_id = any (v_problemas);
  v_mudaram := app.desfazer_penalidade(v_p.id, v_motivo, v_problemas);
  -- A regra de sempre dá pontos a quem contribuiu, também a uma conta excluída: aqui, nenhuma fica com um ponto que não tinha.
  -- v_tinham é de todo mundo, e não só de quem já tinha saído, porque alguém pode se excluir no meio disto. É pelo ponto, e não
  -- pelo id: numa ocorrência publicada de novo, a restauração troca o ponto dado no meio pelo original, que tem outro id.
  delete from public.pontos_lancamentos l using public.perfis pf
   where pf.id = l.usuario_id and pf.excluido and l.problema_id = any (v_problemas) and app.devolucao_ponto(l) not in (select unnest(v_tinham));
  select count(*), coalesce(sum(x.n), 0) into v_pessoas, v_pontos
    from (select l.usuario_id, sum(l.pontos) - coalesce((v_antes->>l.usuario_id::text)::int, 0) as n
            from public.pontos_lancamentos l join public.perfis pf on pf.id = l.usuario_id and not pf.excluido
           where l.problema_id = any (v_problemas) group by 1) x
   where x.n > 0;

  v_res := jsonb_build_object('protocolo', v_protocolo, 'situacao_antes', v_situacao, 'situacao', (select app.situacao_painel(pr) from public.problemas pr where pr.id = p_problema),
                              'ocorrencias_mudaram', v_mudaram, 'pessoas', v_pessoas, 'pontos', v_pontos, 'agora', app.agora());
  perform app.auditar(p_operacao, 'reversao', 'penalidades', 'problema', p_problema::text, v_protocolo, jsonb_build_object('situacao', v_situacao),
                      v_res - array['protocolo', 'situacao_antes', 'agora'], v_motivo, '{"origem":"painel","rotulo":"Devolução aos moradores"}');
  perform app.operacao_concluir(p_operacao, 'banimento_devolver', jsonb_build_object('pedido', md5(v_pedido::text), 'resultado', v_res));
  return v_res;
end;
$$;

revoke all on function app.travar_penalidade(bigint, int, boolean), app.desfazer_penalidade(bigint, text, uuid[]), app.devolucao_quedas(uuid, bigint),
  app.devolucao_caso(uuid, uuid), app.devolucao_estado(uuid, bigint), app.devolucao_ponto(public.pontos_lancamentos) from public, anon, authenticated;
revoke all on function public.admin_devolucao_ocorrencia(uuid), public.admin_devolver_banimento(uuid, uuid, text, text, uuid) from public, anon;
grant execute on function public.admin_devolucao_ocorrencia(uuid), public.admin_devolver_banimento(uuid, uuid, text, text, uuid) to authenticated;
