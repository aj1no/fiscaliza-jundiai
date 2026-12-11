import { no } from '../dom.js'
import { CANAIS } from '../canais.js'
import { detalheProblema } from '../api.js'
import { obterPosicao } from '../geo.js'
import { montarMensagem, textoCompleto, separarTexto, linkEmail, linkWhatsApp } from '../mensagem.js'

function botaoLink(rotulo, href, secundario) {
  const a = no('a', secundario ? 'btn secundario' : 'btn', rotulo)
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
    no('h2', null, 'Passo 1: abra um pedido no 156'),
    no('p', null, 'Anote o número do protocolo.'),
    botaoLink('📞 Ligar para o 156', CANAIS.telefone156.href),
    botaoLink('💬 WhatsApp da prefeitura', `https://wa.me/${CANAIS.whatsapp.numero}`, true),
    botaoLink('🌐 Abrir pelo site (e-156)', CANAIS.e156.href, true),
    no('p', 'eagora-nota', `156: ${CANAIS.telefone156.horario}. WhatsApp: ${CANAIS.whatsapp.horario}.`),
  )
  const p2 = no('div', 'eagora-passo')
  p2.append(
    no('h2', null, 'Passo 2: não resolveram?'),
    no('p', null, 'Escreva para a Ouvidoria e informe o número do protocolo.'),
    botaoLink('✉️ Escrever para a Ouvidoria', linkEmail({ assunto: '', corpo: '' })),
  )
  const pe = no('div', 'eagora-pe')
  pe.append(
    botaoLink(`📞 ${CANAIS.dae.rotulo}: ${CANAIS.dae.telefone} (${CANAIS.dae.horario})`, CANAIS.dae.href, true),
    botaoLink(`📞 ${CANAIS.cpfl.rotulo}: ${CANAIS.cpfl.telefone}`, CANAIS.cpfl.href, true),
  )
  return [p1, p2, pe]
}

function blocoMensagem(d, id) {
  const sec = no('div', 'eagora-mensagem')
  const urlProblema = `${location.origin}/#/p/${encodeURIComponent(id)}`
  const ta = no('textarea', 'eagora-texto')
  ta.value = textoCompleto(montarMensagem(d, { urlProblema }))
  ta.rows = 14
  ta.id = 'eagora-texto'
  const rotulo = no('label', null, 'Mensagem pronta')
  rotulo.htmlFor = ta.id
  const email = no('a', 'btn', '✉️ Abrir no meu e-mail')
  const zap = no('a', 'btn secundario', '💬 Mandar pelo WhatsApp')
  zap.target = '_blank'
  zap.rel = 'noopener noreferrer'
  const atualizar = () => {
    email.href = linkEmail(separarTexto(ta.value))
    zap.href = linkWhatsApp(ta.value)
  }
  atualizar()
  ta.addEventListener('input', atualizar)
  const copiar = no('button', 'secundario', '📋 Copiar a mensagem')
  copiar.type = 'button'
  const aviso = no('p', 'eagora-aviso')
  aviso.setAttribute('role', 'status')
  copiar.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(ta.value)
      aviso.textContent = 'Mensagem copiada.'
    } catch {
      ta.select()
      aviso.textContent = 'Não foi possível copiar. Selecione o texto e copie.'
    }
  })
  sec.append(rotulo, ta, email, copiar, zap, aviso)
  return sec
}

export function montar(el, params = {}) {
  let ativo = true
  const raiz = no('section', 'eagora')
  raiz.append(
    no('h1', null, 'Relatou. E agora?'),
  )
  const frase = no('p', 'eagora-frase', 'O Estamos de olho mostra o problema para a cidade, mas ')
  frase.append(no('strong', null, 'não é a prefeitura'), '.')
  raiz.append(frase)
  const lugarMensagem = no('div')
  raiz.append(lugarMensagem, ...passos())
  el.replaceChildren(raiz)

  if (params.id) {
    lugarMensagem.append(no('p', null, 'Carregando…'))
    // Quem está no local recebe o ponto exato; sem posição a tempo, segue com o aproximado.
    posicaoRapida()
      .then((pos) => detalheProblema(params.id, pos))
      .then((d) => { if (ativo) lugarMensagem.replaceChildren(blocoMensagem(d, params.id)) })
      .catch(() => {
        if (!ativo) return
        const erro = no('p', 'erro', 'Não foi possível carregar este problema.')
        erro.setAttribute('role', 'alert')
        lugarMensagem.replaceChildren(erro)
      })
  }
  return () => { ativo = false }
}
