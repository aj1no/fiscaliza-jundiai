-- Reversão de migrations/20261222000310_admin_mapa.sql (não é migração: roda à mão ou por
-- scripts/admin-v1/reversao.mjs, só na pilha descartável). Só funções de leitura: nenhum dado muda.
-- Rode antes a reversão de 20261222000320_admin_exportar.sql.

drop function if exists public.admin_matriz_bairro_categoria(jsonb);
drop function if exists app.admin_matriz(jsonb);
drop function if exists public.admin_bairros_contornos();
drop function if exists public.admin_mapa_bairros(jsonb, text);
drop function if exists public.admin_mapa_pontos(jsonb);
