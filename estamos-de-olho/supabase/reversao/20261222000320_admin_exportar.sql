-- Reversão de migrations/20261222000320_admin_exportar.sql (não é migração: roda à mão ou por
-- scripts/admin-v1/reversao.mjs, só na pilha descartável). As exportações já registradas na auditoria
-- e as operações delas ficam.

drop function if exists public.admin_exportacao_registrar(uuid, text, text, text, jsonb, text, int);
drop function if exists public.admin_exportar(text, text, jsonb, int, int);
drop function if exists app.admin_resumo_grupos(jsonb, text);
drop function if exists app.exigir_exportacao(text, text);
drop function if exists app.exportacoes_permitidas();
