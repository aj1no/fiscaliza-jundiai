-- Reversão de migrations/20261222000220_admin_auditoria_rpc.sql (não é migração: roda à mão ou por
-- scripts/admin-v1/reversao.mjs, só na pilha descartável). As linhas de consulta já gravadas ficam.
-- Rode antes a reversão de 20261222000230_admin_legado.sql.

drop function if exists public.admin_auditoria_item(bigint);
drop function if exists public.admin_auditoria_listar(jsonb, int, int);
drop function if exists public.admin_registrar_acesso(text, text, text);
drop function if exists app.sem_acento(text);
