// admin-v1:contas — as 8 contas de teste do painel, só na pilha descartável:
// dono_teste, moderacao_teste, analise_teste, consulta_teste, gestao_teste, personalizado_teste,
// desativado_teste e cidadao_teste (todas @teste.local).
// - Cria por auth.admin.createUser (chave de serviço só em memória), dá o apelido pela RPC do app.
// - Inscreve o TOTP com o totp() de scripts/teste/admin-mfa.mjs e confirma em aal2 (menos o cidadão).
// - Grava a equipe em app.admin_equipe/admin_permissoes com os perfis de fixtures/permissoes.json.
// - Senhas e segredos TOTP vão só para scripts/admin-v1/.contas.json (git-ignorado); nunca são impressos.
// - dono_teste vira proprietário por app.definir_proprietario (lote 02, D10), o mesmo comando da
//   implantação: tornarProprietario().
import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { totp } from '../teste/admin-mfa.mjs'
import {
  AQUI, ARQUIVO_CONTAS, cliente, ehPrincipal, ErroCurto, lerAmbiente, lit, rodar, sqlDescartavel, statusDescartavel,
} from './comum.mjs'

export const FIXTURE = JSON.parse(readFileSync(join(AQUI, 'fixtures', 'permissoes.json'), 'utf8'))
export const CONTAS = Object.keys(FIXTURE.contas_teste)
export const emailDe = (nome) => `${nome}@teste.local`
export const NOMES = {
  dono_teste: 'Dono de teste', moderacao_teste: 'Moderação de teste', analise_teste: 'Análise de teste',
  consulta_teste: 'Consulta de teste', gestao_teste: 'Gestão de teste', personalizado_teste: 'Personalizado de teste',
  desativado_teste: 'Desativado de teste', cidadao_teste: 'Cidadão de teste',
}

// Matriz da conta: a do perfil pronto ou a própria (personalizado).
export function matrizDe(conta) {
  const c = FIXTURE.contas_teste[conta]
  return c.matriz ?? FIXTURE.perfis[c.perfil] ?? {}
}

// SQL que apaga as notas de quem está saindo da equipe de prova (quais: consulta de ids de admin_equipe).
// A tabela é só de acréscimo e segura o autor: o gatilho sai e volta na mesma transação.
export const apagarNotasDe = (quais) => `
alter table app.admin_notas disable trigger user;
delete from app.admin_notas where autor in (${quais});
alter table app.admin_notas enable trigger user;`

// Apaga as contas de teste do painel (e o que elas deixaram) na pilha descartável.
export function apagar(nomes = CONTAS) {
  const emails = nomes.map((n) => lit(emailDe(n))).join(', ')
  sqlDescartavel(`
begin;
-- o dono de teste também sai: a trava de "ao menos um dono" (app.garantir_proprietario) aceita a
-- manutenção só nesta conexão direta como postgres
set local app.manutencao_equipe = '1';
create temp table _c on commit drop as select id from auth.users where lower(email) in (${emails});
${apagarNotasDe(`select id from app.admin_equipe where lower(email::text) in (${emails}) or usuario_id in (select id from _c)`)}
delete from app.admin_equipe where lower(email::text) in (${emails}) or usuario_id in (select id from _c);
delete from public.pontos_lancamentos where usuario_id in (select id from _c);
delete from public.relatos where usuario_id in (select id from _c);
delete from public.vistos where usuario_id in (select id from _c);
delete from public.sinais_suspeita where usuario_id in (select id from _c);
delete from public.sorteios where usuario_id in (select id from _c);
delete from public.perfis where id in (select id from _c);
delete from auth.users where id in (select id from _c);
commit;`)
}

// Torna a conta proprietária pelo caminho oficial (app.definir_proprietario, só postgres executa).
// Nunca marca proprietário por fora da função. Falha com mensagem clara se a função não existe.
export function tornarProprietario(conta) {
  const existe = sqlDescartavel("select to_regprocedure('app.definir_proprietario(extensions.citext)') is not null")
  if (existe !== 't') throw new ErroCurto('app.definir_proprietario não existe: aplique as migrações do lote 02 (db reset).')
  const membro = sqlDescartavel(`select app.definir_proprietario(${lit(conta.email)}::extensions.citext);`)
  if (!/^[0-9a-f-]{36}$/.test(membro)) throw new ErroCurto(`definir_proprietario ${conta.nome}: resposta inesperada.`)
  return { feito: true, membro }
}

function gravarEquipe(conta) {
  const c = FIXTURE.contas_teste[conta.nome]
  const matriz = matrizDe(conta.nome)
  const linhas = Object.entries(matriz).map(([area, letras]) =>
    `((select id from m), ${lit(area)}, ${letras.includes('R')}, ${letras.includes('W')}, ${letras.includes('X')})`)
  sqlDescartavel(`
begin;
with m as (
  insert into app.admin_equipe (usuario_id, email, nome, perfil, proprietario, ativo, convite)
  values (${lit(conta.id)}, ${lit(emailDe(conta.nome))}, ${lit(NOMES[conta.nome])}, ${lit(c.perfil)}, false, ${c.ativo !== false}, 'vinculado')
  returning id
)
${linhas.length ? `insert into app.admin_permissoes (membro_id, area, ler, alterar, exportar) values ${linhas.join(', ')}` : 'select 1 from m'};
-- como nas funções da equipe: quem está ativo e vinculado tem perfis.admin
select app.sincronizar_perfil_admin(${lit(conta.id)}, ${c.ativo !== false});
commit;`)
}

async function criar(env, nome) {
  const senha = randomBytes(18).toString('base64url') + 'aA1!'
  const servico = cliente(env.url, env.service)
  const criada = await servico.auth.admin.createUser({ email: emailDe(nome), password: senha, email_confirm: true })
  if (criada.error) throw new ErroCurto(`criar ${nome}: ${criada.error.message}`)
  const c = cliente(env.url, env.anon)
  const entrou = await c.auth.signInWithPassword({ email: emailDe(nome), password: senha })
  if (entrou.error) throw new ErroCurto(`entrar ${nome}: ${entrou.error.message}`)
  const ap = await c.rpc('definir_apelido', { p_apelido: nome })
  if (ap.error) throw new ErroCurto(`definir_apelido ${nome}: ${ap.error.message}`)
  const conta = { nome, email: emailDe(nome), id: criada.data.user.id, senha }
  if (FIXTURE.contas_teste[nome].totp) {
    const cadastro = await c.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'Juntos de Olho' })
    if (cadastro.error) throw new ErroCurto(`cadastrar o TOTP de ${nome}: ${cadastro.error.message}`)
    const v = await c.auth.mfa.challengeAndVerify({ factorId: cadastro.data.id, code: totp(cadastro.data.totp.secret) })
    if (v.error) throw new ErroCurto(`confirmar o TOTP de ${nome}: ${v.error.message}`)
    conta.totp = cadastro.data.totp.secret
    conta.fator = cadastro.data.id
    const aal = JSON.parse(Buffer.from((await c.auth.getSession()).data.session.access_token.split('.')[1], 'base64url').toString()).aal
    if (aal !== 'aal2') throw new ErroCurto(`${nome}: sessão em ${aal} depois do TOTP`)
  }
  await c.auth.signOut()
  return conta
}

export async function criarContas() {
  lerAmbiente()
  const env = statusDescartavel()
  apagar()
  const contas = []
  for (const nome of CONTAS) contas.push(await criar(env, nome))
  // Senhas e segredos só no arquivo, antes de qualquer passo que possa falhar.
  writeFileSync(ARQUIVO_CONTAS, JSON.stringify({ api_url: env.url, contas }, null, 2) + '\n')
  for (const conta of contas) if (FIXTURE.contas_teste[conta.nome].membro !== false) gravarEquipe(conta)
  const dono = tornarProprietario(contas.find((c) => c.nome === 'dono_teste'))
  const resumo = sqlDescartavel(`select json_agg(json_build_object('apelido', p.apelido, 'perfil', e.perfil, 'ativo', e.ativo,
      'areas', (select count(*) from app.admin_permissoes x where x.membro_id = e.id),
      'totp', exists (select 1 from auth.mfa_factors f where f.user_id = u.id and f.status = 'verified')) order by p.apelido)
    from auth.users u join public.perfis p on p.id = u.id left join app.admin_equipe e on e.usuario_id = u.id
   where u.email like '%\\_teste@teste.local' escape '\\'`)
  return { contas: contas.map(({ nome, id }) => ({ nome, id })), dono, resumo: JSON.parse(resumo) }
}

// As contas estão no arquivo, e cada membro tem o nome, o perfil, a situação e as letras da fixture? As capturas trocam a equipe pela
// do kit, e uma prova morta no meio pode deixar uma letra a menos.
export function contasCertas() {
  if (!existsSync(ARQUIVO_CONTAS)) return false
  const ordenar = (o) => JSON.stringify(Object.entries(o).filter(([, l]) => l).sort())
  const gravadas = JSON.parse(sqlDescartavel(`select coalesce(json_object_agg(split_part(e.email::text, '@', 1), json_build_object('nome', e.nome, 'perfil', e.perfil, 'ativo', e.ativo, 'admin', (select pf.admin from public.perfis pf where pf.id = e.usuario_id), 'letras',
      (select coalesce(json_object_agg(p.area, case when p.ler then 'R' else '' end || case when p.alterar then 'W' else '' end || case when p.exportar then 'X' else '' end), '{}') from app.admin_permissoes p where p.membro_id = e.id))), '{}')
    from app.admin_equipe e where e.email::text in (${CONTAS.map((n) => lit(emailDe(n))).join(', ')}) and e.usuario_id is not null`))
  return CONTAS.filter((n) => FIXTURE.contas_teste[n].membro !== false).every((n) => {
    const [c, g] = [FIXTURE.contas_teste[n], gravadas[n]]
    return g && g.nome === NOMES[n] && g.perfil === c.perfil && g.ativo === (c.ativo !== false) && g.admin === g.ativo && ordenar(g.letras) === ordenar(matrizDe(n))
  })
}

if (ehPrincipal(import.meta.url)) {
  rodar(async () => {
    const r = await criarContas()
    for (const x of r.resumo) console.log(`${x.apelido}: ${x.perfil ?? 'cidadão'}${x.perfil ? (x.ativo ? ', ativo' : ', desativado') : ''}, ${x.areas} áreas, TOTP ${x.totp ? 'sim' : 'não'}`)
    console.log(`dono_teste proprietário: ${r.dono.feito ? 'sim' : 'pendente — ' + r.dono.motivo}`)
    console.log('Senhas e segredos gravados só em scripts/admin-v1/.contas.json.')
  })
}
