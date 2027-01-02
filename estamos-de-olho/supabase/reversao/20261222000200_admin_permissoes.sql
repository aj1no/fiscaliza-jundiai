-- Reversão de migrations/20261222000200_admin_permissoes.sql (não é migração: roda à mão ou por
-- scripts/admin-v1/reversao.mjs, só na pilha descartável). app.exigir_admin e admin_resumo voltam à
-- definição de antes (texto de pg_get_functiondef), por perfis.admin; config_leitura volta a mostrar
-- admin_exige_mfa. Os membros criados pelo espelho ficam em app.admin_equipe (tabela do lote 01).
-- Rode antes a reversão de 20261222000210_admin_equipe.sql.

CREATE OR REPLACE FUNCTION app.exigir_admin()
 RETURNS uuid
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'nao_autenticado';
  end if;
  if not exists (select 1 from public.perfis pf
                  where pf.id = v_uid and pf.admin and not pf.banido and not pf.excluido) then
    raise exception 'sem_permissao';
  end if;
  if app.cfg('admin_exige_mfa') <> 0 and not app.sessao_aal2() then
    raise exception 'mfa_necessario';
  end if;
  return v_uid;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_resumo()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'app', 'extensions', 'pg_temp'
AS $function$
begin
  if not exists (select 1 from public.perfis pf
                  where pf.id = auth.uid() and pf.admin and not pf.banido and not pf.excluido) then
    return null;
  end if;
  if app.cfg('admin_exige_mfa') <> 0 and not app.sessao_aal2() then
    return jsonb_build_object('precisa_mfa', true, 'observacao', 0, 'em_analise', 0);
  end if;
  return jsonb_build_object(
    'precisa_mfa', false,
    'observacao', (select count(*)::int from public.perfis where em_observacao),
    'em_analise', (select count(*)::int from public.problemas
                    where em_analise and status in ('pendente', 'aberto')));
end;
$function$;

alter policy config_leitura on public.config
  using (chave not like 'obs\_%'
         and chave not in ('sorteio_chance_pct', 'sorteio_max_dia', 'sorteio_validade_min',
                           'nao_para_descartar', 'nao_para_analise', 'dias_ampliar_sorteio',
                           'dias_limpar_sorteios', 'sorteio_chance_max_pct'));

drop function if exists public.admin_sessao();
drop trigger if exists sincronizar_admin_legado on public.perfis;
drop function if exists app.sincronizar_admin_legado();
drop function if exists app.sincronizar_perfil_admin(uuid, boolean);
drop function if exists app.exigir_proprietario();
drop function if exists app.exigir_permissao(text, text);
drop function if exists app.exigir_membro();
drop function if exists app.membro_tem(text, text);
drop function if exists app.membro_atual();
drop function if exists app.versao_equipe();
drop function if exists app.permissoes_membro_json(uuid, boolean);
drop function if exists app.membro_pode(uuid, boolean, text, text);
drop function if exists app.permissoes_gravar(uuid, jsonb);
drop function if exists app.permissoes_matriz(uuid);
drop function if exists app.permissoes_mudar(jsonb, text, text, boolean);
drop function if exists app.permissoes_normalizar(jsonb);
drop function if exists app.permissoes_validas(jsonb);
drop function if exists app.permissoes_texto(jsonb);
drop function if exists app.permissoes_perfil(text);
drop function if exists app.letras_ordem(text);
drop function if exists app.letra_existe(text, text);
