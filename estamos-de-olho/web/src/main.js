import 'leaflet/dist/leaflet.css'
import './estilo.css'
import { iniciarRoteador, rotear } from './router.js'
import { estadoSessao, aoMudarSessao, guardaDeRota, emRecuperacaoDeSenha } from './sessao.js'
import * as entrar from './telas/entrar.js'
import * as apelido from './telas/apelido.js'
import * as mapa from './telas/mapa.js'
import * as detalhe from './telas/detalhe.js'
import * as relatar from './telas/relatar.js'
import * as ranking from './telas/ranking.js'
import * as perfil from './telas/perfil.js'
import * as sobre from './telas/sobre.js'
import * as admin from './telas/admin.js'

const telas = { entrar, apelido, mapa, detalhe, relatar, ranking, eu: perfil, perfil, sobre, admin }

const ABA_DA_TELA = { mapa: 'mapa', detalhe: 'mapa', relatar: 'mapa', ranking: 'ranking', eu: 'eu', perfil: 'ranking', admin: 'eu' }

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
    btn.textContent = 'Entrar'
    btn.href = '#/entrar'
  } else if (perfil && !perfil.apelido) {
    btn.textContent = 'Escolher apelido'
    btn.href = '#/apelido'
  } else {
    btn.textContent = perfil?.apelido ?? 'Minha conta'
    btn.href = '#/eu'
  }
}

window.addEventListener('tela', (e) => marcarAba(e.detail.tela))
const destinoDaGuarda = guardaDeRota

// Depois de uma mudança de sessão/perfil, só navega se a rota atual passou a ser proibida;
// assim a tela aberta (e o que o usuário digitou nela) não é recarregada à toa.
function reavaliarRota() {
  const destino = destinoDaGuarda(location.hash)
  if (JSON.stringify(rotear(destino)) !== JSON.stringify(rotear(location.hash))) location.hash = destino
}

function irPara(hash) {
  if (location.hash === hash) window.dispatchEvent(new HashChangeEvent('hashchange'))
  else location.hash = hash
}

async function iniciar() {
  // Assinar antes do primeiro await: PASSWORD_RECOVERY chega logo após o initialize do cliente.
  aoMudarSessao((evento, estado) => {
    atualizarBotaoConta(estado)
    if (evento !== 'PASSWORD_RECOVERY') reavaliarRota()
  }, { irPara })
  atualizarBotaoConta(await estadoSessao())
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
    navigator.serviceWorker.register('/sw.js').catch(() => {})
  })
}
