// Contas sintéticas (só no Supabase local), para a prova da segunda etapa no servidor e para a prova final da v5:
// - contaAdminMfa(): um admin com o aplicativo autenticador (TOTP) cadastrado pela API do Supabase local. O código
//   sai do segredo devolvido no cadastro (RFC 6238, node:crypto). Devolve a sessão em aal1 (o servidor pede o código)
//   e a sessão em aal2 (o servidor aceita). Os pares 17 e 18, que também a usavam, saíram com a tela anterior.
// - contaSemApelido(): uma conta que entrou e ainda não escolheu o apelido (par 16 da prova final).
// A senha é aleatória e o segredo e os códigos nunca são impressos. apagar() tira as contas do banco.
// Uso direto: npm run teste:admin-mfa (cria, confere aal1/aal2 e apaga; imprime só o resultado).
import { createHmac, randomBytes } from 'node:crypto'
import { ambienteLocal, cliente, ehPrincipal, ErroCurto, lit, rodar, sql } from './comum.mjs'

export const EMAIL_ADMIN_MFA = 'admin_mfa_teste@teste.local'
export const APELIDO_ADMIN_MFA = 'admin_mfa'
export const EMAIL_SEM_APELIDO = 'sem_apelido_teste@teste.local'

// Base32 (RFC 4648, sem preenchimento) para bytes.
export function base32(texto) {
  const alfabeto = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
  let bits = 0
  let valor = 0
  const saida = []
  for (const ch of String(texto).replace(/=+$/, '').toUpperCase()) {
    const i = alfabeto.indexOf(ch)
    if (i < 0) throw new Error('segredo TOTP inválido')
    valor = (valor << 5) | i
    bits += 5
    if (bits >= 8) { saida.push((valor >>> (bits - 8)) & 255); bits -= 8 }
  }
  return Buffer.from(saida)
}

// Código TOTP de 6 dígitos (RFC 6238: HMAC-SHA1, passo de 30 s) para o segredo em base32.
export function totp(segredo, agoraMs = Date.now(), passo = 30) {
  const contador = Buffer.alloc(8)
  contador.writeBigUInt64BE(BigInt(Math.floor(agoraMs / 1000 / passo)))
  const h = createHmac('sha1', base32(segredo)).update(contador).digest()
  const o = h[h.length - 1] & 15
  const n = ((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3]
  return String(n % 1_000_000).padStart(6, '0')
}

// O que apaga as contas sintéticas (e o que elas deixaram), em uma transação. O membro da equipe do painel, que nasce quando a
// conta vira admin, sai antes da conta: a chave dele só anula o vínculo. A trava do proprietário continua valendo.
export function sqlDeApagar(emails) {
  const lista = emails.map((e) => lit(e.toLowerCase())).join(', ')
  return `
begin;
create temp table _c on commit drop as select id from auth.users where lower(email) in (${lista});
do $equipe$ begin
  if to_regclass('app.admin_equipe') is not null then
    delete from app.admin_equipe where usuario_id in (select id from _c) or lower(email::text) in (${lista});
  end if;
end $equipe$;
delete from public.pontos_lancamentos where usuario_id in (select id from _c);
delete from public.relatos where usuario_id in (select id from _c);
delete from public.sinais_suspeita where usuario_id in (select id from _c);
delete from public.vistos where usuario_id in (select id from _c);
delete from public.sorteios where usuario_id in (select id from _c);
delete from public.perfis where id in (select id from _c);
delete from auth.users where id in (select id from _c);
commit;`
}
export const apagar = (emails = [EMAIL_ADMIN_MFA, EMAIL_SEM_APELIDO]) => { sql(sqlDeApagar(emails)) }

async function criarEEntrar(env, email) {
  const senha = randomBytes(18).toString('base64url') + 'aA1!'
  const criada = await cliente(env.url, env.service).auth.admin.createUser({ email, password: senha, email_confirm: true })
  if (criada.error) throw new ErroCurto(`criar ${email}: ${criada.error.message}`)
  const entrar = async () => {
    const c = cliente(env.url, env.anon)
    const { data, error } = await c.auth.signInWithPassword({ email, password: senha })
    if (error || !data.session) throw new ErroCurto(`entrar ${email}: ${error?.message ?? 'sem sessão'}`)
    return { c, sessao: data.session }
  }
  return { id: criada.data.user.id, entrar }
}

const aalDe = (sessao) => JSON.parse(Buffer.from(sessao.access_token.split('.')[1], 'base64url').toString('utf8')).aal

export async function contaAdminMfa() {
  const env = ambienteLocal()
  apagar([EMAIL_ADMIN_MFA])
  const { id, entrar } = await criarEEntrar(env, EMAIL_ADMIN_MFA)
  let { c } = await entrar()
  const ap = await c.rpc('definir_apelido', { p_apelido: APELIDO_ADMIN_MFA })
  if (ap.error) throw new ErroCurto(`definir_apelido: ${ap.error.message}`)
  sql(`update public.perfis set admin = true where id = ${lit(id)};`)
  const cadastro = await c.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'Juntos de Olho' })
  if (cadastro.error) throw new ErroCurto(`cadastrar o TOTP: ${cadastro.error.message}`)
  const segredo = cadastro.data.totp.secret
  const v = await c.auth.mfa.challengeAndVerify({ factorId: cadastro.data.id, code: totp(segredo) })
  if (v.error) throw new ErroCurto(`confirmar o TOTP: ${v.error.message}`)
  const aal2 = (await c.auth.getSession()).data.session
  // Uma entrada nova com a senha volta em aal1 com o fator já verificado: a administração pede o código.
  ;({ c } = await entrar())
  const aal1 = (await c.auth.getSession()).data.session
  if (aalDe(aal2) !== 'aal2' || aalDe(aal1) !== 'aal1') throw new ErroCurto(`níveis inesperados: ${aalDe(aal1)} / ${aalDe(aal2)}`)
  return { id, aal1, aal2, apagar: () => apagar([EMAIL_ADMIN_MFA]) }
}

export async function contaSemApelido() {
  const env = ambienteLocal()
  apagar([EMAIL_SEM_APELIDO])
  const { id, entrar } = await criarEEntrar(env, EMAIL_SEM_APELIDO)
  const { sessao } = await entrar()
  return { id, sessao, apagar: () => apagar([EMAIL_SEM_APELIDO]) }
}

async function main() {
  const env = ambienteLocal()
  const conta = await contaAdminMfa()
  try {
    const resumo = async (sessao) => {
      const c = cliente(env.url, env.anon)
      await c.auth.setSession({ access_token: sessao.access_token, refresh_token: sessao.refresh_token })
      const { data, error } = await c.rpc('admin_resumo')
      if (error) throw new ErroCurto(`admin_resumo: ${error.message}`)
      return data
    }
    const [r1, r2] = [await resumo(conta.aal1), await resumo(conta.aal2)]
    if (r1?.precisa_mfa !== true || r2?.precisa_mfa !== false) throw new ErroCurto(`admin_resumo: aal1 ${JSON.stringify(r1)}, aal2 ${JSON.stringify(r2)}`)
    console.log('admin-mfa: aal1 pede o código (precisa_mfa=true); aal2 abre a administração (precisa_mfa=false)')
  } finally {
    conta.apagar()
  }
}

if (ehPrincipal(import.meta.url)) rodar(main)
