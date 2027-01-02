// Comparação de uma captura do produto com a do kit: tolerância zero fora das regiões explicadas.
// Uma região é { id, motivo, x, y, w, h } no produto, com exatamente uma conferência. Não existe região sem
// conferência: o que está dentro dela também pode reprovar.
// - `vazio: true`: saiu um rótulo do kit. O retângulo e a borda de 1 px em volta têm de ser de uma cor só;
// - `texto: '…'`: o texto é outro. O texto que a página mostra ali (lido na captura) tem de ser esse, com o
//   fundo e a tinta iguais aos do kit no mesmo retângulo, sem cor fora dos dois e com tinta de texto (nem
//   vazio, nem bloco). Com `opacidade: 0.45` (botão desabilitado), a tinta esperada é a do kit com essa
//   opacidade. Onde o kit não tem nada (um botão só do produto), `tinta: [r, g, b]` diz a cor. Se o kit
//   tem o mesmo texto em outra cor, `tinta_do_kit` diz a dele, que também é conferida. Não dá para
//   recalcular pixel a pixel: sob opacidade o Edge troca a suavização das letras. Num cartão que o kit não tem, o
//   fundo também não é o de lá: `fundo: [r, g, b]` o diz, sempre com a `tinta`, e só onde o kit é liso;
// - `cores: [[r, g, b], …]`: o pedaço de um cartão que o kit não tem e que não é igual a nenhum outro (um canto, uma borda
//   desfocada). O kit tem de ser liso ali, todas as cores declaradas têm de aparecer, e nenhum pixel sai da faixa delas;
// - `cor: [r, g, b]`: o mesmo desenho do kit, no mesmo lugar, com outra tinta. Num traço fino, `tinta_do_kit: [r, g, b]`
//   diz a cor cheia do kit, que nenhum pixel chega a ter;
// - `do_kit: [x, y]`: o mesmo desenho, em outro lugar. O retângulo do produto tem de ser igual, pixel a
//   pixel, ao retângulo do mesmo tamanho que começa em [x, y] no kit. Com `curva: true`, até TETO_CURVA
//   pixels podem ficar a 1/255 por canal: o Edge desenha a mesma curva com arredondamento diferente em outra
//   altura. São contados à parte (`curva`).
// Todas, menos a deslocada, têm teto de tamanho, para nenhuma cobrir um painel.
// O navegador oscila em pixels de curva de uma carga para outra, também no kit. Por isso cada lado pode trazer
// várias capturas da mesma tela: um pixel só vale como igual se a cor exata apareceu nos dois lados. Os que
// diferem na captura principal e batem numa repetição são contados à parte (`oscilam`) e têm teto. As capturas do produto também têm de
// concordar entre si: uma que se afaste da principal mais que FOLGA_REPETICAO reprova (defeito intermitente).
// Região sem nenhum pixel diferente reprova: explicação que não explica nada tem de sair.
export const TETO_REGIAO = 1.5 // % da imagem que uma região não deslocada pode ocupar
export const TETO_OSCILA = 12 // pixels por imagem que podem valer por uma repetição
export const FOLGA_REPETICAO = 4 // por canal, entre as capturas da mesma tela (o maior visto foi 3)
export const TETO_CURVA = 12 // pixels a 1/255 numa região deslocada com `curva`
export const TETO_TOTAL = 6 // % da imagem que as regiões não deslocadas de uma tela podem somar

const dentro = (r, x, y) => x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h
const iguais = (a, i, b, j) => a.px[i] === b.px[j] && a.px[i + 1] === b.px[j + 1] && a.px[i + 2] === b.px[j + 2]
const vizinhos = (a, i, b, j) => [0, 1, 2].every((k) => Math.abs(a.px[i + k] - b.px[j + k]) <= 1)
const CONFERENCIAS = ['vazio', 'texto', 'cor', 'cores', 'do_kit']
const tipoDe = (r) => { const t = CONFERENCIAS.filter((c) => r[c] !== undefined); return t.length === 1 ? t[0] : null }
const PERTO_DA_TINTA = 4 // por canal, entre a tinta declarada do kit e o pixel mais forte (um traço fino não chega a 100%)
const FOLGA = 2 // por canal, no desenho recalculado com outra tinta: arredondamento
const TINTA = [0.02, 0.4] // fração do retângulo coberta de tinta num texto

// Cor mais comum (fundo) e a mais distante dela (tinta) num retângulo.
function fundoETinta(img, r) {
  const n = new Map()
  for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) { const c = cor(img, x, y).join(); n.set(c, (n.get(c) ?? 0) + 1) }
  const cores = [...n].sort((a, b) => b[1] - a[1]).map(([c]) => c.split(',').map(Number))
  const fundo = cores[0]
  const longe = (c) => c.reduce((t, v, k) => t + (v - fundo[k]) ** 2, 0)
  return { fundo, tinta: cores.reduce((a, b) => (longe(b) > longe(a) ? b : a)) }
}
const cor = (img, x, y) => { const i = (y * img.largura + x) * 3; return [img.px[i], img.px[i + 1], img.px[i + 2]] }

// O que há de errado dentro de uma região não deslocada, ou null. `texto` é o que a página mostrava ali.
export function conferirRegiao(r, produto, kit, texto) {
  const tipo = tipoDe(r)
  const cada = (fn) => { for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) if (!fn(x, y)) return [x, y]; return null }
  if (tipo === 'vazio') {
    const c = cor(produto, r.x, r.y).join()
    for (let y = Math.max(0, r.y - 1); y < Math.min(produto.altura, r.y + r.h + 1); y++) {
      for (let x = Math.max(0, r.x - 1); x < Math.min(produto.largura, r.x + r.w + 1); x++) if (cor(produto, x, y).join() !== c) return `devia estar vazia e tem outra cor em ${x},${y}`
    }
    return null
  }
  const k = fundoETinta(kit, r)
  if (tipo === 'cores') {
    if (k.tinta.join() !== k.fundo.join()) return 'tem cores declaradas, mas o kit tem desenho ali'
    const faltam = new Set(r.cores.map((c) => c.join()))
    const [menor, maior] = [Math.min, Math.max].map((f) => [0, 1, 2].map((i) => f(...r.cores.map((c) => c[i]))))
    const estranha = cada((x, y) => {
      const c = cor(produto, x, y)
      faltam.delete(c.join())
      return c.every((v, i) => v >= menor[i] && v <= maior[i])
    })
    if (estranha) return `cor que não é das declaradas em ${estranha}`
    return faltam.size ? `falta a cor ${[...faltam].join(' e ')}` : null
  }
  if (r.fundo && !r.tinta) return 'fundo declarado sem tinta'
  if (r.fundo && k.tinta.join() !== k.fundo.join()) return 'tem fundo declarado, mas o kit tem desenho ali: o fundo é o do kit'
  if (r.tinta && !r.tinta_do_kit && k.tinta.join() !== k.fundo.join()) return 'tem tinta declarada, mas o kit tem desenho ali: a cor é a do kit'
  if (r.tinta_do_kit) {
    if (r.tinta_do_kit.some((v, i) => Math.abs(v - k.tinta[i]) > PERTO_DA_TINTA)) return `a tinta do kit ali é ${k.tinta.join()}, e não ${r.tinta_do_kit.join()}`
    k.tinta = r.tinta_do_kit
  }
  if (r.tinta) k.tinta = r.tinta
  if (r.fundo) k.fundo = r.fundo
  if (tipo === 'texto') {
    if (texto !== r.texto) return `texto "${texto ?? ''}", esperado "${r.texto}"`
    const p = fundoETinta(produto, r)
    if (r.opacidade) k.tinta = k.tinta.map((v, i) => Math.round(k.fundo[i] + (v - k.fundo[i]) * Math.round(r.opacidade * 255) / 255)) // o Edge guarda a opacidade em 8 bits
    if (p.fundo.join() !== k.fundo.join() || p.tinta.join() !== k.tinta.join()) return `cores do texto: fundo ${p.fundo} e tinta ${p.tinta}, no kit ${k.fundo} e ${k.tinta}`
    let coberto = 0
    const vao = k.tinta.map((v, i) => v - k.fundo[i])
    const estranha = cada((x, y) => {
      const c = cor(produto, x, y)
      coberto += c.reduce((t, v, i) => t + (vao[i] ? (v - k.fundo[i]) / vao[i] : 0), 0) / 3
      return c.every((v, i) => v >= Math.min(k.fundo[i], k.tinta[i]) && v <= Math.max(k.fundo[i], k.tinta[i]))
    })
    if (estranha) return `cor que não é do texto em ${estranha}`
    const fracao = coberto / (r.w * r.h)
    return fracao < TINTA[0] || fracao > TINTA[1] ? `${(100 * fracao).toFixed(1)}% de tinta: não parece texto` : null
  }
  // Quanto de tinta há em cada pixel do kit sai do canal de maior contraste: num canal em que a tinta e o fundo quase
  // não diferem, o arredondamento de 1/255 já seria um erro de vários por cento. Os outros canais têm de confirmar.
  const vao = k.tinta.map((v, i) => v - k.fundo[i])
  const forte = vao.reduce((m, v, i) => (Math.abs(v) > Math.abs(vao[m]) ? i : m), 0)
  const erra = cada((x, y) => {
    const doKit = cor(kit, x, y)
    const coberto = (doKit[forte] - k.fundo[forte]) / (vao[forte] || 1)
    const bate = (c, tinta) => c.every((v, i) => Math.abs(v - (k.fundo[i] + (tinta[i] - k.fundo[i]) * coberto)) <= FOLGA)
    return bate(doKit, k.tinta) && bate(cor(produto, x, y), r.cor)
  })
  return erra ? `não é o desenho do kit com outra tinta em ${erra}` : null
}
const lista = (x) => (Array.isArray(x) ? x : [x])

// `produtos` e `kits`: uma imagem ou uma lista (a primeira é a captura principal; as outras, repetições).
// `textos`: { id da região: texto que a página mostrava nela }.
export function comparar(produtos, kits, regioes = [], textos = {}) {
  const [produto, ...outrosP] = lista(produtos)
  const [kit, ...outrosK] = lista(kits)
  const erros = []
  const mesmoTamanho = (i) => i.largura === produto.largura && i.altura === produto.altura
  if (outrosP.some((i) => !mesmoTamanho(i))) erros.push('as repetições do produto não têm o mesmo tamanho')
  const ps = [produto, ...outrosP.filter(mesmoTamanho)]
  const ks = [kit, ...outrosK.filter(mesmoTamanho)]
  const { largura, altura } = produto
  if (largura !== kit.largura || altura !== kit.altura) {
    return { ok: false, erros: [`dimensões diferentes: produto ${largura}×${altura}, kit ${kit.largura}×${kit.altura}`], total: null, fora: null, mapa: null }
  }
  ps.slice(1).forEach((outra, n) => {
    let longe = 0
    for (let i = 0; i < produto.px.length; i++) if (Math.abs(produto.px[i] - outra.px[i]) > FOLGA_REPETICAO) longe++
    if (longe) erros.push(`a repetição ${n + 1} do produto mostra outra coisa (${longe} canais além de ${FOLGA_REPETICAO}/255)`)
  })
  // Quanto cada repetição difere da captura principal do seu lado, em pixels, sem folga: só registro.
  const quantos = ([a, ...outras]) => outras.map((b) => { let n = 0; for (let i = 0; i < a.px.length; i += 3) if (!iguais(a, i, b, i)) n++; return n })
  const area = largura * altura
  let livres = 0
  for (const r of regioes) {
    if (!r.id || !r.motivo) erros.push(`região sem id ou motivo: ${JSON.stringify(r)}`)
    if (!tipoDe(r)) { erros.push(`região sem conferência, ou com mais de uma: ${r.id}`); continue }
    const cabe = (x, y) => x >= 0 && y >= 0 && x + r.w <= largura && y + r.h <= altura
    if (![r.x, r.y, r.w, r.h].every(Number.isInteger) || r.w < 1 || r.h < 1 || !cabe(r.x, r.y) || (r.do_kit && !cabe(...r.do_kit))) {
      erros.push(`região fora da imagem: ${r.id}`)
      continue
    }
    if (r.do_kit) continue
    const pct = (100 * r.w * r.h) / area
    livres += pct
    const errada = conferirRegiao(r, produto, kit, textos[r.id])
    if (errada) erros.push(`região ${r.id}: ${errada}`)
    if (pct > TETO_REGIAO) erros.push(`região grande demais: ${r.id} ocupa ${pct.toFixed(2)}% (teto ${TETO_REGIAO}%)`)
  }
  if (livres > TETO_TOTAL) erros.push(`regiões não deslocadas somam ${livres.toFixed(2)}% (teto ${TETO_TOTAL}%)`)

  const mapa = Buffer.alloc(area) // 0 igual, 1 fora, 2 explicado
  const usos = new Map(regioes.map((r) => [r, 0]))
  let total = 0
  let fora = 0
  let oscilam = 0
  const curvas = new Map()
  const batem = (i, j) => {
    if (iguais(produto, i, kit, j)) return true
    if (!ps.some((a) => ks.some((b) => iguais(a, i, b, j)))) return false
    oscilam++
    return true
  }
  for (let y = 0; y < altura; y++) {
    for (let x = 0; x < largura; x++) {
      const p = y * largura + x
      const difere = !iguais(produto, p * 3, kit, p * 3)
      if (difere) total++
      // Uma região deslocada confere todos os seus pixels, também os que por acaso batem no mesmo lugar.
      const aqui = regioes.filter((r) => dentro(r, x, y))
      const livre = aqui.find((r) => !r.do_kit)
      if (livre) {
        if (difere) { usos.set(livre, usos.get(livre) + 1); mapa[p] = 2 }
        continue
      }
      const movida = aqui[0]
      if (movida) {
        const q = (movida.do_kit[1] + y - movida.y) * largura + movida.do_kit[0] + x - movida.x
        const identico = iguais(produto, p * 3, kit, q * 3)
        const curva = !identico && movida.curva && (curvas.get(movida) ?? 0) < TETO_CURVA && vizinhos(produto, p * 3, kit, q * 3)
        if (curva) curvas.set(movida, (curvas.get(movida) ?? 0) + 1)
        if (!identico && !curva && !batem(p * 3, q * 3)) { fora++; mapa[p] = 1 } else if (difere) { usos.set(movida, usos.get(movida) + 1); mapa[p] = 2 }
        continue
      }
      if (difere && !batem(p * 3, p * 3)) { fora++; mapa[p] = 1 }
    }
  }
  for (const [r, n] of usos) if (!n) erros.push(`região sem diferença nenhuma: ${r.id}`)
  if (oscilam > TETO_OSCILA) erros.push(`${oscilam} pixels só batem numa repetição (teto ${TETO_OSCILA})`)
  if (fora) erros.push(`${fora} pixels diferentes fora das regiões explicadas`)
  const pct = (n) => (100 * n) / area
  return {
    ok: !erros.length, erros, total, fora, oscilam, repeticoes: quantos(ps), repeticoes_kit: quantos(ks), curva: [...curvas.values()].reduce((a, b) => a + b, 0), pct_total: pct(total), pct_fora: pct(fora), pct_livre: livres,
    regioes: [...usos].map(([r, n]) => ({ id: r.id, tipo: tipoDe(r), pixels: n })), mapa,
  }
}

// Índice da imagem mais típica: a que tem menos pixels diferentes das outras, somando todas.
export function maisTipica(imagens) {
  const soma = imagens.map(() => 0)
  const difere = (a, b) => {
    if (a.px.length !== b.px.length) return Infinity
    let n = 0
    for (let i = 0; i < a.px.length; i += 3) if (!iguais(a, i, b, i)) n++
    return n
  }
  for (let i = 0; i < imagens.length; i++) for (let j = i + 1; j < imagens.length; j++) { const d = difere(imagens[i], imagens[j]); soma[i] += d; soma[j] += d }
  return soma.indexOf(Math.min(...soma))
}

// Retângulo que contém os pixels fora das regiões, para achar o que falta explicar ou corrigir.
export function caixaDoQueFalta({ mapa }, largura) {
  let x0 = Infinity; let y0 = Infinity; let x1 = -1; let y1 = -1
  mapa?.forEach((v, p) => {
    if (v !== 1) return
    const x = p % largura; const y = (p - x) / largura
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y)
  })
  return x1 < 0 ? null : [x0, y0, x1 + 1, y1 + 1]
}

// Diferenças sem decisão do proprietário (`pendentes` de divergencias.json). Enquanto houver uma aberta, o par reprova, com ou sem
// diferença: quem a encerra é a decisão, e não a imagem. Aqui se diz quanto da diferença está dentro delas. Cada uma tem:
// - x, y, w, h, ou `caixas: [[x, y, w, h], …]`: cada retângulo tem de ter diferença, senão é erro, dito com o nome;
// - com `sem: '#botao'` (o painel não tem esse elemento do kit): o painel ali tem de ser igual, pixel a pixel, à captura do kit
//   sem ele (`kitSem[id]`, tirada à parte). Assim se confere o que foi para o lugar dele;
// - com `texto`, também a conferência de uma região de texto: o painel mostra ali essa frase, com o fundo e a tinta do kit (ou a
//   `tinta` declarada). Assim uma diferença nova não se esconde embaixo da que espera resposta;
// - ou `fora_da_imagem: true` e `ajuste`: a diferença não aparece na captura, e o ajuste com esse id a compensa no kit;
// - ou `no_kit_ajustado: true` e `ajuste`: a frase é desenhada num canvas, onde o texto não pode ser lido. O ajuste a escreve no kit, e a
//   imagem inteira é comparada, a 0 px. Só falta a decisão.
// `so`: além delas, nada falta explicar.
export function esperaDoDono(r, pendentes, produto, ajustes = [], kitSem = {}, kitDele = null, textos = {}) {
  if (!pendentes.length || !r.mapa) return null
  const { largura } = produto
  const erros = []
  const partes = pendentes.flatMap((p) => {
    if (p.fora_da_imagem || p.no_kit_ajustado) {
      if (!ajustes.some((a) => a.id === p.ajuste)) erros.push(`pendência ${p.id}: ${p.fora_da_imagem ? 'fora da imagem, e ' : ''}sem o ajuste ${p.ajuste}`)
      return []
    }
    const caixas = (p.caixas ?? [[p.x, p.y, p.w, p.h]]).map(([x, y, w, h]) => ({ x, y, w, h }))
    return caixas.map((c) => ({ ...c, id: p.id, sem: p.sem, n: 0 }))
  })
  let dentroDelas = 0
  r.mapa.forEach((v, p) => {
    if (v !== 1) return
    const aqui = partes.find((c) => dentro(c, p % largura, Math.floor(p / largura)))
    if (aqui) { dentroDelas++; aqui.n++ }
  })
  for (const p of pendentes.filter((x) => x.texto !== undefined)) {
    const errada = conferirRegiao(p, produto, kitDele, textos[p.id])
    if (errada) erros.push(`pendência ${p.id}: ${errada}`)
  }
  for (const c of partes) {
    if (!c.n) erros.push(`pendência sem diferença: ${c.id} (${c.x},${c.y})`)
    if (!c.sem) continue
    const kit = kitSem[c.id]
    if (kit?.largura !== largura || kit.altura !== produto.altura) { erros.push(`pendência ${c.id}: falta a captura do kit sem ${c.sem}`); continue }
    let outro = 0
    for (let y = c.y; y < c.y + c.h; y++) for (let x = c.x; x < c.x + c.w; x++) if (!iguais(produto, (y * largura + x) * 3, kit, (y * largura + x) * 3)) outro++
    if (outro) erros.push(`pendência ${c.id}: ${outro} pixels não são os do kit sem ${c.sem}`)
  }
  const outros = r.erros.filter((e) => !/^\d+ pixels diferentes fora das regiões explicadas$/.test(e))
  const resto = r.fora - dentroDelas
  return { pixels: dentroDelas, resto, outros: outros.length, so: !resto && !erros.length && !outros.length, erros, itens: pendentes.map((p) => ({ id: p.id, pixels: partes.reduce((n, c) => n + (c.id === p.id ? c.n : 0), 0) })) }
}

// kit | produto
export function ladoALado(kit, produto) {
  const altura = Math.max(kit.altura, produto.altura)
  const largura = kit.largura + produto.largura
  const px = Buffer.alloc(largura * altura * 3, 255)
  const colar = (img, dx) => {
    for (let y = 0; y < img.altura; y++) img.px.copy(px, (y * largura + dx) * 3, y * img.largura * 3, (y + 1) * img.largura * 3)
  }
  colar(kit, 0)
  colar(produto, kit.largura)
  return { largura, altura, px }
}

// Produto esmaecido; vermelho = fora das regiões; azul = diferença explicada; contorno das regiões em laranja.
export function desenharDiff(produto, { mapa }, regioes = []) {
  const { largura, altura } = produto
  const px = Buffer.alloc(produto.px.length)
  for (let i = 0; i < px.length; i++) px[i] = 255 - ((255 - produto.px[i]) >> 2)
  const pintar = (p, cor) => { for (let k = 0; k < 3; k++) px[p * 3 + k] = cor[k] }
  for (const r of regioes) {
    for (let x = r.x; x < r.x + r.w; x++) { pintar(r.y * largura + x, [230, 130, 0]); pintar((r.y + r.h - 1) * largura + x, [230, 130, 0]) }
    for (let y = r.y; y < r.y + r.h; y++) { pintar(y * largura + r.x, [230, 130, 0]); pintar(y * largura + r.x + r.w - 1, [230, 130, 0]) }
  }
  mapa?.forEach((v, p) => { if (v) pintar(p, v === 1 ? [255, 0, 60] : [30, 90, 230]) })
  return { largura, altura, px }
}
