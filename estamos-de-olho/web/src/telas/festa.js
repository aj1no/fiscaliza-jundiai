// A festa de uma conquista nova (celebrar() de conta/perfil.js): palco menta com raios e confetes, o emblema,
// a faixa do nível, o título, o nome e o motivo. Fecha só por "Continuar" ou Escape (sem temporizador).
// Mora em #camada-conta (div.conta-v5 no fim do body), onde vale o CSS da página Eu; o CSS de perfil.css já
// desliga o movimento quando o sistema pede menos movimento. DOM com no() e textContent.
import { no } from '../dom.js'
import { icone } from '../icone-linha.js'
import { SELOS } from '../selos.js'
import { textoFesta } from '../comemoracao.js'
import { arte } from './emblemas-ui.js'

// item: { codigo, nivel, anterior, quantidade, variedade } (minhas_conquistas_novas).
// aoCompartilhar(item, botao): abre a prévia do Story por cima da festa; fechar a prévia (X ou Escape) devolve à festa, que segue aberta.
// Sem ele, não há o botão.
export function mostrarFesta(item, { aoCompartilhar } = {}) {
  const { titulo, faixa, motivo } = textoFesta(item)
  const origem = document.activeElement

  const dlg = no('dialog', 'festa')
  dlg.dataset.nivel = String(item.nivel)
  dlg.setAttribute('aria-labelledby', 'tituloFesta')
  dlg.setAttribute('aria-describedby', 'motivoFesta')

  const brilhos = no('div', 'brilhos')
  brilhos.setAttribute('aria-hidden', 'true')
  for (let i = 0; i < 26; i++) {
    const parte = no('i')
    const a = i * 2.4
    const r = 35 + (i % 5) * 3
    parte.style.setProperty('--dx', `${Math.round(Math.cos(a) * r)}%`)
    parte.style.setProperty('--dy', `${Math.round(Math.sin(a) * r)}%`)
    parte.style.setProperty('--ang', `${i * 31}deg`)
    parte.style.setProperty('--atraso', `${(i % 7) * 37}ms`)
    brilhos.append(parte)
  }
  const palco = no('div', 'palco')
  palco.append(brilhos, arte(item.codigo, item.nivel, true), no('span', 'faixa', faixa))

  const h2 = no('h2', null, titulo)
  h2.id = 'tituloFesta'
  const p = no('p', null, motivo)
  p.id = 'motivoFesta'
  const seguir = no('button', 'seguir', 'Continuar')
  seguir.type = 'button'
  seguir.addEventListener('click', () => dlg.close())
  const premio = no('div', 'premio')
  premio.append(h2, no('strong', null, SELOS[item.codigo].nome), p)
  if (aoCompartilhar) {
    const story = no('button', 'story-action', 'Compartilhar nos Stories')
    story.type = 'button'
    story.setAttribute('aria-haspopup', 'dialog')
    story.prepend(icone('share', 20))
    story.addEventListener('click', () => aoCompartilhar(item, story))
    premio.append(story)
  }
  premio.append(seguir)
  dlg.append(palco, premio)

  const camada = document.getElementById('camada-conta') ?? document.body
  camada.append(dlg)
  return new Promise((resolver) => {
    // Escape fecha o <dialog> (evento cancel, depois close); com a prévia do Story aberta por cima, o
    // Escape fecha só a prévia e a festa continua.
    dlg.addEventListener('close', () => {
      dlg.remove()
      if (origem?.isConnected) origem.focus?.({ preventScroll: true })
      resolver()
    }, { once: true })
    dlg.showModal()
  })
}
