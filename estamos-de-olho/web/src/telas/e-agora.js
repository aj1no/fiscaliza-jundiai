import { Phone, MessageCircle, Mail, Globe, Copy } from 'lucide'
import { desenho } from '../v5/simbolos.js'
import { no } from '../dom.js'
import { CANAIS } from '../canais.js'
import { detalheProblema } from '../api.js'
import { obterPosicao } from '../geo.js'
import { montarMensagem, textoCompleto, separarTexto, linkEmail, linkWhatsApp, deveTrocarTexto, temCampoVazio, TXT_NAO_CARREGA } from '../mensagem.js'

function botaoLink(icone, rotulo, href, secundario) {
  const a = no('a', secundario ? 'btn secundario' : 'btn', rotulo)
  a.prepend(desenho(icone))
  a.href = href
  if (href.startsWith('http')) { a.target = '_blank'; a.rel = 'noopener noreferrer' }
  return a
}

const ESPERA_POSICAO_MS = 4000

// Posição sem travar a tela: desiste depois de alguns segundos e segue sem ela.
function posicaoRapida() {
  const limite = new Promise((resolve) => setTimeout(() => resolve(null), ESPERA_POSICAO_MS + 500))
  return Promise.race([obterPosicao({ timeoutMs: ESPERA_POSICAO_MS }).catch(() => null), limite])
}

function passos() {
  const p1 = no('div', 'eagora-passo')
  p1.append(
    no('span', 'eagora-ordem', 'Passo 1'), no('h2', null, 'Abra um pedido no 156'),
    no('p', null, 'Anote o número do protocolo.'),
    botaoLink(Phone, 'Ligar para o 156', CANAIS.telefone156.href),
    botaoLink(MessageCircle, 'WhatsApp da prefeitura', `https://wa.me/${CANAIS.whatsapp.numero}`, true),
    botaoLink(Globe, 'Abrir pelo site (e-156)', CANAIS.e156.href, true),
    no('p', 'eagora-nota', `156: ${CANAIS.telefone156.horario}. WhatsApp: ${CANAIS.whatsapp.horario}.`),
  )
  const p2 = no('div', 'eagora-passo')
  p2.append(
    no('span', 'eagora-ordem', 'Passo 2'), no('h2', null, 'Não resolveram?'),
    no('p', null, 'Escreva para a Ouvidoria e informe o número do protocolo.'),
    botaoLink(Mail, 'Escrever para a Ouvidoria', linkEmail({ assunto: '', corpo: '' })),
    notaEmail(),
  )
  const pe = no('div', 'eagora-pe')
  pe.append(
    botaoLink(Phone, `${CANAIS.dae.rotulo}: ${CANAIS.dae.telefone} (${CANAIS.dae.horario})`, CANAIS.dae.href, true),
    botaoLink(Phone, `${CANAIS.cpfl.rotulo}: ${CANAIS.cpfl.telefone}`, CANAIS.cpfl.href, true),
  )
  return [p1, p2, pe]
}

const AVISO_FIXO = 'O Juntos de Olho não envia nada à prefeitura. O pedido só existe quando você enviar e receber o número do protocolo.'
const TXT_RESOLVIDO = 'Moradores confirmaram que este problema foi resolvido. Não há pedido a fazer.'
const notaEmail = () => no('p', 'eagora-nota', `Se o e-mail não abrir, copie a mensagem e envie para ${CANAIS.ouvidoria.email}.`)
const TXT_CAMPO_VAZIO = 'A mensagem ainda tem campos [escreva aqui]. Preencha ou apague antes de enviar.'
const TXT_NAO_TROCADA = 'Você editou a mensagem, então ela não foi trocada.'

function blocoMensagem(d, id) {
  const urlProblema = `${location.origin}/#/p/${encodeURIComponent(id)}`
  const gerar = (modo) => {
    const m = montarMensagem(d, { urlProblema, modo })
    return m ? textoCompleto(m) : null
  }
  const sec = no('div', 'eagora-mensagem')
  const inicial = gerar('primeiro')
  if (inicial == null) {
    sec.append(no('p', null, TXT_RESOLVIDO), no('p', null, 'Se o problema voltou, relate de novo pelo app.'))
    return sec
  }
  let ultimoGerado = inicial
  const ta = no('textarea', 'eagora-texto')
  ta.value = inicial
  ta.rows = 14
  ta.id = 'eagora-texto'
  const rotulo = no('label', null, 'Mensagem pronta')
  rotulo.htmlFor = ta.id
  const aviso = no('p', 'eagora-aviso')
  aviso.setAttribute('role', 'status')

  const bPrimeiro = no('button', 'secundario', 'Primeiro pedido')
  const bCobrar = no('button', 'secundario', 'Cobrar um pedido')
  for (const b of [bPrimeiro, bCobrar]) b.type = 'button'
  const marcar = (modo) => {
    bPrimeiro.setAttribute('aria-pressed', String(modo === 'primeiro'))
    bCobrar.setAttribute('aria-pressed', String(modo === 'cobrar'))
  }
  marcar('primeiro')
  const email = no('a', 'btn', 'Abrir no meu e-mail (Ouvidoria)')
  const zap = no('a', 'btn secundario', 'Mandar pelo WhatsApp da prefeitura')
  zap.target = '_blank'
  zap.rel = 'noopener noreferrer'
  const atualizar = () => {
    email.href = linkEmail(separarTexto(ta.value))
    zap.href = linkWhatsApp(ta.value)
  }
  atualizar()
  ta.addEventListener('input', atualizar)
  const avisoModo = no('p', 'eagora-aviso')
  avisoModo.setAttribute('role', 'status')
  const trocar = (modo) => {
    if (deveTrocarTexto(ta.value, ultimoGerado)) {
      marcar(modo)
      ultimoGerado = gerar(modo)
      ta.value = ultimoGerado
      avisoModo.textContent = ''
      aviso.textContent = ''
      atualizar()
    } else {
      avisoModo.textContent = modo === 'cobrar'
        ? `${TXT_NAO_TROCADA} Para cobrar, acrescente o número do protocolo no texto.`
        : TXT_NAO_TROCADA
    }
  }
  const avisarCampos = () => { if (temCampoVazio(ta.value)) aviso.textContent = TXT_CAMPO_VAZIO }
  email.addEventListener('click', avisarCampos)
  zap.addEventListener('click', avisarCampos)
  bPrimeiro.addEventListener('click', () => trocar('primeiro'))
  bCobrar.addEventListener('click', () => trocar('cobrar'))
  const modos = no('div', 'eagora-modos')
  modos.append(bPrimeiro, bCobrar)

  const copiar = no('button', 'secundario', 'Copiar a mensagem')
  copiar.type = 'button'
  copiar.prepend(desenho(Copy))
  email.prepend(desenho(Mail))
  zap.prepend(desenho(MessageCircle))
  copiar.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(ta.value)
      aviso.textContent = 'Mensagem copiada.'
    } catch {
      ta.select()
      aviso.textContent = 'Não foi possível copiar. Selecione o texto e copie.'
    }
  })
  sec.append(modos, avisoModo, rotulo, ta, email, notaEmail(), copiar, zap, no('p', 'eagora-nota', AVISO_FIXO), aviso)
  return sec
}

export function montar(el, params = {}) {
  let ativo = true
  const raiz = no('section', 'eagora')
  raiz.append(
    no('h1', null, 'Relatou. E agora?'),
  )
  const frase = no('p', 'eagora-frase', 'O Juntos de Olho mostra o problema para a cidade, mas ')
  frase.append(no('strong', null, 'não é a prefeitura'), '.')
  raiz.append(frase)
  const lugarMensagem = no('div', 'eagora-modelo')
  const [primeiro, segundo, contatos] = passos()
  const canais = no('div', 'eagora-canais')
  canais.append(primeiro, segundo)
  raiz.append(lugarMensagem, canais, contatos)
  el.replaceChildren(raiz)

  if (params.id) {
    lugarMensagem.append(no('p', null, 'Carregando…'))
    // Quem está no local recebe o ponto exato; sem posição a tempo, segue com o aproximado.
    posicaoRapida()
      .then((pos) => detalheProblema(params.id, pos))
      .then((d) => { if (ativo) lugarMensagem.replaceChildren(blocoMensagem(d, params.id)) })
      .catch(() => {
        if (!ativo) return
        const erro = no('p', 'erro', TXT_NAO_CARREGA)
        erro.setAttribute('role', 'alert')
        lugarMensagem.replaceChildren(erro)
      })
  }
  return () => { ativo = false }
}
