// teste:limpar — apaga os dados de teste do Supabase local, sem tocar em dado de outras contas.
// A marca de dado de teste é o e-mail terminando em @teste.local.
import { ambienteLocal, apagarNotasDosProblemas, ehPrincipal, rodar, sql } from './comum.mjs'

// Numa transação:
//   1. apaga os problemas em que todos os relatos são de contas de teste (cascateia ciclos,
//      relatos, eventos, sorteios, vistos e confirmações), antes deles as notas do painel;
//   2. apaga as linhas das contas de teste que sobraram em problemas compartilhados;
//   3. apaga os perfis e as contas de teste.
// Devolve quantos problemas e quantas contas saíram.
export function limpar() {
  const saida = sql(`
begin;
create temp table _contas on commit drop as
  select u.id from auth.users u where lower(u.email) like '%@teste.local';
create temp table _problemas on commit drop as
  select pr.id from public.problemas pr
   where exists (select 1 from public.relatos r where r.problema_id = pr.id)
     and not exists (select 1 from public.relatos r
                      where r.problema_id = pr.id and r.usuario_id not in (select id from _contas));

${apagarNotasDosProblemas('select id from _problemas')}
delete from public.problemas where id in (select id from _problemas);

delete from public.denuncias where usuario_id in (select id from _contas);
delete from public.relatos where usuario_id in (select id from _contas);
delete from public.confirmacoes_resolucao where usuario_id in (select id from _contas);
delete from public.contestacoes where usuario_id in (select id from _contas);
delete from public.vistos where usuario_id in (select id from _contas);
delete from public.pontos_lancamentos where usuario_id in (select id from _contas);
delete from public.sinais_suspeita where usuario_id in (select id from _contas);
delete from public.sorteios where usuario_id in (select id from _contas);

delete from public.perfis where id in (select id from _contas);
delete from auth.users where id in (select id from _contas);

select (select count(*) from _problemas) || ' ' || (select count(*) from _contas);
commit;
`)
  const [problemas, contas] = saida.split(/\s+/).map(Number)
  return { problemas, contas }
}

if (ehPrincipal(import.meta.url)) {
  rodar(async () => {
    ambienteLocal()
    const { problemas, contas } = limpar()
    console.log(`Apagados: ${problemas} problemas, ${contas} contas de teste.`)
  })
}
