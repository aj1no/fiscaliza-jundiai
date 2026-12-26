-- Reversão de migrations/20261222000100_admin_modelo.sql (não é migração: roda à mão ou por
-- scripts/admin-v1/reversao.mjs, só na pilha descartável). Desfaz na ordem inversa.
-- Apaga a equipe, as permissões, a auditoria e as operações guardadas. perfis.admin não é tocado.
-- Rode antes a reversão de 20261222000110_protocolo.sql (e das migrações seguintes do V1).

drop function if exists app.carregar_equipe_de_perfis();
drop function if exists app.operacao_concluir(uuid, text, jsonb);
drop function if exists app.operacao_anterior(uuid, text);
drop function if exists app.auditar(uuid, text, text, text, text, bigint, jsonb, jsonb, text, jsonb, text);
drop function if exists app.auditoria_limpar(jsonb);
drop table if exists app.admin_operacoes;
-- os gatilhos de imutabilidade caem com a tabela (drop table não dispara before truncate/delete)
drop table if exists app.admin_auditoria;
drop function if exists app.auditoria_imutavel();
drop table if exists app.admin_permissoes;
drop table if exists app.admin_equipe;
drop function if exists app.areas_admin();
