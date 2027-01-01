// admin-v1:e6 — E6 (Configurações): salvar de verdade, contra a pilha descartável.
// 1. editar: o que a tela mostra é o do banco; editar, simular, descartar, cancelar a revisão, salvar com duplo clique (uma versão
//    só), recarregar, recuperar uma versão e restaurar os padrões (nada se salva sozinho).
// 2. conflito: duas abas; a segunda não salva por cima, e ao recarregar mantém o que a pessoa mudou.
// 3. perdida: o servidor salva e a resposta não chega; a repetição leva o mesmo uuid e não salva de novo. Sem repetir, a tela relê e
//    mostra o que está em vigor, também para quem descartou.
// 4. consequencias: a prévia do conserto e a do impacto, iguais às do servidor; conta atrasada e tempo esgotado não seguram o salvamento.
// 5. recalculo: metas novas até "concluido", pelo cron de verdade; os níveis no banco são os da regra nova, e a volta também.
// 6. morador: o raio salvo na tela vale na hora para quem relata pelo app, dos dois lados do limite.
// 7. permissoes: sem alterar, sem a Comunidade e perda de acesso no meio.
// 8. perguntas: as métricas da tela anterior e as pessoas por nível, contadas no banco.
// No fim as regras, as metas, as versões, os níveis e as festas voltam (config-de-volta.mjs). A auditoria fica: é imutável.
// Para rodar só algumas partes: node e6-config.mjs editar morador
import { CENARIO } from '../casos-moderacao.mjs'
import { cliente, comLimpeza, ehPrincipal, ErroCurto, lerAmbiente, lit, rodar, sqlDescartavel } from '../comum.mjs'
import { entrar } from '../previa.mjs'
import { abrir, contarNo, criarConferencia, idDoMembro, linhas, nomeDoMembro, numeroDe, rodarPartes, rpc } from './apoio.mjs'
import { guardarConfig, voltarConfig } from './config-de-volta.mjs'

const contador = criarConferencia()
const { conferir, igual } = contador

const RAIO = 'raio_presenca_m'
const LUZ = 'luz_na_rua/0/0'
const regra = (chave) => sqlDescartavel(`select valor from public.config where chave = '${chave}'`)
const versaoAtual = () => contarNo('select max(versao) from app.config_versoes')
const todasAsRegras = () => sqlDescartavel("select json_object_agg(chave, valor order by chave) from public.config")
const metas = () => sqlDescartavel("select string_agg(codigo || nivel || ':' || quantidade || '/' || variedade, ' ' order by codigo, nivel) from app.metas_especialidades")
// Contas em que o nível guardado não é o da regra em vigor.
const niveisErrados = () => contarNo(`select count(*) from (select p.id, e.codigo, e.nivel::int from public.perfis p cross join lateral app.emblemas_de(p.id) e
  where not p.banido and not p.excluido and e.nivel >= 1) c full join (select n.usuario_id as id, n.codigo, n.nivel::int from app.emblemas_nivel n
  join public.perfis p on p.id = n.usuario_id and not p.banido and not p.excluido) t using (id, codigo, nivel) where c.id is null or t.id is null`)

const campo = (page, chave) => page.locator(`[data-val="${chave}"]`)
const valor = (page, chave) => campo(page, chave).inputValue()
const topo = (page) => page.locator('#cfg-state').textContent()
const aba = (page, i) => page.locator(`[data-tab="${i}"]`).click()
const arrastar = (page, k, v) => page.locator(`[data-test="${k}"]`).fill(String(v))
async function ir(page, base) {
  await abrir(page, base, 'configuracoes')
  await page.locator('#settings .cfg-bar').waitFor()
}
async function recarregar(page) {
  await page.reload()
  await page.locator('#settings .cfg-bar').waitFor()
}
async function revisar(page) {
  await page.locator('#cfg-save').click()
  await page.locator('#cfg-confirm').waitFor()
}
const esperarAviso = (page, texto) => page.waitForFunction((t) => [...document.querySelectorAll('#toast, .toast, [role=status]')].some((e) => e.textContent.includes(t)), texto)
async function salvar(page) {
  await revisar(page)
  await page.locator('#cfg-confirm').click()
  await page.locator('#cfg-confirm').waitFor({ state: 'detached' })
  await page.waitForFunction(() => document.querySelector('#cfg-state')?.textContent === 'Salvo no servidor')
}
async function emblema(page, codigo) {
  await aba(page, 1)
  await page.locator(`[data-badge="${codigo}"]`).click()
}
// Os argumentos de cada salvamento que saiu da página.
const ouvir = (page, nome) => { const l = []; page.on('request', (r) => { if (r.method() === 'POST' && r.url().endsWith('/rpc/' + nome)) l.push(r.postDataJSON()) }); return l }

async function editar({ base, contexto }) {
  const { ctx, page } = await contexto('dono_teste')
  const pedidos = ouvir(page, 'admin_config_salvar')
  const inicial = versaoAtual()
  const regrasAntes = todasAsRegras()
  await ir(page, base)
  const naTela = await page.locator('[data-val]').evaluateAll((l) => l.map((e) => [e.dataset.val, Number(e.value), Number(e.min), Number(e.max)]))
  const doServidor = await rpc(page, 'admin_config_ler')
  const faixas = new Map((doServidor.data ?? doServidor).faixas.map((f) => [f.chave, f]))
  igual('as 13 regras, com o valor do banco', naTela.map(([k, v]) => [k, v]).sort(), linhas(`select chave || '=' || valor from public.config where chave = any (array[${naTela.map(([k]) => lit(k)).join(', ')}])`).map((l) => [l.split('=')[0], Number(l.split('=')[1])]).sort())
  igual('e as faixas do servidor', naTela.map(([, , a, b]) => [a, b]), naTela.map(([k]) => [faixas.get(k).minimo, faixas.get(k).maximo]))
  igual('13 regras', naTela.length, 13)
  await emblema(page, 'luz_na_rua')
  igual('as metas do banco', await page.locator('[data-val]').evaluateAll((l) => l.map((e) => Number(e.value))), linhas("select quantidade || ' ' || variedade from app.metas_especialidades where codigo = 'luz_na_rua' order by nivel").flatMap((l) => l.split(' ').map(Number)))
  await aba(page, 0)

  await arrastar(page, 'distance', 170)
  igual('simular com a regra em vigor', await page.locator('#cfg-answer').textContent(), 'Recusada · fora do raio')
  await campo(page, RAIO).fill('180')
  igual('simular com a regra em edição', [await page.locator('#cfg-answer').textContent(), await topo(page)], ['Localização aceita', 'Descartar 1 alteração'])
  await page.locator('#cfg-discard').click()
  igual('descartar', [await valor(page, RAIO), await page.locator('#cfg-save').isDisabled()], [regra(RAIO), true])
  await campo(page, RAIO).fill('9999')
  igual('fora da faixa: diz o campo e não deixa salvar', [await page.locator('#cfg-save').isDisabled(), (await page.locator('#cfg-error').textContent()).startsWith('Raio de presença · Use um inteiro de ')], [true, true])
  await campo(page, RAIO).fill('180')
  await revisar(page)
  conferir('a revisão diz o antes e o depois', (await page.locator('.cfg-diff').textContent()).includes(`${regra(RAIO)} → 180`))
  await page.keyboard.press('Escape')
  await page.locator('#cfg-confirm').waitFor({ state: 'detached' })
  igual('nada foi salvo até aqui', [pedidos.length, versaoAtual(), todasAsRegras(), await valor(page, RAIO)], [0, inicial, regrasAntes, '180'])

  await revisar(page)
  await page.locator('#cfg-reason').fill('Prova E6')
  await page.locator('#cfg-confirm').dblclick()
  await esperarAviso(page, 'Configurações salvas')
  igual('duplo clique: um pedido, uma versão', [pedidos.length, versaoAtual(), regra(RAIO)], [1, inicial + 1, '180'])
  await recarregar(page)
  igual('recarregar: o valor salvo, sem rascunho', [await valor(page, RAIO), await topo(page)], ['180', 'Salvo no servidor'])

  await aba(page, 2)
  await page.locator('.cfg-history details').first().waitFor()
  const primeira = await page.locator('.cfg-history details').first().textContent()
  igual('o histórico: quem, o motivo e a mudança', [nomeDoMembro('dono_teste'), 'Atual', 'Prova E6', '→ 180'].map((t) => primeira.includes(t)), [true, true, true, true])
  await page.locator('.cfg-history summary').nth(1).click()
  await page.locator(`[data-revert="${inicial}"]`).click()
  await page.locator('#cfg-recover').click()
  igual('recuperar: carrega no rascunho e não salva', [await valor(page, RAIO), await topo(page), versaoAtual(), regra(RAIO)], [JSON.parse(regrasAntes)[RAIO].toString(), 'Descartar 1 alteração', inicial + 1, '180'])
  await salvar(page)
  igual('salva, a versão recuperada vale', [todasAsRegras(), versaoAtual()], [regrasAntes, inicial + 2])

  await campo(page, 'idade_max_s').fill('45')
  await salvar(page)
  await page.locator('#cfg-reset').click()
  await page.locator('#cfg-recover').click()
  igual('restaurar padrões: no rascunho, sem salvar', [await valor(page, 'idade_max_s'), await topo(page), regra('idade_max_s')], ['30', 'Descartar 1 alteração', '45'])
  await salvar(page)
  igual('salvos, os padrões são as regras do começo', todasAsRegras(), regrasAntes)
  await ctx.close()
}

async function conflito({ base, contexto }) {
  const { ctx, page, nova } = await contexto('dono_teste')
  const outra = await nova()
  const inicio = [regra(RAIO), regra('idade_max_s')]
  await ir(page, base)
  await ir(outra, base)
  await campo(outra, 'idade_max_s').fill('40')
  await salvar(outra)
  const v = versaoAtual()
  await campo(page, RAIO).fill('180')
  await revisar(page)
  await page.locator('#cfg-confirm').click()
  await page.locator('#cfg-reload').waitFor()
  igual('a segunda aba não salva por cima', [(await page.locator('#cfg-error').textContent()).includes('As configurações mudaram enquanto você editava. Recarregue antes de salvar.'), await page.locator('#cfg-save').isDisabled(), versaoAtual(), regra(RAIO)], [true, true, v, inicio[0]])
  await page.locator('#cfg-reload').click()
  await page.locator('#cfg-reload').waitFor({ state: 'detached' })
  igual('recarregar traz o valor da outra e mantém o que ela mudou', [await valor(page, 'idade_max_s'), await valor(page, RAIO), await topo(page)], ['40', '180', 'Descartar 1 alteração'])
  await salvar(page)
  igual('e agora salva', [regra(RAIO), regra('idade_max_s'), versaoAtual()], ['180', '40', v + 1])
  await campo(page, RAIO).fill(inicio[0])
  await campo(page, 'idade_max_s').fill(inicio[1])
  await salvar(page)
  await ctx.close()
}

async function perdida({ base, contexto }) {
  const { ctx, page } = await contexto('dono_teste')
  const pedidos = ouvir(page, 'admin_config_salvar')
  const [v, antes] = [versaoAtual(), regra(RAIO)]
  await ir(page, base)
  // O pedido chega ao servidor e a resposta se perde.
  await page.route('**/rpc/admin_config_salvar', async (rota) => {
    if (rota.request().method() !== 'POST') return rota.continue()
    await rota.fetch()
    await rota.abort('connectionreset')
  })
  // A releitura também não chega: a pessoa repete antes dela.
  await page.route('**/rpc/admin_config_ler', (rota) => rota.abort('connectionreset'))
  await campo(page, RAIO).fill('180')
  await revisar(page)
  await page.locator('#cfg-confirm').click()
  await page.locator('#cfg-check').waitFor({ state: 'attached' })
  igual('a revisão continua aberta, com o erro', [await page.locator('.cfg-review .exp-erro').textContent(), await page.locator('#cfg-confirm').isEnabled()], ['Não foi possível confirmar se as alterações foram salvas. Sem conexão. Confira sua internet e tente de novo.', true])
  igual('o servidor salvou', [versaoAtual(), regra(RAIO)], [v + 1, '180'])
  await page.unroute('**/rpc/admin_config_salvar')
  await page.unroute('**/rpc/admin_config_ler')
  await page.locator('#cfg-confirm').click()
  await esperarAviso(page, 'Configurações salvas')
  igual('a repetição leva os mesmos argumentos e não salva de novo', [pedidos.length >= 2, pedidos.every((p) => JSON.stringify(p) === JSON.stringify(pedidos[0])), versaoAtual()], [true, true, v + 1])
  await campo(page, RAIO).fill(antes)
  await salvar(page)
  igual('o salvamento seguinte é outra operação', [pedidos.at(-1).p_operacao === pedidos[0].p_operacao, versaoAtual()], [false, v + 2])

  // Agora a pessoa fecha a revisão e descarta, com o servidor já noutro valor.
  await page.route('**/rpc/admin_config_ler', (rota) => rota.abort('connectionreset'))
  await page.route('**/rpc/admin_config_salvar', async (rota) => {
    if (rota.request().method() !== 'POST') return rota.continue()
    await rota.fetch()
    await rota.abort('connectionreset')
  })
  await campo(page, RAIO).fill('170')
  await revisar(page)
  await page.locator('#cfg-confirm').click()
  await page.locator('#cfg-check').waitFor({ state: 'attached' })
  await page.keyboard.press('Escape')
  await page.locator('#cfg-discard').click()
  igual('descartar sem saber o resultado: a tela não diz que está salvo', [await topo(page), regra(RAIO)], ['Conferindo o que está em vigor…', '170'])
  await page.unroute('**/rpc/admin_config_ler')
  await page.unroute('**/rpc/admin_config_salvar')
  await page.waitForFunction(() => document.querySelector('#cfg-state').textContent === 'Salvo no servidor')
  igual('a releitura mostra o que está em vigor', [await valor(page, RAIO), await page.locator('#cfg-error').textContent()], ['170', ''])
  await campo(page, RAIO).fill(antes)
  await salvar(page)
  igual('e o salvamento seguinte parte dele', [regra(RAIO), versaoAtual()], [antes, v + 4])
  await ctx.close()
}

async function consequencias({ base, contexto }) {
  const { ctx, page } = await contexto('dono_teste')
  await ir(page, base)
  const v = versaoAtual()
  const conserto = Number(regra('confirmacoes_para_resolver')) - 1
  await campo(page, 'confirmacoes_para_resolver').fill(String(conserto))
  await emblema(page, 'luz_na_rua')
  await campo(page, LUZ).fill('2')
  await revisar(page)
  await page.waitForFunction(() => !/Calculando|Contando/.test(document.querySelector('.cfg-review').textContent), null, { timeout: 40000 })
  const previa = await rpc(page, 'admin_config_previa_conserto', { p_valor: conserto })
  const p = previa.data ?? previa
  const numeros = (await page.locator('#cfg-repair').textContent()).match(/\d+/g)?.map(Number) ?? [0]
  igual('a prévia do conserto é a do servidor', numeros.reduce((a, b) => a + b, 0), p.resolvidos + p.em_analise)
  // Quem tem o nível 1 com 2 e não tinha com 3, pelas contas da própria regra.
  const impacto = await rpc(page, 'admin_config_impacto', { p_metas: [{ codigo: 'luz_na_rua', niveis: [{ q: 2, v: 0 }, { q: 10, v: 3 }, { q: 30, v: 8 }] }] })
  const ganham = (impacto.data ?? impacto).find((x) => x.nivel === 1).ganham
  const texto = await page.locator('#cfg-impact').textContent()
  conferir('o impacto é o do servidor', ganham > 0 && numeroDe(texto.match(/Nível 1([\d.]+) pessoas? ganha/)?.[1]) === ganham, texto)
  igual('calcular não muda nada', versaoAtual(), v)
  await page.keyboard.press('Escape')

  // A conta que não fica pronta: o salvamento não espera por ela.
  await page.route('**/rpc/admin_config_impacto', (rota) => (rota.request().method() === 'POST' ? rota.fulfill({ status: 500, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ code: '57014', message: 'canceling statement due to statement timeout', details: null, hint: null }) }) : rota.continue()))
  await revisar(page)
  await page.waitForFunction(() => document.querySelector('#cfg-impact').textContent.includes('indisponível'))
  igual('tempo esgotado: diz e deixa salvar', [await page.locator('#cfg-impact').textContent(), await page.locator('#cfg-confirm').isEnabled()], ['Impacto indisponível: a conta demorou demais. Você pode salvar mesmo assim.', true])
  await page.keyboard.press('Escape')
  await page.unroute('**/rpc/admin_config_impacto')

  // A resposta atrasada de um rascunho não aparece na revisão de outro.
  let soltar
  let presos = 0
  await page.route('**/rpc/admin_config_impacto', async (rota) => {
    if (rota.request().method() !== 'POST') return rota.continue()
    if (presos++) return rota.continue()
    await new Promise((ok) => { soltar = ok })
    await rota.continue().catch(() => {}) // já abortado pela página
  })
  await revisar(page)
  igual('enquanto calcula, dá para salvar', [await page.locator('#cfg-impact').textContent(), await page.locator('#cfg-confirm').isEnabled()], ['Calculando o impacto…', true])
  await page.keyboard.press('Escape')
  await campo(page, LUZ).fill('4')
  await revisar(page)
  await page.waitForFunction(() => !document.querySelector('#cfg-impact').textContent.includes('Calculando'), null, { timeout: 40000 })
  const doSegundo = await page.locator('#cfg-impact').textContent()
  soltar()
  await page.waitForTimeout(1500)
  igual('a resposta atrasada não troca o impacto do rascunho atual', [await page.locator('#cfg-impact').textContent(), /perde/.test(doSegundo)], [doSegundo, true])
  await page.unroute('**/rpc/admin_config_impacto')
  await page.keyboard.press('Escape')
  await ctx.close()
}

async function recalculo({ base, contexto }) {
  const { ctx, page } = await contexto('dono_teste')
  const metasAntes = metas()
  const esperar = () => page.waitForFunction(() => document.querySelector('#cfg-recalculo')?.textContent.startsWith('Níveis dos emblemas recalculados'), null, { timeout: 240000 })
  const noNivel1 = async () => numeroDe((await page.locator('#cfg-people').textContent()).match(/([\d.]+) no nível 1/)?.[1])
  const pessoas = () => contarNo("select count(*) from app.emblemas_nivel n join public.perfis p on p.id = n.usuario_id where n.codigo = 'luz_na_rua' and n.nivel = 1 and not p.banido and not p.excluido")
  igual('antes, os níveis guardados são os da regra', niveisErrados(), 0)
  await ir(page, base)
  await emblema(page, 'luz_na_rua')
  await page.waitForFunction(() => /no nível 1/.test(document.querySelector('#cfg-people').textContent))
  const antes = pessoas()
  igual('pessoas no nível 1, do banco', await noNivel1(), antes)
  await campo(page, LUZ).fill('2')
  await salvar(page)
  await page.locator('#cfg-recalculo:not(:empty)').waitFor()
  await esperar()
  const ultimo = () => sqlDescartavel('select estado from app.recalculos_metas order by id desc limit 1')
  igual('o recálculo terminou, e todos os níveis são os da regra nova', [ultimo(), niveisErrados()], ['concluido', 0])
  const depois = pessoas()
  await page.waitForFunction((n) => document.querySelector('#cfg-people').textContent.replaceAll('.', '').includes(`${n} no nível 1`), depois)
  conferir('a tela mostra a distribuição nova, com mais gente', depois > antes, `${antes} → ${depois}`)
  await page.locator('#cfg-original').click()
  await salvar(page)
  await esperar()
  igual('a volta: as metas e os níveis do começo', [metas(), ultimo(), niveisErrados(), pessoas()], [metasAntes, 'concluido', 0, antes])
  await ctx.close()
}

async function morador({ base, contas, contexto }) {
  const { ctx, page } = await contexto('dono_teste')
  const env = lerAmbiente()
  const sessao = await entrar(contas.cidadao_teste, 'aal1')
  const app = cliente(env.api_url, env.anon_key)
  await app.auth.setSession({ access_token: sessao.access_token, refresh_token: sessao.refresh_token })
  // Um bairro sem ocorrência a menos de 1 km do centro; o pino a 165 m de quem relata.
  const [lat, lng, pLat, pLng] = sqlDescartavel(`select st_y(b.centro::geometry) || ' ' || st_x(b.centro::geometry) || ' ' || st_y(st_project(b.centro, 165, 0)::geometry) || ' ' || st_x(st_project(b.centro, 165, 0)::geometry)
    from public.bairros b where b.centro is not null and app.dentro_da_area(b.centro) and app.dentro_da_area(st_project(b.centro, 165, 0))
    order by (select min(st_distance(p.ponto, b.centro)) from public.problemas p) desc limit 1`).split(' ').map(Number)
  const relatar = async () => {
    const { data, error } = await app.rpc('relatar', { p_categoria: 'buraco', p_lat: pLat, p_lng: pLng, p_user_lat: lat, p_user_lng: lng, p_descricao: 'Prova E6', p_foto_path: null, p_problema_id: null, p_precisao_m: 10 })
    return error ? error.message : data ? 'aceito' : 'vazio'
  }
  const antes = regra(RAIO)
  await ir(page, base)
  igual('a 165 m, com 150 m: recusado', [antes, await relatar()], ['150', 'fora_do_raio'])
  await campo(page, RAIO).fill('164')
  await salvar(page)
  igual('com 164 m: ainda recusado', await relatar(), 'fora_do_raio')
  await campo(page, RAIO).fill('166')
  await salvar(page)
  igual('com 166 m: aceito', await relatar(), 'aceito')
  await campo(page, RAIO).fill(antes)
  await salvar(page)
  igual('de volta a 150 m: recusado de novo', await relatar(), 'fora_do_raio')
  await ctx.close()
}

async function permissoes({ base, contexto }) {
  const id = idDoMembro('analise_teste')
  const guardado = sqlDescartavel(`select json_agg(p) from app.admin_permissoes p where membro_id = ${lit(id)}`)
  const dar = (area, ler, alterar) => sqlDescartavel(`insert into app.admin_permissoes (membro_id, area, ler, alterar, exportar) values (${lit(id)}, '${area}', ${ler}, ${alterar}, false)
    on conflict (membro_id, area) do update set ler = excluded.ler, alterar = excluded.alterar, exportar = false`)
  await comLimpeza(async () => {
    const v = versaoAtual()
    dar('configuracoes', true, false)
    dar('comunidade', false, false)
    const { ctx, page } = await contexto('analise_teste')
    const daDistribuicao = ouvir(page, 'admin_distribuicao_emblemas')
    await ir(page, base)
    igual('só leitura: sem salvar, campos parados e o motivo', [await page.locator('#cfg-save, #cfg-reset').count(), await page.locator('[data-val]:enabled').count(), await topo(page)], [0, 0, 'Seu acesso não inclui alterar as Configurações.'])
    await arrastar(page, 'distance', 400)
    igual('e simula', await page.locator('#cfg-answer').textContent(), 'Recusada · fora do raio')
    await emblema(page, 'luz_na_rua')
    igual('sem a Comunidade: nem a linha nem a chamada', [await page.locator('#cfg-people').count(), daDistribuicao.length], [0, 0])

    dar('configuracoes', true, true)
    await recarregar(page)
    await campo(page, RAIO).fill('180')
    dar('configuracoes', true, false)
    await revisar(page)
    await page.locator('#cfg-confirm').click()
    await page.waitForFunction(() => !document.querySelector('#cfg-save'))
    igual('perde a letra no meio: nada é salvo, e a tela fica só de leitura', [versaoAtual(), await topo(page), await page.locator('dialog[open]').count()], [v, 'Seu acesso não inclui alterar as Configurações.', 0])
    dar('configuracoes', false, false)
    await aba(page, 2)
    await page.waitForFunction(() => location.hash !== '#configuracoes' && !document.querySelector('#settings') && document.querySelector('nav a.active'))
    igual('perde a área no meio: a tela sai', [await page.locator('nav [href="#configuracoes"]').count(), await page.locator('.cfg-actions').count()], [0, 0])
    await ctx.close()
  }, () => sqlDescartavel(`begin; delete from app.admin_permissoes where membro_id = ${lit(id)};
insert into app.admin_permissoes select v.* from json_populate_recordset(null::app.admin_permissoes, ${lit(guardado)}::json) v; commit;`))
}

async function perguntas({ base, contexto }) {
  const { ctx, page } = await contexto('dono_teste')
  const pedidos = ouvir(page, 'admin_metricas_perguntas')
  await ir(page, base)
  igual('fechado, o bloco não lê nada', pedidos.length, 0)
  await page.locator('#cfg-questions summary').click()
  await page.locator('#cfg-questions .cfg-diff').first().waitFor()
  const r = await rpc(page, 'admin_metricas_perguntas', { p_dias: 30 })
  const m = r.data ?? r
  igual('os cinco números', await page.locator('#cfg-questions .cfg-diff b').allTextContents().then((l) => l.map(numeroDe)), [m.geradas, m.exibidas, m.respondidas, m.dispensadas, m.vencidas])
  igual('a chave do sorteio, só para ler', [(await page.locator('#cfg-questions').textContent()).includes(regra('validacao_sorteio') !== '0' ? 'Sorteio ligado' : 'Sorteio desligado'), await page.locator('#cfg-questions input').count()], [true, 0])
  await ctx.close()
}

const PARTES = { editar, conflito, perdida, consequencias, recalculo, morador, permissoes, perguntas }
// Primeiro as regras: o que se apaga depois usa o banco já com elas.
const cenario = {
  criar: guardarConfig,
  apagar: () => comLimpeza(async () => voltarConfig(), () => CENARIO.apagar()),
}
export const e6 = (so) => rodarPartes(contador, PARTES, so, cenario)

if (ehPrincipal(import.meta.url)) {
  rodar(async () => {
    const so = process.argv.slice(2)
    if (so.some((p) => !PARTES[p])) throw new ErroCurto(`Partes: ${Object.keys(PARTES).join(', ')}`)
    const r = await e6(so.length ? so : undefined)
    console.log(`E6 (Configurações): ${r.total} conferências, ${r.falhas.length} falhas. ${JSON.stringify(r.porParte)}`)
    if (r.falhas.length) throw new ErroCurto('E6 reprovou.')
  })
}
