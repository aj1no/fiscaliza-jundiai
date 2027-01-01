// A folha do relatório num canvas de 800 × 1132, com o dobro de pontos (kit: draw() em relatorios.js): a prévia, o PDF e as imagens
// do Excel são este mesmo desenho. Só escreve o que está no modelo (modelo.js), nas posições de paginas.js.
import { diaCurto, numero } from '../formato.js'
import { TONS } from './modelo.js'
import { ajustarTitulo, paginar, quebrarLinhas } from './paginas.js'

export const LARGURA = 800
export const ALTURA = 1132
const LINHAS_DA_NOTA = 12
const [TINTA, VERDE, MENTA, APAGADO, BORDA, LAVADO] = ['#073e36', '#036256', '#82eda6', '#496e65', '#d6e5df', '#ebf6ef']
const CALOR = ['#65dfb2', '#ffc554', '#eb5142']
const NOME_DO_MAPA = { districts: 'Bairros · volume', resolution: 'Bairros · resolução', points: 'Pontos de ocorrência', heat: 'Mapa de calor' }
export const FONTES = ['600 14px M', '650 15px M', '700 14px M', '800 15px M', '830 26px S', '840 26px S', '850 31px S', '880 51px S'] // para document.fonts.load

const valor = (o, chave) => {
  const v = o[chave]
  return v == null ? '—' : numero(v) + (chave === 'taxa' ? '%' : chave === 'media_dias' ? (v === 1 ? ' dia' : ' dias') : '')
}

// Um canvas só para medir, criado na primeira vez.
let regua = null
function medidor(peso, fonte) {
  regua ??= document.createElement('canvas').getContext('2d')
  return (texto, tamanho) => { regua.font = `${peso} ${tamanho}px ${fonte}`; return regua.measureText(texto).width }
}

// As linhas do topo e da observação na largura da folha, e as folhas. Só depois de as letras (FONTES) carregarem.
export function comporPaginas(m) {
  const corrido = medidor(600, 'M')
  const quebrar = (texto, largura) => quebrarLinhas(texto, largura, (t) => corrido(t, 14))
  const escopo = quebrar(m.escopo.join('\u00a0\u00a0\u00a0·\u00a0\u00a0 '), 708)
  // Muitas linhas curtas passariam do fim da folha: o texto fica inteiro, corrido.
  const comoEscrita = quebrar(m.nota, 675)
  const nota = comoEscrita.length > LINHAS_DA_NOTA ? quebrar(m.nota.replace(/\s+/g, ' '), 675) : comoEscrita
  return {
    escopo,
    nota,
    capa: ajustarTitulo(m.titulo, { tamanho: 51, minimo: 34, emDuas: 30, largura: 712, medir: medidor(880, 'S') }),
    topo: ajustarTitulo(m.titulo, { tamanho: 31, minimo: 22, emDuas: 18, largura: 705, medir: medidor(850, 'S') }),
    ...paginar({
      blocos: m.blocos, indicadores: m.indicadores, linhasDoEscopo: escopo.length, linhasDaNota: nota.length,
      notaDosIndicadores: Boolean(m.notaDosIndicadores), notaDaComparacao: Boolean(m.notaDaComparacao), bairros: m.bairros.length, categorias: m.categorias.length,
    }),
  }
}

// composicao: comporPaginas(m). mapa: { imagem, maior, fora, credito }, { falhou: true } ou nulo enquanto ele não chega. logo: <img> já carregada.
export function desenharFolha(m, composicao, indice, { mapa, logo } = {}) {
  const folha = document.createElement('canvas')
  folha.width = LARGURA * 2
  folha.height = ALTURA * 2
  const c = folha.getContext('2d')
  c.scale(2, 2)
  const caixa = (x, y, l, a, cor, raio = 0) => { c.fillStyle = cor; c.beginPath(); c.roundRect(x, y, l, a, raio); c.fill() }
  function texto(v, x, y, { tam = 15, cor = TINTA, peso = 650, lado = 'left', max = 712, fonte = 'M' } = {}) {
    c.fillStyle = cor
    c.font = `${peso} ${tam}px ${fonte}`
    c.textAlign = lado
    c.fillText(String(v), x, y, max)
  }
  const corrido = (linhas, x, y) => linhas.forEach((l, i) => texto(l, x, y + 20 * i, { tam: 14, cor: APAGADO, peso: 600 }))
  const titulo = (v, y, ao) => {
    texto(v, 44, y + 23, { tam: 26, peso: 840, max: 440, fonte: 'S' })
    if (ao) texto(ao, 756, y + 21, { tam: 14, cor: APAGADO, peso: 700, lado: 'right', max: 269 })
  }
  // Uma linha na altura do kit; duas, subindo a primeira.
  const nome = ({ tamanho, linhas }, x, y, peso, max) => linhas.forEach((l, i) => texto(l, x, y - (linhas.length - 1 - i) * (tamanho + 1), { tam: tamanho, peso, max, fonte: 'S' }))

  function capa() {
    caixa(0, 0, LARGURA, 160, MENTA)
    c.beginPath(); c.moveTo(0, 190); c.bezierCurveTo(232, 135, 461, 248, 800, 176); c.lineTo(800, 150); c.lineTo(0, 150); c.fill()
    if (logo?.naturalWidth) c.drawImage(logo, 42, 26, 42, 36)
    texto('Juntos de Olho', 91, 52, { tam: 23, peso: 850, max: 300, fonte: 'S' })
    nome(composicao.capa, 42, 121, 880, 712)
    texto(m.periodo, 44, 155, { tam: 18, peso: 780 })
    texto('Jundiaí, SP', 756, 155, { tam: 16, peso: 700, lado: 'right' })
    corrido(composicao.escopo, 44, 228)
    const y = composicao.desce
    if (m.indicadores) {
      caixa(44, y + 262, 712, 1, BORDA)
      m.medidas.slice(0, 4).forEach(([chave, rotulo], i) => {
        const x = 44 + 182 * i
        if (i) caixa(x - 15, y + 281, 1, 65, BORDA)
        texto(valor(m.atual, chave), x, y + 314, { tam: 37, cor: VERDE, peso: 850, max: 160, fonte: 'S' })
        texto(rotulo, x, y + 340, { cor: APAGADO })
      })
      if (m.notaDosIndicadores) texto(m.notaDosIndicadores, 44, y + 367, { tam: 14, cor: APAGADO, peso: 600 })
      caixa(44, y + (m.notaDosIndicadores ? 386 : 362), 712, 1, BORDA)
    }
    if (composicao.nota.length) { caixa(44, composicao.yNota, 712, composicao.alturaDaNota, LAVADO, 12); corrido(composicao.nota, 60, composicao.yNota + 24) }
  }

  const blocos = {
    map(y) {
      titulo('Distribuição territorial', y, NOME_DO_MAPA[m.modo])
      caixa(44, y + 42, 712, 280, LAVADO, 16)
      if (!mapa?.imagem) return texto(mapa?.falhou ? 'Mapa indisponível.' : 'Preparando mapa…', 400, y + 180, { tam: 18, cor: VERDE, peso: 700, lado: 'center' })
      c.save(); c.clip(); c.drawImage(mapa.imagem, 44, y + 42, 712, 280); c.restore()
      const pequeno = (v, x, o) => texto(v, x, y + 357, { tam: 14, ...o })
      if (m.modo === 'points') { caixa(44, y + 345, 12, 12, VERDE, 6); pequeno('Local de registro', 65) } else if (m.modo === 'heat' || mapa.maior) {
        const calor = m.modo === 'heat'
        const taxa = m.modo === 'resolution'
        pequeno(taxa ? '0%' : calor ? 'Disperso' : 'Menos', 44)
        ;(calor ? CALOR : TONS).forEach((cor, i) => caixa(112 + i * 30, y + 345, 28, 13, cor, 3))
        pequeno(taxa ? '100%' : calor ? 'Concentrado' : numero(mapa.maior) + (mapa.maior === 1 ? ' ocorrência' : ' ocorrências'), calor ? 212 : 270)
      }
      const credito = { tam: 13, cor: APAGADO, peso: 600, lado: 'right' }
      texto('GeoJundiaí  ·  © OpenStreetMap', 756, y + 357, credito)
      if (mapa.credito) texto(mapa.credito, 756, y + 379, credito)
      // O espaço que o crédito deixa: com duas fontes e a frase mais longa, as duas se cruzavam.
      if (mapa.fora) texto(mapa.fora, 44, y + 379, { tam: 13, cor: APAGADO, peso: 600, max: mapa.credito ? 696 - c.measureText(mapa.credito).width : 712 })
    },
    trend(y) {
      titulo('Evolução das ocorrências', y, m.passo === 1 ? 'Por dia' : `Intervalos de ${m.passo} dias`)
      const pontos = m.tendencia
      const pico = Math.max(4, Math.ceil(Math.max(...pontos.map((p) => p.atual.recebidos)) / 4) * 4)
      for (let i = 0; i <= 4; i++) {
        caixa(84, y + 56 + i * 32, 672, 1, BORDA)
        texto(numero(pico - (i * pico) / 4), 75, y + 61 + i * 32, { tam: 13, cor: APAGADO, peso: 600, lado: 'right' })
      }
      ;[['recebidos', 'Recebidas', VERDE], ['resolvidos', 'Já resolvidas', '#7650bb']].forEach(([chave, rotulo, cor], j) => {
        c.beginPath()
        pontos.forEach((p, i) => {
          const x = 111 + (616 * i) / Math.max(1, pontos.length - 1)
          c.lineTo(x, y + 184 - (p.atual[chave] / pico) * 128)
          if (!j && i % Math.ceil(pontos.length / 7) === 0) texto(diaCurto(p.de), x, y + 206, { tam: 13, cor: APAGADO, peso: 600, lado: 'center' })
        })
        c.lineWidth = 3
        c.strokeStyle = cor
        c.stroke()
        if (!j) { c.lineTo(pontos.length === 1 ? 111 : 727, y + 184); c.lineTo(111, y + 184); c.fillStyle = '#82eda64d'; c.fill() }
        if (pontos.length === 1) caixa(106, y + 179 - (pontos[0].atual[chave] / pico) * 128, 10, 10, cor, 5)
        caixa(44 + j * 130, y + 228, 23, 5, cor, 3)
        texto(rotulo, 76 + j * 130, y + 236, { tam: 14 })
      })
      if (m.notaDaTendencia) texto(m.notaDaTendencia, 756, y + 236, { tam: 13, cor: APAGADO, peso: 600, lado: 'right', max: 400 })
    },
    categories(y) {
      titulo('Tipos de problema', y, 'Ocorrências recebidas')
      const maior = m.categorias[0]?.atual.recebidos || 1
      m.categorias.forEach((v, i) => {
        const t = y + 55 + i * 26
        texto(v.nome, 44, t, { max: 196 })
        caixa(245, t - 11, 448, 11, LAVADO, 6)
        caixa(245, t - 11, (448 * v.atual.recebidos) / maior, 11, VERDE, 6)
        texto(numero(v.atual.recebidos), 756, t, { peso: 800, lado: 'right' })
      })
    },
    districts(y, { de, ate, continua }) {
      titulo('Análise por bairro' + (continua ? ' (continuação)' : ''), y, 'Situação atual das ocorrências')
      caixa(44, y + 37, 712, 33, MENTA, 7)
      const comExpiradas = m.atual.expirados > 0
      const colunas = [['recebidos', 'Recebidas'], ['abertos', 'Em aberto'], ['validacao', 'Em validação'], ['resolvidos', 'Resolvidas'], ...(comExpiradas ? [['expirados', 'Expiradas']] : []), ['taxa', 'Taxa']]
      const xs = comExpiradas ? [55, 290, 378, 488, 582, 674, 744] : [55, 307, 413, 540, 651, 744]
      const linhas = [['Bairro', ...colunas.map(([, r]) => r)], ...m.bairros.slice(de, ate).map((b) => [b.nome, ...colunas.map(([k]) => valor(b.atual, k))])]
      linhas.forEach((l, i) => {
        if (i && !(i % 2)) caixa(44, y + 47 + 24 * i, 712, 24, LAVADO)
        l.forEach((v, j) => texto(v, xs[j], y + 59 + i * 24, { tam: 14, peso: i ? 600 : 800, lado: j ? 'right' : 'left', max: j ? 100 : xs[1] - 55 - 52 }))
      })
    },
    compare(y) {
      const k = m.comparacao
      titulo('Comparação de períodos', y, k.periodo && 'Anterior · ' + k.periodo)
      if (!k.vale) return texto(k.texto, 44, y + 64)
      m.medidas.slice(0, 6).forEach(([chave, rotulo], i) => {
        const x = 44 + (i % 3) * 239
        const t = y + 40 + Math.floor(i / 3) * 98
        caixa(x, t, 230, 90, LAVADO, 10)
        texto(rotulo, x + 12, t + 23, { tam: 14 })
        texto(valor(m.atual, chave), x + 12, t + 53, { tam: 26, cor: VERDE, peso: 830, max: 205, fonte: 'S' })
        texto('Anterior   ' + valor(m.anterior, chave), x + 12, t + 76, { tam: 14, cor: APAGADO })
      })
      if (m.notaDaComparacao) texto(m.notaDaComparacao, 44, y + 248, { tam: 14, cor: APAGADO, peso: 600 })
    },
    hours(y) {
      titulo('Dias e horários', y, 'Recebidas por faixa de 3 horas')
      const pico = Math.max(1, ...m.horarios.flatMap((h) => h.valores))
      m.horarios.forEach(({ dia, valores }, i) => {
        texto(dia, 44, y + 89 + i * 39)
        valores.forEach((v, j) => {
          const x = 113 + j * 80
          const t = y + 65 + i * 39
          if (!i) texto(j * 3 + 'h', x + 38, t - 9, { tam: 14, cor: APAGADO, peso: 700, lado: 'center' })
          const nivel = Math.floor((v / pico) * 4)
          caixa(x, t, 76, 35, v ? TONS[nivel] : LAVADO, 6)
          texto(numero(v), x + 38, t + 23, { cor: nivel >= 3 ? 'white' : TINTA, peso: 800, lado: 'center' })
        })
      })
    },
  }

  caixa(0, 0, LARGURA, ALTURA, 'white')
  if (!indice) capa()
  else {
    caixa(0, 0, LARGURA, 9, MENTA)
    nome(composicao.topo, 44, 58, 850, 705)
    texto(m.periodo + '   ·   Jundiaí, SP', 44, 84, { cor: APAGADO })
    caixa(44, 100, 712, 1, BORDA)
  }
  for (const b of composicao.paginas[indice]) blocos[b.tipo](b.y, b)
  caixa(44, 1071, 712, 1, BORDA)
  texto(`Juntos de Olho   /   Fiscaliza Jundiaí   ·   Gerado em ${m.geradoEm}   ·   Recusadas não entram`, 44, 1103, { tam: 14, cor: APAGADO, max: 640 })
  if (m.notaDasExpiradas && (indice || !m.indicadores)) texto(m.notaDasExpiradas, 44, 1122, { tam: 13, cor: APAGADO, peso: 600 })
  texto(`${indice + 1}  /  ${composicao.paginas.length}`, 756, 1103, { peso: 800, lado: 'right' })
  return folha
}
