// Entrada do painel administrativo (admin.html, D1). Sessão e segunda etapa do app (supabase.js,
// telas/segunda-etapa.js), permissões reais (admin_sessao) e as telas do kit. Não registra service worker:
// o painel vai sempre pela rede (public/sw.js barra admin.html e assets/admin-*).
import './css/dash.css'
import './css/administradores.css'
import './css/historico.css'
import './css/segunda-etapa.css'
import './css/painel.css'
import { supabase } from '../supabase.js'
import { no } from '../dom.js'
import { montarSegundaEtapa } from '../telas/segunda-etapa.js'
import { iniciarSessao, configurarDesmontagem, desmontarTudo } from './sessao.js'
import { criarDados } from './dados.js'
import { fecharTodos } from './dialogo.js'
import { iniciarShell } from './shell.js'
import { lerRota, decidirRota } from './rotas.js'
import { AREAS } from './permissoes.js'
import { montarEstado } from './estados.js'
import { montarEquipe } from './telas/administradores.js'
import { montarHistorico } from './telas/historico.js'

const work = document.getElementById('work')
let estado = { tipo: 'carregando' }
let tela = null
let ultimaArea = null
let sessao = null

function fecharTela() {
  tela?.dispose()
  tela = null
}

configurarDesmontagem({
  // O estado deixa de ser "pronto": o hashchange não repinta nada do membro anterior durante a releitura.
  esvaziar: () => { fecharTela(); ultimaArea = null; estado = { tipo: 'carregando' }; work.replaceChildren() },
  esvaziarShell: () => shell.vazio(),
  fecharDialogos: fecharTodos,
})

const shell = iniciarShell()
const dados = criarDados({ cliente: supabase, aoPerderAcesso: (codigo) => sessao?.perdeuAcesso(codigo) })

// D22: a abertura de cada área fica registrada uma vez por visita (o próprio histórico, não).
function registrarVisita(chave) {
  if (chave === ultimaArea) return
  ultimaArea = chave
  if (!chave) return
  dados.rpc('admin_registrar_acesso', { p_area: chave, p_objeto_tipo: null, p_objeto_id: null }).catch(() => {})
}

function renderizar() {
  if (estado.tipo !== 'pronto') return
  fecharTela()
  fecharTodos()
  const d = decidirRota(lerRota(location), estado.can)
  if (d.destino) history.replaceState(null, '', d.destino)
  const membro = estado.sessao.membro
  if (!d.tela) {
    shell.vazio({ membro, comSair: true })
    work.replaceChildren(montarEstado('sem_acesso'))
    return
  }
  if (d.aviso) shell.avisar(d.aviso)
  const area = d.tela !== 'administradores'
  shell.pintar({ tela: d.tela, historico: d.historico, can: estado.can, membro, area })
  window.scrollTo(0, 0)
  // Como no kit (dash.js:438), Administradores e Histórico vivem em #team: o CSS deles é escopado a ele.
  const equipe = no('div')
  equipe.id = 'team'
  const contexto = { raiz: equipe, cabecalho: shell.cabecalho(), dados, sessao: estado.sessao, avisar: shell.avisar, rota: lerRota(location) }
  if (d.tela === 'administradores') {
    registrarVisita(d.historico ? null : 'equipe')
    work.replaceChildren(equipe)
    tela = d.historico ? montarHistorico(contexto) : montarEquipe(contexto)
    return
  }
  registrarVisita(AREAS.includes(d.tela) ? d.tela : null)
  // As áreas chegam nos próximos lotes: por ora o shell com período e filtros, e o aviso honesto.
  work.replaceChildren(montarEstado('indisponivel'))
}

function aoMudar(e) {
  const antes = estado.tipo
  estado = e
  switch (e.tipo) {
    case 'carregando':
    case 'vincular':
      if (antes !== 'pronto') { shell.vazio(); work.replaceChildren(montarEstado('carregando')) }
      return
    case 'visitante':
    case 'sessao_expirada':
    case 'cidadao':
    case 'desativado':
      fecharTela()
      shell.vazio({ comSair: e.tipo === 'cidadao' || e.tipo === 'desativado' })
      work.replaceChildren(montarEstado(e.tipo))
      return
    case 'segunda_etapa': {
      fecharTela()
      shell.vazio({ comSair: true })
      const caixa = no('section', 'box segunda-etapa')
      work.replaceChildren(caixa)
      const minha = caixa
      montarSegundaEtapa(caixa, {
        estaAtivo: () => estado.tipo === 'segunda_etapa' && work.contains(minha),
        aoConcluir: () => sessao?.recarregar(),
        cliente: supabase,
      })
      return
    }
    case 'erro': {
      fecharTela()
      shell.vazio({ comSair: true })
      const tipo = e.codigo === 'rede' ? 'offline' : 'erro'
      work.replaceChildren(montarEstado(tipo, { aoTentar: () => sessao?.recarregar() }))
      return
    }
    case 'pronto':
      shell.definirHoje(e.sessao.agora)
      // Uma releitura com a tela aberta (o mesmo membro) não remonta o que a pessoa está editando.
      if (antes !== 'pronto' || !tela) renderizar()
  }
}

shell.aoSair(async () => {
  await supabase.auth.signOut()
  desmontarTudo()
})

window.addEventListener('hashchange', renderizar)
iniciarSessao({ cliente: supabase, aoMudar }).then((s) => { sessao = s })
