// admin-v1:e1 — E1 (parte 1): quem pode o quê no painel, na tela e no serviço, contra a pilha descartável.
// 1. Dez sessões, cada uma num contexto separado do navegador: visitante, cidadão, aal1, desativado, os 5
//    perfis e o dono. Em cada uma: o menu, o endereço direto de cada tela (carga nova) e a chamada direta
//    de cada RPC admin_* do catálogo pelo supabase-js da própria página.
// 2. As negativas levam alvos reais e a impressão digital do banco não pode mudar.
// 3. Sessão já aberta: perde o acesso quando o dono, em outro contexto, desativa o membro ou tira a área.
// 4. Segunda etapa pela tela, troca de conta, sessão expirada e falha ao baixar o #/admin antigo.
// O esperado vem de fixtures/permissoes.json e da tabela RPCS abaixo, não do código do painel. As telas dos
// próximos lotes só mostram "Área em preparação": aqui se confere o acesso, não o conteúdo delas.
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { ARQUIVO_CONTAS, ehPrincipal, ErroCurto, lit, rodar, sqlDescartavel } from '../comum.mjs'
import { CONTAS, criarContas, FIXTURE, matrizDe } from '../contas.mjs'
import { abrirNavegador, armazenamentoCom, codigoDe, entrar, lerContas, subirPrevia } from '../previa.mjs'

const AREAS = FIXTURE.areas
const TELAS = [...AREAS, 'administradores']
const TITULOS = {
  geral: 'Visão geral', mapa: 'Mapa de ocorrências', lista: 'Central de ocorrências', moderacao: 'Central de moderação',
  penalidades: 'Penalidades de contas', comunidade: 'Central da Comunidade', estatisticas: 'Inteligência e Estatísticas',
  relatorios: 'Central de Relatórios', configuracoes: 'Central de Configurações', administradores: 'Administradores',
  historico: 'Histórico de atividades',
}
const AVISO = 'Área indisponível para este perfil'
const NADA = '00000000-0000-4000-8000-000000000000'

// Cada RPC admin_*: o portão (área e letra, 'dono' ou 'aberta'), os argumentos com alvo real (a) das
// negativas, os argumentos sem efeito (inofensivo) das permitidas e o que a permitida responde depois do
// portão ('ok' ou o erro de regra). anon: true = visitante tem execute e o portão responde (Ruling R6).
const RPCS = {
  admin_listar_observacao: { portao: ['moderacao', 'R'], responde: 'ok' },
  admin_listar_em_analise: { portao: ['moderacao', 'R'], responde: 'ok' },
  admin_listar_denuncias: { portao: ['moderacao', 'R'], responde: 'ok' },
  admin_liberar: { portao: ['moderacao', 'W'], a: (r) => ({ p_usuario: r.observada }), inofensivo: { p_usuario: NADA }, responde: 'nao_encontrado' },
  admin_decidir_analise: { portao: ['moderacao', 'W'], a: (r) => ({ p_problema: r.analise, p_aprovar: false }), inofensivo: { p_problema: NADA, p_aprovar: false }, responde: 'nao_encontrado' },
  admin_decidir_verificacao: { portao: ['moderacao', 'W'], a: (r) => ({ p_problema: r.analise, p_decisao: 'falso' }), inofensivo: { p_problema: NADA, p_decisao: 'falso' }, responde: 'nao_encontrado' },
  admin_decidir_denuncia: { portao: ['moderacao', 'W'], a: (r) => ({ p_relato_id: r.denunciado, p_decisao: 'ocultar' }), inofensivo: { p_relato_id: NADA, p_decisao: 'ocultar' }, responde: 'nao_encontrado' },
  admin_ocultar_relato: { portao: ['moderacao', 'W'], a: (r) => ({ p_relato_id: r.denunciado }), inofensivo: { p_relato_id: NADA }, responde: 'nao_encontrado' },
  admin_banir: { portao: ['penalidades', 'W'], anon: true, a: (r) => ({ p_usuario: r.observada }), inofensivo: { p_usuario: NADA }, responde: 'nao_encontrado' },
  admin_definir_limiar: { portao: ['configuracoes', 'W'], anon: true, a: () => ({ p_chave: 'relatos_para_publicar', p_valor: 7 }), inofensivo: { p_chave: 'inexistente', p_valor: 7 }, responde: 'config_invalida' },
  admin_metricas_perguntas: { portao: ['configuracoes', 'R'], a: () => ({ p_dias: 30 }), responde: 'ok' },
  admin_distribuicao_emblemas: { portao: ['comunidade', 'R'], responde: 'ok' },
  admin_equipe_listar: { portao: 'dono', responde: 'ok' },
  admin_equipe_salvar: {
    portao: 'dono', a: (r) => ({ p_membro: null, p_nome: 'Intrusa', p_email: `intrusa-${randomUUID()}@teste.local`, p_perfil: 'gestao', p_permissoes: null, p_versao: null, p_operacao: randomUUID() }),
    inofensivo: { p_membro: null, p_nome: '', p_email: 'x@teste.local', p_perfil: 'gestao', p_permissoes: null, p_versao: null, p_operacao: randomUUID() }, responde: 'nome_invalido',
  },
  admin_equipe_ativar: {
    portao: 'dono', a: (r) => ({ p_membro: r.membro, p_ativo: false, p_versao: r.versao, p_operacao: randomUUID() }),
    inofensivo: { p_membro: NADA, p_ativo: false, p_versao: 1, p_operacao: randomUUID() }, responde: 'nao_encontrado',
  },
  admin_auditoria_listar: { portao: 'dono', a: () => ({ p_filtros: {}, p_pagina: 1, p_tamanho: 10 }), responde: 'ok' },
  admin_auditoria_item: { portao: 'dono', a: (r) => ({ p_id: r.auditoria }), inofensivo: { p_id: 0 }, responde: 'nao_encontrado' },
  // Por área, logo abaixo (REGISTRAR); sem portão próprio: admin_sessao, admin_resumo, admin_equipe_vincular.
  admin_registrar_acesso: { portao: 'por_area' },
  admin_sessao: { portao: 'aberta' },
  admin_resumo: { portao: 'aberta', anon: true },
  admin_equipe_vincular: { portao: 'aberta' },
}

// Quem é quem: a conta, o nível da sessão e o código que o portão devolve a quem não passa.
const SESSOES = [
  { id: 'visitante', conta: null, estado: 'visitante', titulo: 'Administração', codigo: 'nao_autenticado' },
  { id: 'cidadão', conta: 'cidadao_teste', nivel: 'aal1', estado: 'cidadao', texto: 'Esta página é só para administradores.', codigo: 'sem_permissao', sessao: 'nula' },
  { id: 'aal1', conta: 'gestao_teste', nivel: 'aal1', estado: 'segunda_etapa', codigo: 'mfa_necessario', sessao: 'precisa_mfa' },
  { id: 'desativado', conta: 'desativado_teste', nivel: 'aal2', estado: 'desativado', texto: 'Seu acesso à administração foi desativado.', codigo: 'membro_inativo', sessao: 'nula' },
  ...['moderacao_teste', 'analise_teste', 'consulta_teste', 'gestao_teste', 'personalizado_teste'].map((conta) => (
    { id: FIXTURE.contas_teste[conta].perfil, conta, nivel: 'aal2', estado: 'pronto', codigo: 'sem_permissao', sessao: 'membro' })),
  { id: 'dono', conta: 'dono_teste', nivel: 'aal2', estado: 'pronto', dono: true, codigo: 'sem_permissao', sessao: 'membro' },
]

// ===== resultado =====
const falhas = []
let total = 0
const porParte = {}
let parte = ''
function conferir(nome, ok, detalhe = '') {
  total++
  porParte[parte] = (porParte[parte] ?? 0) + 1
  if (ok) return
  falhas.push(`${parte}: ${nome}${detalhe ? ' — ' + detalhe : ''}`)
  console.log(`FALHA ${parte}: ${nome}${detalhe ? ' — ' + detalhe : ''}`)
}
const igual = (nome, veio, esperado) => conferir(nome, JSON.stringify(veio) === JSON.stringify(esperado), `veio ${JSON.stringify(veio)}, esperado ${JSON.stringify(esperado)}`)

// ===== banco =====
const alvosReais = () => JSON.parse(sqlDescartavel(`select json_build_object(
  'observada', (select id from public.perfis where em_observacao and not banido order by id limit 1),
  'analise', (select id from public.problemas where em_analise order by id limit 1),
  'denunciado', (select relato_id from public.denuncias where decisao is null order by relato_id limit 1),
  'membro', (select id from app.admin_equipe where email = 'consulta_teste@teste.local'),
  'versao', (select versao from app.admin_equipe where email = 'consulta_teste@teste.local'),
  'auditoria', (select max(id) from app.admin_auditoria))`))
// O que uma negativa não pode mudar (sem o que o pg_cron da pilha mexe sozinho).
const digital = () => sqlDescartavel(`select json_build_object(
  'config', (select md5(string_agg(chave || '=' || valor, ',' order by chave)) from public.config),
  'historico', (select count(*) from public.config_historico),
  'banidos', (select count(*) from public.perfis where banido),
  'admins', (select count(*) from public.perfis where admin),
  'em_analise', (select count(*) from public.problemas where em_analise),
  'ocultos', (select count(*) from public.relatos where oculto),
  'decididas', (select count(*) from public.denuncias where decisao is not null),
  'equipe', (select md5(string_agg(e::text, ',' order by id)) from app.admin_equipe e),
  'permissoes', (select md5(string_agg(p::text, ',' order by membro_id, area)) from app.admin_permissoes p),
  'operacoes', (select count(*) from app.admin_operacoes),
  'auditoria', (select count(*) from app.admin_auditoria))`)

// ===== página =====
// O supabase-js da página: o mesmo módulo que o painel importou (o import() da mesma URL devolve a mesma
// instância), achado entre os pedaços que a página já carregou.
async function rpc(page, nome, args = {}) {
  return page.evaluate(async ({ nome, args }) => {
    if (!window.__clienteDaPagina) {
      const urls = [...document.querySelectorAll('script[type=module][src], link[rel=modulepreload]')].map((e) => e.src || e.href)
      for (const u of urls) {
        const achado = Object.values(await import(u)).find((v) => typeof v?.rpc === 'function' && v?.auth?.getSession)
        if (achado) { window.__clienteDaPagina = achado; break }
      }
      if (!window.__clienteDaPagina) throw new Error('supabase-js da página não encontrado')
    }
    const { data, error } = await window.__clienteDaPagina.rpc(nome, args)
    return error ? { erro: error.message, codigo: error.code ?? null } : { data }
  }, { nome, args })
}
const lerTela = (page) => page.evaluate(() => ({
  menu: [...document.querySelectorAll('aside nav a')].map((a) => a.getAttribute('href').slice(1)),
  ativo: document.querySelector('aside nav a.active')?.getAttribute('href').slice(1) ?? null,
  pessoa: document.querySelector('.person').hidden ? null : document.querySelector('.person-nome').textContent,
  h1: document.querySelector('main header h1').textContent,
  titulo: document.title,
  hash: location.hash,
  toast: document.querySelector('#toast').textContent,
  work: document.querySelector('#work').textContent.trim(),
  estado: [...(document.querySelector('#work > .estado')?.classList ?? [])].find((c) => c.startsWith('estado-'))?.slice(7)
    ?? (document.querySelector('#work > .segunda-etapa') ? 'segunda_etapa' : null),
  equipe: Boolean(document.querySelector('#team')),
}))
async function abrir(page, base, hash) {
  await page.goto('about:blank')
  await page.goto(`${base}admin.html#${hash}`)
  await assentar(page)
}
// Espera a página decidir: menu do membro pronto ou um dos estados sem acesso.
const assentar = (page) => page.waitForFunction(() => document.querySelector('aside nav a.active')
  || (document.querySelector('#work > .estado') && !document.querySelector('#work > .estado-carregando'))
  || document.querySelector('#work #mfa-codigo'), null, { timeout: 15000 })

const letrasDe = (s) => (s.dono ? FIXTURE.perfis.gestao : s.estado === 'pronto' ? matrizDe(s.conta) : {})
const areasDe = (s) => AREAS.filter((a) => (letrasDe(s)[a] ?? '').includes('R'))
const menuDe = (s) => [...areasDe(s), ...(s.dono ? ['administradores'] : [])]
const passa = (s, portao) => s.estado === 'pronto' && (portao === 'dono' ? Boolean(s.dono) : (letrasDe(s)[portao[0]] ?? '').includes(portao[1]))

async function telasDaSessao(s, page, base) {
  const menu = menuDe(s)
  for (const alvo of [...TELAS, 'historico']) {
    await abrir(page, base, alvo)
    const tela = alvo === 'historico' ? 'administradores' : alvo
    if (menu.includes(tela)) {
      if (tela === 'administradores') await page.locator(alvo === 'historico' ? '#au-events .au-item' : '#tm-list [data-user]').first().waitFor()
      const v = await lerTela(page)
      igual(`#${alvo}: abre`, [v.hash, v.ativo, v.h1, v.menu], ['#' + alvo, tela, TITULOS[alvo], menu])
      conferir(`#${alvo}: conteúdo da área`, tela === 'administradores' ? v.equipe : v.estado === 'indisponivel', v.estado ?? '')
    } else if (s.estado === 'pronto') {
      const v = await lerTela(page)
      igual(`#${alvo}: negada, vai para a primeira permitida`, [v.hash, v.ativo, v.h1, v.menu, v.toast], ['#' + menu[0], menu[0], TITULOS[menu[0]], menu, AVISO])
      conferir(`#${alvo}: nada da área negada`, !v.equipe)
    } else {
      const v = await lerTela(page)
      igual(`#${alvo}: sem painel`, [v.estado, v.menu, v.pessoa, v.h1, v.equipe], [s.estado, [], null, 'Administração', false])
      if (s.texto) conferir(`#${alvo}: texto verdadeiro`, v.work.includes(s.texto), v.work)
    }
  }
  if (s.conta && s.estado === 'pronto') {
    const nome = sqlDescartavel(`select nome from app.admin_equipe where email = ${lit(s.conta + '@teste.local')}`)
    igual('bloco da pessoa vem da sessão', (await lerTela(page)).pessoa, nome)
  }
}

// Sem execute para anon: quem nega é o banco, antes do portão, e diz qual função. Só o código 42501 não basta:
// uma tabela sem grant dentro da função responde o mesmo.
const semExecute = (r) => ({ codigo: r.codigo, erro: r.erro })
const negadaAoVisitante = (nome) => ({ codigo: '42501', erro: `permission denied for function ${nome}` })
function conferirNegada(s, nome, def, r) {
  if (s.id === 'visitante' && !def.anon) igual(`${nome}: negada (sem execute)`, semExecute(r), negadaAoVisitante(nome.replace(/\(.*/, '')))
  else igual(`${nome}: negada no serviço`, r.erro ?? 'PASSOU', s.codigo)
}

async function rpcsDaSessao(s, page) {
  const reais = alvosReais()
  if (Object.values(reais).some((v) => v == null)) throw new ErroCurto('Faltam alvos reais: aplique a semente (admin-v1:semear -- --aplicar).')
  const antes = digital()
  for (const [nome, def] of Object.entries(RPCS)) {
    if (!Array.isArray(def.portao) && def.portao !== 'dono') continue
    if (passa(s, def.portao)) continue
    conferirNegada(s, nome, def, await rpc(page, nome, def.a?.(reais) ?? {}))
  }
  for (const area of [...AREAS, 'equipe', 'auditoria']) {
    if (AREAS.includes(area) ? passa(s, [area, 'R']) : passa(s, 'dono')) continue
    conferirNegada(s, `admin_registrar_acesso(${area})`, {}, await rpc(page, 'admin_registrar_acesso', { p_area: area, p_objeto_tipo: null, p_objeto_id: null }))
  }
  igual('as negativas não mudaram nada no banco', digital(), antes)

  // Sem portão próprio: contam só a própria situação.
  const sessao = await rpc(page, 'admin_sessao')
  const resumo = await rpc(page, 'admin_resumo')
  const vinculo = await rpc(page, 'admin_equipe_vincular')
  if (s.id === 'visitante') {
    igual('admin_sessao: negada (sem execute)', semExecute(sessao), negadaAoVisitante('admin_sessao'))
    igual('admin_resumo: nulo', resumo, { data: null })
    igual('admin_equipe_vincular: negada (sem execute)', semExecute(vinculo), negadaAoVisitante('admin_equipe_vincular'))
  } else {
    if (s.sessao === 'nula') igual('admin_sessao: nulo', sessao, { data: null })
    if (s.sessao === 'precisa_mfa') igual('admin_sessao: só pede a segunda etapa', sessao, { data: { precisa_mfa: true } })
    if (s.sessao === 'membro') {
      const letras = letrasDe(s)
      const esperado = Object.fromEntries(AREAS.map((a) => [a, { r: (letras[a] ?? '').includes('R'), w: (letras[a] ?? '').includes('W'), x: (letras[a] ?? '').includes('X') }]))
      const ordenar = (o) => Object.fromEntries(AREAS.map((a) => [a, o?.[a] && { r: o[a].r, w: o[a].w, x: o[a].x }]))
      igual('admin_sessao: as letras da fixture', ordenar(sessao.data?.permissoes), esperado)
      igual('admin_sessao: dono só quem é', sessao.data?.membro?.proprietario, Boolean(s.dono))
    }
    igual('admin_resumo: por pertencimento', resumo.data === null ? 'nulo' : resumo.data?.precisa_mfa, s.sessao === 'nula' ? 'nulo' : s.sessao === 'precisa_mfa')
    igual('admin_equipe_vincular: só diz se há vínculo', vinculo, { data: { vinculado: s.id !== 'cidadão' } })
  }
  igual('as chamadas abertas não mudaram nada no banco', digital(), antes)

  // Permitidas: passam do portão; as que escrevem levam um alvo que não existe e param na regra.
  for (const [nome, def] of Object.entries(RPCS)) {
    if ((!Array.isArray(def.portao) && def.portao !== 'dono') || !passa(s, def.portao)) continue
    const r = await rpc(page, nome, def.inofensivo ?? def.a?.(reais) ?? {})
    igual(`${nome}: passa do portão`, r.erro ?? 'ok', def.responde)
  }
  const permitidas = [...areasDe(s), ...(s.dono ? ['equipe', 'auditoria'] : [])]
  const consultas = () => Number(sqlDescartavel("select count(*) from app.admin_auditoria where acao = 'consulta'"))
  const c0 = consultas()
  for (const area of permitidas) igual(`admin_registrar_acesso(${area}): passa`, (await rpc(page, 'admin_registrar_acesso', { p_area: area, p_objeto_tipo: null, p_objeto_id: null })).erro ?? 'ok', 'ok')
  igual('cada acesso permitido deixou uma consulta', consultas() - c0, permitidas.length)
}

// ===== execução =====
export async function e1() {
  // As capturas trocam a equipe pela do kit: sem os 7 membros de teste, as contas são refeitas.
  const membros = Number(sqlDescartavel(`select count(*) from app.admin_equipe where email::text in (${CONTAS.map((n) => lit(n + '@teste.local')).join(', ')})`))
  if (!existsSync(ARQUIVO_CONTAS) || membros !== CONTAS.length - 1) await criarContas()
  const contas = lerContas()
  parte = 'preparo'
  // A tabela cobre todas as admin_* do catálogo: uma função nova sem linha aqui reprova.
  const catalogo = sqlDescartavel("select string_agg(distinct p.proname, ',' order by p.proname) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like 'admin\\_%'").split(',')
  igual('todas as admin_* do catálogo estão na prova', catalogo, Object.keys(RPCS).sort())
  igual('as 8 contas de teste existem', Object.keys(contas).sort(), [...CONTAS].sort())

  const previa = await subirPrevia()
  let navegador
  try {
    navegador = await abrirNavegador('chrome')
    const problemas = []
    const contexto = async (sessao) => {
      const ctx = await navegador.newContext({
        locale: 'pt-BR', timezoneId: 'America/Sao_Paulo', viewport: { width: 1440, height: 1000 }, serviceWorkers: 'block',
        storageState: armazenamentoCom(previa.base, sessao),
      })
      const page = await ctx.newPage()
      page.setDefaultTimeout(15000)
      page.on('pageerror', (e) => problemas.push(`${parte}: ${e.message}`))
      page.on('console', (m) => { if (/Content Security Policy/i.test(m.text())) problemas.push(`${parte}: CSP`) })
      return { ctx, page }
    }

    for (const s of SESSOES) {
      parte = s.id
      const { ctx, page } = await contexto(s.conta ? await entrar(contas[s.conta], s.nivel) : null)
      await telasDaSessao(s, page, previa.base)
      await rpcsDaSessao(s, page)
      await ctx.close()
      console.log(`${s.id}: ${porParte[parte]} conferências`)
    }

    await sessaoAberta({ contas, contexto, base: previa.base })
    await outrosCaminhos({ contas, contexto, base: previa.base })
    parte = 'página'
    igual('sem erro de página nem violação de CSP', problemas, [])
  } finally {
    await navegador?.close()
    previa.parar()
  }
  return { total, falhas, porParte }
}

const irPara = (page, hash) => page.evaluate((h) => { location.hash = h }, hash)
const semMembroNaTela = (v) => !v.menu.length && v.pessoa === null && v.h1 === 'Administração' && v.titulo === 'Administração · Juntos de Olho'

async function sessaoAberta({ contas, contexto, base }) {
  parte = 'sessão aberta'
  const dono = await contexto(await entrar(contas.dono_teste))
  const membro = await contexto(await entrar(contas.moderacao_teste))
  const idMembro = sqlDescartavel("select id from app.admin_equipe where email = 'moderacao_teste@teste.local'")
  await abrir(membro.page, base, 'lista')
  await abrir(dono.page, base, 'administradores')
  const editar = async () => { await dono.page.locator(`[data-user="${idMembro}"]`).click(); await dono.page.locator('#tm-save').waitFor() }
  const alternar = async (texto) => {
    await editar()
    await dono.page.locator('#tm-toggle').click()
    await dono.page.locator('dialog[open]').getByRole('button', { name: `${texto} acesso` }).click()
    await dono.page.waitForFunction((t) => document.querySelector('#tm-toggle')?.textContent === t, texto === 'Desativar' ? 'Reativar' : 'Desativar')
  }
  const depoisDe = (estado) => membro.page.locator(`#work > .estado-${estado}`).waitFor()

  igual('antes: o membro lê a moderação', (await rpc(membro.page, 'admin_listar_em_analise')).erro ?? 'ok', 'ok')

  // 1. O dono tira a área Moderação pela tela; a sessão do membro continua aberta.
  await editar()
  await dono.page.locator('[data-area="moderacao"][data-perm="r"]').uncheck()
  await dono.page.locator('#tm-save').click()
  await dono.page.waitForFunction(() => document.querySelector('#toast').textContent === 'Cadastro atualizado')
  igual('sem a área: o serviço nega na chamada seguinte', (await rpc(membro.page, 'admin_listar_em_analise')).erro ?? 'PASSOU', 'sem_permissao')
  igual('sem a área: as outras continuam', (await rpc(membro.page, 'admin_distribuicao_emblemas')).erro ?? 'ok', 'ok')
  await irPara(membro.page, 'moderacao')
  await membro.page.waitForFunction((a) => document.querySelector('#toast').textContent === a, AVISO)
  let v = await lerTela(membro.page)
  igual('sem a área: a tela aberta sai dela e o menu a perde', [v.hash, v.menu], ['#geral', ['geral', 'mapa', 'lista', 'penalidades', 'comunidade']])

  // 2. O dono desativa o membro.
  await alternar('Desativar')
  igual('desativado: o serviço nega na chamada seguinte', (await rpc(membro.page, 'admin_distribuicao_emblemas')).erro ?? 'PASSOU', 'membro_inativo')
  await irPara(membro.page, 'comunidade')
  await depoisDe('desativado')
  v = await lerTela(membro.page)
  conferir('desativado: menu, nome e título do membro somem', semMembroNaTela(v), JSON.stringify(v))
  conferir('desativado: a tela diz a verdade', v.work.includes('Seu acesso à administração foi desativado.'), v.work)
  await irPara(membro.page, 'mapa')
  conferir('desativado: mudar o endereço não traz o painel de volta', semMembroNaTela(await lerTela(membro.page)))

  // 3. Reativa e devolve o perfil Moderação: a conta volta ao que a fixture diz.
  await alternar('Reativar')
  await dono.page.locator('[name=role]').selectOption('moderacao')
  await dono.page.locator('#tm-save').click()
  await dono.page.waitForFunction(() => document.querySelector('#toast').textContent === 'Cadastro atualizado')
  igual('reativado: o serviço volta a responder', (await rpc(membro.page, 'admin_listar_em_analise')).erro ?? 'ok', 'ok')
  igual('auditoria das mudanças da equipe', sqlDescartavel(`select string_agg(contexto->>'rotulo', ',' order by id) from (select * from app.admin_auditoria where acao = 'equipe' and objeto_id = ${lit(idMembro)} order by id desc limit 4) x`),
    'Cadastro atualizado,Acesso desativado,Acesso reativado,Cadastro atualizado')
  await dono.ctx.close()
  await membro.ctx.close()
  console.log(`${parte}: ${porParte[parte]} conferências`)
}

async function outrosCaminhos({ contas, contexto, base }) {
  parte = 'segunda etapa'
  const etapa = await contexto(await entrar(contas.gestao_teste, 'aal1'))
  await abrir(etapa.page, base, 'mapa')
  await etapa.page.fill('#mfa-codigo', codigoDe(contas.gestao_teste))
  await etapa.page.locator('.mfa-form button').click()
  await etapa.page.locator('aside nav a.active').waitFor()
  let v = await lerTela(etapa.page)
  igual('o código certo abre a tela pedida', [v.hash, v.h1, v.menu], ['#mapa', TITULOS.mapa, AREAS])
  await etapa.ctx.close()

  // A outra conta entra nesta mesma página, com admin_sessao preso: nada da conta anterior pode sobrar.
  parte = 'troca de conta'
  const troca = await contexto(await entrar(contas.dono_teste))
  await abrir(troca.page, base, 'administradores')
  await troca.page.locator('#tm-list [data-user]').first().waitFor()
  await rpc(troca.page, 'admin_sessao')
  const outra = await entrar(contas.cidadao_teste, 'aal1')
  let soltar
  const preso = new Promise((ok) => { soltar = ok })
  let pedido
  const pediu = new Promise((ok) => { pedido = ok })
  await troca.page.route('**/rest/v1/rpc/admin_sessao', async (rota) => { pedido(); await preso; await rota.continue() })
  await troca.page.evaluate(({ access_token, refresh_token }) => { window.__clienteDaPagina.auth.setSession({ access_token, refresh_token }) }, outra)
  await pediu
  v = await lerTela(troca.page)
  conferir('menu, nome e título somem antes da resposta do servidor', semMembroNaTela(v) && !v.equipe, JSON.stringify(v))
  soltar()
  await troca.page.locator('#work > .estado-cidadao').waitFor()
  conferir('a conta nova vê só o que é dela', semMembroNaTela(await lerTela(troca.page)))
  await troca.ctx.close()

  // Um token que o servidor não aceita (assinatura trocada) leva ao login do app.
  parte = 'sessão expirada'
  const boa = await entrar(contas.consulta_teste)
  const [cab, corpo] = boa.access_token.split('.')
  const velha = await contexto({ ...boa, access_token: `${cab}.${corpo}.${'A'.repeat(43)}` })
  await abrir(velha.page, base, 'geral')
  await velha.page.locator('#work > .estado-sessao_expirada').waitFor()
  conferir('a tela diz que a sessão expirou, sem painel', semMembroNaTela(await lerTela(velha.page)))
  await velha.page.locator('#work > .estado a').click()
  await velha.page.locator('input[type=email]').first().waitFor()
  igual('"Entrar" chega ao login do app', await velha.page.evaluate(() => location.hash), '#/entrar')
  await velha.ctx.close()

  parte = 'admin antigo'
  const antigo = await contexto(await entrar(contas.gestao_teste))
  await antigo.page.route('**/assets/legado-*', (rota) => rota.abort())
  await antigo.page.goto(`${base}#/admin`)
  await antigo.page.locator('#tela [role=alert]').waitFor()
  conferir('sem o pedaço: aviso, não tela em branco', (await antigo.page.locator('#tela').textContent()).includes('Não foi possível abrir a administração.'))
  await antigo.page.unroute('**/assets/legado-*')
  await antigo.page.getByRole('button', { name: 'Tentar de novo' }).click()
  await antigo.page.getByText('Contas em observação').first().waitFor()
  conferir('"Tentar de novo" abre a administração', true)
  await antigo.ctx.close()
}

if (ehPrincipal(import.meta.url)) {
  rodar(async () => {
    const r = await e1()
    console.log(`E1 (parte 1): ${r.total} conferências, ${r.falhas.length} falhas. ${JSON.stringify(r.porParte)}`)
    if (r.falhas.length) throw new ErroCurto('E1 reprovou.')
  })
}
