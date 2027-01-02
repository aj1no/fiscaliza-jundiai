// admin-v1:penalidade-concorrencia [trecho do título] — penalidades em conexões simultâneas. Só na pilha descartável.
// - Duas sanções, duas reversões, ou uma sanção e uma reversão sobre a mesma conta: B espera A e nunca há duas em aberto.
//   Com a mesma operação, B devolve a resposta de A.
// - Banimento e reversão contra a varredura do cron, a decisão da Moderação, o relato e a confirmação de outra pessoa, o
//   vencimento por idade, a exclusão de conta e outro banimento nas mesmas ocorrências: nenhum cai em deadlock, qualquer que seja o primeiro.
// - A devolução às outras pessoas (conta banida que se excluiu), contra outra devolução e contra o mesmo resto: uma vez só.
// - O cron que encerra suspensões não espera quem está com a conta travada.
// O pgTAP não prova isto: cada arquivo é uma conexão só. Cria contas e ocorrências próprias e as apaga no fim, no Ctrl+C
// e, se a execução foi morta, no começo da seguinte. A auditoria fica (é imutável) até recriar a pilha.
// A varredura de 15 em 15 minutos para durante a prova: na hora cheia, poria B e C em observação no meio de um caso.
// Uso (em web/, com a pilha de pé): npm run admin-v1:penalidade-concorrencia
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { CONTAINER_DB, ErroCurto, exigirContainerDescartavel, lerAmbiente, lit, rodar, sqlDescartavel } from './comum.mjs'

const APP = 'penalidade_concorrencia_teste'
const NOMES = ['membro', 'a', 'b', 'c', 'd']
const EMAILS = NOMES.map((x) => `${APP}_${x}@teste.local`)
const DAQUI = `(select id from auth.users where email in (${EMAILS.map(lit).join(', ')}))`
const espera = (ms) => new Promise((r) => setTimeout(r, ms))
const uuid = (x) => `${lit(x)}::uuid`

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
    async ate(marca, ms = 30000) {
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

const ligarVarredura = (ligada) => sqlDescartavel(`select cron.alter_job(jobid, active := ${ligada}) from cron.job where jobname = 'varrer-suspeitas'`)

function limpar() {
  sqlDescartavel(`
select pg_terminate_backend(pid) from pg_stat_activity where application_name = ${lit(APP)};
begin;
create temp table _c on commit drop as select id from auth.users where id in ${DAQUI}
  union select usuario_id from public.relatos where problema_id in (select problema_id from public.relatos where usuario_id in ${DAQUI});
delete from app.admin_operacoes where ator in (select id from _c);
delete from app.admin_equipe where email = ${lit(EMAILS[0])};
delete from public.sinais_suspeita where usuario_id in (select id from _c);
delete from public.problemas where id in (select problema_id from public.relatos where usuario_id in (select id from _c));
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
  const interromper = () => { limpar(); ligarVarredura(true); process.exit(130) }
  process.once('SIGINT', interromper)
  process.once('SIGTERM', interromper)
  limpar()
  try {
    ligarVarredura(false)
    const N = 4
    let c, problemas, sinal
    // contas e ocorrências novas a cada caso: publicadas com os relatos de A, B e C, no mínimo de contribuições exato
    const montar = (antes = '') => {
      limpar()
      const [a, b, d3] = Array.from({ length: 3 }, () => randomUUID()).sort()
      c = { membro: randomUUID(), a, b, c: d3, d: randomUUID() }
      problemas = Array.from({ length: N }, () => randomUUID()).sort()
      sinal = randomUUID()
      sqlDescartavel(`
begin;
insert into auth.users (id, aud, role, email, email_confirmed_at, created_at, updated_at)
values ${NOMES.map((n, i) => `(${uuid(c[n])}, 'authenticated', 'authenticated', ${lit(EMAILS[i])}, now(), now(), now())`).join(',\n')};
insert into public.perfis (id, criado_em) values ${NOMES.map((n) => `(${uuid(c[n])}, now())`).join(', ')} on conflict do nothing;
update public.perfis set apelido = 'pc_' || left(replace(id::text, '-', ''), 12) where id in (${NOMES.map((n) => uuid(c[n])).join(', ')});
with m as (
  insert into app.admin_equipe (usuario_id, email, nome, perfil, convite)
  values (${uuid(c.membro)}, ${lit(EMAILS[0])}, 'Concorrência de teste', 'personalizado', 'vinculado') returning id)
insert into app.admin_permissoes (membro_id, area, ler, alterar, exportar) select m.id, x, true, x <> 'lista', false from m, unnest(array['lista', 'moderacao', 'penalidades']) x;
insert into public.problemas (id, categoria, ponto, status, publicado_em, limiar_publicacao)
values ${problemas.map((p) => `(${uuid(p)}, 'buraco', app.ponto_de(-23.1857, -46.8978), 'aberto', now(), 3)`).join(', ')};
insert into public.ciclos (problema_id, numero, inicio) values ${problemas.map((p) => `(${uuid(p)}, 1, now())`).join(', ')};
insert into public.relatos (problema_id, ciclo, usuario_id, categoria, ponto)
select p, 1, u, 'buraco', app.ponto_de(-23.1857, -46.8978) from unnest(array[${problemas.map(lit).join(', ')}]::uuid[]) p, unnest(array[${[a, b, d3].map(lit).join(', ')}]::uuid[]) u;
insert into public.pontos_lancamentos (usuario_id, problema_id, ciclo, tipo, pontos)
select usuario_id, problema_id, 1, 'relato', 10 from public.relatos where problema_id in (${problemas.map(uuid).join(', ')});
insert into public.sinais_suspeita (id, usuario_id, regra, detalhe) values (${uuid(sinal)}, ${uuid(a)}, 'rajada', '{}');
${antes}
commit;`)
    }
    const como = (quem) => `set local role authenticated;
set local request.jwt.claims = ${lit(JSON.stringify({ sub: c[quem], role: 'authenticated', aal: 'aal2' }))};`
    const aplicar = (conta, tipo, op = randomUUID()) => `${como('membro')}
select public.admin_penalidade_aplicar(${uuid(c[conta])}, ${lit(tipo)}, ${tipo === 'suspensao' ? 5 : 'null'}, 'Disputa', ${uuid(op)});`
    const reverter = (conta, op = randomUUID()) => {
      const [id, versao] = sqlDescartavel(`select id || ' ' || versao from app.penalidades where usuario_id = ${uuid(c[conta])} and encerrada_em is null`).split(' ')
      return `${como('membro')}\nselect public.admin_penalidade_reverter(${id}, 'Disputa', ${versao}, ${uuid(op)});`
    }
    const banir = (conta) => sqlDescartavel(`begin;\n${aplicar(conta, 'banimento')}\ncommit;`)
    const abertas = (conta) => sqlDescartavel(`select coalesce(string_agg(tipo, ','), 'nenhuma') from app.penalidades where usuario_id = ${uuid(c[conta])} and encerrada_em is null`)
    const auditoria = (acao) => Number(sqlDescartavel(`select count(*) from app.admin_auditoria where objeto_id in (${NOMES.map((n) => lit(c[n])).join(', ')}) and acao = ${lit(acao)}`))
    const pontos = () => sqlDescartavel(`select count(*) from public.pontos_lancamentos where problema_id in (${problemas.map(uuid).join(', ')})`)
    const abertos = () => sqlDescartavel(`select count(*) from public.problemas where status = 'aberto' and id in (${problemas.map(uuid).join(', ')})`)
    const conferir = (titulo, ok, detalhe) => { if (!ok) throw new ErroCurto(`FALHOU ${titulo}: ${detalhe}`) }

    // ===== a mesma conta =====
    // A decide e segura a transação; B tem de esperar; A confirma.
    const disputa = async (titulo, preparar, pedidoA, pedidoB, checar) => {
      if (!titulo.includes(filtro)) return
      montar()
      preparar?.()
      const [sqlA, sqlB] = [pedidoA(), pedidoB()]
      const a = sessao('A')
      const b = sessao('B')
      try {
        a.envia(`begin;\n${sqlA}\n\\echo A1`)
        await a.ate('A1')
        b.envia(`begin;\n${sqlB}\n\\echo B1`)
        await paradas(1)
        a.envia('commit;\n\\echo A2')
        await b.ate('B1')
        b.envia('commit;')
      } finally {
        await Promise.all([a.fechar(), b.fechar()])
      }
      conferir(titulo, !a.erros() && a.resposta(), `A: ${a.erros()}`)
      console.log(`OK ${titulo}: B esperou A; ${checar(a, b, (ok, d) => conferir(titulo, ok, `${d} | B: ${b.resposta()} ${b.erros()} | abertas: ${abertas('a')}`))}`)
    }
    for (const tipo of ['suspensao', 'banimento']) {
      await disputa(`${tipo} e ${tipo}`, null, () => aplicar('a', tipo), () => aplicar('a', tipo), (a, b, ok) => {
        ok(/ERROR:\s+ja_penalizada/.test(b.erros()) && abertas('a') === tipo && auditoria(tipo) === 1, 'B devia receber ja_penalizada')
        return 'B recebeu ja_penalizada; 1 em aberto, 1 linha de auditoria'
      })
      const op = randomUUID()
      await disputa(`${tipo}, mesma operação`, null, () => aplicar('a', tipo, op), () => aplicar('a', tipo, op), (a, b, ok) => {
        ok(!b.erros() && a.resposta() === b.resposta() && auditoria(tipo) === 1, 'B devia repetir a resposta de A')
        return 'mesma resposta; 1 linha de auditoria'
      })
    }
    await disputa('suspensao e banimento', null, () => aplicar('a', 'suspensao'), () => aplicar('a', 'banimento'), (a, b, ok) => {
      ok(!b.erros() && abertas('a') === 'banimento', 'o banimento devia substituir a suspensão')
      return 'o banimento substituiu a suspensão; 1 em aberto'
    })
    await disputa('banimento e suspensao', null, () => aplicar('a', 'banimento'), () => aplicar('a', 'suspensao'), (a, b, ok) => {
      ok(/ERROR:\s+ja_penalizada/.test(b.erros()) && abertas('a') === 'banimento', 'B devia receber ja_penalizada')
      return 'B recebeu ja_penalizada'
    })
    await disputa('duas reversões', () => banir('a'), () => reverter('a'), () => reverter('a'), (a, b, ok) => {
      ok(/ERROR:\s+penalidade_mudou/.test(b.erros()) && abertas('a') === 'nenhuma' && pontos() === '12' && auditoria('reversao') === 1, `B devia receber penalidade_mudou; pontos ${pontos()}`)
      return 'B recebeu penalidade_mudou; pontos devolvidos uma vez'
    })
    await disputa('reversão e nova sanção', () => banir('a'), () => reverter('a'), () => aplicar('a', 'suspensao'), (a, b, ok) => {
      ok(!b.erros() && abertas('a') === 'suspensao' && pontos() === '12', `a suspensão devia valer; pontos ${pontos()}`)
      return 'a nova suspensão vale, com os pontos já devolvidos'
    })

    // ===== contra o resto do sistema =====
    // Uma terceira conexão segura a última ocorrência, para as duas partirem e se cruzarem.
    const cruzar = async (nome, preparar, sancao, outro, checar) => {
      for (const sancaoAntes of [true, false]) {
        const titulo = `${nome}, ${sancaoAntes ? 'sanção antes' : 'sanção depois'}`
        if (!titulo.includes(filtro)) continue
        montar()
        preparar?.()
        const [sqlS, sqlO] = [sancao(), outro()]
        const x = sessao('X')
        const s = sessao('sanção')
        const o = sessao('outro')
        const passos = [() => s.envia(`begin;\n${sqlS}\ncommit;\n\\echo FIM`), () => o.envia(`${sqlO}\n\\echo FIM`)]
        if (!sancaoAntes) passos.reverse()
        try {
          x.envia(`begin;\nselect 1 from public.problemas where id = ${uuid(problemas[N - 1])} for update;\n\\echo X1`)
          await x.ate('X1')
          passos[0]()
          await espera(700)
          passos[1]()
          await espera(700)
          x.envia('commit;')
          await Promise.all([s.ate('FIM', 60000), o.ate('FIM', 60000)])
        } finally {
          await Promise.all([x.fechar(), s.fechar(), o.fechar()])
        }
        const erros = `${s.erros()} ${o.erros()}`
        conferir(titulo, !/deadlock/i.test(erros), erros)
        const r = checar(s, o, sancaoAntes)
        conferir(titulo, r === true, `${r} | sanção: ${s.resposta()} ${s.erros()} | outro: ${o.erros()} | pontos ${pontos()} | abertas ${abertas('a')}`)
        console.log(`OK ${titulo}: as duas terminaram${/ERROR/.test(erros) ? ` (${erros.match(/ERROR:\s+(\w+)/)[1]})` : ''}`)
      }
    }
    const semErro = (extra) => (s, o, sancaoAntes) => (s.erros() || o.erros() ? 'nenhuma devia falhar' : extra?.(sancaoAntes) ?? true)
    const estadoMudouOu = (extra) => (s, o) => {
      const e = `${s.erros()} ${o.erros()}`.match(/ERROR:\s+[^\n]*/g) ?? []
      return e.every((l) => /estado_mudou|ja_penalizada|penalidade_mudou/.test(l)) ? extra?.(s, o) ?? true : e.join(' ')
    }
    const varredura = () => 'call app.rodar_varredura();'
    const decidir = () => `select app.conta_estado(pf) as estado from public.perfis pf where pf.id = ${uuid(c.a)} \\gset
begin;\n${como('membro')}
select public.admin_decidir_conta(${uuid(c.a)}, 'manter', 'Disputa', array[${lit(sinal)}]::uuid[], :'estado', ${uuid(randomUUID())});\ncommit;`
    const confirmar = (quem) => () => `begin;\n${como(quem)}\nselect public.confirmar_resolucao(${uuid(problemas[0])}, -23.1857, -46.8978, 10);\ncommit;`
    const excluir = (quem) => () => `begin;\n${como(quem)}\nselect public.excluir_minha_conta();\ncommit;`

    await cruzar('banir × varredura', null, () => aplicar('a', 'banimento'), varredura, semErro(() => abertas('a') === 'banimento'))
    await cruzar('reverter × varredura', () => banir('a'), () => reverter('a'), varredura, semErro(() => abertas('a') === 'nenhuma'))
    await cruzar('banir × decisão', null, () => aplicar('a', 'banimento'), decidir, estadoMudouOu(() => abertas('a') === 'banimento'))
    await cruzar('banir × banir outra', null, () => aplicar('a', 'banimento'), () => `begin;\n${aplicar('b', 'banimento')}\ncommit;`, semErro(() => pontos() === '0'))
    await cruzar('reverter × banir outra', () => banir('a'), () => reverter('a'), () => `begin;\n${aplicar('b', 'banimento')}\ncommit;`, semErro(() => pontos() === '0'))
    await cruzar('reverter × reverter outra', () => { banir('a'); banir('b') }, () => reverter('a'), () => `begin;\n${reverter('b')}\ncommit;`, semErro(() => pontos() === '12'))
    await cruzar('banir × confirmação de outra pessoa', null, () => aplicar('a', 'banimento'), confirmar('d'), (s, o) =>
      (s.erros() ? 'a sanção não devia falhar' : !o.erros() || /status_invalido/.test(o.erros()) || 'a confirmação falhou por outro motivo'))
    await cruzar('banir × confirmação da própria conta', null, () => aplicar('a', 'banimento'), confirmar('a'), (s, o) =>
      (s.erros() ? 'a sanção não devia falhar' : !o.erros() || /status_invalido|conta_banida/.test(o.erros()) || 'a confirmação falhou por outro motivo'))
    // a ocorrência está caída: quem relata no meio dela pontua, chegue antes ou depois da reversão
    const relatar = (quem) => () => `begin;\n${como(quem)}
select public.relatar(p_categoria => 'buraco', p_lat => -23.1857, p_lng => -46.8978, p_user_lat => -23.1857, p_user_lng => -46.8978, p_problema_id => ${uuid(problemas[0])}, p_precisao_m => 10);\ncommit;`
    await cruzar('reverter × relato de outra pessoa', () => banir('a'), () => reverter('a'), relatar('d'), semErro(() => pontos() === '13' && abertos() === String(N)))
    // consertada: o relato novo vale mais do que o conserto antigo, chegue antes ou depois da sanção ou da reversão
    const consertar = () => sqlDescartavel(`begin;
insert into public.confirmacoes_resolucao (problema_id, ciclo, usuario_id) select problema_id, 1, usuario_id from public.relatos where problema_id in (${problemas.map(uuid).join(', ')});
select app.resolver(x) from unnest(array[${problemas.map(lit).join(', ')}]::uuid[]) x;\ncommit;`)
    const reaberta = () => {
      const e = sqlDescartavel(`select string_agg(pr.status::text || pr.ciclo_atual || ':' || (select count(*) from public.relatos r where r.problema_id = pr.id and r.ciclo = pr.ciclo_atual), ' ' order by pr.id) from public.problemas pr where id in (${problemas.map(uuid).join(', ')})`)
      return e === `aberto2:1${' resolvido1:3'.repeat(N - 1)}` || e
    }
    await cruzar('reverter × relato novo numa consertada', () => { consertar(); banir('a') }, () => reverter('a'), relatar('d'), semErro(reaberta))
    await cruzar('banir e depois reverter × relato novo numa consertada', consertar, () => aplicar('a', 'banimento'), relatar('d'), semErro(() => {
      sqlDescartavel(`begin;\n${reverter('a')}\ncommit;`)
      return reaberta()
    }))
    await cruzar('reverter × confirmação de outra pessoa', () => banir('a'), () => reverter('a'), confirmar('d'), (s, o) =>
      (s.erros() ? 'a reversão não devia falhar' : (!o.erros() || /status_invalido/.test(o.erros())) && abertos() === String(N)))
    // vence por idade antes ou depois: a reversão traz de volta nos dois casos
    const envelhecer = () => { banir('a'); sqlDescartavel(`update public.problemas set criado_em = now() - interval '61 days' where id in (${problemas.map(uuid).join(', ')})`) }
    await cruzar('reverter × vencimento por idade', envelhecer, () => reverter('a'), () => 'select app.expirar_pendentes();', semErro(() => pontos() === '12' && abertos() === String(N)))
    await cruzar('banir × vencimento por idade', () => { envelhecer(); sqlDescartavel(`begin;\n${reverter('a')}\ncommit;`) }, () => aplicar('a', 'banimento'), () => 'select app.expirar_pendentes();', semErro(() => pontos() === '0'))
    await cruzar('banir × exclusão da própria conta', null, () => aplicar('a', 'banimento'), excluir('a'), (s, o) =>
      (o.erros() ? 'excluir nunca falha' : !s.erros() || /nao_encontrado/.test(s.erros()) || 'a sanção falhou por outro motivo'))
    await cruzar('reverter × exclusão de outra autora', () => banir('a'), () => reverter('a'), excluir('b'), semErro(() =>
      sqlDescartavel(`select app.encerrar_penalidades(); select count(*) from app.penalidade_pontos where usuario_id = ${uuid(c.b)}`).endsWith('0')))
    const vencer = () => sqlDescartavel(`insert into app.penalidades (usuario_id, tipo, dias, inicio, termina_em, motivo) values (${uuid(c.a)}, 'suspensao', 1, now() - interval '2 days', now() - interval '1 day', 'Vencida')`)
    await cruzar('banir × cron das vencidas', vencer, () => aplicar('a', 'banimento'), () => 'select app.encerrar_penalidades();', semErro(() =>
      abertas('a') === 'banimento' && auditoria('expiracao') === 1))

    // ===== a conta banida se excluiu: devolver às outras =====
    const banirEExcluir = () => { banir('a'); sqlDescartavel(excluir('a')()) }
    const devolver = (op = randomUUID()) => {
      const [caso, estado] = sqlDescartavel(`begin;\n${como('membro')}
select (x->>'caso') || ' ' || (x->>'estado') from jsonb_array_elements(public.admin_devolucao_ocorrencia(${uuid(problemas[0])})->'casos') x;\ncommit;`).split(' ')
      return `${como('membro')}\nselect public.admin_devolver_banimento(${uuid(problemas[0])}, ${uuid(caso)}, 'Disputa', ${lit(estado)}, ${uuid(op)});`
    }
    const daExcluida = () => sqlDescartavel(`select count(*) from public.pontos_lancamentos where usuario_id = ${uuid(c.a)}`)
    const devolvidas = () => Number(sqlDescartavel(`select count(*) from app.admin_auditoria where objeto_id in (${problemas.map(lit).join(', ')}) and acao = 'reversao'`))
    // 4 ocorrências, 2 pessoas que ainda têm conta em cada
    const tudoDeVolta = (mais = 0) => pontos() === String(8 + mais) && abertos() === String(N) && daExcluida() === '0' && devolvidas() === 1
    await disputa('duas devoluções', banirEExcluir, () => devolver(), () => devolver(), (a, b, ok) => {
      ok(/ERROR:\s+estado_mudou/.test(b.erros()) && tudoDeVolta(), `B devia receber estado_mudou; pontos ${pontos()}`)
      return 'B recebeu estado_mudou; devolvido uma vez, nada para a excluída'
    })
    const opDevolver = randomUUID()
    await disputa('devolução, mesma operação', banirEExcluir, () => devolver(opDevolver), () => devolver(opDevolver), (a, b, ok) => {
      ok(!b.erros() && a.resposta() === b.resposta() && tudoDeVolta(), 'B devia repetir a resposta de A')
      return 'mesma resposta; 1 linha de auditoria'
    })
    // o que chega primeiro pode mudar o caso: aí a devolução é recusada inteira, e nada sai pela metade
    const devolvidaOuRecusada = (certo) => (s, o) => {
      if (o.erros()) return 'o outro não devia falhar'
      if (!s.erros()) return certo() || 'a devolução saiu incompleta'
      return (/ERROR:\s+estado_mudou/.test(s.erros()) && devolvidas() === 0 && daExcluida() === '0') || 'a devolução falhou por outro motivo, ou pela metade'
    }
    await cruzar('devolver × varredura', banirEExcluir, () => devolver(), varredura, devolvidaOuRecusada(() =>
      // a varredura põe as outras duas em observação (relatos na mesma hora): aí os pontos delas saem, pela regra de sempre
      devolvidas() === 1 && daExcluida() === '0' && (tudoDeVolta() || sqlDescartavel(`select bool_and(em_observacao) from public.perfis where id in (${uuid(c.b)}, ${uuid(c.c)})`) === 't')))
    await cruzar('devolver × relato de outra pessoa', banirEExcluir, () => devolver(), relatar('d'), devolvidaOuRecusada(() => tudoDeVolta(1)))
    await cruzar('devolver × confirmação de outra pessoa', banirEExcluir, () => devolver(), confirmar('d'), (s, o) =>
      (s.erros() ? 'a devolução não devia falhar' : ((!o.erros() || /status_invalido/.test(o.erros())) && tudoDeVolta()) || 'devia voltar tudo'))
    await cruzar('devolver × vencimento por idade', () => { envelhecer(); sqlDescartavel(excluir('a')()) }, () => devolver(), () => 'select app.expirar_pendentes();', devolvidaOuRecusada(() => tudoDeVolta()))
    await cruzar('devolver × exclusão de outra autora', banirEExcluir, () => devolver(), excluir('b'), devolvidaOuRecusada(() =>
      sqlDescartavel(`select app.encerrar_penalidades(); select count(*) from app.penalidade_pontos where usuario_id = ${uuid(c.b)}`).endsWith('0') && abertos() === String(N) && daExcluida() === '0'))
    await cruzar('devolver × banir outra', banirEExcluir, () => devolver(), () => `begin;\n${aplicar('b', 'banimento')}\ncommit;`, devolvidaOuRecusada(() => pontos() === '0' && abertos() === '0'))

    // Outra autora se exclui enquanto a devolução corre. A última ocorrência tem um relato a mais e não caiu: o ponto dela ali
    // é antigo e fica, como fica para quem se exclui sem devolução nenhuma. Quem trava primeiro a linha da conta (a exclusão,
    // ou os pontos que a devolução lhe dá) faz a outra esperar. Republicada: a primeira caiu, os moradores a publicaram de novo
    // e a autora ganhou um ponto com outro id, que a devolução troca pelo original. Ele também já era dela.
    const relatoAMais = () => {
      sqlDescartavel(`begin;
insert into public.relatos (problema_id, ciclo, usuario_id, categoria, ponto) values (${uuid(problemas[N - 1])}, 1, ${uuid(c.d)}, 'buraco', app.ponto_de(-23.1857, -46.8978));
insert into public.pontos_lancamentos (usuario_id, problema_id, ciclo, tipo, pontos) values (${uuid(c.d)}, ${uuid(problemas[N - 1])}, 1, 'relato', 10);\ncommit;`)
      banirEExcluir()
    }
    const linhas = () => sqlDescartavel(`select string_agg(n || ':' || q, ' ' order by n) from (select case usuario_id when ${uuid(c.a)} then 'a' when ${uuid(c.b)} then 'b' when ${uuid(c.c)} then 'c' else 'd' end as n, count(*) as q
      from public.pontos_lancamentos where problema_id in (${problemas.map(uuid).join(', ')}) group by 1) x`)
    for (const [republicada, exclusaoAntes] of [[false, true], [false, false], [true, true], [true, false]]) {
      const titulo = `devolver e outra autora saindo ao mesmo tempo${republicada ? ', republicada' : ''}, ${exclusaoAntes ? 'exclusão antes' : 'devolução antes'}`
      if (!titulo.includes(filtro)) continue
      montar()
      const idsDeB = (p) => sqlDescartavel(`select id from public.pontos_lancamentos where usuario_id = ${uuid(c.b)} and problema_id = ${uuid(p)}`)
      const original = idsDeB(problemas[0])
      relatoAMais()
      // duas respostas "sim" a publicam de novo; C é a pioneira, e antiga: só com contas novas, ela iria à análise
      if (republicada) sqlDescartavel(`begin;
update public.perfis set criado_em = now() - interval '60 days' where id = ${uuid(c.c)};
update public.relatos set criado_em = criado_em - interval '1 minute' where usuario_id = ${uuid(c.c)} and problema_id = ${uuid(problemas[0])};
insert into public.sorteios (usuario_id, problema_id, ciclo, tipo, sorteada, expira_em, resposta, respondida_em)
select u, ${uuid(problemas[0])}, 1, 'publicar', true, now() + interval '10 minutes', 'sim', now() from unnest(array[${lit(c.d)}, ${lit(c.membro)}]::uuid[]) u;
select app.avaliar_pendente(${uuid(problemas[0])});\ncommit;`)
      const antigo = idsDeB(problemas[N - 1])
      const novo = idsDeB(problemas[0])
      conferir(titulo, linhas() === (republicada ? 'a:1 b:2 c:3 d:3' : 'a:1 b:1 c:1 d:1') && (republicada ? novo && novo !== original : !novo), `antes: ${linhas()}; ids ${original} ${novo}`)
      const d = sessao('devolução')
      const e = sessao('exclusão')
      const pedidos = [[e, `${como('b')}\nselect public.excluir_minha_conta();`], [d, devolver()]]
      if (!exclusaoAntes) pedidos.reverse()
      const [[um, sqlUm], [dois, sqlDois]] = pedidos
      try {
        um.envia(`begin;\n${sqlUm}\n\\echo U1`)
        await um.ate('U1')
        dois.envia(`begin;\n${sqlDois}\ncommit;\n\\echo D1`)
        await paradas(1)
        um.envia('commit;')
        await dois.ate('D1')
      } finally {
        await Promise.all([d.fechar(), e.fechar()])
      }
      conferir(titulo, !d.erros() && !e.erros(), `devolução: ${d.erros()} | exclusão: ${e.erros()}`)
      const depois = linhas()
      const ficou = idsDeB(problemas[N - 1]) === antigo && (!republicada || idsDeB(problemas[0]) === original)
      // exclusão antes: nada que ela não tivesse. Devolução antes: ela ainda tinha conta quando recebeu
      const r = JSON.parse(d.resposta())
      const pessoas = exclusaoAntes ? 1 : 2
      const pontosDeB = exclusaoAntes ? 1 + republicada : 4
      conferir(titulo, ficou && depois === `a:1 b:${pontosDeB} c:${4 + republicada} d:1` && abertos() === String(N) && devolvidas() === 1 && r.pessoas === pessoas && r.pontos === pessoas * (republicada ? 20 : 30),
        `o que era de quem saiu ${ficou ? 'ficou' : 'se perdeu'}; pontos: ${depois}; ${d.resposta()}`)
      console.log(`OK ${titulo}: uma esperou a outra; o que já era de quem saiu ficou, e ${exclusaoAntes ? 'ela não recebeu nada novo' : 'ela recebeu antes de sair'}`)
    }

    const titulo = 'cron com a conta travada'
    if (titulo.includes(filtro)) {
      montar()
      vencer()
      const x = sessao('X')
      try {
        x.envia(`begin;\nselect 1 from public.perfis where id = ${uuid(c.a)} for no key update;\n\\echo X1`)
        await x.ate('X1')
        sqlDescartavel(`set statement_timeout = '5s'; select app.encerrar_penalidades()`)
        conferir(titulo, abertas('a') === 'suspensao', 'devia pular a conta travada')
      } finally {
        x.envia('commit;')
        await x.fechar()
      }
      sqlDescartavel('select app.encerrar_penalidades()')
      conferir(titulo, abertas('a') === 'nenhuma' && auditoria('expiracao') === 1, 'devia encerrar na volta seguinte')
      console.log(`OK ${titulo}: não espera, e encerra na volta seguinte, uma vez`)
    }
  } finally {
    limpar()
    ligarVarredura(true)
    process.off('SIGINT', interromper)
    process.off('SIGTERM', interromper)
  }
}

rodar(main)
