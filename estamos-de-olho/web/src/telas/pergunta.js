import { no } from '../dom.js'
import { responderPergunta, dispensarPergunta } from '../api.js'
import { obterPosicao } from '../geo.js'
import { urlIcone } from '../icones.js'
import { ErroApp, mensagemDe } from '../erros.js'
import { textoPergunta, TEXTO_OBRIGADO, podeTentarDeNovo } from '../pergunta.js'

const FECHA_APOS_MS = 3000
const RESPOSTAS = [
  { valor: 'sim', rotulo: 'Sim' },
  { valor: 'nao', rotulo: 'Não', secundario: true },
  { valor: 'nao_sei', rotulo: 'Não sei', secundario: true },
]

// Cartão de pergunta (sorteio) no rodapé do mapa. Devolve a função que o fecha.
export function abrirPergunta(raiz, pergunta, { aoResponder = () => {} } = {}) {
  const anterior = document.activeElement
  let aberto = true
  let emVoo = false
  let respondida = false
  let encerrada = false // erro terminal: a pergunta não vale mais
  let timer = null

  const folha = no('section', 'folha pergunta')
  folha.setAttribute('role', 'dialog')
  folha.setAttribute('aria-labelledby', 'pergunta-titulo')
  const alca = no('div', 'folha-alca')
  alca.append(no('span', 'folha-alca-barra'))
  const x = no('button', 'folha-x secundario', '✕')
  x.type = 'button'
  x.setAttribute('aria-label', 'Fechar')
  const corpo = no('div', 'folha-corpo')

  const topo = no('div', 'folha-topo')
  const img = no('img', 'folha-icone')
  img.src = urlIcone(pergunta.categoria)
  img.alt = ''
  img.width = 48
  img.height = 48
  const titulo = no('h2', 'folha-titulo', textoPergunta(pergunta))
  titulo.id = 'pergunta-titulo'
  titulo.tabIndex = -1
  topo.append(img, titulo)

  const acoes = no('div', 'pergunta-botoes')
  const botoes = RESPOSTAS.map((r) => {
    const b = no('button', `folha-botao${r.secundario ? ' secundario' : ''}`, r.rotulo)
    b.type = 'button'
    b.addEventListener('click', () => responder(r.valor))
    return b
  })
  acoes.append(...botoes)
  // Regiões ao vivo existem desde o início e são preenchidas depois, para o leitor de tela anunciar.
  const status = no('p', 'folha-aviso')
  status.setAttribute('role', 'status')
  const alerta = no('p', 'folha-aviso erro')
  alerta.setAttribute('role', 'alert')
  corpo.append(topo, acoes, status, alerta)
  folha.append(alca, x, corpo)
  raiz.append(folha)

  function fechar() {
    if (!aberto) return
    aberto = false
    clearTimeout(timer)
    document.removeEventListener('keydown', aoTecla)
    folha.remove()
    if (anterior && anterior.isConnected && anterior !== document.body) anterior.focus?.()
  }

  function aoTecla(e) {
    if (e.key === 'Escape') dispensar()
  }
  document.addEventListener('keydown', aoTecla)

  function dispensar() {
    if (emVoo) return
    if (!respondida && !encerrada) dispensarPergunta(pergunta.id).catch(() => {})
    fechar()
    if (respondida || encerrada) aoResponder()
  }
  x.addEventListener('click', dispensar)


  async function responder(valor) {
    if (emVoo || respondida || encerrada) return
    emVoo = true
    for (const b of botoes) b.disabled = true
    try {
      const q = await obterPosicao()
      await responderPergunta(pergunta.id, valor, q.lat, q.lng)
      if (!aberto) return
      respondida = true
      acoes.hidden = true
      alerta.textContent = ''
      status.textContent = TEXTO_OBRIGADO
      titulo.focus()
      timer = setTimeout(() => { fechar(); aoResponder() }, FECHA_APOS_MS)
    } catch (err) {
      if (!aberto) return
      const codigo = err instanceof ErroApp ? err.codigo : 'desconhecido'
      alerta.textContent = mensagemDe(codigo)
      if (podeTentarDeNovo(codigo)) {
        for (const b of botoes) b.disabled = false
        botoes[0].focus()
      } else {
        // a pergunta não vale mais: fica só a mensagem e o fechar (sem dispensar)
        encerrada = true
        acoes.hidden = true
        x.focus()
      }
    } finally {
      emVoo = false
    }
  }

  titulo.focus()
  return fechar
}
