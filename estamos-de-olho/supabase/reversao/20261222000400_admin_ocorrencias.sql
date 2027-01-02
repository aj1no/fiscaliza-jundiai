-- Reversão de migrations/20261222000400_admin_ocorrencias.sql (não é migração: roda à mão ou por
-- scripts/admin-v1/reversao.mjs, só na pilha descartável). Apaga as notas e os acompanhamentos; o que
-- eles deixaram na auditoria e nas operações fica.

drop function if exists public.admin_acompanhar(uuid, boolean, uuid);
drop function if exists public.admin_nota_adicionar(uuid, text, uuid);
drop function if exists public.admin_ocorrencia_ficha(uuid);
drop function if exists public.admin_ocorrencia_vizinhas(jsonb, text, int, uuid);
drop function if exists public.admin_ocorrencias_listar(jsonb, text, int, int, int);
drop function if exists app.admin_nota_json(app.admin_notas);
drop function if exists app.exigir_ordem_lista(text, int);
drop function if exists app.admin_lista_ordenada(jsonb, uuid, text, int);
drop function if exists app.admin_tem_foto(uuid);
drop function if exists app.admin_lista_filtros(jsonb);
drop table if exists app.admin_acompanhamentos;
drop table if exists app.admin_notas;
