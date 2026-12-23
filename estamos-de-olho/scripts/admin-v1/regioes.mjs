// Comparação de uma captura do produto com a do kit: tolerância zero fora das regiões explicadas.
// Uma região é { id, motivo, x, y, w, h } no produto, com um de dois sentidos:
// - livre (só o retângulo): o conteúdo tem de ser outro (um nome, um e-mail). Tem teto de tamanho, para
//   nenhuma região cobrir um painel;
// - com `do_kit: [x, y]`: o mesmo desenho, em outro lugar. O retângulo do produto tem de ser igual, pixel a
//   pixel, ao retângulo do mesmo tamanho que começa em [x, y] no kit. Não há nada livre nela, e por isso
//   ela não tem teto. Com `curva: true`, até TETO_CURVA pixels podem ficar a 1/255 por canal: o Edge desenha
//   a mesma curva com arredondamento diferente em outra altura. São contados à parte (`curva`).
// O navegador oscila em pixels de curva de uma carga para outra, também no kit. Por isso cada lado pode trazer
// várias capturas da mesma tela: um pixel só vale como igual se a cor exata apareceu nos dois lados. Os que
// diferem na captura principal e batem numa repetição são contados à parte (`oscilam`).
// Região sem nenhum pixel diferente reprova: explicação que não explica nada tem de sair.
export const TETO_REGIAO = 1.5 // % da imagem que uma região livre pode ocupar
export const TETO_CURVA = 12 // pixels a 1/255 numa região deslocada com `curva`
export const TETO_TOTAL = 6 // % da imagem que as regiões livres de uma tela podem somar

const dentro = (r, x, y) => x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h
const iguais = (a, i, b, j) => a.px[i] === b.px[j] && a.px[i + 1] === b.px[j + 1] && a.px[i + 2] === b.px[j + 2]
const vizinhos = (a, i, b, j) => [0, 1, 2].every((k) => Math.abs(a.px[i + k] - b.px[j + k]) <= 1)
const lista = (x) => (Array.isArray(x) ? x : [x])

// `produtos` e `kits`: uma imagem ou uma lista (a primeira é a captura principal; as outras, repetições).
export function comparar(produtos, kits, regioes = []) {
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
  const area = largura * altura
  let livres = 0
  for (const r of regioes) {
    if (!r.id || !r.motivo) erros.push(`região sem id ou motivo: ${JSON.stringify(r)}`)
    const cabe = (x, y) => x >= 0 && y >= 0 && x + r.w <= largura && y + r.h <= altura
    if (![r.x, r.y, r.w, r.h].every(Number.isInteger) || r.w < 1 || r.h < 1 || !cabe(r.x, r.y) || (r.do_kit && !cabe(...r.do_kit))) {
      erros.push(`região fora da imagem: ${r.id}`)
      continue
    }
    if (r.do_kit) continue
    const pct = (100 * r.w * r.h) / area
    livres += pct
    if (pct > TETO_REGIAO) erros.push(`região grande demais: ${r.id} ocupa ${pct.toFixed(2)}% (teto ${TETO_REGIAO}%)`)
  }
  if (livres > TETO_TOTAL) erros.push(`regiões livres somam ${livres.toFixed(2)}% (teto ${TETO_TOTAL}%)`)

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
        const igual = batem(p * 3, q * 3)
        const curva = !igual && movida.curva && (curvas.get(movida) ?? 0) < TETO_CURVA && vizinhos(produto, p * 3, kit, q * 3)
        if (curva) curvas.set(movida, (curvas.get(movida) ?? 0) + 1)
        if (!igual && !curva) { fora++; mapa[p] = 1 } else if (difere) { usos.set(movida, usos.get(movida) + 1); mapa[p] = 2 }
        continue
      }
      if (difere && !batem(p * 3, p * 3)) { fora++; mapa[p] = 1 }
    }
  }
  for (const [r, n] of usos) if (!n) erros.push(`região sem diferença nenhuma: ${r.id}`)
  if (fora) erros.push(`${fora} pixels diferentes fora das regiões explicadas`)
  const pct = (n) => (100 * n) / area
  return {
    ok: !erros.length, erros, total, fora, oscilam, curva: [...curvas.values()].reduce((a, b) => a + b, 0), pct_total: pct(total), pct_fora: pct(fora), pct_livre: livres,
    regioes: [...usos].map(([r, n]) => ({ id: r.id, tipo: r.do_kit ? 'deslocada' : 'livre', pixels: n })), mapa,
  }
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
