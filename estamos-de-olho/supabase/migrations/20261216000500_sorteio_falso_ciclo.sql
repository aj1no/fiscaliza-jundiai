-- Validação por sorteio, parte 5: "era falso" só desfaz os pontos do ciclo julgado.
-- Um problema publicado e resolvido de verdade no ciclo 1, reaberto e julgado falso no ciclo 2,
-- não tira os pontos de quem relatou ou disse Sim no ciclo 1.
-- Mesmo corpo de 20261216000400, com o filtro de ciclo no delete dos lançamentos.

create or replace function public.admin_decidir_verificacao(p_problema uuid, p_decisao text)
returns public.status_problema
language plpgsql security definer
set search_path = public, app, extensions, pg_temp
as $$
declare
  v_pr public.problemas%rowtype;
begin
  perform app.exigir_admin();
  select * into v_pr from public.problemas pr where pr.id = p_problema for update;
  if v_pr.id is null then
    raise exception 'nao_encontrado';
  end if;
  if not v_pr.em_analise or v_pr.analise_motivo is distinct from 'verificacao' or v_pr.status <> 'aberto' then
    raise exception 'nao_em_analise';
  end if;
  if p_decisao is null or p_decisao not in ('continua', 'resolvido', 'falso') then
    raise exception 'decisao_invalida';
  end if;

  update public.problemas set em_analise = false, analise_motivo = null where id = p_problema;

  if p_decisao = 'continua' then
    perform app.pontuar_continua(p_problema, 'sim');
    update public.problemas set verificacao_zerada_em = app.agora() where id = p_problema;
  elsif p_decisao = 'resolvido' then
    perform app.resolver(p_problema);
    update public.ciclos set resolvido_verificacao = true
     where problema_id = p_problema and numero = v_pr.ciclo_atual;
    perform app.pontuar_continua(p_problema, 'nao');
  else
    update public.problemas set status = 'expirado' where id = p_problema;
    update public.ciclos set fim = app.agora()
     where problema_id = p_problema and numero = v_pr.ciclo_atual;
    insert into public.eventos (problema_id, ciclo, tipo, criado_em)
    values (p_problema, v_pr.ciclo_atual, 'expirado', app.agora());
    perform app.pontuar_continua(p_problema, 'nao');
    -- só o ciclo julgado: os pontos de ciclos anteriores (legítimos) ficam; pioneiro e
    -- confirmacao_sorteada só existem no ciclo 1 e saem só quando o ciclo 1 é o falso
    delete from public.pontos_lancamentos
     where problema_id = p_problema and ciclo = v_pr.ciclo_atual
       and tipo in ('relato', 'pioneiro', 'confirmacao_sorteada');
    insert into public.sinais_suspeita (usuario_id, regra, detalhe, criado_em)
    select x.usuario_id, 'problema_falso', jsonb_build_object('problema', p_problema), app.agora()
      from (select r.usuario_id from public.relatos r
             where r.problema_id = p_problema and r.ciclo = v_pr.ciclo_atual
            union
            select s.usuario_id from public.sorteios s
             where s.problema_id = p_problema and s.ciclo = v_pr.ciclo_atual
               and s.sorteada and s.resposta = 'sim') x
     order by x.usuario_id;
  end if;

  return (select pr.status from public.problemas pr where pr.id = p_problema);
end;
$$;
