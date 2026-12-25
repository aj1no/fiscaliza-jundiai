// O que o E4 e o E8 mudam no banco descartável, e como volta. O estado original vai para um arquivo antes da primeira
// mudança (como em scripts/teste/criar.mjs): se a prova for interrompida, ou até morta, a execução seguinte desfaz o
// que ficou. O arquivo mora na pasta de trabalho da pilha, fora do repositório, sem senha, token nem endereço
// assinado, e só some quando o banco confere com o original.
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { cliente, DIR_TRABALHO, ErroCurto, lit, sqlDescartavel, statusDescartavel } from '../comum.mjs'

export const ARQUIVO_GUARDA = join(DIR_TRABALHO, 'fichas-originais.json')

// O retrato do que se confere. Só as contas de teste têm login: o perfil delas só se compara enquanto não são
// refeitas. A nota entra com o autor, e o acompanhamento, com o membro: os de uma conta apagada depois não têm como voltar.
const impressao = (tabela, onde = 'true', ordem = 'id') => `(select md5(coalesce(string_agg(x::text, ',' order by x.${ordem}), '')) from ${tabela} x where ${onde})`
// Da auditoria, que só acrescenta, compara-se o que já havia: as linhas até a última do original (ate). As ações das provas
// sobre dados da semente ficam; as que apontam para uma ocorrência ou uma conta que não existe mais, não podem ficar. As contas
// de teste do original não contam aí: a recuperação pode refazê-las, e o que se fez nelas fica na auditoria.
// Só se comparam as tabelas citadas aqui: denúncias, sorteios, confirmações, vistos, admin_operacoes e deslocamentos_pendentes, por exemplo, não.
const SQL_PILHA = "(select system_identifier::text from pg_control_system()) || '/' || (select created_at::text from storage.buckets where id = 'fotos')"
export const pilhaAtual = () => sqlDescartavel('select ' + SQL_PILHA)
const retrato = (original = null) => JSON.parse(sqlDescartavel(`select json_build_object(
  'pilha', ${SQL_PILHA},
  'membros', (select coalesce(json_agg(id), '[]') from app.admin_equipe),
  'linhas', json_build_object('ocorrências', ${impressao('public.problemas')}, 'relatos', ${impressao('public.relatos')},
    'membros sem login', (select coalesce(string_agg(email::text, ',' order by email::text), '') from app.admin_equipe where usuario_id is null),
    'contas', ${impressao('public.perfis', 'x.id not in (select id from auth.users)')},
    'pontos', ${impressao('public.pontos_lancamentos')}, 'sinais', ${impressao('public.sinais_suspeita')}, 'revisões de sinais', ${impressao('app.sinais_revisao', 'true', 'sinal_id')},
    'penalidades', ${impressao('app.penalidades')}, 'quedas por banimento', ${impressao('app.penalidade_quedas')},
    'configuração', ${impressao('public.config', 'true', 'chave')}, 'histórico da configuração', ${impressao('public.config_historico')},
    'próximo protocolo', (select last_value || '/' || is_called from public.problemas_protocolo_seq),
    'auditoria sem ocorrência', (select count(*)::text from app.admin_auditoria a where a.protocolo is not null and not exists (select 1 from public.problemas p where p.protocolo = a.protocolo)),
    'auditoria sem conta', (select count(*)::text from app.admin_auditoria a where a.objeto_tipo = 'conta' and not exists (select 1 from public.perfis p where p.id::text = a.objeto_id)
      and a.objeto_id <> all (array[${(original?.testes.ids ?? []).map(lit).join(', ')}]::text[]))),
  'auditoria', (select json_build_object('ate', u.ate, 'md5', ${impressao('app.admin_auditoria', 'x.id <= u.ate')}) from (select coalesce(${original ? Number(original.auditoria.ate) : 'null'}, (select max(id) from app.admin_auditoria), 0) as ate) u),
  'relogio', coalesce(nullif(current_setting('app.agora_teste', true), ''), 'solto'),
  'testes', json_build_object('ids', (select coalesce(json_agg(id order by id), '[]') from auth.users), 'md5', ${impressao('public.perfis', 'x.id in (select id from auth.users)')}),
  'notas', (select coalesce(json_agg(json_build_object('id', n.id, 'membro_id', n.autor, 'md5', md5(n::text)) order by n.id), '[]') from app.admin_notas n),
  'seguindo', (select coalesce(json_agg(a order by a.membro_id, a.problema_id), '[]') from app.admin_acompanhamentos a),
  'fotos', (select coalesce(json_agg(name order by name), '[]') from storage.objects where bucket_id = 'fotos'))`))

// O que não é mais como no original: nomes, para a conferência dizer.
export function diferencas(antes, agora) {
  const vivos = (l) => l.filter((x) => agora.membros.includes(x.membro_id))
  const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b)
  return [
    ...Object.keys(antes.linhas).filter((k) => antes.linhas[k] !== agora.linhas[k]),
    ...(igual(antes.testes.ids, agora.testes.ids) && antes.testes.md5 !== agora.testes.md5 ? ['contas de teste'] : []),
    ...(igual(antes.auditoria, agora.auditoria) ? [] : ['auditoria anterior']),
    ...((agora.relogio ?? 'solto') === (antes.relogio ?? 'solto') ? [] : ['relógio']),
    ...(igual(vivos(antes.notas), agora.notas) ? [] : ['notas']),
    ...(igual(vivos(antes.seguindo), agora.seguindo) ? [] : ['acompanhamentos']),
    ...(igual(antes.fotos, agora.fotos) ? [] : ['fotos']),
  ]
}

const TABELAS = ['public.problemas', 'public.relatos', 'public.perfis']
const conferirNomes = ({ tabela, colunas }) => {
  if (!TABELAS.includes(tabela) || !/^[a-z_]+(, [a-z_]+)*$/.test(colunas)) throw new ErroCurto(`guarda: tabela ou coluna recusada (${tabela}: ${colunas})`)
}

// Volta tudo e devolve o que ainda difere. A auditoria das ações fica: é só de acréscimo. A nota é imutável, e o
// gatilho dela sai e volta na mesma transação.
async function restaurar({ antes, mudadas, arquivos, auditoria = null }) {
  mudadas.forEach(conferirNomes)
  // Da mais nova para a mais velha: vale o que havia no começo.
  const voltas = [...mudadas].reverse().map(({ tabela, colunas, linhas }) =>
    `update ${tabela} t set ${colunas.split(', ').map((c) => `${c} = v.${c}`).join(', ')} from json_populate_recordset(null::${tabela}, ${lit(JSON.stringify(linhas))}::json) v where t.id = v.id;`)
  sqlDescartavel(`begin;
alter table app.admin_notas disable trigger user;
delete from app.admin_notas where id <> all (array[${antes.notas.map((n) => Number(n.id)).join(', ')}]::bigint[]);
alter table app.admin_notas enable trigger user;
delete from app.admin_acompanhamentos;
insert into app.admin_acompanhamentos select v.* from json_populate_recordset(null::app.admin_acompanhamentos, ${lit(JSON.stringify(antes.seguindo))}::json) v
  where exists (select 1 from app.admin_equipe e where e.id = v.membro_id);
delete from app.admin_equipe where usuario_id is null and id <> all (array[${antes.membros.map(lit).join(', ')}]::uuid[]);
${auditoria ? `alter table app.admin_auditoria disable trigger user;
truncate app.admin_auditoria;
insert into app.admin_auditoria overriding system value select v.* from json_populate_recordset(null::app.admin_auditoria, ${lit(JSON.stringify(auditoria))}::json) v;
alter table app.admin_auditoria enable trigger user;` : ''}
${voltas.join('\n')}
commit;`)
  if (arquivos.length) {
    const s = statusDescartavel()
    const { error } = await cliente(s.url, s.service).storage.from('fotos').remove(arquivos)
    if (error) throw new ErroCurto(`apagar a foto da prova: ${error.message}`)
  }
  const falta = diferencas(antes, retrato(antes))
  if (!falta.length) rmSync(ARQUIVO_GUARDA, { force: true })
  return falta
}

// No começo de cada execução: desfaz o que uma interrompida deixou. Antes de comparar, preparar(antes) traz de volta o que não
// está nas linhas guardadas: o cenário, o relógio e a equipe de teste. O arquivo de uma pilha que já foi recriada não serve
// para a de agora: é descartado, e a tela diz.
export async function recuperarFichas(preparar) {
  if (!existsSync(ARQUIVO_GUARDA)) return
  const guardado = JSON.parse(readFileSync(ARQUIVO_GUARDA, 'utf8'))
  if (guardado.antes.pilha !== retrato().pilha) {
    rmSync(ARQUIVO_GUARDA)
    console.log('Uma execução anterior foi interrompida em outra pilha, que já foi recriada: o estado guardado não foi aplicado, e o arquivo dele saiu.')
    return
  }
  await preparar(guardado.antes)
  const falta = await restaurar(guardado)
  if (falta.length) throw new ErroCurto(`Uma execução anterior foi interrompida, e isto não voltou ao original: ${falta.join(', ')}. Recrie a pilha (admin-v1:ambiente -- recriar) e semeie de novo.`)
  console.log('Uma execução anterior foi interrompida; o estado original do banco foi restaurado e conferido.')
}

// Guarda o original (chame depois de as contas estarem prontas, e antes de qualquer mudança).
export function guardarFichas() {
  const estado = { antes: retrato(), mudadas: [], arquivos: [] }
  // Troca atômica: morta no meio da escrita, a prova deixa o arquivo anterior inteiro.
  const gravar = () => {
    writeFileSync(ARQUIVO_GUARDA + '.novo', JSON.stringify(estado) + '\n')
    renameSync(ARQUIVO_GUARDA + '.novo', ARQUIVO_GUARDA)
  }
  gravar()
  let volta = null
  return {
    // Antes de mudar linhas de problemas, relatos ou perfis: as colunas que a prova vai trocar.
    lembrar(tabela, colunas, onde) {
      conferirNomes({ tabela, colunas })
      estado.mudadas.push({ tabela, colunas, linhas: JSON.parse(sqlDescartavel(`select coalesce(json_agg(x), '[]') from (select id, ${colunas} from ${tabela} where ${onde}) x`)) })
      gravar()
    },
    // Antes de trocar a auditoria inteira pela do kit (capturas 29 a 38): volta linha por linha.
    lembrarAuditoria() {
      if (estado.auditoria) return
      estado.auditoria = JSON.parse(sqlDescartavel("select coalesce(json_agg(x order by x.id), '[]') from app.admin_auditoria x"))
      gravar()
    },
    // Antes de enviar uma foto ao bucket.
    lembrarFoto(caminho) { estado.arquivos.push(caminho); gravar() },
    // Uma vez só, mesmo que o fim da prova e o Ctrl+C peçam juntos. Devolve o que não voltou.
    desfazer: () => (volta ??= restaurar(estado)),
  }
}
