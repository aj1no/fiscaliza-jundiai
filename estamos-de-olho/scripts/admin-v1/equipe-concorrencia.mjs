// admin-v1:equipe-concorrencia — duas corridas da equipe, com duas conexões de verdade. Só na pilha descartável.
// 1. Dois proprietários excluem a própria conta ao mesmo tempo: o segundo espera e recebe dono_unico.
// 2. Duas criações de membro com o mesmo e-mail: a segunda espera e recebe email_em_uso, e não o 23505.
// O pgTAP não prova isto: cada arquivo é uma conexão só. Cria contas e membros próprios e os apaga; os outros
// proprietários deixam de ser donos só durante a prova; as linhas de auditoria ficam (são imutáveis).
// Uso (em web/, com a pilha de pé): npm run admin-v1:equipe-concorrencia
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { CONTAINER_DB, ErroCurto, exigirContainerDescartavel, lerAmbiente, lit, rodar, sqlDescartavel } from './comum.mjs'

const DONOS = ['dono_a_concorrencia@teste.local', 'dono_b_concorrencia@teste.local']
const NOVO = 'convite_concorrencia@teste.local'
const espera = (ms) => new Promise((r) => setTimeout(r, ms))

// Uma sessão psql aberta; um erro aborta só a transação dela, e a marca seguinte ainda sai.
function sessao() {
  const p = spawn('docker', ['exec', '-i', exigirContainerDescartavel(CONTAINER_DB), 'psql', '-U', 'postgres', '-d', 'postgres', '-At', '-q'],
    { stdio: ['pipe', 'pipe', 'pipe'] })
  let saida = ''
  let erros = ''
  p.stdout.on('data', (d) => { saida += d })
  p.stderr.on('data', (d) => { erros += d })
  return {
    envia: (texto) => p.stdin.write(texto + '\n'),
    viu: (marca) => saida.includes(marca),
    async ate(marca, ms = 20000) {
      const fim = Date.now() + ms
      while (!saida.includes(marca)) {
        if (Date.now() > fim) throw new ErroCurto(`a marca ${marca} não chegou em ${ms} ms. ${erros.trim()}`)
        await espera(20)
      }
    },
    erros: () => erros.trim(),
    fechar: () => new Promise((r) => { p.on('close', r); p.stdin.end() }),
  }
}

const pedir = (uid, chamada, marca) => `begin;
set local role authenticated;
set local request.jwt.claims = ${lit(JSON.stringify({ sub: uid, role: 'authenticated', aal: 'aal2' }))};
${chamada};
\\echo ${marca}`

// A faz e segura; B pede e tem de esperar; A confirma; devolve o erro de B.
async function corrida(chamadaA, chamadaB) {
  const a = sessao()
  const b = sessao()
  try {
    a.envia(pedir(...chamadaA, 'A1'))
    await a.ate('A1')
    b.envia(`\\echo B0\n${pedir(...chamadaB, 'B1')}`)
    await b.ate('B0')
    await espera(700)
    const esperou = !b.viu('B1')
    a.envia('commit;\n\\echo A2')
    await a.ate('A2')
    await b.ate('B1')
    b.envia('commit;')
    return { esperou, erroA: a.erros(), erroB: b.erros() }
  } finally {
    await Promise.all([a.fechar(), b.fechar()])
  }
}

const emails = [...DONOS, NOVO].map(lit).join(', ')
const limpar = () => sqlDescartavel(`
begin;
set local app.manutencao_equipe = '1';
delete from app.admin_equipe where email in (${emails});
delete from public.perfis where id in (select id from auth.users where email in (${emails}));
delete from auth.users where email in (${emails});
commit;`)

async function main() {
  lerAmbiente()
  limpar()
  const ids = DONOS.map(() => randomUUID())
  let outros = ''
  const falhas = []
  try {
    sqlDescartavel(DONOS.map((email, i) => `
insert into auth.users (id, aud, role, email, email_confirmed_at, created_at, updated_at)
values (${lit(ids[i])}::uuid, 'authenticated', 'authenticated', ${lit(email)}, now(), now(), now());
insert into public.perfis (id, criado_em) values (${lit(ids[i])}::uuid, now()) on conflict do nothing;
insert into app.admin_equipe (usuario_id, email, nome, perfil, proprietario, convite)
values (${lit(ids[i])}::uuid, ${lit(email)}, 'Dono de teste ${i + 1}', 'gestao', true, 'vinculado');`).join(''))

    // 2 primeiro: depois da corrida 1 sobra um dono só, que é quem cria
    const salvar = () => `select public.admin_equipe_salvar(null, 'Convite de teste', ${lit(NOVO)}, 'consulta', null, null, ${lit(randomUUID())}::uuid)`
    const c = await corrida([ids[0], salvar()], [ids[1], salvar()])
    if (!c.esperou || c.erroA || !/ERROR: +email_em_uso/.test(c.erroB)) falhas.push(`mesmo e-mail: esperou=${c.esperou}; A="${c.erroA}"; B="${c.erroB.split('\n')[0]}"`)
    else console.log('OK mesmo e-mail: B esperou A e recebeu email_em_uso')

    outros = sqlDescartavel(`
with x as (select id from app.admin_equipe where proprietario and usuario_id is not null and email not in (${emails}))
select coalesce(string_agg(id::text, ','), '') from x;`).trim()
    if (outros) sqlDescartavel(`update app.admin_equipe set proprietario = false where id = any (${lit(`{${outros}}`)}::uuid[]);`)
    const d = await corrida([ids[0], 'select public.excluir_minha_conta()'], [ids[1], 'select public.excluir_minha_conta()'])
    const donos = sqlDescartavel(`select count(*) from app.admin_equipe where proprietario and ativo and usuario_id is not null;`).trim()
    if (!d.esperou || d.erroA || !/ERROR: +dono_unico/.test(d.erroB) || donos !== '1') falhas.push(`dois donos: esperou=${d.esperou}; A="${d.erroA}"; B="${d.erroB.split('\n')[0]}"; donos depois=${donos}`)
    else console.log('OK dois donos: B esperou A e recebeu dono_unico; ficou um dono')
  } finally {
    if (outros) sqlDescartavel(`update app.admin_equipe set proprietario = true where id = any (${lit(`{${outros}}`)}::uuid[]);`)
    limpar()
  }
  if (falhas.length) throw new ErroCurto(`FALHOU ${falhas.join(' | ')}`)
}

rodar(main)
