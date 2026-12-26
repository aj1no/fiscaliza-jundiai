// Arte para Stories (§9 do MD): um PNG de 1080 x 1920 da conquista, gerado no aparelho, com a prévia
// "Sua conquista", "Salvar imagem" e "Compartilhar" (Web Share com arquivo). Porta conta/story.js do kit:
// as coordenadas, as cores, as ondas, os raios e as estrelas são as da referência. O PNG leva só o emblema,
// o nível, o nome do emblema e a marca: nada do morador. Sem upload: a imagem não sai do aparelho.
import { no } from './dom.js'
import { icone } from './icone-linha.js'

export const CORES = { menta: '#82eda6', tinta: '#03594d', papel: '#f9f8f4', ouro: '#ffda65' }
export const FONTE_TITULO = 'League Spartan Variable'
export const FONTE_TEXTO = 'Manrope Variable'

export const nomeArquivo = (codigo, nivel) => `juntos-de-olho-${codigo}-${nivel}.png`

// Desenha o Story no contexto 2D (1080 x 1920). `arte` e `logo` são imagens já decodificadas (com
// naturalWidth/naturalHeight). O logo e o nome da marca vão por último, acima de todas as camadas.
export function desenharStory(c, { nome, faixa, arte, logo }) {
  const { menta, tinta, papel, ouro } = CORES
  const caminho = (d, cor) => { c.fillStyle = cor; c.fill(new Path2D(d)) }
  const texto = (str, y, tamanho, cor = tinta, fonte = FONTE_TITULO, peso = 900, x = 540) => {
    c.font = `${peso} ${tamanho}px "${fonte}"`
    c.fillStyle = cor
    c.textAlign = 'center'
    c.fillText(str, x, y)
  }
  const estrela = (x, y, r, cor) => {
    c.save()
    c.translate(x, y)
    c.scale(r, r)
    caminho('M0 -1 Q.12 -.12 1 0 Q.12 .12 0 1 Q-.12 .12 -1 0 Q-.12 -.12 0 -1', cor)
    c.restore()
  }
  c.fillStyle = menta
  c.fillRect(0, 0, 1080, 1920)
  caminho('M0 0H1080V131Q826 221 544 147T0 183Z', '#a2f3bd')
  caminho('M0 1373 C340 1196 682 1530 1080 1321 V1920H0Z', tinta)
  caminho('M0 1820 Q217 1722 550 1817T1080 1785V1920H0Z', '#0a6959')
  for (let i = 0; i < 12; i++) {
    c.save()
    c.translate(540, 723)
    c.rotate(i * Math.PI / 6 + 0.12)
    caminho('M-17 -310L-32 -415Q0 -433 32 -415L17 -310Z', '#a5f5bf')
    c.restore()
  }
  c.fillStyle = papel
  c.beginPath()
  c.arc(540, 724, 354, 0, 2 * Math.PI)
  c.fill()
  for (const args of [[177, 470, 60, tinta], [119, 551, 25, papel], [924, 556, 69, ouro], [963, 458, 26, tinta],
    [160, 896, 70, ouro], [100, 821, 24, tinta], [914, 912, 60, tinta], [978, 852, 24, papel]]) estrela(...args)
  const lado = 648
  const larguraArte = lado * arte.naturalWidth / arte.naturalHeight
  c.drawImage(arte, 540 - larguraArte / 2, 724 - lado / 2, larguraArte, lado)
  const nivel = faixa.toLocaleUpperCase('pt-BR')
  c.font = `800 34px "${FONTE_TEXTO}"`
  const w = c.measureText(nivel).width + 108
  c.fillStyle = tinta
  c.beginPath()
  c.roundRect(540 - w / 2, 1016, w, 84, 42)
  c.fill()
  texto(nivel, 1070, 34, papel, FONTE_TEXTO, 800)
  texto('Conquistei o emblema', 1172, 40, tinta, FONTE_TEXTO, 800)
  let tamanho = 100
  do {
    c.font = `900 ${tamanho}px "${FONTE_TITULO}"`
    if (c.measureText(nome).width < 953) break
    tamanho -= 2
  } while (tamanho > 50)
  texto(nome, 1276, tamanho)
  texto('De olho em Jundiaí', 1540, 82, papel)
  texto('Viu um problema na sua rua?', 1618, 43, menta, FONTE_TEXTO, 800)
  texto('Relate com a gente!', 1679, 43, menta, FONTE_TEXTO, 800)
  estrela(540, 1438, 32, ouro)
  // A marca fica acima de todas as camadas decorativas.
  c.drawImage(logo, 273, 240, 114, 98)
  texto('Juntos de Olho', 315, 64, tinta, FONTE_TITULO, 900, 609)
}

// Carrega o SVG por fetch, fixa a altura em 1080 px (a largura segue o viewBox) e decodifica por uma URL
// de blob, revogada no fim. Qualquer falha (404, SVG inválido, decode) rejeita.
async function carregarSvg(url) {
  const img = new Image()
  const res = await fetch(url)
  if (!res.ok) throw new Error(`falha ao carregar ${url}`)
  const svg = new DOMParser().parseFromString(await res.text(), 'image/svg+xml').documentElement
  const caixa = svg.viewBox.baseVal
  svg.setAttribute('width', Math.round(1080 * caixa.width / caixa.height))
  svg.setAttribute('height', 1080)
  const blobUrl = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg)], { type: 'image/svg+xml' }))
  try {
    img.src = blobUrl
    await img.decode()
    return img
  } finally {
    URL.revokeObjectURL(blobUrl)
  }
}

export async function gerarStory({ nome, faixa, arteUrl, logoUrl = 'juntos/olho.svg' }) {
  const [arte, logo] = await Promise.all([
    carregarSvg(arteUrl), carregarSvg(logoUrl),
    document.fonts.load(`900 100px "${FONTE_TITULO}"`), document.fonts.load(`800 40px "${FONTE_TEXTO}"`),
  ])
  const canvas = document.createElement('canvas')
  canvas.width = 1080
  canvas.height = 1920
  desenharStory(canvas.getContext('2d'), { nome, faixa, arte, logo })
  return new Promise((ok, falha) => canvas.toBlob((b) => (b ? ok(b) : falha(new Error('toBlob sem imagem'))), 'image/png'))
}

// A prévia "Sua conquista" (botaoStory do kit). `origem`: quem a abriu (o foco volta para lá ao fechar).
/**
 * @param {object} p
 * @param {Function} [p.gerar] Somente para testes: troca gerarStory por um gerador falso. O app nunca passa este parâmetro.
 */
export function abrirPreviaStory({ codigo, nivel, nome, faixa, arteUrl, origem, gerar = gerarStory }) {
  const dlg = no('dialog', 'story-preview')
  dlg.setAttribute('aria-labelledby', 'story-title')
  const fechar = no('button', 'story-close', '×')
  fechar.type = 'button'
  fechar.setAttribute('aria-label', 'Fechar prévia')
  fechar.setAttribute('autofocus', '')
  const titulo = no('h2', null, 'Sua conquista')
  titulo.id = 'story-title'
  const img = no('img')
  img.hidden = true
  const msg = no('p', null, 'Preparando a imagem…')
  msg.setAttribute('role', 'status')
  const enviar = no('button', 'story-action', 'Compartilhar')
  enviar.type = 'button'
  enviar.hidden = true
  enviar.prepend(icone('share', 20))
  const salvar = no('a', 'story-action', 'Salvar imagem')
  salvar.hidden = true
  dlg.append(fechar, titulo, img, msg, enviar, salvar)

  let url
  dlg.addEventListener('close', () => {
    if (url) URL.revokeObjectURL(url)
    dlg.remove()
    if (origem?.isConnected) origem.focus({ preventScroll: true })
  }, { once: true })
  fechar.addEventListener('click', () => dlg.close())
  ;(document.getElementById('camada-conta') ?? document.body).append(dlg)
  dlg.showModal()

  ;(async () => {
    try {
      const blob = await gerar({ nome, faixa, arteUrl })
      if (!dlg.open) return
      url = URL.createObjectURL(blob)
      const arquivo = nomeArquivo(codigo, nivel)
      img.alt = `Conquistei o emblema ${nome} · ${faixa}. De olho em Jundiaí. Viu um problema na sua rua? Relate com a gente!`
      img.src = url
      img.hidden = false
      salvar.href = url
      salvar.download = arquivo
      salvar.hidden = false
      msg.textContent = 'Salve a imagem e selecione o arquivo na galeria ao criar um Story no Instagram.'
      const dados = { files: [new File([blob], arquivo, { type: 'image/png' })] }
      if (navigator.share && navigator.canShare?.(dados)) {
        msg.textContent = 'Escolha o Instagram ao compartilhar ou salve a imagem para usar nos Stories.'
        enviar.hidden = false
        enviar.addEventListener('click', async () => {
          enviar.disabled = true
          try {
            await navigator.share(dados)
          } catch (e) {
            // Cancelar o seletor não é erro.
            if (e?.name !== 'AbortError') msg.textContent = 'Não foi possível compartilhar. Salve a imagem para publicar nos Stories.'
          } finally {
            enviar.disabled = false
          }
        })
      }
    } catch {
      msg.textContent = 'Não foi possível preparar a imagem. Feche a prévia e tente novamente.'
    }
  })()
  return dlg
}
