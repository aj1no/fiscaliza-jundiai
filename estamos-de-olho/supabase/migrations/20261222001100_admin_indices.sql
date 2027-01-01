-- Painel administrativo (lote 11A): índices. Só os que a medida com 100 mil ocorrências justificou (docs/admin-v1/provas/explain/).
-- Reversão: supabase/reversao/20261222001100_admin_indices.sql.

-- As confirmações de uma ocorrência, inclusive as zeradas. O índice que existe só tem as ativas: o banimento e a reversão liam a tabela
-- inteira a cada ocorrência da conta, e a recusa da publicação também.
create index confirmacoes_resolucao_problema on public.confirmacoes_resolucao (problema_id, ciclo);

-- É cópia exata de relatos_usuario_criado_em: as duas eram gravadas a cada relato.
drop index public.relatos_usuario_criado_idx;
