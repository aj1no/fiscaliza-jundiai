-- Reversão de migrations/20261222000210_admin_equipe.sql (não é migração: roda à mão ou por
-- scripts/admin-v1/reversao.mjs, só na pilha descartável). excluir_minha_conta volta à definição de
-- antes (texto de pg_get_functiondef). Os membros, as marcas de proprietário e a auditoria ficam nas
-- tabelas do lote 01. Rode antes a reversão de 20261222000220_admin_auditoria_rpc.sql.

CREATE OR REPLACE FUNCTION public.excluir_minha_conta()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'nao_autenticado';
  end if;
  update public.perfis set excluido = true, apelido = null where id = v_uid;
  if not found then
    raise exception 'nao_autenticado';
  end if;
  delete from auth.users where id = v_uid;
end;
$function$;

drop function if exists public.admin_equipe_vincular();
drop function if exists public.admin_equipe_ativar(uuid, boolean, int, uuid);
drop function if exists public.admin_equipe_salvar(uuid, text, text, text, jsonb, int, uuid);
drop function if exists public.admin_equipe_listar();
drop function if exists app.definir_proprietario(extensions.citext);
drop function if exists app.membro_json(uuid);
drop trigger if exists garantir_proprietario on app.admin_equipe;
drop function if exists app.garantir_proprietario();
