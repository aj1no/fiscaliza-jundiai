// admin-v1:contas — as 8 contas de teste do painel, só na pilha descartável:
// dono_teste, moderacao_teste, analise_teste, consulta_teste, gestao_teste, personalizado_teste,
// desativado_teste e cidadao_teste (todas @teste.local).
// - Cria por auth.admin.createUser (chave de serviço só em memória), dá o apelido pela RPC do app.
// - Inscreve o TOTP com o totp() de scripts/teste/admin-mfa.mjs e confirma em aal2 (menos o cidadão).
// - Grava a equipe em app.admin_equipe/admin_permissoes com os perfis de fixtures/permissoes.json.
// - Senhas e segredos TOTP vão só para scripts/admin-v1/.contas.json (git-ignorado); nunca são impressos.
// - Tornar dono_teste proprietário depende de app.definir_proprietario, que nasce no lote 02:
//   o gancho é tornarProprietario(), único lugar a preencher.
import { randomBytes } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { totp } from '../teste/admin-mfa.mjs'
import {
  AQUI, ARQUIVO_CONTAS, cliente, ehPrincipal, ErroCurto, lerAmbiente, lit, rodar, sqlDescartavel, statusDescartavel,
} from './comum.mjs'

export const FIXTURE = JSON.parse(readFileSync(join(AQUI, 'fixtures', 'permissoes.json'), 'utf8'))
export const CONTAS = Object.keys(FIXTURE.contas_teste)
export const emailDe = (nome) => `${nome}@teste.local`
const NOMES = {
  dono_teste: 'Dono de teste', moderacao_teste: 'Moderação de teste', analise_teste: 'Análise de teste',
  consulta_teste: 'Consulta de teste', gestao_teste: 'Gestão de teste', personalizado_teste: 'Personalizado de teste',
  desativado_teste: 'Desativado de teste', cidadao_teste: 'Cidadão de teste',
}

// Matriz da conta: a do perfil pronto ou a própria (personalizado).
export function matrizDe(conta) {
  const c = FIXTURE.contas_teste[conta]
  return c.matriz ?? FIXTURE.perfis[c.perfil] ?? {}
}

// Apaga as contas de teste do painel (e o que elas deixaram) na pilha descartável.
export function apagar(nomes = CONTAS) {
  const emails = nomes.map((n) => lit(emailDe(n))).join(', ')
  sqlDescartavel(`
begin;
create temp table _c on commit drop as select id from auth.users where lower(email) in (${emails});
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

// GANCHO DO LOTE 02: tornar a conta proprietária pelo caminho oficial (app.definir_proprietario).
// Até a função existir, não faz nada e diz o porquê. Quando ela existir e este gancho ainda não tiver
// sido preenchido, falha: nunca marca proprietário por fora da função.
export function tornarProprietario(conta) {
  const existe = sqlDescartavel("select to_regproc('app.definir_proprietario') is not null")
  if (existe !== 't') return { feito: false, motivo: 'app.definir_proprietario ainda não existe (lote 02)' }
  throw new ErroCurto(`app.definir_proprietario já existe: preencha tornarProprietario() em contas.mjs para ${conta.nome}.`)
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

if (ehPrincipal(import.meta.url)) {
  rodar(async () => {
    const r = await criarContas()
    for (const x of r.resumo) console.log(`${x.apelido}: ${x.perfil ?? 'cidadão'}${x.perfil ? (x.ativo ? ', ativo' : ', desativado') : ''}, ${x.areas} áreas, TOTP ${x.totp ? 'sim' : 'não'}`)
    console.log(`dono_teste proprietário: ${r.dono.feito ? 'sim' : 'pendente — ' + r.dono.motivo}`)
    console.log('Senhas e segredos gravados só em scripts/admin-v1/.contas.json.')
  })
}
