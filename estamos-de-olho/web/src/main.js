import './estilo.css'
// CSS da v5 na ordem original, restrito às telas da v5 (classe `v5` no <html>).
import './v5/escopo/estilo.css'
import './v5/escopo/verde.css'
import './v5/escopo/controles.css'
import './v5/escopo/fiscalizacao.css'
import './v5/escopo/projeto.css'
import './v5/integracao.css'
import './v5/interiores.css'
import './v5/ajustes-previa.css'
import './v5/escopo/expandir.css'
// Página Eu (referência final): escopo `.conta-v5`, na casca antiga. Depois do CSS antigo, para a cascata.
import './v5/escopo/conta.css'
import './v5/ajustes-conta.css'
import { iniciarRoteador, rotear, redirecionar } from './router.js'
import { registrarTela } from './v5/casca.js'
import { estadoSessao, aoMudarSessao, guardaDeRota, emRecuperacaoDeSenha } from './sessao.js'
import * as entrar from './telas/entrar.js'
import * as apelido from './telas/apelido.js'
// O mapa (e o MapLibre) chega sob demanda, fora do pacote da home.
import * as mapa from './telas/mapa-carregador.js'
import * as detalhe from './telas/detalhe.js'
import * as relatar from './telas/relatar.js'
import * as eu from './telas/eu.js'
import * as eAgora from './telas/e-agora.js'
import * as perfil from './telas/perfil.js'
import * as sobre from './telas/projeto.js'
import * as inicio from './telas/inicio.js'
import { minhasConquistasNovas, marcarConquistaExibida, renovarConquista } from './api.js'
import { criarFila, fecharDialogosDaConta, podeComemorarAgora, estaOcupado, aoLiberarOcupacao, limitarIntervalo } from './comemoracao.js'
import { mostrarFesta } from './telas/festa.js'
import { abrirStoryDoEmblema } from './telas/emblemas-ui.js'

// A administração antiga (#/admin) chega sob demanda: o pacote do cidadão não leva o código do painel.
// O painel novo é outra página (admin.html, D1); o #/admin passa a levar para lá no lote 05.
const admin = {
  montar(el, params) {
    let ativo = true
    let desmontar = null
    import('./telas/admin.js').then((m) => { if (ativo) desmontar = m.montar(el, params) })
    return () => {
      ativo = false
      if (typeof desmontar === 'function') desmontar()
    }
  },
}

// A conta e as listas filtradas compartilham a mesma consulta de relatos.
const telas = {
  inicio, entrar, apelido, mapa, detalhe, relatar, eu, 'e-agora': eAgora, perfil, sobre, admin,
  acompanhar: eu,
}

const ABA_DA_TELA = {
  inicio: 'mapa', acompanhar: 'eu',
  mapa: 'mapa', detalhe: 'mapa', relatar: 'mapa',
  'e-agora': 'e-agora', eu: 'eu', perfil: 'eu',
  admin: 'eu', sobre: 'eu', entrar: 'eu', apelido: 'eu',
}

function marcarAba(tela) {
  const ativa = ABA_DA_TELA[tela]
  for (const a of document.querySelectorAll('.abas a')) {
    const on = a.dataset.aba === ativa
    a.classList.toggle('ativa', on)
    if (on) a.setAttribute('aria-current', 'page')
    else a.removeAttribute('aria-current')
  }
}

function atualizarBotaoConta({ usuario, perfil }) {
  const btn = document.getElementById('btn-conta')
  if (!usuario) {
    btn.setAttribute('aria-label', 'Entrar')
    btn.href = '#/eu'
  } else if (perfil && !perfil.apelido) {
    btn.setAttribute('aria-label', 'Escolher apelido')
    btn.href = '#/apelido'
  } else {
    btn.setAttribute('aria-label', perfil?.apelido ? `Minha conta (${perfil.apelido})` : 'Minha conta')
    btn.href = '#/eu'
  }
}

// Comemoração automática (§8 do MD): o servidor diz o que é novo; a festa espera um momento seguro
// (página visível, nenhum diálogo aberto, nenhum relato ou confirmação em envio).
const dialogoAberto = () => {
  try { return Boolean(document.querySelector('dialog:modal')) } catch { return Boolean(document.querySelector('dialog[open]')) }
}
const fila = criarFila({
  buscar: minhasConquistasNovas,
  marcar: marcarConquistaExibida,
  renovar: renovarConquista,
  mostrar: (item) => mostrarFesta(item, { aoCompartilhar: abrirStoryDoEmblema }),
  podeAgora: () => podeComemorarAgora({ oculto: document.hidden, dialogoAberto: dialogoAberto(), ocupado: estaOcupado() }),
})
const verificarAoNavegar = limitarIntervalo(() => fila.verificar(), 30000)
aoLiberarOcupacao(() => fila.liberar())
document.addEventListener('visibilitychange', () => { if (!document.hidden) fila.liberar() })
// O evento close do <dialog> não sobe: a captura no documento vê todos (a ficha, a denúncia, a festa).
document.addEventListener('close', (e) => { if (e.target instanceof HTMLDialogElement) setTimeout(() => fila.liberar(), 0) }, true)
// Relatar, cartão e detalhe avisam depois de um sucesso.
window.addEventListener('conquistas-verificar', () => fila.verificar())

window.addEventListener('tela', (e) => {
  verificarAoNavegar()
  marcarAba(e.detail.tela)
  registrarTela(e.detail.tela)
  const { tela } = e.detail
  const titulos = {
    eu: 'Eu', acompanhar: 'Meus relatos', entrar: 'Entrar', apelido: 'Apelido',
    'e-agora': 'E agora?', perfil: 'Perfil',
    relatar: 'Relatar um problema', detalhe: 'Ocorrência', admin: 'Administração',
  }
  if (titulos[tela]) {
    document.title = titulos[tela] + ' · Juntos de Olho'
    const area = document.getElementById('tela')
    area.scrollTop = 0
    area.tabIndex = -1
    area.focus({ preventScroll: true })
  }
})
const destinoDaGuarda = guardaDeRota

// Depois de uma mudança de sessão/perfil, só navega se a rota atual passou a ser proibida;
// assim a tela aberta (e o que o usuário digitou nela) não é recarregada à toa.
function reavaliarRota() {
  const destino = destinoDaGuarda(location.hash)
  if (JSON.stringify(rotear(destino)) !== JSON.stringify(rotear(location.hash))) redirecionar(window, destino)
}

function irPara(hash) {
  if (location.hash === hash) window.dispatchEvent(new HashChangeEvent('hashchange'))
  else location.hash = hash
}

async function iniciar() {
  // Assinar antes do primeiro await: PASSWORD_RECOVERY chega logo após o initialize do cliente.
  aoMudarSessao((evento, estado) => {
    atualizarBotaoConta(estado)
    if (fila.aoTrocarConta(estado.usuario?.id ?? null)) {
      fecharDialogosDaConta(document.getElementById('camada-conta'))
    }
    if (evento === 'SIGNED_IN') fila.verificar()
    if (evento !== 'PASSWORD_RECOVERY') reavaliarRota()
  }, { irPara })
  const inicial = await estadoSessao()
  atualizarBotaoConta(inicial)
  fila.aoTrocarConta(inicial.usuario?.id ?? null)
  fila.verificar()
  if (emRecuperacaoDeSenha() && location.hash !== '#/entrar') location.hash = '#/entrar'
  iniciarRoteador(telas, document.getElementById('tela'), window, destinoDaGuarda)
  window.addEventListener('perfil-atualizado', async () => {
    atualizarBotaoConta(await estadoSessao())
    reavaliarRota()
  })
}

iniciar()

// Service worker só em produção: em dev ele serviria arquivos velhos do cache.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`, { scope: import.meta.env.BASE_URL }).catch(() => {})
  })
}
