// Cartão da pergunta sorteada, dentro da ficha do mapa da v5 (#ficha), com as classes da v5
// (.titulo, .f-icon, .actions). A lógica é a do cartão antigo: Sim, Não, Não sei e o fechar que
// dispensa. Fechar por fora (sair do mapa, guardar a pergunta) usa `fechar`, que nunca dispensa.
import { no } from '../dom.js'
import { responderPergunta, dispensarPergunta, marcarPerguntaExibida } from '../api.js'
import { obterPosicao } from '../geo.js'
import { ErroApp, mensagemDe } from '../erros.js'
import { textoPergunta, TEXTO_OBRIGADO, podeTentarDeNovo } from '../pergunta.js'
import { icon } from '../v5/lugares.js'
import { simboloDaCategoria } from '../v5/pinos.js'

const FECHA_APOS_MS = 3000
const RESPOSTAS = [
  { valor: 'sim', rotulo: 'Sim' },
  { valor: 'nao', rotulo: 'Não' },
  { valor: 'nao_sei', rotulo: 'Não sei' },
]

// Abre a pergunta em `caixa`. aoResponder: uma vez, depois de fechar, se a resposta foi gravada (ou
// houve erro terminal), por qualquer caminho: a pausa do "Obrigado" no fim, o X, ou o fechar de fora
// (guardar a pergunta, sair do mapa) no meio da pausa ou com a resposta ainda em voo.
// aoFechar: chamado uma vez, ao fechar por qualquer caminho. Devolve { fechar, dispensar, encerrada }.
export function abrirPergunta(caixa, pergunta, { aoResponder = () => {}, aoFechar = () => {}, devolverFoco = null } = {}) {
  const anterior = document.activeElement
  let aberto = true
  let emVoo = false
  let respondida = false
  let encerrada = false // erro terminal: a pergunta não vale mais
  let timer = null
  let avisada = false
  function avisarResposta() {
    if (avisada || !(respondida || encerrada)) return
    avisada = true
    aoResponder()
  }

  const simbolo = no('span', 'f-icon ' + (pergunta.tipo === 'continua' ? 'aberto' : 'pendente'))
  simbolo.append(simboloDaCategoria(pergunta.categoria))
  const x = no('button', 'icone')
  x.type = 'button'
  x.title = 'Fechar pergunta'
  x.setAttribute('aria-label', x.title)
  x.append(icon('x'))
  const topo = no('div', 'titulo')
  topo.append(simbolo, no('div', null, 'Pergunta rápida'), x)
  const titulo = no('h2', null, textoPergunta(pergunta))
  titulo.id = 'pergunta-titulo'
  titulo.tabIndex = -1

  const acoes = no('div', 'actions')
  const botoes = RESPOSTAS.map((r) => {
    const b = no('button', null, r.rotulo)
    b.type = 'button'
    b.onclick = () => responder(r.valor)
    return b
  })
  acoes.append(...botoes)
  // Regiões ao vivo existem desde o início e são preenchidas depois, para o leitor de tela anunciar.
  const status = no('p')
  status.setAttribute('role', 'status')
  const alerta = no('p', 'f-erro')
  alerta.setAttribute('role', 'alert')
  caixa.replaceChildren(topo, titulo, acoes, status, alerta)
  caixa.setAttribute('aria-labelledby', 'pergunta-titulo')
  caixa.hidden = false
  caixa.tabIndex = -1
  caixa.scrollTop = 0
  marcarPerguntaExibida(pergunta.id).catch(() => {})

  function fechar() {
    if (!aberto) return
    aberto = false
    clearTimeout(timer)
    document.removeEventListener('keydown', aoTecla)
    const tinhaFoco = caixa.contains(document.activeElement)
    caixa.removeAttribute('aria-labelledby')
    caixa.hidden = true
    caixa.replaceChildren()
    if (tinhaFoco || document.activeElement === document.body) {
      const destino = anterior && anterior.isConnected && anterior !== document.body && !caixa.contains(anterior)
        ? anterior
        : devolverFoco
      destino?.focus?.({ preventScroll: true })
    }
    aoFechar()
    avisarResposta()
  }

  function aoTecla(e) {
    if (e.key === 'Escape' && !document.querySelector('dialog[open]')) dispensar()
  }
  document.addEventListener('keydown', aoTecla)

  function dispensar() {
    if (emVoo) return
    if (!respondida && !encerrada) dispensarPergunta(pergunta.id).catch(() => {})
    fechar()
  }
  x.onclick = dispensar

  async function responder(valor) {
    if (emVoo || respondida || encerrada) return
    emVoo = true
    for (const b of botoes) b.disabled = true
    try {
      const q = await obterPosicao()
      await responderPergunta(pergunta.id, valor, q.lat, q.lng)
      respondida = true
      // Fechada por fora enquanto a resposta estava em voo: a resposta valeu, os pinos atualizam.
      if (!aberto) return avisarResposta()
      acoes.hidden = true
      alerta.textContent = ''
      status.textContent = TEXTO_OBRIGADO
      titulo.focus()
      timer = setTimeout(fechar, FECHA_APOS_MS)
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

  titulo.focus({ preventScroll: true })
  // `encerrada`: respondida, em resposta ou sem valor; não vale guardar para depois.
  return { fechar, dispensar, encerrada: () => emVoo || respondida || encerrada }
}
