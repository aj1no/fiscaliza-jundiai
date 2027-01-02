-- Reversão de migrations/20261222001100_admin_indices.sql (não é migração: roda à mão ou por scripts/admin-v1/reversao.mjs, só na
-- pilha descartável). Nenhum dado muda.

create index relatos_usuario_criado_idx on public.relatos (usuario_id, criado_em);
drop index public.confirmacoes_resolucao_problema;
