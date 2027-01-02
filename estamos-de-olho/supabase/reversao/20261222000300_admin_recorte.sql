-- Reversão de migrations/20261222000300_admin_recorte.sql (não é migração: roda à mão ou por
-- scripts/admin-v1/reversao.mjs, só na pilha descartável). Só funções de leitura: nenhum dado muda.
-- Rode antes as reversões de 20261222000320 e 20261222000310.

drop function if exists public.admin_painel_ultimas(jsonb, text, int, int);
drop function if exists public.admin_painel_serie(jsonb, int);
drop function if exists public.admin_painel_geral(jsonb);
drop function if exists app.admin_indicadores(jsonb);
drop function if exists app.admin_filtros_anterior(jsonb);
drop function if exists app.inicio_dados();
drop function if exists app.admin_consertos(jsonb);
drop function if exists app.admin_recorte(jsonb);
drop function if exists app.admin_recorte_base(jsonb);
drop function if exists app.admin_filtros(jsonb);
drop function if exists app.situacao_painel(public.problemas);
drop function if exists app.situacao_regra(public.status_problema, uuid, timestamptz, timestamptz);
drop function if exists app.publicacao_recusada(uuid);
