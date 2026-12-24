// admin-v1:decisao-concorrencia — duas conexões decidem a mesma coisa ao mesmo tempo. Só na pilha descartável.
// A decide e segura a transação; B decide e tem de esperar; depois A confirma. Com operações diferentes, B recebe
// estado_mudou e nada dela fica gravado. Com a mesma operação, B devolve a resposta de A. Sempre uma linha de auditoria.
// Vale para ocorrência, relato e conta. O pgTAP não prova isto: cada arquivo é uma conexão só.
// Cria contas e uma ocorrência próprias e as apaga; as linhas de auditoria ficam (são imutáveis) até recriar a pilha.
// Uso (em web/, com a pilha de pé): npm run admin-v1:decisao-concorrencia
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { CONTAINER_DB, ErroCurto, exigirContainerDescartavel, lerAmbiente, lit, rodar, sqlDescartavel } from './comum.mjs'

const EMAIL = 'decisao_concorrencia_teste@teste.local'
const EMAIL_CIDADAO = 'decisao_concorrencia_cidadao@teste.local'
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
    resposta: () => saida.split(/\r?\n/).find((l) => l.startsWith('{')) ?? null,
    erros: () => erros.trim(),
    fechar: () => new Promise((r) => { p.on('close', r); p.stdin.end() }),
  }
}

const DAQUI = `(select id from auth.users where email in (${lit(EMAIL)}, ${lit(EMAIL_CIDADAO)}))`

function limpar(problema) {
  sqlDescartavel(`
begin;
delete from app.admin_operacoes where ator in ${DAQUI};
delete from app.admin_equipe where email = ${lit(EMAIL)};
delete from public.sinais_suspeita where usuario_id in ${DAQUI};
delete from public.denuncias where usuario_id in ${DAQUI};
delete from public.problemas where id = ${lit(problema)}::uuid;
create temp table _c on commit drop as select id from auth.users where id in ${DAQUI};
delete from public.perfis where id in (select id from _c);
delete from auth.users where id in (select id from _c);
commit;`)
}

async function main() {
  lerAmbiente()
  const [u, cidadao, problema, relato, sinal] = Array.from({ length: 5 }, () => randomUUID())
  const estado = { status: 'pendente', em_analise: true, analise_motivo: 'publicacao', ciclo_atual: 1 }
  // cada caso volta ao ponto de partida antes de cada disputa
  const casos = {
    'ocorrência': {
      preparar: `update public.problemas set status = 'pendente', em_analise = true, analise_motivo = 'publicacao', analise_recusada_em = null where id = ${lit(problema)}::uuid;`,
      pedir: (op, primeira) => `public.admin_decidir_problema(${lit(problema)}::uuid, 'publicacao', ${lit(primeira ? 'recusar' : 'aprovar')}, 'Disputa', ${lit(JSON.stringify(estado))}::jsonb, ${lit(op)}::uuid)`,
    },
    relato: {
      preparar: `update public.relatos set oculto = false where id = ${lit(relato)}::uuid;
update public.denuncias set decisao = null, decidido_em = null, decidido_por = null where relato_id = ${lit(relato)}::uuid;`,
      pedir: (op, primeira) => `public.admin_decidir_relato(${lit(relato)}::uuid, ${lit(primeira ? 'ocultar' : 'dispensar')}, 'Disputa', ${lit(op)}::uuid)`,
    },
    conta: {
      preparar: `update public.perfis set em_observacao = true, observacao_desde = now(), liberada_em = null where id = ${lit(cidadao)}::uuid;
delete from app.sinais_revisao where sinal_id = ${lit(sinal)}::uuid;`,
      pedir: (op, primeira) => `public.admin_decidir_conta(${lit(cidadao)}::uuid, ${lit(primeira ? 'manter' : 'liberar')}, 'Disputa', array[${lit(sinal)}]::uuid[], '{"em_observacao":true}'::jsonb, ${lit(op)}::uuid)`,
    },
  }
  limpar(problema)
  try {
    sqlDescartavel(`
begin;
insert into auth.users (id, aud, role, email, email_confirmed_at, created_at, updated_at)
values (${lit(u)}::uuid, 'authenticated', 'authenticated', ${lit(EMAIL)}, now(), now(), now()),
       (${lit(cidadao)}::uuid, 'authenticated', 'authenticated', ${lit(EMAIL_CIDADAO)}, now(), now(), now());
insert into public.perfis (id, criado_em) values (${lit(u)}::uuid, now()), (${lit(cidadao)}::uuid, now()) on conflict do nothing;
with m as (
  insert into app.admin_equipe (usuario_id, email, nome, perfil, convite)
  values (${lit(u)}::uuid, ${lit(EMAIL)}, 'Concorrência de teste', 'personalizado', 'vinculado') returning id)
insert into app.admin_permissoes (membro_id, area, ler, alterar, exportar) select m.id, a, true, a = 'moderacao', false from m, unnest(array['lista', 'moderacao']) a;
insert into public.problemas (id, categoria, ponto, status) values (${lit(problema)}::uuid, 'buraco', app.ponto_de(-23.1857, -46.8978), 'pendente');
insert into public.ciclos (problema_id, numero, inicio) values (${lit(problema)}::uuid, 1, now());
insert into public.relatos (id, problema_id, ciclo, usuario_id, categoria, ponto) values (${lit(relato)}::uuid, ${lit(problema)}::uuid, 1, ${lit(cidadao)}::uuid, 'buraco', app.ponto_de(-23.1857, -46.8978));
insert into public.denuncias (relato_id, usuario_id, motivo) values (${lit(relato)}::uuid, ${lit(u)}::uuid, 'Disputa');
insert into public.sinais_suspeita (id, usuario_id, regra, detalhe) values (${lit(sinal)}::uuid, ${lit(cidadao)}::uuid, 'rajada', '{}');
commit;`)
    const claims = JSON.stringify({ sub: u, role: 'authenticated', aal: 'aal2' })
    for (const [nome, caso] of Object.entries(casos)) {
      for (const mesma of [false, true]) {
        sqlDescartavel(`begin;\n${caso.preparar}\ncommit;`)
        const opA = randomUUID()
        const opB = mesma ? opA : randomUUID()
        const titulo = `${nome}, ${mesma ? 'mesma operação' : 'operações diferentes'}`
        const pedir = (op, primeira, marca) => `begin;
set local role authenticated;
set local request.jwt.claims = ${lit(claims)};
select ${caso.pedir(op, primeira)};
\\echo ${marca}`
        const a = sessao('A')
        const b = sessao('B')
        try {
          a.envia(pedir(opA, true, 'A1'))
          await a.ate('A1')
          b.envia(`\\echo B0\n${pedir(opB, mesma, 'B1')}`)
          await b.ate('B0')
          await espera(500)
          if (b.viu('B1')) throw new ErroCurto(`FALHOU ${titulo}: B não esperou A`)
          a.envia('commit;\\echo A2')
          await a.ate('A2')
          await b.ate('B1')
          b.envia('commit;')
        } finally {
          await Promise.all([a.fechar(), b.fechar()])
        }
        if (a.erros() || !a.resposta()) throw new ErroCurto(`FALHOU ${titulo}: A não decidiu. ${a.erros()}`)
        if (mesma ? b.erros() || a.resposta() !== b.resposta() : b.resposta() || !/ERROR:\s+estado_mudou/.test(b.erros())) {
          throw new ErroCurto(`FALHOU ${titulo}: B respondeu ${b.resposta()} ${b.erros()}`)
        }
        const linhas = sqlDescartavel(`select count(*) || ' ' || count(*) filter (where operacao_id = ${lit(opA)}::uuid) from app.admin_auditoria where operacao_id in (${lit(opA)}::uuid, ${lit(opB)}::uuid)`)
        if (linhas !== '1 1') throw new ErroCurto(`FALHOU ${titulo}: linhas de auditoria: ${linhas} (esperado 1 1)`)
        console.log(`OK ${titulo}: B esperou A; ${mesma ? 'mesma resposta' : 'B recebeu estado_mudou'}; 1 linha de auditoria`)
      }
    }
  } finally {
    limpar(problema)
  }
}

rodar(main)
