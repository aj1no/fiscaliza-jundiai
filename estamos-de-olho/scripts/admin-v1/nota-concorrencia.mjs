// admin-v1:nota-concorrencia — duas conexões pedem a mesma nota, com a mesma p_operacao, ao mesmo tempo. Só na
// pilha descartável. A abre a transação, grava e segura; B pede igual e tem de esperar; depois A confirma e B
// devolve a mesma nota. No fim: uma nota e uma linha de auditoria.
// O pgTAP não prova isto: cada arquivo é uma conexão só. Cria um membro e uma ocorrência próprios e os apaga; a
// linha de auditoria fica (é imutável) até o próximo recriar da pilha.
// Uso (em web/, com a pilha de pé): npm run admin-v1:nota-concorrencia
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { CONTAINER_DB, ErroCurto, exigirContainerDescartavel, lerAmbiente, lit, rodar, sqlDescartavel } from './comum.mjs'
import { apagarNotasDe } from './contas.mjs'

const EMAIL = 'nota_concorrencia_teste@teste.local'
const RODADAS = 3
const espera = (ms) => new Promise((r) => setTimeout(r, ms))

// Uma sessão psql aberta; ate() espera uma marca impressa por \echo.
function sessao(nome) {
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
        if (Date.now() > fim) throw new ErroCurto(`${nome}: a marca ${marca} não chegou em ${ms} ms. ${erros.trim()}`)
        await espera(20)
      }
    },
    nota: () => saida.split(/\r?\n/).find((l) => l.startsWith('{')) ?? null,
    erros: () => erros.trim(),
    fechar: () => new Promise((r) => { p.on('close', r); p.stdin.end() }),
  }
}

function limpar(problema) {
  sqlDescartavel(`
begin;
create temp table _c on commit drop as select id from auth.users where email = ${lit(EMAIL)};
${apagarNotasDe(`select id from app.admin_equipe where email = ${lit(EMAIL)}`)}
delete from app.admin_equipe where email = ${lit(EMAIL)};
delete from public.problemas where id = ${lit(problema)}::uuid;
delete from public.perfis where id in (select id from _c);
delete from auth.users where id in (select id from _c);
commit;`)
}

async function main() {
  lerAmbiente()
  const u = randomUUID()
  const problema = randomUUID()
  limpar(problema)
  try {
    sqlDescartavel(`
begin;
insert into auth.users (id, aud, role, email, email_confirmed_at, created_at, updated_at)
values (${lit(u)}::uuid, 'authenticated', 'authenticated', ${lit(EMAIL)}, now(), now(), now());
insert into public.perfis (id, criado_em) values (${lit(u)}::uuid, now()) on conflict do nothing;
with m as (
  insert into app.admin_equipe (usuario_id, email, nome, perfil, convite)
  values (${lit(u)}::uuid, ${lit(EMAIL)}, 'Concorrência de teste', 'personalizado', 'vinculado') returning id)
insert into app.admin_permissoes (membro_id, area, ler, alterar, exportar) select id, 'lista', true, true, false from m;
insert into public.problemas (id, categoria, ponto, status) values (${lit(problema)}::uuid, 'buraco', app.ponto_de(-23.1857, -46.8978), 'aberto');
commit;`)
    for (let rodada = 1; rodada <= RODADAS; rodada++) {
      const op = randomUUID()
      const claims = JSON.stringify({ sub: u, role: 'authenticated', aal: 'aal2' })
      const pedir = (marca) => `begin;
set local role authenticated;
set local request.jwt.claims = ${lit(claims)};
select public.admin_nota_adicionar(${lit(problema)}::uuid, ${lit(`Nota da rodada ${rodada}`)}, ${lit(op)}::uuid);
\\echo ${marca}`
      const a = sessao('A')
      const b = sessao('B')
      try {
        a.envia(pedir('A1'))
        await a.ate('A1')
        b.envia(`\\echo B0\n${pedir('B1')}`)
        await b.ate('B0')
        await espera(500)
        if (b.viu('B1')) throw new ErroCurto(`FALHOU rodada ${rodada}: B não esperou A`)
        a.envia('commit;\\echo A2')
        await a.ate('A2')
        await b.ate('B1')
        b.envia('commit;')
      } finally {
        await Promise.all([a.fechar(), b.fechar()])
      }
      const erros = [a.erros(), b.erros()].filter(Boolean)
      if (erros.length) throw new ErroCurto(`FALHOU rodada ${rodada}: ${erros.join(' | ')}`)
      if (!a.nota() || a.nota() !== b.nota()) throw new ErroCurto(`FALHOU rodada ${rodada}: as respostas são diferentes`)
      const total = sqlDescartavel(`
select (select count(*) from app.admin_notas where problema_id = ${lit(problema)}::uuid and texto = ${lit(`Nota da rodada ${rodada}`)})
    || ' ' || (select count(*) from app.admin_auditoria where operacao_id = ${lit(op)}::uuid)`)
      if (total !== '1 1') throw new ErroCurto(`FALHOU rodada ${rodada}: notas e linhas de auditoria: ${total} (esperado 1 1)`)
      console.log(`OK rodada ${rodada}: B esperou A; mesma resposta; 1 nota e 1 linha de auditoria`)
    }
  } finally {
    limpar(problema)
  }
}

rodar(main)
