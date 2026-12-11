import { no } from '../dom.js'
import { detalheProblema, euTambemVi } from '../api.js'
import { categoria } from '../categorias.js'
import { urlIcone } from '../icones.js'
import { blocoSituacao, textoLugar } from '../situacao.js'
import { estadoCartao } from '../cartao-estado.js'
import { ErroApp, mensagemDe, ehSucessoEquivalente } from '../erros.js'
import { sessaoAtual } from '../sessao.js'

const ARRASTO_FECHAR_PX = 60
let fecharAtual = null

function cabecalho(cat, titulo) {
  const topo = no('div', 'folha-topo')
  const img = no('img', 'folha-icone')
  img.src = urlIcone(cat)
  img.alt = ''
  img.width = 48
  img.height = 48
  topo.append(img, no('h2', 'folha-titulo', titulo))
  return topo
}

// Abre o cartão do pino sobre `raiz`. Devolve a função que o fecha.
export function abrirCartao(raiz, p, { pos = null } = {}) {
  if (fecharAtual) fecharAtual()
  const rotulo = categoria(p.categoria).rotulo
  const anterior = document.activeElement
  let aberto = true
  let seq = 0
  let estado = { carregando: true, erro: null, detalhe: null }
  let mensagem = null

  const fundo = no('div', 'folha-fundo')
  const folha = no('section', 'folha')
  folha.setAttribute('role', 'dialog')
  folha.setAttribute('aria-modal', 'true')
  folha.setAttribute('aria-label', rotulo)
  const alca = no('div', 'folha-alca')
  alca.append(no('span', 'folha-alca-barra'))
  const x = no('button', 'folha-x secundario', '✕')
  x.type = 'button'
  x.setAttribute('aria-label', 'Fechar')
  const corpo = no('div', 'folha-corpo')
  folha.append(alca, x, corpo)
  raiz.append(fundo, folha)
  // Isola o fundo: o que estava na tela antes do cartão não recebe foco nem leitor de tela.
  const isolados = [...raiz.children].filter((c) => c !== fundo && c !== folha && !c.inert)
  for (const c of isolados) c.inert = true

  // Entrada de histórico própria (sem mudar o hash) para o botão voltar fechar o cartão.
  const hashAoAbrir = window.location.hash
  history.pushState({ cartao: true }, '')
  let entradaViva = true

  function aoVoltar() {
    entradaViva = false // o navegador já tirou a entrada
    fechar()
  }
  window.addEventListener('popstate', aoVoltar)

  function fechar() {
    if (!aberto) return
    aberto = false
    seq++
    document.removeEventListener('keydown', aoTecla)
    window.removeEventListener('popstate', aoVoltar)
    // Se a pessoa seguiu para outra rota, não desfaz a navegação.
    if (entradaViva && history.state?.cartao === true && window.location.hash === hashAoAbrir) history.back()
    entradaViva = false
    fundo.remove()
    folha.remove()
    for (const c of isolados) c.inert = false
    if (fecharAtual === fechar) fecharAtual = null
    // Devolve o foco ao pino; se o mapa o redesenhou, ao próprio mapa.
    const destino = anterior && anterior.isConnected && anterior !== document.body
      ? anterior
      : raiz.querySelector('.mapa-leaflet')
    destino?.focus?.()
  }
  fecharAtual = fechar

  // Tab fica dentro do cartão (o topo e as abas, fora do inert, também não recebem o foco).
  function aoTecla(e) {
    if (e.key === 'Escape') { fechar(); return }
    if (e.key !== 'Tab') return
    const foco = [...folha.querySelectorAll('a[href], button:not([disabled])')]
    if (!foco.length) return
    const primeiro = foco[0]
    const ultimo = foco[foco.length - 1]
    const dentro = folha.contains(document.activeElement)
    if (e.shiftKey && (!dentro || document.activeElement === primeiro)) {
      e.preventDefault()
      ultimo.focus()
    } else if (!e.shiftKey && (!dentro || document.activeElement === ultimo)) {
      e.preventDefault()
      primeiro.focus()
    }
  }
  document.addEventListener('keydown', aoTecla)
  fundo.addEventListener('click', fechar)
  x.addEventListener('click', fechar)

  // Arrastar a alça para baixo fecha.
  let inicioY = null
  alca.addEventListener('pointerdown', (e) => {
    inicioY = e.clientY
    alca.setPointerCapture?.(e.pointerId)
  })
  alca.addEventListener('pointermove', (e) => {
    if (inicioY == null) return
    folha.style.transform = `translateY(${Math.max(0, e.clientY - inicioY)}px)`
  })
  const soltar = (e) => {
    if (inicioY == null) return
    const dy = e.clientY - inicioY
    inicioY = null
    folha.style.transform = ''
    if (dy > ARRASTO_FECHAR_PX) fechar()
  }
  alca.addEventListener('pointerup', soltar)
  alca.addEventListener('pointercancel', () => { inicioY = null; folha.style.transform = '' })

  async function ajudar(botao) {
    botao.disabled = true
    try {
      await euTambemVi(p.id)
      mensagem = { texto: 'Anotado. Obrigado por ajudar!', tipo: 'ok' }
    } catch (err) {
      const cod = err instanceof ErroApp ? err.codigo : 'desconhecido'
      mensagem = ehSucessoEquivalente(cod)
        ? { texto: mensagemDe(cod), tipo: 'ok' }
        : { texto: mensagemDe(cod), tipo: 'erro' }
    }
    if (aberto) carregar(false)
  }

  // O redesenho troca o botão que tinha o foco: leva o foco para o aviso do resultado.
  function focarMensagem() {
    const m = corpo.querySelector('.folha-aviso[tabindex]')
    if (m) m.focus()
  }

  function botaoPrincipal(d) {
    if (d.status !== 'aberto' && d.status !== 'pendente') return null
    if (!sessaoAtual().usuario) {
      const a = no('a', 'btn folha-botao', 'Entre na sua conta para ajudar')
      a.href = '#/eu'
      return a
    }
    const b = no('button', 'folha-botao', '👁 Eu também vi')
    b.type = 'button'
    b.addEventListener('click', () => ajudar(b))
    return b
  }

  function desenhar() {
    const est = estadoCartao(estado)
    const filhos = []
    if (est === 'carregando') {
      filhos.push(cabecalho(p.categoria, rotulo), no('p', 'folha-aviso', 'Carregando…'))
    } else if (est === 'erro') {
      const fechaErro = no('button', 'folha-botao', 'Fechar')
      fechaErro.type = 'button'
      fechaErro.addEventListener('click', fechar)
      const msg = no('p', 'folha-aviso erro', 'Não foi possível abrir este problema.')
      msg.setAttribute('role', 'alert')
      filhos.push(cabecalho(p.categoria, rotulo), msg, fechaErro)
    } else {
      const d = estado.detalhe
      const sit = blocoSituacao(d)
      const bloco = no('div', `folha-situacao sit-${sit.cor}`)
      bloco.append(no('strong', 'folha-situacao-titulo', sit.titulo), no('span', null, sit.detalhe))
      filhos.push(cabecalho(p.categoria, rotulo), bloco, no('p', 'folha-lugar', textoLugar(d)))
      if (mensagem) {
        const m = no('p', `folha-aviso ${mensagem.tipo === 'erro' ? 'erro' : ''}`, mensagem.texto)
        m.setAttribute('role', mensagem.tipo === 'erro' ? 'alert' : 'status')
        m.tabIndex = -1
        filhos.push(m)
      }
      const principal = botaoPrincipal(d)
      if (principal) filhos.push(principal)
      const tudo = no('a', 'btn secundario folha-botao', 'Ver tudo sobre o problema')
      tudo.href = `#/p/${encodeURIComponent(p.id)}`
      filhos.push(tudo)
    }
    corpo.replaceChildren(...filhos)
  }

  async function carregar(inicial = true) {
    const minha = ++seq
    if (inicial) estado = { carregando: true, erro: null, detalhe: null }
    desenhar()
    if (!inicial) focarMensagem()
    try {
      const detalhe = await detalheProblema(p.id, pos)
      if (!aberto || minha !== seq) return
      estado = { carregando: false, erro: null, detalhe }
    } catch (err) {
      if (!aberto || minha !== seq) return
      // Falha ao atualizar depois de uma ação: mantém o detalhe anterior e só mostra o aviso.
      if (!inicial && estado.detalhe) estado = { ...estado, carregando: false, erro: null }
      else estado = { carregando: false, erro: err, detalhe: null }
    }
    desenhar()
    if (!inicial) focarMensagem()
  }

  carregar()
  x.focus()
  return fechar
}
