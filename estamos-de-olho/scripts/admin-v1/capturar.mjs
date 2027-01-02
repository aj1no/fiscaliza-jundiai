// admin-v1:capturar [ids…] [--tema=inverso] [--alvo=kit|kit-ajustado] [--vezes=5] — as capturas do kit, refeitas no produto.
// Os ids, os endereços e os passos vêm de $KIT/capturas/resultados.json. As condições são as do kit
// (provas/capturar.mjs): Edge, 1440×1000, DPR 1, pt-BR, America/Sao_Paulo, relógio em 22/12/2026 15h30
// (no navegador e no banco). Sem ids, tenta as 38.
// - Uma tela que ainda não existe (área em preparação, ou um passo que não acha onde clicar) não vira
//   captura: entra em `ausentes`, com o motivo. Se o id foi pedido, o comando sai com erro.
// - --tema=inverso: aplica #theme onde a captura não tem, e tira onde tem. O kit não traz essas imagens:
//   --alvo=kit as tira do próprio kit (só leitura), para servirem de referência.
// - --alvo=kit-ajustado: o kit com os textos declarados em `ajustes` de divergencias.json, trocados na memória
//   da página (referencia.mjs diz quando cada referência vale).
// - No mapa, as condições a mais, iguais para o produto e o kit e só na memória da página: os nomes sem a
//   transição de surgir e o desenho copiado para um canvas comum (veja fotografar).
// - --vezes: a mesma tela sai com alguns pixels de curva diferentes de uma abertura do Edge para outra (no
//   kit também), por isso cada repetição abre o navegador de novo. A mais
//   típica das capturas vira a principal; as outras ficam em rep/ e dizem à comparação o que é oscilação do navegador.
// - Lê também o texto que a página mostra em cada região com `texto` de divergencias.json: a comparação o confere.
// - Recusa gravar se a página mostrar QR code ou segredo da segunda etapa, ou um e-mail fora de @teste.local.
// Saída: pasta temporária (%TEMP%/jdo-admin-v1/capturas/…); comparar.mjs copia para docs/ o que passar.
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { DIR_TRABALHO, ehPrincipal, ErroCurto, exigirKit, RAIZ, rodar, sqlDescartavel } from './comum.mjs'
import { folhaDoKit } from './fotos-prova.mjs'
import { CENARIO } from './casos-moderacao.mjs'
import { NOMES } from './contas.mjs'
import { nomearDono, RECUSADA, recusarNaSemente, semearAtividadesDoKit, semearEquipeDoKit } from './equipe-kit.mjs'
import { comBancoDeVolta, criarConferencia } from './e2e/apoio.mjs'
import { abrirNavegador, armazenamentoCom, entrar, subirPrevia } from './previa.mjs'
import { decodificar, lerPng } from './png.mjs'
import { ajustarArquivo, errosDosAjustes, FOLHA, semTransicaoNosNomes } from './referencia.mjs'
import { maisTipica } from './regioes.mjs'
import { comunidadeDoBanco } from './comunidade-kit.mjs'
import { moderacaoDoBanco } from './moderacao-kit.mjs'
import { AGORA_FIXA_ISO, comRelogioFixo } from './relogio.mjs'
import { CATEGORIAS, servirKit } from './semear.mjs'

export const EXPLICACOES = join(RAIZ, 'docs', 'admin-v1', 'divergencias.json')
export const lerExplicacoes = () => JSON.parse(readFileSync(EXPLICACOES, 'utf8'))
// Uma tela com ajustes leva neles o que é comum a todas: as regiões comuns ficam para as outras.
export const ajustesDe = ({ ajustes }, id) => ajustes.telas[id]?.flatMap((g) => ajustes.grupos[g]) ?? null
// No tema inverso valem as mesmas, a não ser que a tela tenha as dela (<id>-inverso): uma cor declarada muda com o tema.
export const regioesDe = (explicacoes, id, inverso = false) => [...(ajustesDe(explicacoes, id) ? [] : explicacoes.todas),
  ...((inverso && explicacoes.telas[id + '-inverso']) || (explicacoes.telas[id] ?? []))]
// O que difere do kit e ainda não tem decisão do proprietário: não é região, e o par continua reprovado. Uma lista vazia no
// inverso não encerra as da tela.
export const pendentesDe = ({ pendentes = {} }, id, inverso = false) => (inverso && pendentes[id + '-inverso']?.length ? pendentes[id + '-inverso'] : pendentes[id] ?? [])

// Na página: as palavras visíveis (e os valores de campos) com o centro dentro de cada região.
function lerTextos(regioes) {
  const palavras = []
  // Com um diálogo aberto a captura é só da janela: a rolagem da página de trás não conta.
  const [rolX, rolY] = document.querySelector('dialog[open]') ? [0, 0] : [scrollX, scrollY]
  // Rolada para fora de uma lista com barra própria, ou embaixo de outro elemento: está na página, mas não
  // aparece. Fora da janela (captura da página inteira) só dá para ver a primeira.
  const cortada = (el, x, y) => {
    const topo = document.elementFromPoint(x, y)
    if (topo && !topo.contains(el) && !el.contains(topo)) return true
    for (; el && el !== document.body; el = el.parentElement) {
      if (getComputedStyle(el).overflow === 'visible') continue
      const r = el.getBoundingClientRect()
      if (x < r.left || x > r.right || y < r.top || y > r.bottom) return true
    }
    return false
  }
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  while (w.nextNode()) {
    const no = w.currentNode
    if (!no.parentElement.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue
    for (const m of no.data.matchAll(/\S+/g)) {
      const faixa = document.createRange()
      faixa.setStart(no, m.index); faixa.setEnd(no, m.index + m[0].length)
      const c = faixa.getBoundingClientRect()
      const x = c.x + c.width / 2
      const y = c.y + c.height / 2
      if (c.width && !cortada(no.parentElement, x, y)) palavras.push({ texto: m[0], x: x + rolX, y: y + rolY })
    }
  }
  const campos = [...document.querySelectorAll('input:not([type=checkbox])')].map((i) => ({ texto: i.value || i.placeholder, c: i.getBoundingClientRect() })).filter((i) => i.texto)
  return Object.fromEntries(regioes.map((r) => {
    const aqui = palavras.filter((p) => p.x >= r.x && p.x < r.x + r.w && p.y >= r.y && p.y < r.y + r.h).map((p) => p.texto)
    const valores = campos.filter(({ c }) => r.x >= c.x && r.y >= c.y && r.x + r.w <= c.right && r.y + r.h <= c.bottom).map((i) => i.texto)
    return [r.id, [...aqui, ...valores].join(' ')]
  }))
}

export const pastaDe = (alvo, inverso) => join(DIR_TRABALHO, 'capturas', alvo + (inverso ? '-inverso' : ''))

export function casosDoKit(kit = exigirKit()) {
  return JSON.parse(readFileSync(join(kit, 'capturas', 'resultados.json'), 'utf8')).results
}
export const passosNoTema = (passos, inverso) => (!inverso ? passos : passos.includes('#theme') ? passos.filter((p) => p !== '#theme') : ['#theme', ...passos])

export function lerArgumentos(args, casos) {
  const ids = []
  let inverso = false
  let alvo = 'produto'
  let vezes = 5
  for (const a of args) {
    if (a === '--tema=inverso') inverso = true
    else if (a === '--alvo=kit' || a === '--alvo=kit-ajustado') alvo = a.slice(7)
    else if (/^--vezes=[1-9]$/.test(a)) vezes = Number(a.slice(8))
    else if (a.startsWith('--')) throw new ErroCurto(`Opção desconhecida: ${a}`)
    else {
      const c = casos.find((x) => x.id === a || x.id.split('-')[0] === a)
      if (!c) throw new ErroCurto(`Captura desconhecida: ${a}`)
      ids.push(c.id)
    }
  }
  return { ids, inverso, alvo, vezes }
}

class TelaAusente extends Error {}
// Faltou já na primeira vez: a tela ainda não existe. Faltou só numa repetição: a tela existe e falha às vezes.
export const ausenciaDe = (id, motivo, vez) => (vez
  ? { erro: [id, `falha intermitente: a captura principal saiu, e a repetição ${vez} não (${motivo})`] }
  : { ausente: { id, motivo } })

// Os passos do kit que o painel faz por outro caminho, e o que muda antes deles. A imagem é a mesma: só o caminho é outro.
// - 09: o kit abre a primeira validação pendente pelo endereço (?revisar=1), um atalho dele que o painel não tem. Aqui a mesma
//   ocorrência, a 19ª, abre pela linha dela, com 25 linhas por página; na janela só cabem as primeiras, iguais às do kit.
const PASSOS_DO_PRODUTO = {
  '09-revisao': { path: '#lista', steps: ['#case-size=25', '[data-record="JO-43799"] .opencase', '[data-escolha=recusar], [data-to="3"]'] },
  '12-trecho': { steps: ['.travel-link'] },
  '13-suspender': { steps: ['[data-review] .btn:not(.travel-link)', '.pause-user'] },
  '15-reverter': { steps: ['[data-foco^="acao-"]'] },
  '18-emblemas': { steps: ['[data-member] .member-name', '[data-mtab=emblemas]'] },
  '19-ficha-perfil': { steps: ['[data-member] .member-name', '[data-mtab=atividades]', '[data-event]'] },
}
// O caminho da 09 rola a página até a linha: a referência ajustada vai pelo mesmo.
const NOS_DOIS = ['09-revisao']
export const casoNoProduto = (caso) => ({ ...caso, ...PASSOS_DO_PRODUTO[caso.id] })
// Estas mostram a fila e as penalidades do cenário à parte (casos-moderacao.mjs). As outras são da semente, sem ele.
export const COM_CENARIO = ['10-moderacao', '11-contas', '12-trecho', '13-suspender', '14-penalidades', '15-reverter']

// Estas abrem a ficha de uma decisão: as do histórico do kit apontam para ocorrências da semente (equipe-kit.mjs, DECIDIDAS).
export const COM_DECISAO = ['33-aprovacao', '34-recusa']

// Os contornos como o servidor os entrega ao painel (admin_bairros_contornos), com a chave do kit.
const contornosDoBanco = () => sqlDescartavel(`select jsonb_build_object('type', 'FeatureCollection', 'features', jsonb_agg(jsonb_build_object('type', 'Feature',
  'properties', jsonb_build_object('nmbairro', upper(b.nome)), 'geometry', extensions.ST_AsGeoJSON(extensions.ST_Multi(extensions.ST_SimplifyPreserveTopology(b.geom, 0.00005)), 6)::jsonb)
  order by b.id >= 9001 desc, b.id)) from public.bairros b where b.geom is not null`)

let folha // as fotos das provas na folha do kit, montada uma vez
let fila // os dados do cenário, lidos uma vez por execução
let comunidade // as contas da semente, lidas uma vez, com o relógio fixo
const usaComunidade = (ajustes) => ajustes.some((x) => x.id === 'dados-da-comunidade')
// Na memória da página: o MapLibre sem a transição dos nomes e, no kit ajustado, os textos declarados.
async function prepararPagina(page, caso, alvo) {
  const ajustes = alvo === 'kit-ajustado' ? ajustesDe(lerExplicacoes(), caso.id) : []
  const errados = errosDosAjustes(ajustes)
  if (errados.length) throw new ErroCurto(errados.join('; '))
  const feito = { mapa: false, ajustes: 0 }
  // O desenho do mapa continua legível depois de mostrado: fotografar() o copia.
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (tipo, o) { return original.call(this, tipo, /webgl/.test(tipo) ? { ...o, preserveDrawingBuffer: true } : o) }
  })
  if (alvo === 'kit-ajustado') await page.route('**/contornos-do-banco.json', (rota) => rota.fulfill({ contentType: 'application/json', body: contornosDoBanco() }))
  if (ajustes.some((x) => x.id === 'dados-do-servidor')) await page.route('**/moderacao-do-banco.json', (rota) => rota.fulfill({ contentType: 'application/json', body: (fila ??= moderacaoDoBanco()) }))
  if (usaComunidade(ajustes)) await page.route('**/comunidade-do-banco.json', (rota) => rota.fulfill({ contentType: 'application/json', body: comunidade }))
  if (ajustes.some((x) => x.arquivo === FOLHA)) {
    const body = await (folha ??= folhaDoKit(CATEGORIAS))
    let pedida = false
    await page.route(`**/${FOLHA}`, (rota) => {
      if (!pedida) { pedida = true; feito.ajustes++ }
      return rota.fulfill({ contentType: 'image/png', body })
    })
  }
  await page.route((u) => /\.js$|\/(index\.html)?$/.test(u.pathname) && /^(127\.0\.0\.1|localhost)$/.test(u.hostname) && !u.pathname.includes('/rest/'), async (rota) => {
    const nome = new URL(rota.request().url()).pathname.split('/').at(-1) || 'index.html'
    const daqui = ajustes.filter((x) => x.arquivo === nome)
    if (!nome.endsWith('.js') && !daqui.length) return rota.continue()
    const resposta = await rota.fetch()
    const original = await resposta.text()
    let corpo = original
    try {
      const semTransicao = nome.endsWith('.js') ? semTransicaoNosNomes(corpo) : null
      if (semTransicao !== null) { corpo = semTransicao; feito.mapa = true }
      corpo = ajustarArquivo(corpo, daqui)
      feito.ajustes += daqui.length
    } catch (e) { feito.erro = e.message }
    return rota.fulfill({ response: resposta, body: corpo })
  })
  return () => {
    if (feito.erro) throw new ErroCurto(`${caso.id}: ${feito.erro}`)
    if (feito.ajustes !== ajustes.length) throw new ErroCurto(`${caso.id}: ${feito.ajustes} de ${ajustes.length} ajustes aplicados`)
    return feito
  }
}

// A imagem que fica. Sem mapa, uma captura só, como no lote 02. Com mapa, três coisas mudavam de uma carga para
// outra, também no kit:
// - o Edge às vezes entrega o mapa (WebGL) em branco na captura da página inteira, nunca na da janela. Aqui o
//   desenho do mapa é copiado para um canvas comum, no mesmo lugar, e conferido com o que a janela mostrava;
// - o que o navegador já tinha pintado antes de a página mudar de tamanho arredonda sombras, degradês e a borda
//   de alguns textos de outro jeito. A página é escondida e mostrada, para ser toda pintada de novo.
// - quando a página cresce para a captura inteira, o MapLibre se redesenha e reposiciona as bolhas no meio dela.
//   O que se fotografa é uma cópia parada do mapa (cloneNode), sem código por trás.
async function fotografar(page, arquivo, fullPage) {
  const foto = (path) => page.screenshot({ path, fullPage, animations: 'disabled' })
  if (!await page.locator('.maplibregl-map').count()) return foto(arquivo)
  const minimo = await page.locator('dialog .maplibregl-map').count() ? BLOCOS_NA_FICHA : await page.locator('#repeat-map').count() ? BLOCOS_NAS_RECORRENCIAS : BLOCOS_COM_DESENHO
  const inteiro = await mapaParado(page, minimo)
  // Na página inteira, a conferência é com o mapa todo. Com um diálogo aberto a captura é a da janela, e só tem
  // a parte do mapa que cabe nela, desfocada: a comparação é com essa parte, e o mapa todo é visto sem o diálogo.
  // Na ficha, o mapa vai por baixo do rodapé dela: vale a parte à vista.
  const naJanela = fullPage ? inteiro : { imagem: decodificar(await page.screenshot({ animations: 'disabled' })), caixa: await caixaDoMapa(page) }
  const naFoto = await caixaDoMapa(page)
  if (!fullPage) naJanela.caixa.height = naFoto.height = Math.min(naFoto.height, await fimDaVista(page) - naFoto.y)
  await page.evaluate(() => {
    for (const mapa of document.querySelectorAll('.maplibregl-map')) {
      const parado = mapa.cloneNode(true)
      const copias = parado.querySelectorAll('canvas')
      mapa.querySelectorAll('canvas').forEach((c, i) => copias[i].getContext('2d').drawImage(c, 0, 0))
      mapa.replaceWith(parado)
    }
  })
  await foto()
  for (const v of ['hidden', '']) {
    await page.evaluate((x) => { document.documentElement.style.visibility = x }, v)
    await foto()
  }
  if (!temDesenho(inteiro.imagem, inteiro.caixa, minimo)) throw new ErroCurto('o mapa está em branco na janela')
  if (mapaForaDaVista({ altura: naFoto.height, noDialogo: await page.locator('dialog .maplibregl-map').count() > 0 })) {
    console.log(`${basename(arquivo, '.png')}: o mapa está fora da parte à vista do diálogo; conferido inteiro na janela, e não na captura`)
    await foto(arquivo)
    return
  }
  if (!mesmoMapa(naJanela.imagem, naJanela.caixa, decodificar(await foto(arquivo)), naFoto, minimo)) throw new ErroCurto('o mapa da captura não é o que a janela mostrava')
}

// Num diálogo que rola, o mapa pode ficar abaixo da parte à vista: com menos de um bloco à mostra, não há o que
// conferir na captura. Fora de um diálogo, isso é sempre erro.
export const mapaForaDaVista = ({ altura, noDialogo }) => noDialogo && altura < BLOCO

const caixaDoMapa = (page) => page.locator('.maplibregl-map').first().boundingBox()

// Até onde o mapa pode aparecer: o fim da janela ou, na ficha, o da parte dela que rola.
const fimDaVista = (page) => page.evaluate(() => {
  const m = document.querySelector('.maplibregl-map')
  return Math.min(innerHeight, (m.closest('.casebody') ?? m.closest('dialog') ?? document.documentElement).getBoundingClientRect().bottom)
})

// Num diálogo o mapa é baixado só ao abrir, e a primeira vez demora mais: espera até 10 s por desenho, e por duas vistas
// seguidas iguais. Se não vier, devolve a última vista, e quem chamou reprova.
async function mapaParado(page, minimo) {
  let visto = await mapaInteiroNaJanela(page)
  for (let i = 0; i < 20; i++) {
    const antes = visto
    if (i || !temDesenho(visto.imagem, visto.caixa, minimo)) await page.waitForTimeout(500)
    visto = await mapaInteiroNaJanela(page)
    if (temDesenho(visto.imagem, visto.caixa, minimo) && antes.imagem.px.equals(visto.imagem.px)) break
  }
  return visto
}

// O mapa todo numa captura da janela: a página (ou a ficha, se ele está nela) rola até ele, o diálogo aberto por
// cima some, e as duas coisas voltam ao que eram antes da captura que fica.
async function mapaInteiroNaJanela(page) {
  if (await page.locator('dialog[open] .maplibregl-map').count()) {
    const rolar = (alvo) => page.evaluate(async (v) => {
      const m = document.querySelector('.maplibregl-map')
      const corpo = m.closest('.casebody') ?? m.closest('dialog')
      const antes = corpo.scrollTop
      corpo.scrollTop = v ?? Math.round(antes + m.getBoundingClientRect().top - corpo.getBoundingClientRect().top)
      await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)))
      return antes
    }, alvo)
    const antes = await rolar(null)
    const visto = { imagem: decodificar(await page.screenshot({ animations: 'disabled' })), caixa: await caixaDoMapa(page) }
    await rolar(antes)
    return visto
  }
  const { y, height } = await caixaDoMapa(page) // na janela: a posição na página é essa mais o que já rolou
  const arrumar = (rolar, visibilidade) => page.evaluate(async ([alvo, v]) => {
    for (const d of document.querySelectorAll('dialog[open]')) d.style.visibility = v
    const antes = scrollY
    scrollTo({ top: alvo, behavior: 'instant' })
    await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)))
    return antes
  }, [rolar, visibilidade])
  const antes = await arrumar(Math.max(0, Math.round(await page.evaluate(() => scrollY) + y + height / 2 - page.viewportSize().height / 2)), 'hidden')
  const visto = { imagem: decodificar(await page.screenshot({ animations: 'disabled' })), caixa: await caixaDoMapa(page) }
  await arrumar(antes, '')
  return visto
}

// Os pixels inteiros de uma caixa, ou null se ela sai da imagem.
function area(img, { x, y, width, height }) {
  const a = { x0: Math.ceil(x), x1: Math.floor(x + width), y0: Math.ceil(y), y1: Math.floor(y + height) }
  return a.x0 < 0 || a.y0 < 0 || a.x1 > img.largura || a.y1 > img.altura || a.x1 <= a.x0 || a.y1 <= a.y0 ? null : a
}

// Há mapa desenhado? As bolhas e os botões ficam por cima do desenho e aparecem mesmo com ele em branco; por
// isso se olha por blocos: ruas, nomes e contornos passam por quase todos (de 96% a 100% nas provas).
const BLOCO = 40
const VARIA = 12 // por canal, entre o ponto mais claro e o mais escuro do bloco
const BLOCOS_COM_DESENHO = 0.9
// O mapa da ficha é pequeno e aproximado, com ruas espaçadas: 72% a 97% dos blocos têm desenho (10 fichas, dois
// temas). Em branco, só com o pino e os botões, são de 13% a 17%.
const BLOCOS_NA_FICHA = 0.5
// Nas Recorrências o mapa abre em duas pontas a poucos metros: cabem poucas ruas, e o meio dos quarteirões é liso (na prova 23, 49% dos
// blocos no tema claro e 46% no inverso). Sem o desenho sobram o círculo, as letras A e B, a escala, os botões e o crédito: 26% e 24%.
// Um mapa pela metade pode passar aqui. Quem o pega é a comparação a 0 px com o kit.
export const BLOCOS_NAS_RECORRENCIAS = 0.4
export function temDesenho(img, caixa, minimo = BLOCOS_COM_DESENHO) {
  const a = area(img, caixa)
  if (!a) return false
  let blocos = 0
  let desenhados = 0
  for (let y = a.y0; y < a.y1; y += BLOCO) {
    for (let x = a.x0; x < a.x1; x += BLOCO) {
      const menor = [255, 255, 255]
      const maior = [0, 0, 0]
      for (let l = y; l < Math.min(a.y1, y + BLOCO); l++) {
        for (let c = x; c < Math.min(a.x1, x + BLOCO); c++) {
          for (let k = 0; k < 3; k++) { const v = img.px[(l * img.largura + c) * 3 + k]; if (v < menor[k]) menor[k] = v; if (v > maior[k]) maior[k] = v }
        }
      }
      blocos++
      if (maior.some((v, k) => v - menor[k] >= VARIA)) desenhados++
    }
  }
  return desenhados / blocos >= minimo
}

// O mapa da captura é o da janela? As duas caixas têm de caber inteiras nas imagens, e nas duas tem de haver
// desenho. Num lugar inteiro, os mesmos pixels (até 1/255). Numa posição fracionária (o minimapa), o canvas comum
// é reamostrado: aí a diferença média tem de ser pequena perto do contraste do próprio mapa.
export function mesmoMapa(janela, caixaJanela, final, caixaFinal, minimo = BLOCOS_COM_DESENHO) {
  const [a, b] = [area(janela, caixaJanela), area(final, caixaFinal)]
  if (!a || !b || a.x1 - a.x0 !== b.x1 - b.x0 || a.y1 - a.y0 !== b.y1 - b.y0) return false
  if (!temDesenho(janela, caixaJanela, minimo) || !temDesenho(final, caixaFinal, minimo)) return false
  const soma = [0, 0, 0]
  let diferenca = 0
  let maior = 0
  const pares = (f) => {
    for (let l = 0; l < a.y1 - a.y0; l++) {
      const [i, j] = [((a.y0 + l) * janela.largura + a.x0) * 3, ((b.y0 + l) * final.largura + b.x0) * 3]
      for (let n = 0; n < (a.x1 - a.x0) * 3; n++) f(janela.px[i + n], final.px[j + n], n % 3)
    }
  }
  pares((v, w, k) => { const d = Math.abs(v - w); soma[k] += v; diferenca += d; if (d > maior) maior = d })
  if (Number.isInteger(caixaJanela.x) && Number.isInteger(caixaJanela.y)) return maior <= 1
  const pontos = (a.x1 - a.x0) * (a.y1 - a.y0)
  let contraste = 0
  pares((v, w, k) => { contraste += Math.abs(v - soma[k] / pontos) })
  return diferenca <= 0.25 * contraste
}

async function capturarCaso(page, base, caso, passos, arquivo, alvo, inverso, vez) {
  const conferirPreparo = await prepararPagina(page, caso, alvo)
  await page.clock.setFixedTime(new Date(AGORA_FIXA_ISO))
  await page.goto(base + caso.path)
  await page.waitForSelector('nav .active', { timeout: 20000 })
  const existe = async () => {
    await page.waitForLoadState('networkidle')
    if (alvo === 'produto' && await page.locator('.estado-indisponivel').count()) throw new TelaAusente('área em preparação')
  }
  await existe()
  // A ficha entra deslizando, e no produto vem do servidor e cresce quando a foto chega: um clique no meio disso faz o
  // Playwright tentar de novo rolando a ficha para outro lugar. Vale também para o kit.
  const fichaPronta = async () => {
    if (!await page.locator('#sheet[open]').count()) return
    await page.waitForSelector('#sheet .casebody:not([aria-busy])', { timeout: 20000 })
    await page.waitForSelector('#sheet .photo[aria-busy]', { state: 'detached', timeout: 20000 })
    await page.waitForLoadState('networkidle')
    await page.evaluate(() => Promise.all([...document.images].map((i) => i.decode().catch(() => {})).concat(document.getAnimations().map((a) => a.finished.catch(() => {})))))
  }
  for (const passo of passos) {
    await fichaPronta()
    try {
      if (passo === 'editar') { await page.fill('[data-val=presence], [data-val=raio_presenca_m]', '180'); await page.click('#cfg-save') } else if (/^#[\w-]+=\d+$/.test(passo)) await page.selectOption(...passo.split('=')); else await page.locator(passo).first().click()
    } catch {
      if (alvo === 'produto') throw new TelaAusente(`o passo ${passo} ainda não existe`)
      throw new ErroCurto(`${caso.id}: o passo ${passo} falhou no kit`)
    }
  }
  // O perfil também: cada aba é lida ao abrir.
  if (caso.dialog === 'member') await page.waitForSelector('#member .member-content:not([aria-busy])', { timeout: 20000 })
  // No produto a ficha é lida do servidor, a foto é assinada e o mapa é baixado só então. A do perfil abre por cima dele.
  // Onde se espera uma ficha, ela tem de abrir: sem isto, a que demora sairia da captura sem ninguém esperar por ela.
  if (caso.dialog === 'sheet' || caso.id === '19-ficha-perfil') await page.waitForSelector('#sheet[open]', { timeout: 20000 })
  if (await page.locator('#sheet[open]').count()) {
    await page.waitForSelector('#sheet .casebody:not([aria-busy])', { timeout: 20000 })
    if (await page.locator('#sheet #smallmap').count()) await page.waitForSelector('#sheet .maplibregl-canvas', { timeout: 20000 })
    await page.waitForSelector('#sheet .photo[aria-busy]', { state: 'detached', timeout: 20000 })
  }
  // O mapa da conta também só é baixado ao abrir, e avisa enquanto carrega.
  if (caso.dialog === 'account-review') await page.waitForSelector('#account-review .maplibregl-canvas', { timeout: 20000 })
  // A prévia troca de tela sem recarregar: a espera pela rede já passou, e o mapa da Visão geral ainda não existe.
  if (caso.id === '31-ver-como') {
    await page.waitForSelector('#work .maplibregl-canvas', { timeout: 20000 })
    await page.waitForFunction(() => !document.querySelector('#work [aria-busy=true]'), null, { timeout: 20000 })
  }
  if (/^2[45]/.test(caso.id)) await page.waitForSelector('#make-pdf:enabled', { timeout: 22000 })
  await existe()
  await page.evaluate(async () => { await document.fonts.ready; await Promise.all([...document.images].map((i) => i.decode())) })
  await page.mouse.move(1, 1)
  await page.waitForTimeout(await page.locator('.maplibregl-map').count() ? 1500 : 300)
  const info = await page.evaluate(() => ({
    title: document.querySelector('h1').textContent, overflow: document.documentElement.scrollWidth > innerWidth,
    dialog: document.querySelector('dialog[open]')?.id || null,
    segredo: Boolean(document.querySelector('.mfa-qr, .mfa-chave, #mfa-codigo')),
    emails: [document.body.innerText, ...[...document.querySelectorAll('input')].map((i) => i.value)].join('\n').match(/[^\s@]+@[^\s@]+/g) ?? [],
  }))
  if (info.title !== caso.title) throw new ErroCurto(`${caso.id}: abriu "${info.title}", esperado "${caso.title}"`)
  if (info.segredo) throw new ErroCurto(`${caso.id}: a segunda etapa está na tela; não gravo`)
  if (alvo === 'produto' && info.emails.some((e) => !e.endsWith('@teste.local'))) throw new ErroCurto(`${caso.id}: há e-mail fora de @teste.local; não gravo`)
  const textos = alvo === 'produto' ? await page.evaluate(lerTextos, [...regioesDe(lerExplicacoes(), caso.id, inverso), ...pendentesDe(lerExplicacoes(), caso.id, inverso)].filter((r) => r.texto !== undefined)) : undefined
  const fullPage = !await page.locator('dialog[open]').count()
  if (!conferirPreparo().mapa && await page.locator('.maplibregl-map').count()) throw new ErroCurto(`${caso.id}: há mapa, e a transição dos nomes não foi achada no MapLibre`)
  await fotografar(page, arquivo, fullPage)
  // Pendência com `sem`: o kit de novo, sem o elemento que o painel não tem, só para conferir o que foi para o lugar dele.
  for (const p of alvo === 'kit-ajustado' && !vez ? pendentesDe(lerExplicacoes(), caso.id, inverso).filter((x) => x.sem) : []) {
    if (await page.locator(p.sem).count() !== 1) throw new ErroCurto(`${caso.id}: o kit não tem ${p.sem}`)
    await page.locator(p.sem).evaluate((e) => e.remove())
    const pasta = join(dirname(arquivo), 'sem', p.id)
    mkdirSync(pasta, { recursive: true })
    await fotografar(page, join(pasta, caso.id + '.png'), fullPage)
  }
  return { id: caso.id, path: caso.path, steps: passos, fullPage, title: info.title, overflow: info.overflow, dialog: info.dialog, textos }
}

export async function capturar({ ids = [], inverso = false, alvo = 'produto', vezes = 1 } = {}) {
  const kit = exigirKit()
  const casos = casosDoKit(kit).filter((c) => (!ids.length || ids.includes(c.id)) && (alvo !== 'kit-ajustado' || ajustesDe(lerExplicacoes(), c.id)))
  if (alvo === 'kit-ajustado' && ids.some((id) => !casos.some((c) => c.id === id))) throw new ErroCurto('Há tela pedida sem ajustes em divergencias.json.')
  const destino = pastaDe(alvo, inverso)
  rmSync(destino, { recursive: true, force: true })
  mkdirSync(join(destino, 'rep'), { recursive: true })
  const erros = []
  const ausentes = []
  const results = []

  const [doCenario, daSemente] = [casos.filter((c) => COM_CENARIO.includes(c.id)), casos.filter((c) => !COM_CENARIO.includes(c.id))]
  const tirar = async (base, sessao, quais, antesDeCada = () => {}, aoAbrir) => {
    let versao
    for (let vez = 0; vez < vezes; vez++) versao = await rodada(base, sessao, quais, antesDeCada, vez, aoAbrir)
    return versao
  }
  const rodada = async (base, sessao, quais, antesDeCada, vez, aoAbrir) => {
    // Pintada pela placa de vídeo, a mesma Visão geral ou o mesmo Mapa sai com 74 a 20.000 pixels a 1 ou 2/255 de
    // uma carga para outra, também no kit; pintada pelo processador, sai sempre igual. As outras telas não têm
    // isso, e ficam como no lote 02. A regra é da tela: vale igual para o produto e o kit.
    // Sem repinte parcial: a borda de uma curva muda até 4/255 conforme o pedaço que o navegador repintou antes da foto.
    const explicacoes = lerExplicacoes()
    const abertos = {}
    // Com o banco mexido, quem trata o Ctrl+C é comBancoDeVolta: o Playwright encerraria o processo antes de ele voltar.
    const navegadorDe = async (id) => {
      const pintura = ajustesDe(explicacoes, id) ? 'processador' : 'video'
      abertos[pintura] ??= await abrirNavegador('msedge', pintura === 'processador' ? ['--disable-gpu-rasterization', '--disable-partial-raster'] : [], aoAbrir ? { handleSIGINT: false } : {})
      aoAbrir?.({ close: () => Promise.all(Object.values(abertos).map((n) => n.close())) })
      return abertos[pintura]
    }
    try {
      for (const doKit of quais) {
        const caso = alvo === 'produto' || (alvo === 'kit-ajustado' && NOS_DOIS.includes(doKit.id)) ? casoNoProduto(doKit) : doKit
        if (ausentes.some((x) => x.id === caso.id)) continue
        // Primeiro o navegador: depois de um Ctrl+C, aoAbrir para aqui, antes de mexer de novo no banco.
        const navegador = await navegadorDe(caso.id)
        antesDeCada(caso.id)
        const ctx = await navegador.newContext({
          locale: 'pt-BR', timezoneId: 'America/Sao_Paulo', viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1,
          ...(alvo === 'produto' ? { serviceWorkers: 'block', storageState: armazenamentoCom(base, sessao) } : {}),
        })
        const page = await ctx.newPage()
        page.setDefaultTimeout(6000)
        const daPagina = []
        page.on('pageerror', (e) => daPagina.push([caso.id, e.message]))
        page.on('console', (m) => { if (/Content Security Policy/i.test(m.text())) daPagina.push([caso.id, 'CSP']) })
        page.on('response', (r) => { if (r.status() >= 400) daPagina.push([caso.id, r.status(), new URL(r.url()).pathname]) })
        try {
          const arquivo = vez ? join(destino, 'rep', `${caso.id}.${vez}.png`) : join(destino, caso.id + '.png')
          const r = await capturarCaso(page, base, caso, passosNoTema(caso.steps, inverso), arquivo, alvo, inverso, vez)
          erros.push(...daPagina)
          if (!vez) { results.push(r); console.log(`${caso.id}: ${r.title}`) } else {
            const primeira = results.find((x) => x.id === caso.id)
            if (JSON.stringify(primeira?.textos) !== JSON.stringify(r.textos)) erros.push([caso.id, `a repetição ${vez} mostrou outro texto`])
          }
        } catch (e) {
          if (e instanceof TelaAusente) {
            const a = ausenciaDe(caso.id, e.message, vez)
            if (a.erro) erros.push(...daPagina, a.erro)
            else ausentes.push(a.ausente)
            console.log(`${caso.id}: ${a.erro?.[1] ?? `ausente (${e.message})`}`)
          } else {
            erros.push(...daPagina, [caso.id, String(e.message).slice(0, 250)])
          }
        } finally {
          await ctx.close()
        }
      }
      return Object.values(abertos)[0]?.version()
    } finally {
      for (const n of Object.values(abertos)) await n.close()
    }
  }

  // O banco volta ao que era no fim, também com erro, Ctrl+C ou, na execução seguinte, morte (comBancoDeVolta).
  const devolvendo = async (cenario, fazer, opcoes) => {
    const contador = criarConferencia()
    await comBancoDeVolta(contador, cenario, fazer, opcoes)
    if (contador.falhas.length) throw new ErroCurto('A captura não devolveu o banco como estava.')
  }
  let browser
  const servidor = alvo === 'produto' ? await subirPrevia().then((p) => ({ url: p.base + 'admin.html', stop: () => p.parar() })) : await servirKit(kit)
  try {
    // Primeiro o cenário, com a equipe de teste: as decisões dele são dela, e só o nome do dono muda. Só depois de ele sair entra
    // a equipe do kit, que troca os membros e a auditoria, de onde o cenário lê quem decidiu.
    if (doCenario.length && alvo !== 'kit') {
      await devolvendo(CENARIO, async ({ contas, aoAbrir }) => {
        nomearDono()
        try { browser = await tirar(servidor.url, alvo === 'produto' ? await entrar(contas.dono_teste) : null, doCenario, undefined, aoAbrir) } finally { nomearDono(NOMES.dono_teste) }
      })
    } else if (doCenario.length) browser = await tirar(servidor.url, null, doCenario)
    if (daSemente.length && alvo === 'produto') {
      await devolvendo(null, async ({ contas, guarda, aoAbrir }) => {
        const sessao = await entrar(contas.dono_teste)
        guarda.lembrarAuditoria()
        semearEquipeDoKit()
        guarda.lembrar('public.problemas', 'analise_recusada_em', `protocolo = ${RECUSADA}`)
        const antesDeCada = (id) => {
          const comFicha = COM_DECISAO.includes(id)
          semearAtividadesDoKit({ comFicha })
          recusarNaSemente(comFicha)
        }
        browser = await comRelogioFixo(() => tirar(servidor.url, sessao, daSemente, antesDeCada, aoAbrir))
      }, { refazerContas: true })
    } else if (daSemente.length) {
      // As contas são lidas como o painel as lê: com as contas de teste no lugar e na hora das capturas.
      if (daSemente.some((c) => alvo === 'kit-ajustado' && usaComunidade(ajustesDe(lerExplicacoes(), c.id)))) {
        await devolvendo(null, () => comRelogioFixo(() => { comunidade = comunidadeDoBanco() }))
      }
      browser = await tirar(servidor.url, null, daSemente)
    }
  } finally { servidor.stop() }
  for (const { id } of results) {
    const arquivos = [join(destino, id + '.png'), ...Array.from({ length: vezes - 1 }, (_, i) => join(destino, 'rep', `${id}.${i + 1}.png`))]
    if (erros.some(([x]) => x === id)) continue
    const i = maisTipica(arquivos.map(lerPng))
    if (!i) continue
    const troca = arquivos[0] + '.troca'
    renameSync(arquivos[0], troca); renameSync(arquivos[i], arquivos[0]); renameSync(troca, arquivos[i])
  }
  writeFileSync(join(destino, 'resultados.json'), JSON.stringify({ browser, completa: !ids.length, results, ausentes, errors: erros }, null, 2) + '\n')
  return { destino, browser, results, ausentes, erros }
}

if (ehPrincipal(import.meta.url)) {
  rodar(async () => {
    const o = lerArgumentos(process.argv.slice(2), casosDoKit())
    const r = await capturar(o)
    console.log(`Edge ${r.browser}: ${r.results.length} capturas, ${r.ausentes.length} ausentes, ${r.erros.length} erros, em ${r.destino}`)
    if (r.erros.length) throw new ErroCurto(JSON.stringify(r.erros.slice(0, 10)))
    if (o.ids.length && r.ausentes.length) throw new ErroCurto('Pediram capturas de telas que ainda não existem.')
  })
}
