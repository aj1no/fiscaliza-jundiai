-- Reversão de migrations/20261222000530_deslocamentos.sql (não é migração: roda à mão ou por
-- scripts/admin-v1/reversao.mjs, só na pilha descartável). Os sinais de deslocamento e as revisões deles saem, porque a
-- regra antiga não os aceita. A auditoria fica.

select cron.unschedule('varrer-deslocamentos');
drop function public.admin_conta_atividade(uuid, text, int), public.admin_conta_trechos(uuid, date);
drop trigger enfileirar_deslocamento on public.relatos;
drop trigger enfileirar_deslocamento on public.confirmacoes_resolucao;
drop trigger enfileirar_deslocamento_revertida on public.perfis;
drop function app.varrer_deslocamentos(), app.avaliar_deslocamentos(uuid), app.enfileirar_deslocamento(), app.enfileirar_deslocamento_revertida(), app.conta_do_painel(uuid),
  app.trechos(uuid, timestamptz, timestamptz), app.eventos_da_conta(uuid, timestamptz, timestamptz), app.dia_local(timestamptz),
  app.deslocamento_atipico(numeric, int), app.deslocamento_kmh(numeric, int);
drop table app.deslocamentos_pendentes;
drop index public.sinais_deslocamento_unico;
delete from public.sinais_suspeita where regra = 'deslocamento';
alter table public.sinais_suspeita drop constraint sinais_suspeita_regra_check;
alter table public.sinais_suspeita add constraint sinais_suspeita_regra_check
  check (regra in ('rajada', 'confirmacao_em_massa', 'grupinho', 'contas_em_sequencia', 'problema_falso', 'decisao_equipe'));
