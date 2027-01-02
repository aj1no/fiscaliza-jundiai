-- Reversão de migrations/20261222000110_protocolo.sql (não é migração: roda à mão ou por
-- scripts/admin-v1/reversao.mjs, só na pilha descartável). Desfaz na ordem inversa.
-- Apagar a coluna perde os números já dados; reaplicar a migração renumera pela ordem de criação.

drop function if exists app.protocolo_texto(bigint);
drop trigger if exists protocolo_imutavel on public.problemas;
drop function if exists app.protocolo_imutavel();
-- a sequência pertence à coluna e cai junto; o drop explícito cobre o caso de ela ter sido solta
alter table public.problemas drop column if exists protocolo;
drop sequence if exists public.problemas_protocolo_seq;
