// admin-v1:decisao-concorrencia [trecho do título] — decisões em conexões simultâneas. Só na pilha descartável.
// - Duas decisões sobre a mesma ocorrência, o mesmo relato ou a mesma conta: B espera A. Com operações diferentes, B
//   recebe estado_mudou e nada dela fica gravado; com a mesma, B devolve a resposta de A. Sempre 1 linha de auditoria.
// - Decisão de conta contra a varredura do cron (app.rodar_varredura, de verdade): nenhuma das duas cai em deadlock,
//   qualquer que seja a primeira. Uma terceira conexão segura a última ocorrência para as duas se cruzarem.
// - A conta contribui em outra ocorrência enquanto a decisão espera, antes ou depois de ela reler a lista: estado_mudou.
// O pgTAP não prova isto: cada arquivo é uma conexão só. Cria contas e ocorrências próprias e as apaga no fim, no
// Ctrl+C e, se a execução foi morta, no começo da seguinte. As linhas de auditoria ficam (são imutáveis) até recriar a
// pilha. A varredura é a do sistema inteiro: também aplica o que o cron de 15 minutos aplicaria às outras contas.
// Uso (em web/, com a pilha de pé): npm run admin-v1:decisao-concorrencia
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { CONTAINER_DB, ErroCurto, exigirContainerDescartavel, lerAmbiente, lit, rodar, sqlDescartavel } from './comum.mjs'

const APP = 'decisao_concorrencia_teste'
const EMAILS = ['membro', 'a', 'b', 'c'].map((x) => `${APP}_${x}@teste.local`)
const DAQUI = `(select id from auth.users where email in (${EMAILS.map(lit).join(', ')}))`
const espera = (ms) => new Promise((r) => setTimeout(r, ms))
const uuid = (x) => `${lit(x)}::uuid`
const json = (x) => `${lit(JSON.stringify(x))}::jsonb`

// Uma sessão psql aberta; ate() espera uma marca impressa por \echo.
function sessao(nome) {
  const p = spawn('docker', ['exec', '-i', '-e', `PGAPPNAME=${APP}`, exigirContainerDescartavel(CONTAINER_DB), 'psql', '-U', 'postgres', '-d', 'postgres', '-At', '-q'],
    { stdio: ['pipe', 'pipe', 'pipe'] })
  let saida = ''
  let erros = ''
  p.stdout.on('data', (d) => { saida += d })
  p.stderr.on('data', (d) => { erros += d })
  p.stdin.on('error', () => {})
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

function limpar() {
  sqlDescartavel(`
select pg_terminate_backend(pid) from pg_stat_activity where application_name = ${lit(APP)};
begin;
create temp table _c on commit drop as select id from auth.users where id in ${DAQUI};
create temp table _p on commit drop as select distinct problema_id as id from public.relatos where usuario_id in (select id from _c);
delete from app.admin_operacoes where ator in (select id from _c);
delete from app.admin_equipe where email = ${lit(EMAILS[0])};
delete from public.sinais_suspeita where usuario_id in (select id from _c);
delete from public.denuncias where usuario_id in (select id from _c);
delete from public.problemas where id in (select id from _p);
delete from public.perfis where id in (select id from _c);
delete from auth.users where id in (select id from _c);
commit;`)
}

// Espera até haver n sessões desta prova paradas numa trava.
async function paradas(n) {
  for (const fim = Date.now() + 15000; ;) {
    const x = Number(sqlDescartavel(`select count(*) from pg_stat_activity where application_name = ${lit(APP)} and wait_event_type = 'Lock'`))
    if (x === n) return
    if (Date.now() > fim) throw new ErroCurto(`esperava ${n} sessões paradas numa trava, há ${x}`)
    await espera(100)
  }
}

async function main() {
  lerAmbiente()
  const filtro = process.argv[2] ?? ''
  const membro = randomUUID()
  // a varredura segue a ordem das contas: A vem antes de B. C não tem ocorrência nenhuma
  const [contaA, contaB, contaC] = Array.from({ length: 3 }, () => randomUUID()).sort()
  const relato = randomUUID()
  const denuncia = randomUUID()
  const sinal = randomUUID()
  const interromper = () => { limpar(); process.exit(130) }
  process.once('SIGINT', interromper)
  process.once('SIGTERM', interromper)
  limpar()
  try {
    // tantas ocorrências em comum quantas a regra do grupinho pede
    const n = Number(sqlDescartavel(`select app.cfg('obs_grupo_problemas')::int`))
    const problemas = Array.from({ length: n }, () => randomUUID()).sort()
    const primeiro = problemas[0]
    const ultimo = problemas[n - 1]
    const extra = randomUUID()
    const contas = [membro, contaA, contaB, contaC]
    const novoRelato = (id, problema, conta) => `(${uuid(id)}, ${uuid(problema)}, 1, ${uuid(conta)}, 'buraco', app.ponto_de(-23.1857, -46.8978))`
    sqlDescartavel(`
begin;
insert into auth.users (id, aud, role, email, email_confirmed_at, created_at, updated_at)
values ${contas.map((c, i) => `(${uuid(c)}, 'authenticated', 'authenticated', ${lit(EMAILS[i])}, now(), now(), now())`).join(',\n')};
insert into public.perfis (id, criado_em) values ${contas.map((c) => `(${uuid(c)}, now())`).join(', ')} on conflict do nothing;
with m as (
  insert into app.admin_equipe (usuario_id, email, nome, perfil, convite)
  values (${uuid(membro)}, ${lit(EMAILS[0])}, 'Concorrência de teste', 'personalizado', 'vinculado') returning id)
insert into app.admin_permissoes (membro_id, area, ler, alterar, exportar) select m.id, a, true, a = 'moderacao', false from m, unnest(array['lista', 'moderacao']) a;
insert into public.problemas (id, categoria, ponto, status)
values ${[...problemas, extra].map((p) => `(${uuid(p)}, 'buraco', app.ponto_de(-23.1857, -46.8978), 'pendente')`).join(', ')};
insert into public.ciclos (problema_id, numero, inicio) values ${[...problemas, extra].map((p) => `(${uuid(p)}, 1, now())`).join(', ')};
insert into public.relatos (id, problema_id, ciclo, usuario_id, categoria, ponto)
values ${[...problemas.flatMap((p, i) => [novoRelato(i ? randomUUID() : relato, p, contaA), novoRelato(randomUUID(), p, contaB)]), novoRelato(randomUUID(), extra, contaB)].join(',\n')};
insert into public.denuncias (id, relato_id, usuario_id, motivo) values (${uuid(denuncia)}, ${uuid(relato)}, ${uuid(membro)}, 'Disputa');
commit;`)

    const comoMembro = `begin;
set local role authenticated;
set local request.jwt.claims = ${lit(JSON.stringify({ sub: membro, role: 'authenticated', aal: 'aal2' }))};`
    // :'estado' é o que a tela leu antes de qualquer decisão
    const estadoDaConta = (conta) => `select app.conta_estado(pf) as estado from public.perfis pf where pf.id = ${uuid(conta)} \\gset`
    const decidirConta = (conta, decisao, op) =>
      `public.admin_decidir_conta(${uuid(conta)}, ${lit(decisao)}, 'Disputa', array[${lit(sinal)}]::uuid[], :'estado', ${uuid(op)})`
    const contaComSinal = (conta, observada) => `delete from public.relatos where problema_id = ${uuid(extra)} and usuario_id = ${uuid(contaA)};
delete from public.sinais_suspeita where usuario_id in (${uuid(contaA)}, ${uuid(contaB)}, ${uuid(contaC)});
update public.perfis set em_observacao = false, observacao_desde = null, liberada_em = null, recalculo_pendente = false where id in (${uuid(contaA)}, ${uuid(contaB)}, ${uuid(contaC)});
update public.perfis set em_observacao = ${observada}, observacao_desde = now() where id = ${uuid(conta)} and ${observada};
insert into public.sinais_suspeita (id, usuario_id, regra, detalhe) values (${uuid(sinal)}, ${uuid(conta)}, 'rajada', '{}');`
    const preparar = (sql) => sqlDescartavel(`begin;\n${sql}\ncommit;`)
    const auditoria = (...ops) => sqlDescartavel(`select count(*) from app.admin_auditoria where operacao_id in (${ops.map(uuid).join(', ')})`)
    const falhou = (titulo, o) => new ErroCurto(`FALHOU ${titulo}: ${o}`)

    // ===== duas decisões =====
    const casos = {
      'ocorrência': {
        preparar: `update public.problemas set status = 'pendente', em_analise = true, analise_motivo = 'publicacao', analise_recusada_em = null where id = ${uuid(primeiro)};`,
        pedir: (op, primeira) => `public.admin_decidir_problema(${uuid(primeiro)}, 'publicacao', ${lit(primeira ? 'recusar' : 'aprovar')}, 'Disputa', :'estado', ${uuid(op)})`,
        estado: `select app.problema_estado(pr) as estado from public.problemas pr where pr.id = ${uuid(primeiro)} \\gset`,
      },
      relato: {
        preparar: `update public.relatos set oculto = false where id = ${uuid(relato)};
update public.denuncias set decisao = null, decidido_em = null, decidido_por = null where relato_id = ${uuid(relato)};`,
        pedir: (op, primeira) => `public.admin_decidir_relato(${uuid(relato)}, ${lit(primeira ? 'ocultar' : 'dispensar')}, 'Disputa', ${json({ denuncias: [denuncia] })}, ${uuid(op)})`,
      },
      conta: { preparar: contaComSinal(contaA, true), pedir: (op, primeira) => decidirConta(contaA, primeira ? 'manter' : 'liberar', op), estado: estadoDaConta(contaA) },
      // sem ocorrência, só a trava da própria conta separa as duas
      'conta sem ocorrência': { preparar: contaComSinal(contaC, true), pedir: (op, primeira) => decidirConta(contaC, primeira ? 'manter' : 'liberar', op), estado: estadoDaConta(contaC) },
    }
    for (const [nome, caso] of Object.entries(casos)) {
      for (const mesma of [false, true]) {
        const titulo = `${nome}, ${mesma ? 'mesma operação' : 'operações diferentes'}`
        if (!titulo.includes(filtro)) continue
        preparar(caso.preparar)
        const opA = randomUUID()
        const opB = mesma ? opA : randomUUID()
        const a = sessao('A')
        const b = sessao('B')
        try {
          // as duas telas abertas antes de qualquer decisão
          for (const [s, marca] of [[a, 'A0'], [b, 'B0']]) s.envia(`${caso.estado ?? ''}\n\\echo ${marca}`)
          await a.ate('A0')
          await b.ate('B0')
          a.envia(`${comoMembro}\nselect ${caso.pedir(opA, true)};\n\\echo A1`)
          await a.ate('A1')
          b.envia(`${comoMembro}\nselect ${caso.pedir(opB, mesma)};\n\\echo B1`)
          await espera(500)
          if (b.viu('B1')) throw falhou(titulo, `B não esperou A. ${b.erros()}`)
          a.envia('commit;\n\\echo A2')
          await a.ate('A2')
          await b.ate('B1')
          b.envia('commit;')
        } finally {
          await Promise.all([a.fechar(), b.fechar()])
        }
        if (a.erros() || !a.resposta()) throw falhou(titulo, `A não decidiu. ${a.erros()}`)
        if (mesma ? b.erros() || a.resposta() !== b.resposta() : b.resposta() || !/ERROR:\s+estado_mudou/.test(b.erros())) {
          throw falhou(titulo, `B respondeu ${b.resposta()} ${b.erros()}`)
        }
        if (auditoria(opA) !== '1' || auditoria(opA, opB) !== '1') throw falhou(titulo, `linhas de auditoria: ${auditoria(opA, opB)} (esperado 1)`)
        console.log(`OK ${titulo}: B esperou A; ${mesma ? 'mesma resposta' : 'B recebeu estado_mudou'}; 1 linha de auditoria`)
      }
    }

    // ===== a decisão contra a varredura e contra uma contribuição nova =====
    const cruzar = async (titulo, primeiraEhDecisao, comVarredura, conferir, segurar = `select 1 from public.problemas where id = ${uuid(ultimo)} for update`) => {
      if (!titulo.includes(filtro)) return
      preparar(contaComSinal(contaA, false))
      const op = randomUUID()
      const x = sessao('X')
      const d = sessao('decisão')
      const v = sessao('varredura')
      const passos = [
        () => d.envia(`${comoMembro}\nselect ${decidirConta(contaA, 'manter', op)};\ncommit;\n\\echo D1`),
        () => v.envia('call app.rodar_varredura();\n\\echo V1'),
      ]
      if (!primeiraEhDecisao) passos.reverse()
      try {
        x.envia(`begin;\n${segurar};\n\\echo X1`)
        await x.ate('X1')
        d.envia(`${estadoDaConta(contaA)}\n\\echo D0`)
        await d.ate('D0')
        passos[0]()
        await paradas(1)
        if (comVarredura) {
          passos[1]()
          await paradas(2)
        } else {
          sqlDescartavel(`insert into public.relatos (id, problema_id, ciclo, usuario_id, categoria, ponto) values ${novoRelato(randomUUID(), extra, contaA)}`)
        }
        x.envia('commit;')
        await d.ate('D1')
        if (comVarredura) await v.ate('V1', 60000)
      } finally {
        await Promise.all([x.fechar(), d.fechar(), v.fechar()])
      }
      if (v.erros()) throw falhou(titulo, `a varredura caiu. ${v.erros()}`)
      const fim = sqlDescartavel(`select (select em_observacao from public.perfis where id = ${uuid(contaA)}) || ' '
        || (select count(*) from public.sinais_suspeita where usuario_id = ${uuid(contaA)} and regra = 'grupinho') || ' ' || ${auditoria(op)} || ' '
        || (select count(*) from app.fila_itens() where item = ${lit('conta:' + contaA)})`)
      console.log(`OK ${titulo}: ${conferir(d, fim, (o) => { throw falhou(titulo, o) })}`)
    }
    const recusada = (esperado, texto) => (d, fim, erro) =>
      (d.resposta() || !/ERROR:\s+estado_mudou/.test(d.erros()) || fim !== esperado ? erro(`decisão ${d.resposta()} ${d.erros()} | ${fim} (esperado ${esperado})`) : texto)
    await cruzar('varredura depois da decisão', true, true, (d, fim, erro) =>
      (d.erros() || !d.resposta()?.includes('"colocada"') || fim !== 'true 1 1 1' ? erro(`decisão ${d.resposta()} ${d.erros()} | ${fim} (esperado true 1 1 1)`)
        : 'as duas terminaram; o sinal que chegou no meio traz a conta de volta à fila'))
    await cruzar('varredura antes da decisão', false, true, recusada('true 1 0 1', 'as duas terminaram; a decisão recebeu estado_mudou, sem auditoria'))
    await cruzar('contribuição durante a decisão', true, false, recusada('false 0 0 0', 'a decisão recebeu estado_mudou, sem auditoria'))
    // quem segura o sinal para a decisão já depois da releitura, ao gravar a revisão dele
    await cruzar('contribuição depois da releitura', true, false, recusada('false 0 0 0', 'a decisão recebeu estado_mudou, e tudo o que ela fez foi desfeito'),
      `select 1 from public.sinais_suspeita where id = ${uuid(sinal)} for update`)
  } finally {
    limpar()
    process.off('SIGINT', interromper)
    process.off('SIGTERM', interromper)
  }
}

rodar(main)
