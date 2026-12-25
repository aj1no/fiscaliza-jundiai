// admin-v1:e8 — E8 (Ocorrências): os estados da lista e da ficha, contra a pilha descartável.
// 1. Vazio: período sem registro, busca sem resultado, protocolo fora do período, que aparece e diz isso, e protocolo que não existe.
// 2. Erro do servidor e falta de conexão, na lista e na ficha, com a volta pelo "Tentar novamente".
// 3. Sessão que expira com a ficha aberta.
// 4. Foto que não abre, conta excluída (a foto não abre para ninguém) e relato oculto.
// Os números esperados saem das tabelas, sem as funções do painel. O que a prova muda volta, também se
// ela for interrompida (guarda.mjs).
// Para rodar só algumas partes: node e8-estados.mjs vazio fotos
import { randomUUID } from 'node:crypto'
import { cliente, ehPrincipal, ErroCurto, lit, rodar, sqlDescartavel, statusDescartavel } from '../comum.mjs'
import { desenharFotos } from '../fotos-prova.mjs'
import { entrar } from '../previa.mjs'
import {
  abrir, abrirDaLista, abrirLista, buscarNaLista, contarNo, criarConferencia, esperarFicha, fecharFicha,
  linhas, noPeriodo, numeroDe, procurar, rodarPartes, rpc, SITUACAO, totalDaTela,
} from './apoio.mjs'

const contador = criarConferencia()
const { igual, conferir } = contador
const LISTAR = '**/rpc/admin_ocorrencias_listar'
const FICHA = '**/rpc/admin_ocorrencia_ficha'

const contar = (mais = 'true') => contarNo(`select count(*) from public.problemas p where ${noPeriodo} and ${mais}`)
const contagens = (page) => page.locator('.case-tabs b').evaluateAll((l) => l.map((b) => Number(b.textContent.replaceAll('.', ''))))
const daTabela = () => { const n = (s) => contar(`${SITUACAO} = '${s}'`); return [contar(), ...['aberto', 'validacao', 'resolvido', 'recusado', 'expirado'].map(n)] }
const naOrdem = (mais) => linhas(`select 'JO-' || p.protocolo from public.problemas p where ${noPeriodo} and ${mais} order by p.criado_em desc, p.protocolo desc limit 20`)
const erroDoServidor = (rota) => rota.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ code: 'XX000', message: 'detalhe interno do banco' }) })

async function vazio({ base, contexto }) {
  const { ctx, page } = await contexto('consulta_teste')
  const hoje = sqlDescartavel("select (now() at time zone 'America/Sao_Paulo')::date")
  igual('hoje não há registro na semente', contarNo(`select count(*) from public.problemas where (criado_em at time zone 'America/Sao_Paulo')::date = '${hoje}'`), 0)
  await abrir(page, base, `lista?de=${hoje}&ate=${hoje}`)
  igual('período sem registro: zero é número', [await totalDaTela(page, 'lista'), await contagens(page)], [0, [0, 0, 0, 0, 0, 0]])
  const vazia = page.locator('#case-data .empty')
  igual('e a tela diz', (await vazia.textContent()).trim(), 'Nenhuma ocorrência encontrada. Limpar filtros')

  igual('lista cheia: as abas contam as tabelas', [await abrirLista(page, base), await contagens(page)], [contar(), daTabela()])
  await buscarNaLista(page, 'zzz nada tem isto')
  igual('busca sem resultado', [await contagens(page), (await vazia.textContent()).trim(), await page.locator('tr[data-record]').count()], [[0, 0, 0, 0, 0, 0], 'Nenhuma ocorrência encontrada. Limpar filtros', 0])
  await vazia.getByRole('button', { name: 'Limpar filtros' }).click()
  const trinta = contarNo("select count(*) from public.problemas where (criado_em at time zone 'America/Sao_Paulo')::date > (now() at time zone 'America/Sao_Paulo')::date - 30")
  // A semente acaba em 22/12/2026: um mês depois, os últimos 30 dias estão vazios, e a tela tem de dizer.
  await page.waitForFunction((n) => document.querySelector('#findcase').value === '' && document.querySelector('[data-foco="aba-todas"] b')?.textContent === n
    && document.querySelector(n === '0' ? '#case-data .empty' : 'tr[data-record]'), trinta.toLocaleString('pt-BR'))
  igual('"Limpar filtros" volta aos últimos 30 dias, com a busca vazia', [await totalDaTela(page, 'lista'), await page.inputValue('#findcase')], [trinta, ''])

  const [velha, bairro, dia] = sqlDescartavel("select protocolo || '|' || bairro_id || '|' || to_char(criado_em at time zone 'America/Sao_Paulo', 'DD/MM/YYYY') from public.problemas where criado_em between '2026-02-01' and '2026-09-01' and bairro_id is not null order by protocolo limit 1").split('|')
  await abrirLista(page, base)
  await buscarNaLista(page, velha)
  const textos = () => page.locator('#case-data .empty.protocolo p').allTextContents()
  const achadas = () => page.locator('tr[data-record]').evaluateAll((l) => l.map((t) => t.dataset.record))
  const rodape = () => page.locator('.footcase > span').textContent()
  igual('protocolo fora do período: ela aparece, e a tela diz que está fora dele', [await achadas(), await rodape()], [['JO-' + velha], `1–1 de 1 ocorrência · registrada em ${dia}, fora do período escolhido`])
  await buscarNaLista(page, '999999999')
  igual('protocolo que não existe', await textos(), ['Nenhuma ocorrência com o protocolo JO-999999999.', 'A busca por protocolo olha todas as datas.'])
  await abrirLista(page, base, { bairro })
  await buscarNaLista(page, 'jo-' + velha)
  igual('no bairro dela, fora do período, ela aparece', await achadas(), ['JO-' + velha])
  const outro = sqlDescartavel(`select bairro_id from public.problemas where bairro_id is not null and bairro_id <> ${Number(bairro)} order by bairro_id limit 1`)
  await abrirLista(page, base, { bairro: outro })
  await buscarNaLista(page, velha)
  igual('em outro bairro, não, e a tela diz que o filtro vale', await textos(), [`Nenhuma ocorrência com o protocolo JO-${velha} e os outros filtros escolhidos.`, 'A busca por protocolo olha todas as datas, mas os outros filtros continuam valendo.'])
  await abrir(page, base, 'lista?de=2026-01-02&ate=2026-12-20')
  await totalDaTela(page, 'lista')
  await buscarNaLista(page, velha)
  igual('no período certo, ela aparece sem o aviso', [await achadas(), await rodape()], [['JO-' + velha], '1–1 de 1 ocorrência'])
  await ctx.close()
}

async function falhasDeLeitura({ base, contexto }) {
  const { ctx, page } = await contexto('gestao_teste')
  const [a, b] = naOrdem('true')
  await abrirLista(page, base)
  const resolvidas = page.locator('[data-foco="aba-resolvido"]')
  const estado = (tipo) => page.locator(`#case-data .estado-${tipo}`)
  const tentar = (onde) => page.locator(onde).getByRole('button', { name: 'Tentar novamente' }).click()
  const deVolta = async (nome) => {
    await tentar('#case-data')
    await page.locator('tr[data-record]').first().waitFor()
    igual(nome, await contagens(page), daTabela())
  }

  await page.route(LISTAR, erroDoServidor)
  await resolvidas.click()
  await estado('erro').waitFor()
  igual('erro: a tela diz, sem número velho nem detalhe interno', [await estado('erro').locator('p').textContent(), await page.locator('tr[data-record], .case-tabs').count(), (await page.locator('body').textContent()).includes('detalhe interno')], ['Algo deu errado. Tente novamente.', 0, false])
  await page.unroute(LISTAR)
  await deVolta('erro: tentar de novo traz a lista')
  igual('na aba que a pessoa tinha pedido', await resolvidas.getAttribute('aria-pressed'), 'true')

  await ctx.setOffline(true)
  await page.locator('[data-foco="aba-todas"]').click()
  await estado('offline').waitFor()
  igual('sem conexão: a tela diz, sem número velho', [await estado('offline').locator('h2').textContent(), await page.locator('tr[data-record], .case-tabs').count()], ['Sem conexão', 0])
  await ctx.setOffline(false)
  await deVolta('a conexão volta: tentar de novo traz a lista')

  // Na ficha.
  await page.route(FICHA, erroDoServidor)
  await page.locator(`tr[data-record="${a}"] .opencase`).click()
  await page.locator('#sheet .estado-erro').waitFor()
  igual('ficha com erro: sem aba nem dado', [await page.locator('#case-title').textContent(), await page.locator('#sheet .case-tabs').isVisible(), await page.locator('#sheet .relato').count()], ['Ficha indisponível', false, 0])
  await page.unroute(FICHA)
  await tentar('#sheet .casebody')
  await esperarFicha(page, a)
  igual('tentar de novo abre a ficha', await page.locator('#sheet .relato').count() > 0, true)
  await ctx.setOffline(true)
  await page.locator('#nextrec').click()
  await page.locator('#sheet .estado-offline').waitFor()
  igual('sem conexão ao andar: nada da ficha anterior', [await page.locator('#sheet .protocol').textContent(), await page.locator('#sheet .relato').count()], ['', 0])
  await ctx.setOffline(false)
  await tentar('#sheet .casebody')
  await esperarFicha(page, b)
  conferir('a conexão volta: a ficha seguinte abre', true)
  await ctx.close()
}

async function sessao({ base, contexto }) {
  const c = await contexto('gestao_teste')
  const { ctx, page } = c
  const jo = naOrdem('exists (select 1 from public.relatos r where r.problema_id = p.id and r.foto_path is not null)')[0]
  await abrirLista(page, base)
  await abrirDaLista(page, jo)
  await page.locator('#sheet button.photo:not([aria-busy])').waitFor()
  igual('controle: a ficha e a foto estão na página', await procurar(page, { jo, foto: '/object/sign/' }, c.falado), { jo: ['pagina'], foto: ['pagina'] })
  // O token deixa de valer: a assinatura trocada chega ao servidor, que recusa.
  let recusas = 0
  page.on('response', (r) => { if (r.url().includes('/rest/v1/rpc/') && r.status() === 401) recusas++ })
  await page.route('**/rest/v1/rpc/**', (rota) => {
    const h = rota.request().headers()
    return rota.continue({ headers: { ...h, authorization: h.authorization?.replace(/[^.]+$/, 'A'.repeat(43)) } })
  })
  await page.locator('#nextrec').click()
  await page.locator('#work > .estado-sessao_expirada').waitFor()
  conferir('quem recusou foi o servidor', recusas > 0)
  igual('a ficha fecha e nada dela fica', [await page.locator('dialog[open]').count(), await procurar(page, { jo, foto: '/object/sign/' }, c.falado)], [0, {}])
  igual('com o caminho para entrar', await page.locator('#work > .estado a').getAttribute('href'), './#/entrar')
  await ctx.close()
}

// Assinar a foto como cada um: 'abre' só se o endereço devolvido entrega o arquivo. `arquivo` é o controle, com a
// chave de serviço: sem ele, "não abre" também seria o resultado de um arquivo que falta ou do serviço fora do ar.
async function quemAbre(sessoes, caminho) {
  const s = statusDescartavel()
  const r = { arquivo: (await cliente(s.url, s.service).storage.from('fotos').download(caminho)).error ? 'falta' : 'existe' }
  for (const [nome, sessaoDe] of Object.entries(sessoes)) {
    const c = cliente(s.url, s.anon)
    if (sessaoDe) await c.auth.setSession({ access_token: sessaoDe.access_token, refresh_token: sessaoDe.refresh_token })
    const { data } = await c.storage.from('fotos').createSignedUrl(caminho, 60)
    const assinada = data?.signedUrl ? (await fetch(data.signedUrl)).ok : false
    const direta = !(await c.storage.from('fotos').download(caminho)).error
    r[nome] = assinada || direta ? 'abre' : 'não abre'
  }
  return r
}

async function fotos({ base, contas, contexto, guarda }) {
  const s = statusDescartavel()
  const bucket = cliente(s.url, s.service).storage.from('fotos')
  const [bytes] = await desenharFotos(1)
  const caminho = `e8-${randomUUID()}.jpg`
  // Aberta, com um relato só: a foto também é do cidadão até a conta sair.
  const jo = naOrdem("p.status = 'aberto' and (select count(*) from public.relatos r where r.problema_id = p.id) = 1")[0]
  const problema = sqlDescartavel(`select id from public.problemas where protocolo = ${jo.slice(3)}`)
  const autor = sqlDescartavel(`select usuario_id from public.relatos where problema_id = '${problema}'`)
  guarda.lembrar('public.relatos', 'foto_path, oculto', `problema_id = '${problema}'`)
  guarda.lembrarFoto(caminho)
  guarda.lembrar('public.perfis', 'excluido, apelido', `id = '${autor}'`)
  const { ctx, page } = await contexto('gestao_teste')
  const pedidas = []
  page.on('request', (r) => { if (r.url().includes('/object/sign/')) pedidas.push(r.method()) })
  const camera = () => page.locator(`tr[data-record="${jo}"] [aria-label="Com foto"]`).count()
  const abrirAFicha = async () => { await abrirLista(page, base); await buscarNaLista(page, jo); pedidas.length = 0; await abrirDaLista(page, jo) }
  sqlDescartavel(`update public.relatos set foto_path = ${lit(caminho)}, oculto = false where problema_id = '${problema}'`)
  await abrirAFicha()
  await page.locator('#sheet .absent', { hasText: 'Foto indisponível' }).waitFor()
  igual('foto que falta: a ficha diz e o resto abre', [await page.locator('#sheet .descricao').count(), await page.locator('#sheet button.photo').count()], [1, 0])
  const { error } = await bucket.upload(caminho, bytes, { contentType: 'image/jpeg' })
  if (error) throw new ErroCurto(`foto da prova: ${error.message}`)
  await page.locator('#sheet .relato').getByRole('button', { name: 'Tentar novamente' }).click()
  await page.waitForFunction(() => document.querySelector('#sheet button.photo:not([aria-busy]) img')?.naturalWidth > 0)
  igual('com o arquivo de volta, tentar de novo mostra a foto', await page.locator('#sheet .absent').count(), 0)
  await fecharFicha(page)

  const sessoes = { equipe: await entrar(contas.gestao_teste), dono: await entrar(contas.dono_teste), cidadao: await entrar(contas.cidadao_teste, 'aal1'), visitante: null }
  igual('controle: antes, a foto de uma ocorrência aberta abre para todos', await quemAbre(sessoes, caminho), { arquivo: 'existe', equipe: 'abre', dono: 'abre', cidadao: 'abre', visitante: 'abre' })

  sqlDescartavel(`update public.relatos set oculto = true where problema_id = '${problema}'`)
  await abrirAFicha()
  await page.locator('#sheet button.photo:not([aria-busy])').waitFor()
  igual('relato oculto: a equipe vê, com a marca, e a lista não anuncia a foto', [await page.locator('#sheet .relato small').allTextContents(), await camera()], [['Oculto no aplicativo pela moderação.'], 0])
  igual('a foto do relato oculto só abre para a equipe', await quemAbre(sessoes, caminho), { arquivo: 'existe', equipe: 'abre', dono: 'abre', cidadao: 'não abre', visitante: 'não abre' })
  await fecharFicha(page)

  sqlDescartavel(`update public.relatos set oculto = false where problema_id = '${problema}'; update public.perfis set excluido = true, apelido = null where id = '${autor}'`)
  await abrirAFicha()
  igual('conta excluída: a ficha diz, sem imagem e sem pedir a foto', [await page.locator('#sheet .absent').textContent(), await page.locator('#sheet .relato img').count(), pedidas.length, await camera()], ['Conta excluída: fotos não são exibidas', 0, 0, 0])
  const doServidor = await rpc(page, 'admin_ocorrencia_ficha', { p_problema: problema })
  igual('o servidor não manda o caminho nem a conta', [doServidor.data.relatos[0].foto_path, doServidor.data.relatos[0].autor], [null, { excluida: true }])
  igual('a foto de conta excluída não abre para ninguém', await quemAbre(sessoes, caminho), { arquivo: 'existe', equipe: 'não abre', dono: 'não abre', cidadao: 'não abre', visitante: 'não abre' })
  await ctx.close()
}

const PARTES = { vazio, falhas: falhasDeLeitura, sessao, fotos }

export const e8 = (so) => rodarPartes(contador, PARTES, so)

if (ehPrincipal(import.meta.url)) {
  rodar(async () => {
    const so = process.argv.slice(2)
    if (so.some((p) => !PARTES[p])) throw new ErroCurto(`Partes: ${Object.keys(PARTES).join(', ')}`)
    const r = await e8(so.length ? so : undefined)
    console.log(`E8 (lista e ficha): ${r.total} conferências, ${r.falhas.length} falhas. ${JSON.stringify(r.porParte)}`)
    if (r.falhas.length) throw new ErroCurto('E8 reprovou.')
  })
}
