// Onde cada bloco do relatório fica (kit: data() em relatorios.js): funções puras, sem canvas. As alturas e a quebra são as do kit;
// a tabela de bairros passa de uma página para a outra (D23), e o topo cresce com filtros ou observação longos, em vez de cortar.
export const TOPO = 120 // primeiro bloco das páginas seguintes
export const FIM = 1060
const LINHA = 20 // do texto corrido
const LINHA_DO_BAIRRO = 24
const ALTURAS = { map: 400, trend: 260, categories: 308, compare: 249, hours: 380 }
const MINIMO_DE_LINHAS = 6 // menos que isso no pé da página não vale começar a tabela

export const alturaDosBairros = (n) => 93 + LINHA_DO_BAIRRO * n
const cabem = (y) => Math.floor((FIM - y - alturaDosBairros(0)) / LINHA_DO_BAIRRO)

// linhasDoEscopo, linhasDaNota: já quebradas na largura da folha. bairros, categorias: quantas linhas tem cada tabela.
// → { paginas: [[{ tipo, y, de, ate, continua }]], desce, yNota, alturaDaNota }. de, ate e continua: só na tabela de bairros.
export function paginar({ blocos, indicadores, linhasDoEscopo = 1, linhasDaNota = 0, notaDosIndicadores = false, notaDaComparacao = false, bairros = 0, categorias = 0 }) {
  const paginas = [[]]
  const desce = LINHA * Math.max(0, linhasDoEscopo - 2)
  let y = (indicadores ? 382 + (notaDosIndicadores ? 24 : 0) : 255) + desce
  const yNota = y
  const alturaDaNota = 97 + LINHA * Math.max(0, linhasDaNota - 4)
  if (linhasDaNota) y += alturaDaNota + 13
  const virar = () => { paginas.push([]); y = TOPO }
  const por = (bloco, altura) => { paginas.at(-1).push({ ...bloco, y }); y += altura }

  for (const tipo of blocos) {
    if (tipo === 'districts') {
      const inteira = y + alturaDosBairros(bairros) <= FIM
      const cabeNumaPagina = bairros <= cabem(TOPO)
      if (!inteira && (cabem(y) < MINIMO_DE_LINHAS || (cabeNumaPagina && paginas.at(-1).length))) virar()
      let de = 0
      do {
        if (de) virar()
        const ate = Math.min(bairros, de + cabem(y))
        por({ tipo, de, ate, continua: de > 0 }, alturaDosBairros(ate - de))
        de = ate
      } while (de < bairros)
      continue
    }
    const altura = tipo === 'categories' ? Math.max(ALTURAS.categories, 74 + 26 * categorias) : ALTURAS[tipo] + (tipo === 'compare' && notaDaComparacao ? 18 : 0)
    if (y + altura > FIM && y > TOPO) virar()
    por({ tipo }, altura)
  }
  return { paginas, desce, yNota, alturaDaNota }
}

// O texto em linhas de até `largura`. Quebra entre palavras; no meio, só a palavra que não cabe sozinha.
export function quebrarLinhas(texto, largura, medir) {
  const linhas = []
  for (const paragrafo of texto.trim().split(/\r?\n/)) {
    let linha = ''
    for (const palavra of paragrafo.split(/[ \t]+/).filter(Boolean)) {
      if (linha && medir(linha + ' ' + palavra) <= largura) { linha += ' ' + palavra; continue }
      if (linha) linhas.push(linha)
      linha = ''
      for (const letra of palavra) {
        if (linha && medir(linha + letra) > largura) { linhas.push(linha); linha = '' }
        linha += letra
      }
    }
    if (linha) linhas.push(linha)
  }
  return linhas
}

// O título no maior tamanho em que cabe: numa linha, de `tamanho` até `minimo`; depois em duas, a partir de `emDuas`.
// medir(texto, tamanho). → { tamanho, linhas }
export function ajustarTitulo(texto, { tamanho, minimo, emDuas, largura, medir }) {
  for (let t = tamanho; t >= minimo; t--) if (medir(texto, t) <= largura) return { tamanho: t, linhas: [texto] }
  for (let t = emDuas; ; t--) {
    const linhas = quebrarLinhas(texto, largura, (x) => medir(x, t))
    if (linhas.length <= 2 || t <= 8) return { tamanho: t, linhas }
  }
}
