-- Reversão de migrations/20261222000900_admin_config.sql (não é migração: roda à mão ou por
-- scripts/admin-v1/reversao.mjs, só na pilha descartável). Devolve admin_definir_limiar ao corpo da 0230 e
-- app.tentar_resolver ao de 20261216000400, e tira as Configurações.
-- As regras e as metas ficam com o valor que tiverem; config_historico e a auditoria também ficam. As versões se perdem.

CREATE OR REPLACE FUNCTION public.admin_definir_limiar(p_chave text, p_valor integer)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'app', 'extensions', 'pg_temp'
AS $function$
declare
  v_uid uuid;
  v_antigo numeric;
  v_id uuid;
  v_mudou int := 0;
begin
  v_uid := app.exigir_permissao('configuracoes', 'w');
  if p_chave is null or p_chave not in ('relatos_para_publicar', 'confirmacoes_para_resolver')
     or p_valor is null or p_valor not between 2 and 50 then
    raise exception 'config_invalida';
  end if;

  -- uma mudança de limiar por vez
  perform pg_advisory_xact_lock(hashtext('admin_limiar'));

  select c.valor into v_antigo from public.config c where c.chave = p_chave for update;
  update public.config set valor = p_valor where chave = p_chave;
  insert into public.config_historico (chave, valor_antigo, valor_novo, alterado_por, alterado_em)
  values (p_chave, v_antigo, p_valor, v_uid, app.agora());

  -- ordem de id: a mesma ordem de travas de problemas do resto do sistema
  if p_chave = 'relatos_para_publicar' then
    for v_id in
      select pr.id from public.problemas pr
       where pr.status = 'pendente' and app.cfg('validacao_sorteio') = 0
         and app.relatores_validos(pr.id, 1) >= p_valor
       order by pr.id
    loop
      -- trava e confere de novo: um relato concorrente pode ter publicado antes
      perform 1 from public.problemas pr where pr.id = v_id and pr.status = 'pendente' for update;
      if found and app.relatores_validos(v_id, 1) >= p_valor then
        if app.tentar_publicar(v_id) then
          v_mudou := v_mudou + 1;
        end if;
      end if;
    end loop;
  else
    for v_id in
      select pr.id from public.problemas pr
       where pr.status = 'aberto' and app.confirmacoes_validas(pr.id, pr.ciclo_atual) >= p_valor
       order by pr.id
    loop
      perform 1 from public.problemas pr where pr.id = v_id and pr.status = 'aberto' for update;
      if found and app.confirmacoes_validas(v_id, (select ciclo_atual from public.problemas where id = v_id)) >= p_valor then
        if app.tentar_resolver(v_id) then
          v_mudou := v_mudou + 1;
        end if;
      end if;
    end loop;
  end if;

  perform app.auditar(gen_random_uuid(), 'configuracao', 'configuracoes', 'config', p_chave, null,
                      jsonb_build_object('chave', p_chave, 'valor', v_antigo),
                      jsonb_build_object('chave', p_chave, 'valor', p_valor, 'problemas_mudaram', v_mudou), p_motivo => null,
                      p_contexto => jsonb_build_object('origem', 'funcao_antiga', 'funcao', 'admin_definir_limiar', 'rotulo', 'Limiar alterado'));
  return v_mudou;
end;
$function$;

create or replace function app.tentar_resolver(p_problema uuid) returns boolean
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_recusada timestamptz;
begin
  select pr.analise_recusada_em into v_recusada from public.problemas pr where pr.id = p_problema;
  if v_recusada is not null and not app.contribuicao_apos_recusa(p_problema, 'resolucao') then
    return false;
  end if;
  if app.regra_conta_nova_ativa() and app.so_contas_novas(p_problema, 'resolucao') then
    update public.problemas set em_analise = true, analise_motivo = 'resolucao'
     where id = p_problema and analise_motivo is distinct from 'verificacao';
    return false;
  end if;
  update public.problemas set em_analise = false, analise_motivo = null where id = p_problema;
  perform app.resolver(p_problema);
  return true;
end;
$$;

drop function public.admin_config_salvar(jsonb, jsonb, text, int, uuid);
drop function public.admin_config_previa_conserto(jsonb);
drop function public.admin_config_impacto(jsonb);
drop function public.admin_config_historico(int);
drop function public.admin_metas_ler();
drop function public.admin_config_ler();
drop function app.config_texto(numeric, text);
drop function app.metas_mudaram(int);
drop function app.resolver_elegiveis(int);
drop function app.destino_resolucao(public.problemas);
drop function app.elegiveis_para_resolver(int);
drop function app.config_versao_atual();
drop function app.config_versao_nova(text, jsonb);
drop table app.config_versoes;
drop function app.config_valor(text, jsonb);
drop function app.metas_resultantes(jsonb);
drop function app.metas_linhas(jsonb);
drop function app.metas_atuais();
drop function app.config_valores();
drop function app.config_faixas();
