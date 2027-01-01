// O que salvar nas Configurações muda no banco descartável, e como volta: as regras, as metas, as versões, o histórico, os
// recálculos, os níveis dos emblemas e as festas já dadas ou puladas. O estado original vai para um arquivo antes da prova (fora
// do repositório, como o da guarda.mjs): se ela for interrompida, a execução seguinte de qualquer prova o devolve. A auditoria
// fica: é imutável.
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DIR_TRABALHO, lit, sqlDescartavel } from '../comum.mjs'
import { pilhaAtual } from './guarda.mjs'

const ARQUIVO = join(DIR_TRABALHO, 'config-original.json')

export function guardarConfig() {
  const estado = JSON.parse(sqlDescartavel(`select json_build_object(
  'config', (select json_agg(c) from public.config c),
  'metas', (select json_agg(m) from app.metas_especialidades m),
  'niveis', (select coalesce(json_agg(n), '[]') from app.emblemas_nivel n),
  'festas', (select coalesce(json_agg(x), '[]') from app.conquistas_exibicao x),
  'versao', (select max(versao) from app.config_versoes),
  'recalculo', (select coalesce(max(id), 0) from app.recalculos_metas),
  'historico', (select coalesce(max(id), 0) from public.config_historico))`))
  writeFileSync(ARQUIVO + '.novo', JSON.stringify({ pilha: pilhaAtual(), ...estado }))
  renameSync(ARQUIVO + '.novo', ARQUIVO)
}

export function voltarConfig() {
  if (!existsSync(ARQUIVO)) return
  const o = JSON.parse(readFileSync(ARQUIVO, 'utf8'))
  if (o.pilha === pilhaAtual()) {
    const de = (tabela, linhas) => `json_populate_recordset(null::${tabela}, ${lit(JSON.stringify(linhas))}::json) v`
    sqlDescartavel(`begin;
delete from app.recalculos_metas where id > ${Number(o.recalculo)};
delete from app.config_versoes where versao > ${Number(o.versao)};
update public.config c set valor = v.valor from ${de('public.config', o.config)} where v.chave = c.chave and v.valor is distinct from c.valor;
delete from public.config_historico where id > ${Number(o.historico)};
update app.metas_especialidades m set quantidade = v.quantidade, variedade = v.variedade from ${de('app.metas_especialidades', o.metas)}
 where (v.codigo, v.nivel) = (m.codigo, m.nivel) and (v.quantidade, v.variedade) is distinct from (m.quantidade, m.variedade);
delete from app.emblemas_nivel;
insert into app.emblemas_nivel select v.* from ${de('app.emblemas_nivel', o.niveis)} where exists (select 1 from public.perfis p where p.id = v.usuario_id);
delete from app.conquistas_exibicao;
insert into app.conquistas_exibicao select v.* from ${de('app.conquistas_exibicao', o.festas)} where exists (select 1 from public.perfis p where p.id = v.usuario_id);
commit;`)
  }
  rmSync(ARQUIVO)
}
