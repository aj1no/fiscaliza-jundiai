import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { criarDocumentoFalso } from './teste/dom-falso.js'
import { CORES, FONTE_TITULO, FONTE_TEXTO, desenharStory, nomeArquivo, abrirPreviaStory } from './story.js'

// Contexto 2D falso: grava as chamadas de desenho na ordem. measureText usa 0,4 do tamanho da fonte por caractere.
function contextoFalso() {
  const chamadas = []
  const ctx = {
    canvas: { width: 1080, height: 1920 },
    font: '', fillStyle: '', textAlign: '',
    fillRect: (...a) => chamadas.push(['fillRect', ...a]),
    fill: (...a) => chamadas.push(['fill', ...a]),
    fillText: (...a) => chamadas.push(['fillText', ...a]),
    drawImage: (...a) => chamadas.push(['drawImage', ...a]),
    beginPath() {}, arc() {}, roundRect() {}, save() {}, restore() {}, translate() {}, rotate() {}, scale() {},
    measureText: (s) => ({ width: s.length * Number(/(\d+)px/.exec(ctx.font)[1]) * 0.4 }),
  }
  return { ctx, chamadas }
}
const imagem = (w, h) => ({ naturalWidth: w, naturalHeight: h })

beforeEach(() => { vi.stubGlobal('Path2D', class { constructor(d) { this.d = d } }) })
afterEach(() => { vi.unstubAllGlobals() })

describe('constantes da referência (conta/story.js)', () => {
  it('cores e fontes', () => {
    expect(CORES).toEqual({ menta: '#82eda6', tinta: '#03594d', papel: '#f9f8f4', ouro: '#ffda65' })
    expect(FONTE_TITULO).toBe('League Spartan Variable')
    expect(FONTE_TEXTO).toBe('Manrope Variable')
  })
  it('nomeArquivo', () => {
    expect(nomeArquivo('rua_limpa', 3)).toBe('juntos-de-olho-rua_limpa-3.png')
  })
})

describe('desenharStory', () => {
  const desenhar = (nome = 'Caçador de buracos', faixa = 'Nível II · Prata') => {
    const { ctx, chamadas } = contextoFalso()
    desenharStory(ctx, { nome, faixa, arte: imagem(648, 648), logo: imagem(114, 98) })
    return { ctx, chamadas }
  }
  it('o canvas é 1080 x 1920', () => {
    const { ctx } = desenhar()
    expect(ctx.canvas.width).toBe(1080)
    expect(ctx.canvas.height).toBe(1920)
  })
  it('as duas últimas operações de desenho são o logo e o nome da marca', () => {
    const { chamadas } = desenhar()
    const desenhos = chamadas.filter((c) => c[0] === 'drawImage' || c[0] === 'fillText')
    expect(desenhos.at(-2)).toEqual(['drawImage', expect.objectContaining({ naturalWidth: 114 }), 273, 240, 114, 98])
    expect(desenhos.at(-1)).toEqual(['fillText', 'Juntos de Olho', 609, 315])
    // nenhuma outra operação depois do logo
    const iLogo = chamadas.findIndex((c) => c[0] === 'drawImage' && c[2] === 273)
    expect(chamadas.slice(iLogo + 1).map((c) => c[0])).toEqual(['fillText'])
  })
  it('a arte do emblema tem 648 px de altura, centrada em (540, 724)', () => {
    const { chamadas } = desenhar()
    const d = chamadas.find((c) => c[0] === 'drawImage' && c[1].naturalWidth === 648)
    expect(d.slice(2)).toEqual([540 - 324, 724 - 324, 648, 648])
  })
  it('os textos são exatamente o conjunto da referência (sem apelido, e-mail, id ou coordenada)', () => {
    const { chamadas } = desenhar()
    const textos = new Set(chamadas.filter((c) => c[0] === 'fillText').map((c) => c[1]))
    expect(textos).toEqual(new Set(['NÍVEL II · PRATA', 'Conquistei o emblema', 'Caçador de buracos', 'De olho em Jundiaí',
      'Viu um problema na sua rua?', 'Relate com a gente!', 'Juntos de Olho']))
  })
  it('posições dos textos fixos', () => {
    const { chamadas } = desenhar()
    const pos = (t) => chamadas.find((c) => c[0] === 'fillText' && c[1] === t).slice(2)
    expect(pos('NÍVEL II · PRATA')).toEqual([540, 1070])
    expect(pos('Conquistei o emblema')).toEqual([540, 1172])
    expect(pos('Caçador de buracos')).toEqual([540, 1276])
    expect(pos('De olho em Jundiaí')).toEqual([540, 1540])
    expect(pos('Viu um problema na sua rua?')).toEqual([540, 1618])
    expect(pos('Relate com a gente!')).toEqual([540, 1679])
  })
  it('conquista única em maiúsculas pt-BR', () => {
    const { chamadas } = desenhar('Primeiro relato', 'Conquista única')
    expect(chamadas.some((c) => c[0] === 'fillText' && c[1] === 'CONQUISTA ÚNICA')).toBe(true)
  })
  it('nome de 40 caracteres cai abaixo de 100 px e cabe em 953 px', () => {
    const nome = 'A'.repeat(40)
    const { ctx, chamadas } = contextoFalso()
    const fontes = []
    const original = ctx.measureText
    ctx.measureText = (s) => { fontes.push(ctx.font); return original(s) }
    desenharStory(ctx, { nome, faixa: 'Nível I · Menta', arte: imagem(648, 648), logo: imagem(114, 98) })
    const tamanho = (f) => Number(/(\d+)px/.exec(f)[1])
    const usado = chamadas.find((c) => c[0] === 'fillText' && c[1] === nome)
    expect(usado).toBeTruthy()
    // a última medida do nome (a que coube) é menor que 100 px, par, e a largura medida é < 953
    const medidasDoNome = fontes.filter((f) => f.startsWith('900') && f.includes(FONTE_TITULO))
    const ultima = tamanho(medidasDoNome.at(-1))
    expect(ultima).toBeLessThan(100)
    expect(ultima % 2).toBe(0)
    expect(nome.length * ultima * 0.4).toBeLessThan(953)
    expect(ultima).toBeGreaterThanOrEqual(50)
  })
  it('nome curto fica em 100 px', () => {
    const { ctx, chamadas } = contextoFalso()
    const fontes = []
    const original = ctx.measureText
    ctx.measureText = (s) => { fontes.push(ctx.font); return original(s) }
    desenharStory(ctx, { nome: 'Rua limpa', faixa: 'Nível III · Ouro', arte: imagem(648, 648), logo: imagem(114, 98) })
    expect(fontes.filter((f) => f.startsWith('900')).at(-1)).toContain('100px')
    expect(chamadas.length).toBeGreaterThan(10)
  })
})

// ----- a prévia (DOM falso) -----
function montarCenario({ share, canShare, gerar } = {}) {
  const doc = criarDocumentoFalso()
  vi.stubGlobal('document', doc)
  const camada = doc.createElement('div')
  camada.id = 'camada-conta'
  doc.body.append(camada)
  const urls = { criadas: 0, revogadas: 0 }
  vi.stubGlobal('URL', { createObjectURL: () => `blob:${++urls.criadas}`, revokeObjectURL: () => { urls.revogadas++ } })
  vi.stubGlobal('File', class { constructor(partes, nome, opcoes) { this.name = nome; this.type = opcoes.type } })
  vi.stubGlobal('navigator', { ...(share ? { share } : {}), ...(canShare ? { canShare } : {}) })
  const origem = doc.createElement('button')
  doc.body.append(origem)
  const dados = { codigo: 'cacador_buracos', nivel: 2, nome: 'Caçador de buracos', faixa: 'Nível II · Prata', arteUrl: 'juntos/emblemas/niveis/cacador_buracos-2.svg', origem }
  const abrir = (extra = {}) => abrirPreviaStory({ ...dados, gerar: gerar ?? (async () => ({ size: 1 })), ...extra })
  return { doc, camada, urls, origem, abrir }
}
const status = (d) => d.querySelector('p').textContent
const pronto = (d) => vi.waitFor(() => expect(d.querySelector('img').hidden).toBe(false))

describe('abrirPreviaStory', () => {
  it('monta o diálogo da referência e começa em "Preparando a imagem…"', () => {
    const c = montarCenario({ gerar: () => new Promise(() => {}) })
    const d = c.abrir()
    expect(d.tagName).toBe('DIALOG')
    expect(d.className).toBe('story-preview')
    expect(d.open).toBe(true)
    expect(d.getAttribute('aria-labelledby')).toBe('story-title')
    expect(d.parent).toBe(c.camada)
    expect(d.querySelector('h2').textContent).toBe('Sua conquista')
    const fechar = d.querySelector('button.story-close')
    expect(fechar.getAttribute('aria-label')).toBe('Fechar prévia')
    expect(d.querySelector('p').getAttribute('role')).toBe('status')
    expect(status(d)).toBe('Preparando a imagem…')
    expect(d.querySelector('img').hidden).toBe(true)
    expect(d.querySelector('a').hidden).toBe(true)
  })
  it('com a imagem pronta: alt da referência, "Salvar imagem" com download, mensagem da galeria; sem Web Share o botão fica oculto', async () => {
    const c = montarCenario()
    const d = c.abrir()
    await pronto(d)
    const img = d.querySelector('img')
    expect(img.alt).toBe('Conquistei o emblema Caçador de buracos · Nível II · Prata. De olho em Jundiaí. Viu um problema na sua rua? Relate com a gente!')
    const salvar = d.querySelector('a')
    expect(salvar.hidden).toBe(false)
    expect(salvar.download).toBe('juntos-de-olho-cacador_buracos-2.png')
    expect(salvar.href).toBe(img.src)
    expect(salvar.textContent).toBe('Salvar imagem')
    expect(status(d)).toBe('Salve a imagem e selecione o arquivo na galeria ao criar um Story no Instagram.')
    const compartilhar = d.querySelectorAll('button').find((b) => b.className === 'story-action')
    expect(compartilhar.hidden).toBe(true)
  })
  it('com suporte (canShare({files})): o botão aparece e share recebe 1 arquivo image/png', async () => {
    const share = vi.fn(async () => {})
    const canShare = vi.fn(() => true)
    const c = montarCenario({ share, canShare })
    const d = c.abrir()
    await pronto(d)
    const botao = d.querySelector('button.story-action')
    expect(botao.hidden).toBe(false)
    expect(botao.textContent).toBe('Compartilhar')
    expect(status(d)).toBe('Escolha o Instagram ao compartilhar ou salve a imagem para usar nos Stories.')
    expect(canShare).toHaveBeenCalledWith({ files: [expect.objectContaining({ type: 'image/png' })] })
    botao.click()
    await vi.waitFor(() => expect(share).toHaveBeenCalledTimes(1))
    const arg = share.mock.calls[0][0]
    expect(arg.files).toHaveLength(1)
    expect(arg.files[0].type).toBe('image/png')
    expect(arg.files[0].name).toBe('juntos-de-olho-cacador_buracos-2.png')
    await vi.waitFor(() => expect(botao.disabled).toBe(false))
  })
  it('canShare ausente ou falso: cai no download (botão oculto)', async () => {
    const c = montarCenario({ share: vi.fn() })
    const d = c.abrir()
    await pronto(d)
    expect(d.querySelector('button.story-action').hidden).toBe(true)
    const c2 = montarCenario({ share: vi.fn(), canShare: () => false })
    const d2 = c2.abrir()
    await pronto(d2)
    expect(d2.querySelector('button.story-action').hidden).toBe(true)
  })
  it('AbortError (a pessoa cancelou) não é erro: a mensagem não muda', async () => {
    const share = vi.fn(async () => { throw Object.assign(new Error('x'), { name: 'AbortError' }) })
    const c = montarCenario({ share, canShare: () => true })
    const d = c.abrir()
    await pronto(d)
    const antes = status(d)
    d.querySelector('button.story-action').click()
    await vi.waitFor(() => expect(share).toHaveBeenCalled())
    await vi.waitFor(() => expect(d.querySelector('button.story-action').disabled).toBe(false))
    expect(status(d)).toBe(antes)
  })
  it('outra falha do share: mensagem de erro da referência', async () => {
    const share = vi.fn(async () => { throw new Error('boom') })
    const c = montarCenario({ share, canShare: () => true })
    const d = c.abrir()
    await pronto(d)
    d.querySelector('button.story-action').click()
    await vi.waitFor(() => expect(status(d)).toBe('Não foi possível compartilhar. Salve a imagem para publicar nos Stories.'))
  })
  it('falha ao gerar a imagem: mensagem da referência e nada de URL', async () => {
    const c = montarCenario({ gerar: async () => { throw new Error('404') } })
    const d = c.abrir()
    await vi.waitFor(() => expect(status(d)).toBe('Não foi possível preparar a imagem. Feche a prévia e tente novamente.'))
    expect(d.querySelector('img').hidden).toBe(true)
    expect(c.urls.criadas).toBe(0)
  })
  it('fechar revoga a URL, remove o diálogo e devolve o foco à origem', async () => {
    const c = montarCenario()
    const d = c.abrir()
    await pronto(d)
    d.querySelector('button.story-close').click()
    expect(d.open).toBe(false)
    await Promise.resolve() // o evento close chega numa tarefa enfileirada
    expect(d.isConnected).toBe(false)
    expect(c.urls.revogadas).toBe(c.urls.criadas)
    expect(c.doc.activeElement).toBe(c.origem)
  })
  it('fechar antes de a imagem ficar pronta não cria URL', async () => {
    let soltar
    const c = montarCenario({ gerar: () => new Promise((r) => { soltar = r }) })
    const d = c.abrir()
    d.close()
    soltar({})
    await Promise.resolve()
    await Promise.resolve()
    expect(c.urls.criadas).toBe(0)
    expect(c.camada.children).toHaveLength(0)
  })
  it('abrir e fechar 10 vezes: 0 diálogos e tantos revokeObjectURL quantos createObjectURL', async () => {
    const c = montarCenario()
    for (let i = 0; i < 10; i++) {
      const d = c.abrir()
      await pronto(d)
      c.doc.teclarEscape()
      await Promise.resolve()
    }
    expect(c.camada.querySelectorAll('dialog.story-preview')).toHaveLength(0)
    expect(c.urls.criadas).toBe(10)
    expect(c.urls.revogadas).toBe(10)
  })
})
