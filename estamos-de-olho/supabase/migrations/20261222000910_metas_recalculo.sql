-- Painel administrativo (lote 09): mudar as metas dos emblemas não recalcula mais todo mundo no commit de quem salvou. O
-- salvamento cria um recálculo, e o cron o faz em lotes curtos, com progresso e retomada (D18 a). Os níveis seguem a meta nova
-- para cima e para baixo, e nível ganho pela mudança de meta não abre festa.
-- Reversão: supabase/reversao/20261222000910_metas_recalculo.sql.

-- ===== recálculos =====
-- Vale o mais novo sem concluido_em; salvar de novo cria outro, desde o começo, e o anterior vira 'substituido'. Não há dono nem
-- prazo: 'rodando' quer dizer que já houve lote. Quem segura o trabalho é a trava da linha, que cai com a sessão; por isso uma
-- queda no meio perde só o lote em curso, e o minuto seguinte continua do cursor.
-- falhou: três lotes seguidos com erro. Continua sendo tentado a cada minuto e volta a 'rodando' sozinho. A conta que falha não é
-- pulada: 'concluido' quer dizer que todas foram conferidas.
create table app.recalculos_metas (
  id bigint generated always as identity primary key,
  versao int not null references app.config_versoes (versao),
  estado text not null default 'pendente' check (estado in ('pendente', 'rodando', 'concluido', 'falhou', 'substituido')),
  total int, -- contas a conferir; nulo só até o primeiro lote, mesmo que ele falhe
  feitos int not null default 0,
  cursor uuid, -- a última conta conferida
  tentativas int not null default 0,
  erro text, -- só o código do banco
  erro_conta uuid, -- a conta em que o lote parou; fica só aqui, nenhuma RPC a mostra
  criado_em timestamptz not null default app.agora(),
  iniciado_em timestamptz,
  atualizado_em timestamptz,
  concluido_em timestamptz,
  check ((concluido_em is not null) = (estado in ('concluido', 'substituido')))
);
create index recalculos_metas_ativo on app.recalculos_metas (id) where concluido_em is null;
alter table app.recalculos_metas enable row level security;
revoke all on app.recalculos_metas from public, anon, authenticated;

create function app.recalculo_ativo() returns app.recalculos_metas
language sql stable
set search_path = public, app, extensions, pg_temp
as $$ select r from app.recalculos_metas r where r.concluido_em is null order by r.id desc limit 1 $$;

create or replace function app.metas_mudaram(p_versao int) returns bigint
language sql volatile
set search_path = public, app, extensions, pg_temp
as $$ insert into app.recalculos_metas (versao) values (p_versao) returning id $$;

-- ===== gatilho =====
-- O painel avisa (app.metas_em_lotes) que o recálculo vai em lotes. Uma mudança feita direto no banco continua recalculando no
-- commit, como nos testes 37 e 39. app.especialidades o painel não muda: o gatilho dela fica como estava.
drop trigger emblemas_metas on app.metas_especialidades;
create trigger emblemas_metas after insert or update or delete or truncate on app.metas_especialidades
  for each statement when (coalesce(current_setting('app.metas_em_lotes', true), '') <> '1')
  execute function app.gat_emblemas_todos();

-- ===== recálculo de uma pessoa =====
-- O nível que a pessoa teria sem o que ganhou de p_antes_de em diante, com as metas de hoje. Sem o mínimo da regra antiga, que
-- não depende de meta.
create function app.nivel_antes_de(p_usuario uuid, p_codigo text, p_antes_de timestamptz) returns int
language sql stable
set search_path = public, app, extensions, pg_temp
as $$
  with g as (
    select count(*) as total,
           count(distinct case when p_codigo = 'fiscal_do_bairro' then c.categoria::text else app.semana_local(c.data)::text end) as variedade
      from app.contribuicoes c
     where c.usuario_id = p_usuario and c.codigo = p_codigo
       and exists (select 1 from public.pontos_lancamentos l
                    where l.usuario_id = p_usuario and l.problema_id = c.problema_id and l.criado_em < p_antes_de
                      and l.tipo = case p_codigo when 'pioneiro' then 'pioneiro' when 'confirmador' then 'confirmacao' else 'relato' end
                      -- a confirmação estornada não vale, como em app.contribuicoes
                      and not (l.tipo = 'confirmacao' and exists (select 1 from public.pontos_lancamentos x
                                 where x.usuario_id = l.usuario_id and x.problema_id = l.problema_id and x.ciclo = l.ciclo and x.tipo = 'estorno_confirmacao')))
     group by case when p_codigo = 'fiscal_do_bairro' then c.bairro_id else 0 end
  )
  select coalesce(max((select coalesce(min(m.nivel) filter (where not (g.total >= m.quantidade and g.variedade >= m.variedade)) - 1, max(m.nivel))
                         from app.metas_especialidades m where m.codigo = p_codigo)), 0)::int
    from g
$$;

-- Refaz os níveis guardados. Quem chama já tem a trava emblemas_nivel da pessoa. Se há um recálculo que ainda não passou por
-- ela, o que ganha pela meta nova já entra como exibido, com os níveis menores do emblema, como em marcar_conquista_exibida.
-- O que ganhou com um crédito de p_antes_de em diante continua abrindo festa: é assim que quem contribui no meio do recálculo
-- não perde a dela, nem ganha uma que é só da meta.
create function app.refazer_emblemas(p_usuario uuid, p_antes_de timestamptz) returns void
language plpgsql volatile security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_ativo app.recalculos_metas;
  v_antes jsonb;
  v_codigos text[];
begin
  select coalesce(jsonb_object_agg(n.codigo, n.nivel), '{}'::jsonb) into v_antes from app.emblemas_nivel n where n.usuario_id = p_usuario;
  delete from app.emblemas_nivel where usuario_id = p_usuario;
  insert into app.emblemas_nivel (usuario_id, codigo, nivel)
  select p_usuario, e.codigo, e.nivel
    from public.perfis u
   cross join lateral app.emblemas_de(u.id) e
   where u.id = p_usuario and not u.banido and not u.excluido and e.nivel >= 1;

  -- depois de refazer, e não antes: quem viu as metas novas vê também o recálculo, que entrou no mesmo commit
  v_ativo := app.recalculo_ativo();
  if v_ativo.id is null or p_usuario <= v_ativo.cursor then
    return;
  end if;
  select array_agg(n.codigo) into v_codigos from app.emblemas_nivel n
   where n.usuario_id = p_usuario and n.nivel > coalesce((v_antes->>n.codigo)::int, 0);
  if v_codigos is null then
    return;
  end if;
  -- a mesma trava de minhas_conquistas_novas, sempre depois da de emblemas_nivel
  perform pg_advisory_xact_lock(hashtextextended('conquistas_exibicao:' || p_usuario::text, 0));
  with pela_meta as (
    select g.codigo, k as nivel
      from (select n.codigo, case when p_antes_de = 'infinity' then n.nivel
                                  else least(n.nivel, app.nivel_antes_de(p_usuario, n.codigo, p_antes_de)) end as pela_meta
              from app.emblemas_nivel n where n.usuario_id = p_usuario and n.codigo = any (v_codigos)) g
     cross join lateral generate_series(1, g.pela_meta) k
     where g.pela_meta > coalesce((v_antes->>g.codigo)::int, 0)
  ), ja_pedidas as (
    -- skip locked: marcar_conquista_exibida trava estas linhas sem a trava acima, e em outra ordem
    update app.conquistas_exibicao x set exibido_em = app.agora(), reservado_ate = null
     where x.id in (select y.id from app.conquistas_exibicao y join pela_meta m using (codigo, nivel)
                     where y.usuario_id = p_usuario and y.exibido_em is null for update of y skip locked)
  )
  insert into app.conquistas_exibicao (usuario_id, codigo, nivel, exibido_em)
  select p_usuario, m.codigo, m.nivel, app.agora() from pela_meta m order by 2, 3
  on conflict (usuario_id, codigo, nivel) do nothing;
end;
$$;

-- ===== ordem das travas =====
-- Primeiro a linha da conta (for key share), depois a trava emblemas_nivel da pessoa. Quem exclui a própria conta trava a linha no
-- modo mais forte (muda o apelido, que é único) e só no commit pede a trava da pessoa. Com a trava primeiro, a chave estrangeira
-- de emblemas_nivel pediria a linha depois, e os dois esperariam um pelo outro.
-- Não abre outro ciclo: só a exclusão e a escolha do apelido travam a linha nesse modo, sempre na própria conta e em nenhuma outra,
-- e quem espera por elas não tem nada de que elas precisem. Banimento, reversão, devolução e decisão da equipe usam
-- "for no key update", que não conflita com este. As contas de um lote, ou de um commit, vão em ordem de id.

-- Quem ganha ou perde crédito: os gatilhos de sempre, no commit. app.agora() é a hora desta transação, a dos créditos dela.
create or replace function app.recalcular_emblemas(p_usuario uuid) returns void
language plpgsql volatile security definer
set search_path = public, app, extensions, pg_temp
as $$
begin
  perform 1 from public.perfis p where p.id = p_usuario for key share;
  perform pg_advisory_xact_lock(hashtextextended('emblemas_nivel:' || p_usuario::text, 0));
  perform app.refazer_emblemas(p_usuario, app.agora());
end;
$$;

-- ===== um lote =====
-- As contas vão em ordem de id, a mesma de app.gat_emblemas_drenar: não há ciclo de espera entre os dois. São todas as contas, e
-- não só as que já têm crédito: quem ganha o primeiro crédito numa transação que leu as metas velhas ainda não aparece com ele
-- aqui, mas a trava da pessoa faz o lote esperar essa transação e então ver o crédito. Conta sem nada custa só a trava.
-- O lote também acaba depois de 1 s, para ninguém que esteja contribuindo esperar mais do que isso por ele.
-- Devolve se ainda há o que fazer agora. Erro: desfaz o lote, conta a tentativa e espera o próximo minuto.
create function app.recalcular_metas_lote(p_lote int default 500) returns boolean
language plpgsql volatile security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  r app.recalculos_metas;
  v_conta uuid;
  v_ultima uuid;
  v_n int := 0;
  v_fim boolean;
  v_inicio timestamptz := clock_timestamp();
begin
  if p_lote is null or p_lote < 1 then
    raise exception 'parametros_invalidos';
  end if;
  select * into r from app.recalculos_metas x
   where x.id = (app.recalculo_ativo()).id and x.concluido_em is null
     for update skip locked;
  if not found then
    return false; -- nada a fazer, ou outra sessão está num lote
  end if;
  update app.recalculos_metas x set estado = 'substituido', concluido_em = app.agora(), atualizado_em = app.agora()
   where x.id < r.id and x.concluido_em is null;

  begin
    for v_conta in
      select p.id from public.perfis p where r.cursor is null or p.id > r.cursor order by p.id limit p_lote
    loop
      -- a trava antes de olhar: é ela que espera quem está ganhando crédito agora
      perform 1 from public.perfis p where p.id = v_conta for key share;
      perform pg_advisory_xact_lock(hashtextextended('emblemas_nivel:' || v_conta::text, 0));
      if exists (select 1 from app.emblemas_nivel n where n.usuario_id = v_conta)
         or exists (select 1 from public.pontos_lancamentos l where l.usuario_id = v_conta) then
        perform app.refazer_emblemas(v_conta, 'infinity');
      end if;
      v_ultima := v_conta;
      v_n := v_n + 1;
      exit when clock_timestamp() - v_inicio > interval '1 second';
    end loop;
    v_fim := not exists (select 1 from public.perfis p where p.id > coalesce(v_ultima, r.cursor));
    update app.recalculos_metas x
       set estado = case when v_fim then 'concluido' else 'rodando' end,
           total = coalesce(x.total, (select count(*) from public.perfis)),
           feitos = x.feitos + v_n, cursor = coalesce(v_ultima, x.cursor), tentativas = 0, erro = null, erro_conta = null,
           iniciado_em = coalesce(x.iniciado_em, app.agora()), atualizado_em = app.agora(),
           concluido_em = case when v_fim then app.agora() end
     where x.id = r.id;
    return not v_fim;
  exception when others then
    update app.recalculos_metas x
       set tentativas = x.tentativas + 1, erro = sqlstate, erro_conta = v_conta, total = coalesce(x.total, (select count(*) from public.perfis)), atualizado_em = app.agora(), iniciado_em = coalesce(x.iniciado_em, app.agora()),
           estado = case when x.tentativas + 1 >= 3 then 'falhou' else 'rodando' end
     where x.id = r.id;
    return false;
  end;
end;
$$;

-- Entrada do cron: um commit por lote. Para depois de 50 s e continua no minuto seguinte.
-- (sem SET search_path: um procedimento com SET não pode fazer COMMIT; tudo aqui é qualificado)
create procedure app.processar_recalculo_metas(p_lote int default 500)
language plpgsql
as $$
declare
  v_inicio timestamptz := clock_timestamp();
  v_segue boolean;
begin
  loop
    v_segue := app.recalcular_metas_lote(p_lote);
    commit;
    exit when not v_segue or clock_timestamp() - v_inicio > interval '50 seconds';
  end loop;
end;
$$;

select cron.unschedule(jobid) from cron.job where jobname = 'recalcular-metas';
select cron.schedule('recalcular-metas', '* * * * *', 'call app.processar_recalculo_metas()');

-- ===== progresso =====
-- Sem p_recalculo, o mais novo (nulo se nunca houve). total e feitos são contas conferidas.
create function public.admin_recalculo_situacao(p_recalculo bigint default null) returns jsonb
language plpgsql stable security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  r app.recalculos_metas;
begin
  perform app.exigir_permissao('configuracoes', 'r');
  select * into r from app.recalculos_metas x where p_recalculo is null or x.id = p_recalculo order by x.id desc limit 1;
  if not found then
    if p_recalculo is null then
      return null;
    end if;
    raise exception 'nao_encontrado';
  end if;
  return jsonb_build_object(
    'id', r.id, 'versao', r.versao,
    'estado', case when r.concluido_em is null and r.id < (app.recalculo_ativo()).id then 'substituido' else r.estado end,
    'total', r.total, 'feitos', case when r.estado = 'concluido' then r.total else least(r.feitos, r.total) end,
    'iniciado_em', r.iniciado_em, 'concluido_em', r.concluido_em);
end;
$$;

revoke all on function app.recalculo_ativo(), app.nivel_antes_de(uuid, text, timestamptz), app.refazer_emblemas(uuid, timestamptz),
  app.recalcular_metas_lote(int) from public, anon, authenticated;
revoke all on procedure app.processar_recalculo_metas(int) from public, anon, authenticated;
revoke all on function public.admin_recalculo_situacao(bigint) from public, anon;
grant execute on function public.admin_recalculo_situacao(bigint) to authenticated;
