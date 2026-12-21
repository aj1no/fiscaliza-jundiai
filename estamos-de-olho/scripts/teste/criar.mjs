// teste:criar — cria dados de teste realistas no Supabase local.
// Tudo é feito pelas mesmas funções do app (relatar, eu_tambem_vi, confirmar_resolucao,
// sortear_pergunta, responder_pergunta), como as pessoas fariam. Só as datas são mexidas por SQL,
// para ter histórico. Começa pela limpeza, então rodar duas vezes não duplica nada.
// A senha das contas é gerada a cada execução e vai só para scripts/teste/.contas.json.
import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { ambienteLocal, cliente, ErroCurto, lit, rodar, sql } from './comum.mjs'
import { limpar } from './limpar.mjs'

const APELIDOS = ['ana_teste', 'bia_teste', 'caio_teste', 'dani_teste', 'edu_teste', 'fe_teste']
const ARQUIVO_CONTAS = new URL('./.contas.json', import.meta.url)
// Valores originais da config, gravados antes de mexer: se a execução for interrompida
// (Ctrl-C, queda), a próxima restaura a partir daqui.
const ARQUIVO_ORIGINAL = new URL('./.config-original.json', import.meta.url)

// Durante a montagem: nenhuma regra de observação dispara (rajada, confirmação em massa,
// grupinho, contas em sequência, contas novas). Os valores originais voltam no fim.
const OBS_MONTAGEM = {
  obs_base_contas_antigas: 1000000,
  obs_conta_nova_dias: 0,
  obs_rajada_acoes: 1000000,
  obs_rajada_minutos: 0,
  obs_confirmacoes_dia: 1000000,
  obs_grupo_problemas: 1000000,
  obs_seq_minutos: 0,
  obs_seq_contas: 1000000,
}
const CHAVES = [...Object.keys(OBS_MONTAGEM), 'validacao_sorteio', 'sorteio_chance_pct']

const DIA = 86400000
const HORA = 3600000
// Momento no passado: d dias e h horas atrás.
const atras = (d, h = 0) => new Date(Date.now() - d * DIA - h * HORA)

function definirConfig(valores) {
  const linhas = Object.entries(valores)
    .map(([k, v]) => `update public.config set valor = ${Number(v)} where chave = ${lit(k)};`)
  sql(`begin;\n${linhas.join('\n')}\ncommit;`)
}

function lerConfig() {
  const saida = sql(`select chave || '=' || valor from public.config
                      where chave in (${CHAVES.map(lit).join(', ')})`)
  const cfg = Object.fromEntries(saida.split(/\r?\n/).filter(Boolean).map((l) => l.split('=')))
  for (const k of CHAVES) {
    if (cfg[k] === undefined) throw new ErroCurto(`Chave de configuração ausente: ${k}`)
  }
  return cfg
}

// Recua para o momento `quando` as linhas do problema criadas agora há pouco (pela última ação),
// em todas as tabelas com data, mantendo a ordem entre elas. As linhas antigas não mudam.
function recuar(problema, quando) {
  const v = `${lit(quando.toISOString())}::timestamptz`
  const novo = (c) => `${c} > now() - interval '10 minutes'`
  const mover = (c) => `${c} = case when ${novo(c)} then ${v} + (${c} - now()) else ${c} end`
  const p = `${lit(problema)}::uuid`
  sql(`
begin;
update public.problemas set ${mover('criado_em')}, ${mover('publicado_em')}, ${mover('resolvido_em')}
 where id = ${p};
update public.ciclos set ${mover('inicio')}, ${mover('fim')} where problema_id = ${p};
update public.eventos set ${mover('criado_em')} where problema_id = ${p};
update public.relatos set ${mover('criado_em')} where problema_id = ${p};
update public.confirmacoes_resolucao set ${mover('criado_em')}, ${mover('zerada_em')} where problema_id = ${p};
update public.pontos_lancamentos set ${mover('criado_em')} where problema_id = ${p};
update public.sorteios set ${mover('criado_em')}, ${mover('expira_em')}, ${mover('respondida_em')}
 where problema_id = ${p};
update public.vistos set criado_em = ${v} + (criado_em - now()),
       dia = ((${v} + (criado_em - now())) at time zone 'America/Sao_Paulo')::date
 where problema_id = ${p} and ${novo('criado_em')};
update public.contestacoes set criado_em = ${v} + (criado_em - now()),
       dia = ((${v} + (criado_em - now())) at time zone 'America/Sao_Paulo')::date
 where problema_id = ${p} and ${novo('criado_em')};
commit;
`)
}

// Pontos: centros de bairros diferentes dentro de Jundiaí, em ordem de id, a pelo menos 500 m
// uns dos outros (cada problema fica sozinho no raio de presença e no de agrupamento).
function escolherPontos(n) {
  const linhas = sql(`
select id || ' ' || ST_Y(centro::geometry) || ' ' || ST_X(centro::geometry)
  from public.bairros
 where centro is not null and app.dentro_da_area(centro)
 order by id`).split(/\r?\n/).filter(Boolean)
  const distancia = (a, b) => {
    const r = Math.PI / 180
    const x = (b.lng - a.lng) * r * Math.cos(((a.lat + b.lat) / 2) * r)
    const y = (b.lat - a.lat) * r
    return Math.hypot(x, y) * 6371000
  }
  const pontos = []
  for (const l of linhas) {
    const [, lat, lng] = l.split(' ').map(Number)
    const p = { lat, lng }
    if (pontos.every((q) => distancia(p, q) >= 500)) pontos.push(p)
    if (pontos.length === n) return pontos
  }
  throw new ErroCurto('Não há bairros suficientes dentro da área para os dados de teste.')
}

async function chamar(conta, funcao, args) {
  const { data, error } = await conta.c.rpc(funcao, args)
  if (error) throw new ErroCurto(`${funcao} (${conta.apelido}): ${error.message}`)
  return data
}

function restaurarInterrompido() {
  if (!existsSync(ARQUIVO_ORIGINAL)) return
  definirConfig(JSON.parse(readFileSync(ARQUIVO_ORIGINAL, 'utf8')))
  unlinkSync(ARQUIVO_ORIGINAL)
  console.log('Uma execução anterior foi interrompida; a configuração original foi restaurada.')
}

async function main() {
  const env = ambienteLocal()
  restaurarInterrompido()
  const apagados = limpar()
  console.log(`Limpeza: ${apagados.problemas} problemas e ${apagados.contas} contas de teste apagados.`)

  // senha nova a cada execução: só no arquivo, nunca no terminal
  const senha = randomBytes(18).toString('base64url') + 'aA1!'
  writeFileSync(ARQUIVO_CONTAS, JSON.stringify({
    senha,
    contas: APELIDOS.map((apelido) => ({ apelido, email: `${apelido}@teste.local` })),
  }, null, 2) + '\n')

  const original = lerConfig()
  writeFileSync(ARQUIVO_ORIGINAL, JSON.stringify(original, null, 2) + '\n')
  const aoInterromper = () => {
    try { definirConfig(original); unlinkSync(ARQUIVO_ORIGINAL) } catch { /* a próxima execução restaura */ }
    process.exit(130)
  }
  process.once('SIGINT', aoInterromper)
  try {
    definirConfig({ ...OBS_MONTAGEM, validacao_sorteio: 0 })

    // ===== contas =====
    const admin = cliente(env.url, env.service)
    const contas = {}
    for (const apelido of APELIDOS) {
      const email = `${apelido}@teste.local`
      const criada = await admin.auth.admin.createUser({ email, password: senha, email_confirm: true })
      if (criada.error) throw new ErroCurto(`criar ${apelido}: ${criada.error.message}`)
      const c = cliente(env.url, env.anon)
      const login = await c.auth.signInWithPassword({ email, password: senha })
      if (login.error) throw new ErroCurto(`entrar ${apelido}: ${login.error.message}`)
      contas[apelido.replace('_teste', '')] = { apelido, id: criada.data.user.id, c }
      await chamar(contas[apelido.replace('_teste', '')], 'definir_apelido', { p_apelido: apelido })
    }
    // contas antigas (40 dias), com uma hora entre elas: não parecem criadas em sequência
    sql(`begin;\n${APELIDOS.map((a, i) => `update public.perfis set criado_em = now() - interval '40 days' - interval '${APELIDOS.length - i} hours'
 where id = ${lit(contas[a.replace('_teste', '')].id)}::uuid;`).join('\n')}\ncommit;`)
    const { ana, bia, caio, dani, edu, fe } = contas

    const pontos = escolherPontos(15)
    let proximo = 0
    const ponto = () => pontos[proximo++]

    // relato de quem está no local; devolve o id do problema e recua as datas para `quando`
    const relatar = async (conta, categoria, p, quando, descricao = null, problema = null) => {
      const id = await chamar(conta, 'relatar', {
        p_categoria: categoria, p_lat: p.lat, p_lng: p.lng, p_user_lat: p.lat, p_user_lng: p.lng,
        p_descricao: descricao, p_problema_id: problema, p_precisao_m: 12,
      })
      recuar(id, quando)
      return id
    }
    // um problema com seus relatos em sequência: [conta, quando, descrição?]
    const problema = async (categoria, relatos) => {
      const p = ponto()
      let id = null
      for (const [conta, quando, descricao] of relatos) {
        id = await relatar(conta, categoria, p, quando, descricao ?? null, id)
      }
      return { id, p }
    }
    const visto = async (conta, pr, quando) => {
      await chamar(conta, 'eu_tambem_vi', { p_problema_id: pr.id })
      recuar(pr.id, quando)
    }
    const confirmar = async (conta, pr, quando) => {
      await chamar(conta, 'confirmar_resolucao', {
        p_problema_id: pr.id, p_user_lat: pr.p.lat, p_user_lng: pr.p.lng, p_precisao_m: 12,
      })
      recuar(pr.id, quando)
    }
    // pergunta sorteada no local do problema; precisa cair nele
    const sortear = async (conta, pr) => {
      const q = await chamar(conta, 'sortear_pergunta', { p_user_lat: pr.p.lat, p_user_lng: pr.p.lng })
      if (!q || q.problema_id !== pr.id) {
        throw new ErroCurto(`sortear_pergunta (${conta.apelido}): nenhuma pergunta sorteada no problema esperado`)
      }
      return q
    }
    const responder = async (conta, pr, resposta, quando) => {
      const q = await sortear(conta, pr)
      await chamar(conta, 'responder_pergunta', {
        p_sorteio_id: q.id, p_resposta: resposta, p_user_lat: pr.p.lat, p_user_lng: pr.p.lng,
      })
      recuar(pr.id, quando)
    }

    // ===== problemas (validação por sorteio desligada: 3 relatos publicam) =====

    // aberto, com descrições e "visto por"
    const buraco = await problema('buraco', [
      [ana, atras(30), 'Buraco grande na faixa da direita, perto do ponto de ônibus.'],
      [bia, atras(29, 3), 'Já tem carro desviando pela contramão para não cair nele.'],
      [caio, atras(28, 6)],
    ])
    await visto(dani, buraco, atras(10, 2))
    await visto(edu, buraco, atras(3, 5))
    await visto(fe, buraco, atras(1, 4))

    // pendente de mato alto: aqui fica a pergunta sorteada para a dani_teste (no fim)
    const matoPendente = await problema('mato_alto', [
      [ana, atras(12, 2), 'Mato alto tomando a calçada inteira.'],
    ])

    // aberto com conserto informado (1 confirmação)
    const iluminacao = await problema('iluminacao', [
      [bia, atras(25), 'Poste apagado a noite toda, a rua fica escura.'],
      [caio, atras(24, 4)],
      [dani, atras(23, 8)],
    ])
    await confirmar(edu, iluminacao, atras(2, 3))

    // resolvido
    const lixo = await problema('lixo_entulho', [
      [caio, atras(35), 'Entulho de obra largado na esquina.'],
      [dani, atras(34, 5)],
      [edu, atras(33, 2)],
    ])
    await confirmar(ana, lixo, atras(20, 1))
    await confirmar(bia, lixo, atras(19, 6))
    await confirmar(fe, lixo, atras(18, 3))

    // pendente: ganha 1 de 2 confirmações sorteadas (no fim)
    const calcadaPendente = await problema('calcada', [
      [bia, atras(9, 1), 'Calçada quebrada, difícil passar com carrinho de bebê.'],
    ])

    // aberto que vai para verificação (3 "Não" de "continua lá?", no fim)
    const sinalizacao = await problema('sinalizacao', [
      [ana, atras(32), 'Placa de pare caída no chão.'],
      [bia, atras(31, 5)],
      [caio, atras(30, 2)],
    ])

    // aberto com descrições
    await problema('arvore', [
      [edu, atras(20, 7), 'Galho grande quase caindo sobre a calçada.'],
      [fe, atras(19, 2)],
      [ana, atras(18, 9), 'Com o vento de ontem o galho baixou mais.'],
    ])

    // resolvido
    const esgoto = await problema('vazamento_esgoto', [
      [dani, atras(27), 'Esgoto vazando na sarjeta, cheiro forte.'],
      [edu, atras(26, 3)],
      [fe, atras(25, 7)],
    ])
    await confirmar(ana, esgoto, atras(15, 2))
    await confirmar(bia, esgoto, atras(14, 5))
    await confirmar(caio, esgoto, atras(13, 1))

    // pendente com 2 relatos
    await problema('outros', [
      [fe, atras(6, 3), 'Bueiro sem tampa na beira da rua.'],
      [ana, atras(5, 6)],
    ])

    // expirado: um pendente antigo; a expiração é a função que já roda todo dia no banco
    const expirado = await problema('buraco', [
      [caio, atras(61), 'Buraco pequeno perto da guia.'],
    ])
    sql('select app.expirar_pendentes();')
    recuar(expirado.id, atras(1, 2))

    // resolvido
    const buraco2 = await problema('buraco', [
      [edu, atras(22, 1)],
      [fe, atras(21, 4), 'Buraco fundo no meio da rua.'],
      [ana, atras(20, 8)],
    ])
    await confirmar(bia, buraco2, atras(8, 2))
    await confirmar(caio, buraco2, atras(7, 5))
    await confirmar(dani, buraco2, atras(6, 1))

    // aberto
    await problema('mato_alto', [
      [fe, atras(15, 2), 'Terreno baldio com mato mais alto que o muro.'],
      [ana, atras(14, 6)],
      [bia, atras(13, 3)],
    ])

    // pendente com 1 relato
    await problema('iluminacao', [
      [dani, atras(4, 2), 'Lâmpada piscando a noite inteira.'],
    ])

    // aberto com "visto por"
    const lixo2 = await problema('lixo_entulho', [
      [caio, atras(11, 4), 'Sofá velho e sacos de lixo na calçada.'],
      [dani, atras(10, 7)],
      [edu, atras(9, 5)],
    ])
    await visto(fe, lixo2, atras(2, 6))

    // resolvido
    const calcada2 = await problema('calcada', [
      [fe, atras(38), 'Raiz de árvore levantou a calçada.'],
      [ana, atras(37, 2)],
      [bia, atras(36, 5)],
    ])
    await confirmar(caio, calcada2, atras(30, 4))
    await confirmar(dani, calcada2, atras(29, 4))
    await confirmar(edu, calcada2, atras(28, 4))

    // ===== validação por sorteio ligada =====
    definirConfig({ validacao_sorteio: 1, sorteio_chance_pct: 100 })
    // em verificação: 3 "Não" de "continua lá?" de contas diferentes
    await responder(dani, sinalizacao, 'nao', atras(5, 2))
    await responder(edu, sinalizacao, 'nao', atras(4, 6))
    await responder(fe, sinalizacao, 'nao', atras(3, 1))
    definirConfig({ sorteio_chance_pct: original.sorteio_chance_pct })

    // 1 de 2 confirmações sorteadas (pendente parado há mais de 7 dias: chance de 100%)
    await responder(edu, calcadaPendente, 'sim', atras(1, 7))

    // pergunta sorteada aberta para a dani_teste no pendente de mato alto. Vale por 24 horas,
    // para dar tempo de abrir o app e ver a pergunta.
    const pergunta = await sortear(dani, matoPendente)
    sql(`update public.sorteios set expira_em = now() + interval '24 hours' where id = ${lit(pergunta.id)}::uuid;`)
  } finally {
    // devolve as regras de observação e o sorteio como estavam
    definirConfig(original)
    unlinkSync(ARQUIVO_ORIGINAL)
    process.removeListener('SIGINT', aoInterromper)
  }

  // Fila de comemorações (Tarefa 9): as contas de teste começam com tudo comemorado, como a carga histórica
  // da migração (C4); senão cada uma abriria o app com a festa do primeiro relato e as provas tropeçariam nela.
  sql(`
do $$ begin
  if to_regclass('app.conquistas_exibicao') is not null then
    insert into app.conquistas_exibicao (usuario_id, codigo, nivel, exibido_em)
    select n.usuario_id, n.codigo, k, app.agora()
      from app.emblemas_nivel n
      join auth.users u on u.id = n.usuario_id and u.email like '%@teste.local'
     cross join lateral generate_series(1, n.nivel) k
    on conflict (usuario_id, codigo, nivel) do update
       set exibido_em = coalesce(app.conquistas_exibicao.exibido_em, excluded.exibido_em), reservado_ate = null;
  end if;
end $$;`)

  // ana_teste é admin (sem verificação em duas etapas cadastrada); libera as contas de teste
  // que estiverem em observação, como um admin com aal2
  sql(`
begin;
update public.perfis pf set admin = true
  from auth.users u where u.id = pf.id and u.email = 'ana_teste@teste.local';
select set_config('request.jwt.claims',
       json_build_object('sub', (select id from auth.users where email = 'ana_teste@teste.local'),
                         'role', 'authenticated', 'aal', 'aal2')::text, true);
select public.admin_liberar(pf.id)
  from public.perfis pf join auth.users u on u.id = pf.id
 where lower(u.email) like '%@teste.local' and pf.em_observacao
 order by pf.id;
commit;
`)

  resumo()
}

function resumo() {
  const teste = `(select pr.id from public.problemas pr
                    where exists (select 1 from public.relatos r join auth.users u on u.id = r.usuario_id
                                   where r.problema_id = pr.id and lower(u.email) like '%@teste.local'))`
  const linhas = sql(`
select 'contas', count(*) from auth.users u join public.perfis pf on pf.id = u.id
 where lower(u.email) like '%@teste.local' and not pf.em_observacao;
select 'total', count(*) from public.problemas where id in ${teste};
select status::text, count(*) from public.problemas where id in ${teste} group by status;
select 'em_verificacao', count(*) from public.problemas
 where id in ${teste} and em_analise and analise_motivo = 'verificacao';
select 'conserto', count(*) from public.problemas pr
 where pr.id in ${teste} and pr.status = 'aberto'
   and exists (select 1 from public.confirmacoes_resolucao c
                where c.problema_id = pr.id and c.ciclo = pr.ciclo_atual and c.zerada_em is null);
select 'um_de_dois', count(*) from public.problemas pr
 where pr.id in ${teste} and pr.status = 'pendente'
   and app.sorteadas(pr.id, pr.ciclo_atual, 'sim') = 1;
select 'pergunta_dani', count(*) from public.sorteios s join auth.users u on u.id = s.usuario_id
 where u.email = 'dani_teste@teste.local' and s.sorteada and s.resposta is null and s.expira_em > now();
select 'observacao', count(*) from app.candidatos_varredura() c join auth.users u on u.id = c.conta
 where lower(u.email) like '%@teste.local';
`).split(/\r?\n/).filter(Boolean)
  const n = Object.fromEntries(linhas.map((l) => l.split('|')).map(([k, v]) => [k, Number(v)]))
  const s = (k) => n[k] ?? 0
  console.log(`Contas de teste: ${s('contas')} (senha em scripts/teste/.contas.json)`)
  console.log(`Problemas: ${s('total')} (pendente ${s('pendente')}, aberto ${s('aberto')}, `
    + `resolvido ${s('resolvido')}, expirado ${s('expirado')})`)
  console.log(`Em verificação: ${s('em_verificacao')}. Com conserto informado: ${s('conserto')}. `
    + `Pendente com 1 de 2 sorteadas: ${s('um_de_dois')}. Pergunta aberta para dani_teste: ${s('pergunta_dani')}.`)
  if (s('observacao') > 0) {
    console.log(`Aviso: a varredura anti-fraude vê ${s('observacao')} sinal(is) nas contas de teste.`)
  }
}

rodar(main)
