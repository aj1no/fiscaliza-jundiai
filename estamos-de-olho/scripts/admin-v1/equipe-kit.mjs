// A equipe e as atividades de exemplo do kit, só na pilha descartável, para as capturas 29 a 34 e 38.
// Os nomes, os perfis, os horários e os motivos são lidos do próprio kit (administradores.js, historico.js
// e dash.js), nunca copiados para cá. O que muda de propósito:
// - o dono é a conta dono_teste, com outro nome: prova que o painel não tem identidade fixa. O nome é curto
//   para não alargar o seletor de pessoas, que tem a largura da maior opção;
// - os e-mails viram <nome>@teste.local;
// - a aprovação e a recusa apontam para a ocorrência mais antiga da semente: os protocolos dos exemplos do kit
//   não existem no banco, e sem o id a atividade não abre a ficha (setas verdes e botão das capturas 32 e 38). Nas
//   33 e 34, que abrem a ficha, cada decisão é de uma ocorrência da semente, também no protocolo (DECIDIDAS);
// - a situação vai como o servidor grava (status: pendente, aberto…).
// Troca a equipe das contas de teste: capturar.mjs a devolve no fim.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { runInNewContext } from 'node:vm'
import { AQUI, ErroCurto, exigirKit, lerAmbiente, lit, sqlDescartavel } from './comum.mjs'
import { apagarNotasDe, emailDe } from './contas.mjs'
import { AGORA_MS } from './semear.mjs'

const FIXTURE = JSON.parse(readFileSync(join(AQUI, 'fixtures', 'permissoes.json'), 'utf8'))
const PERFIS = { 'Moderação': 'moderacao', 'Análise': 'analise', Consulta: 'consulta', 'Gestão': 'gestao' }
const ACOES = {
  approve: 'aprovacao', reject: 'recusa', status: 'decisao', suspend: 'suspensao', ban: 'banimento', revoke: 'reversao',
  rules: 'configuracao', team: 'equipe', note: 'nota', follow: 'acompanhamento', export: 'exportacao', access: 'consulta',
}
const STATUS = { 'Em aberto': 'aberto', 'Em validação': 'pendente', Resolvido: 'resolvido' }

// O literal `const <nome>=[ … ]` de um arquivo do kit, avaliado sozinho e sem acesso a nada.
function literal(fonte, nome) {
  const inicio = fonte.search(new RegExp(`const ${nome}\\s*=\\s*\\[`))
  if (inicio < 0) throw new ErroCurto(`O kit não tem mais "const ${nome}=[".`)
  const abre = fonte.indexOf('[', inicio)
  const fecha = fonte.slice(abre).search(/\n\s*\]/)
  const fim = fonte.indexOf(']', abre + fecha) + 1
  return JSON.parse(JSON.stringify(runInNewContext(fonte.slice(abre, fim), {}, { timeout: 1000 })))
}

// As decisões do kit com ficha (historico.js, fixtures), cada uma numa ocorrência da semente na situação que a decisão deixa: aberta com
// foto, em validação (recusada só durante a captura) e resolvida. Os ajustes de divergencias.json põem as mesmas no kit.
export const DECIDIDAS = { 'JO-30842': 43638, 'JO-30835': 43747, 'JO-30785': 43326 }
export const RECUSADA = DECIDIDAS['JO-30835']
export const recusarNaSemente = (sim) => sqlDescartavel(`update public.problemas set analise_recusada_em = ${sim ? "timestamptz '2026-12-22 14:51-03'" : 'null'} where protocolo = ${RECUSADA}`)

export function lerEquipeDoKit(kit = exigirKit()) {
  const ler = (f) => readFileSync(join(kit, 'referencia', 'painel', f), 'utf8')
  const membros = literal(ler('administradores.js'), 'members').map(([id, nome, , perfil]) => ({ id, nome, perfil: PERFIS[perfil] ?? null }))
  const amostras = literal(ler('historico.js'), 'samples')
    .map(([ator, tipo, alvo, min, texto, mudanca]) => ({ ator, tipo, alvo, ms: AGORA_MS - min * 60000, texto, mudanca: mudanca ?? null }))
  const penas = literal(ler('dash.js'), 'samples')
    .map(([conta, dias, atras, texto]) => ({ ator: 'owner', tipo: dias ? 'suspend' : 'ban', alvo: `Conta #${conta}`, ms: AGORA_MS - Math.round(atras * 86400000), texto, mudanca: ['Acesso à conta', 'Em análise', dias ? `Suspensa por ${dias} dias` : 'Banida'] }))
  return { membros, atividades: [...amostras, ...penas] }
}

export const emailDoMembro = (nome) => nome.split(' ')[0].normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase() + '@teste.local'

// O nome do dono nas capturas; o da equipe de teste volta depois.
export const nomearDono = (nome = 'Dono Teste') => sqlDescartavel(`update app.admin_equipe set nome = ${lit(nome)} where proprietario`)
export function semearEquipeDoKit(dados = lerEquipeDoKit()) {
  lerAmbiente()
  const outros = dados.membros.filter((m) => m.perfil)
  const linhas = outros.map((m, i) => `
insert into app.admin_equipe (email, nome, perfil, convite, criado_em) values
  (${lit(emailDoMembro(m.nome))}, ${lit(m.nome)}, ${lit(m.perfil)}, 'vinculado', timestamptz '2026-12-01 09:00-03' + interval '${i} minutes');
insert into app.admin_permissoes (membro_id, area, ler, alterar, exportar)
  select e.id, x.key, x.value like '%R%', x.value like '%W%', x.value like '%X%'
    from app.admin_equipe e, jsonb_each_text(${lit(JSON.stringify(FIXTURE.perfis[m.perfil]))}::jsonb) x where e.email = ${lit(emailDoMembro(m.nome))};`)
  sqlDescartavel(`begin;${apagarNotasDe('select id from app.admin_equipe where not proprietario')}
delete from app.admin_equipe where not proprietario;
update app.admin_equipe set nome = 'Dono Teste' where proprietario;${linhas.join('')}\ncommit;`)
}

// Deixa no histórico só as atividades do kit (a tabela é só de acréscimo: o gatilho sai e volta na mesma transação).
// comFicha: as decisões de DECIDIDAS no lugar das do kit.
export function semearAtividadesDoKit({ dados = lerEquipeDoKit(), comFicha = false } = {}) {
  lerAmbiente()
  const dono = emailDe('dono_teste')
  const linhas = dados.atividades.map((e) => {
    const nome = dados.membros.find((m) => m.id === e.ator)?.nome
    const email = e.ator === 'owner' ? dono : emailDoMembro(nome)
    const real = comFicha ? DECIDIDAS[e.alvo] : null
    const protocolo = real ?? /^JO-(\d+)$/.exec(e.alvo)?.[1]
    const alvo = protocolo && ['approve', 'reject'].includes(e.tipo) ? `'problema', (select id::text from public.problemas ${real ? `where protocolo = ${real}` : 'order by protocolo limit 1'})` : 'null, null'
    const [campo, antes, depois] = e.mudanca ?? []
    const lado = (v) => (campo ? lit(JSON.stringify(campo === 'Situação' && STATUS[v] ? { status: STATUS[v] } : { [campo]: v })) : 'null')
    const contexto = { origem: 'semente', ...(protocolo ? {} : { alvo: e.alvo }), ...(e.mudanca ? {} : { detalhe: e.texto }) }
    return `insert into app.admin_auditoria (ator, ator_nome, acao, objeto_tipo, objeto_id, protocolo, antes, depois, motivo, contexto, criado_em)
  select coalesce(e.usuario_id, e.id), e.nome, ${lit(ACOES[e.tipo])}, ${alvo}, ${protocolo ?? 'null'}, ${lado(antes)}, ${lado(depois)}, ${e.mudanca ? lit(e.texto) : 'null'}, ${lit(JSON.stringify(contexto))}, ${lit(new Date(e.ms).toISOString())}
    from app.admin_equipe e where e.email = ${lit(email)};`
  })
  sqlDescartavel(`begin;
alter table app.admin_auditoria disable trigger user;
truncate app.admin_auditoria;
${linhas.join('\n')}
alter table app.admin_auditoria enable trigger user;
commit;`)
  const n = Number(sqlDescartavel('select count(*) from app.admin_auditoria'))
  if (n !== dados.atividades.length) throw new ErroCurto(`Atividades do kit: ${n} de ${dados.atividades.length} gravadas.`)
  return n
}
