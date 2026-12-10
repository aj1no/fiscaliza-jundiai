import 'leaflet/dist/leaflet.css'
import './estilo.css'
import { supabase } from './supabase.js'
import { meuPerfil } from './api.js'
import { iniciarRoteador } from './router.js'

// Telas ainda sem módulo mostram "Em construção". Cada tarefa seguinte registra a sua aqui.
const telas = {}

const ABA_DA_TELA = { mapa: 'mapa', detalhe: 'mapa', relatar: 'mapa', ranking: 'ranking', eu: 'eu', perfil: 'ranking' }

function marcarAba(tela) {
  const ativa = ABA_DA_TELA[tela]
  for (const a of document.querySelectorAll('.abas a')) {
    const on = a.dataset.aba === ativa
    a.classList.toggle('ativa', on)
    if (on) a.setAttribute('aria-current', 'page')
    else a.removeAttribute('aria-current')
  }
}

async function atualizarBotaoConta() {
  const btn = document.getElementById('btn-conta')
  try {
    const perfil = await meuPerfil()
    if (!perfil) {
      btn.textContent = 'Entrar'
      btn.href = '#/entrar'
    } else if (!perfil.apelido) {
      btn.textContent = 'Escolher apelido'
      btn.href = '#/apelido'
    } else {
      btn.textContent = perfil.apelido
      btn.href = '#/eu'
    }
  } catch {
    btn.textContent = 'Entrar'
    btn.href = '#/entrar'
  }
}

window.addEventListener('tela', (e) => marcarAba(e.detail.tela))
iniciarRoteador(telas, document.getElementById('tela'))
atualizarBotaoConta()
supabase.auth.onAuthStateChange(() => { atualizarBotaoConta() })
