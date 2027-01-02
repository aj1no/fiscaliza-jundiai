// Entrada do painel administrativo (admin.html, D1). Sessão e segunda etapa do app (supabase.js,
// telas/segunda-etapa.js), permissões reais (admin_sessao) e as telas do kit. Não registra service worker:
// o painel vai sempre pela rede (public/sw.js barra admin.html e assets/admin-*).
import './css/dash.css'
import './css/central.css'
import './css/administradores.css'
import './css/historico.css'
import './css/segunda-etapa.css'
import './css/comunidade.css'
import './css/inteligencia.css'
import './css/relatorios.css'
import './css/configuracoes.css'
import './css/painel.css'
import { supabase } from '../supabase.js'
import { no } from '../dom.js'
import { montarSegundaEtapa } from '../telas/segunda-etapa.js'
import { iniciarSessao, configurarDesmontagem, desmontarTudo, registrarCache } from './sessao.js'
import { criarDados } from './dados.js'
import { avisoDeAcesso, mensagemDe } from './erros.js'
import { fecharTodos } from './dialogo.js'
import { iniciarShell } from './shell.js'
import { criarHistoria } from './historia.js'
import { comCamada, lerRota, decidirRota, semMedida, TELAS } from './rotas.js'
import { AREAS } from './permissoes.js'
import { montarEstado } from './estados.js'
import { criarRecorte, doLink, paraLink } from './filtros.js'
import { diaDe } from './formato.js'
import { abrirExportacao, bairroDoArquivo, tiposPermitidos } from './exportar.js'
import { montarEquipe } from './telas/administradores.js'
import { montarHistorico } from './telas/historico.js'
import { montarGeral } from './telas/geral.js'
import { montarMapa } from './telas/mapa.js'
import { montarLista } from './telas/lista.js'
import { montarModeracao } from './telas/moderacao.js'
import { montarPenalidades } from './telas/penalidades.js'
import { montarComunidade } from './telas/comunidade.js'
import { montarEstatisticas } from './telas/estatisticas.js'
import { montarRelatorios } from './telas/relatorios.js'
import { montarConfiguracoes } from './telas/configuracoes.js'
import { criarContagem } from './contagem.js'
import { criarPrevia } from './previa.js'

// Uma tela por área. Administradores e Histórico são montados à parte (renderizar).
const TELAS_PRONTAS = { geral: montarGeral, mapa: montarMapa, lista: montarLista, moderacao: montarModeracao, penalidades: montarPenalidades, comunidade: montarComunidade, estatisticas: montarEstatisticas, relatorios: montarRelatorios, configuracoes: montarConfiguracoes }

const work = document.getElementById('work')
let estado = { tipo: 'carregando' }
let tela = null
let telaAtual = null
let ultimaArea = null
let sessao = null
let retomada = null // o rascunho do editor, entre a saída da prévia e a tela dos Administradores
const historia = criarHistoria({ membro: () => estado.sessao?.membro?.id ?? null })

function fecharTela() {
  tela?.dispose()
  tela = null
}

configurarDesmontagem({
  // O estado deixa de ser "pronto": Voltar ou um link não repinta nada do membro anterior durante a releitura.
  esvaziar: () => {
    historia.sairDaConta({ comTela: Boolean(tela), estado: estado.tipo })
    previa.encerrar(); retomada = null
    fecharTela(); ultimaArea = null; telaAtual = null; estado = { tipo: 'carregando' }; work.replaceChildren() },
  esvaziarShell: () => shell.vazio(),
  fecharDialogos: fecharTodos,
})

// O recorte (período e filtros) é um só para as telas e some na troca de conta.
const recorte = registrarCache(criarRecorte({ hoje: diaDe(Date.now()) }))
const shell = iniciarShell({
  recorte,
  aoMudarRecorte: () => recorteMudou(),
  aoMudarTema: () => tela?.aoMudarTema?.(),
})
shell.aoExportar(() => tela?.exportar?.())
// Permissão retirada com a tela aberta: ela é desmontada, e a pessoa fica sabendo por quê.
function aoPerderAcesso(codigo, pedido) {
  sessao?.perdeuAcesso(codigo)
  const aviso = avisoDeAcesso(codigo, pedido)
  if (aviso) shell.avisar(aviso)
}

// ===== a prévia "Ver como" (previa.js) =====
const previa = criarPrevia({ pintarFaixa: (nome) => shell.pintarPrevia(nome, sairDaPrevia) })
// O que vale na tela: as permissões da pessoa na prévia, ou as da sessão.
const canAtual = () => previa.can(estado.can)
// O endereço inteiro: o modo do mapa (?camada=) é de quem o escolheu, e não passa de um lado para o outro.
const abrirArea = (tela) => { historia.abrir(location.pathname + '#' + tela); renderizar() }
// Uma alteração ainda sem resposta seria cancelada, e o dono não saberia se valeu: espera. Devolve o motivo de não abrir, ou nada.
function verComo(pessoa, retomada) {
  if (dados.escrevendo()) return 'Uma alteração ainda está sendo salva. Espere terminar para abrir a prévia.'
  fecharTela()
  previa.entrar(pessoa, retomada)
  abrirArea(TELAS.find((t) => canAtual()(t, 'r')))
}
function sairDaPrevia() {
  fecharTela()
  retomada = previa.sair()
  abrirArea('administradores')
}

const dados = criarDados({ cliente: supabase, aoPerderAcesso, guarda: previa.guarda })
const pendencias = criarContagem({ dados, pintar: (n) => shell.pintarPendencias(n) })
// Uma decisão da moderação muda o que está em volta: a tela aberta agora (seja qual for) e a contagem do menu.
function aoDecidir() {
  if (estado.tipo !== 'pronto') return
  pendencias.carregar(canAtual())
  tela?.aoDecidir?.()
}

// D22: a abertura de cada área fica registrada uma vez por visita (o próprio histórico, não). A prévia não é visita de ninguém.
function registrarVisita(chave) {
  if (previa.ativa() || chave === ultimaArea) return
  ultimaArea = chave
  if (!chave) return
  dados.rpc('admin_registrar_acesso', { p_area: chave, p_objeto_tipo: null, p_objeto_id: null }).catch(() => {})
}

// Endereço aberto com filtros (#lista?situacao=aberto): eles acompanham a troca, para recarregar dar o mesmo.
function recorteMudou() {
  if (telaAtual && location.hash.includes('?')) historia.trocar(paraLink(telaAtual, recorte.atual()))
  tela?.aoMudarRecorte?.()
}
// Uma tela troca o recorte e continua aberta.
function mudar(mudancas) {
  recorte.mudar(mudancas)
  shell.pintarRecorte()
  recorteMudou()
}
// Uma tela abre outra: o recorte vai no endereço. camada: o modo do mapa (null = pontos; ausente = como está).
function navegar(destino, mudancas = {}, { camada, params } = {}) {
  if (telaAtual === 'estatisticas' && destino === 'lista') recorte.guardarOrigem('estatisticas')
  const busca = camada === undefined ? location.search : comCamada(location.search, camada)
  historia.abrir(location.pathname + busca + paraLink(destino, { ...recorte.atual(), ...mudancas }, params))
  renderizar()
}
// O modo que a pessoa escolheu no mapa. A medida que veio das Estatísticas acaba aí.
const guardarCamada = (camada) => historia.trocar(location.pathname + comCamada(location.search, camada) + semMedida(location.hash))

function renderizar() {
  if (estado.tipo !== 'pronto') return
  fecharTela()
  fecharTodos()
  historia.conferir()
  const can = canAtual()
  const d = decidirRota(lerRota(location), can)
  if (d.destino) historia.trocar(d.destino)
  const membro = previa.membro(estado.sessao.membro)
  if (!d.tela) {
    shell.vazio({ membro, comSair: true })
    work.replaceChildren(montarEstado('sem_acesso'))
    return
  }
  if (d.aviso) shell.avisar(d.aviso)
  const area = d.tela !== 'administradores'
  const rota = lerRota(location)
  if (area) {
    const doEndereco = doLink(rota.params, recorte.hoje())
    if (doEndereco) recorte.mudar(doEndereco)
    recorte.entrar(d.tela)
  }
  telaAtual = area ? d.tela : null
  const montar = TELAS_PRONTAS[d.tela]
  shell.pintar({ tela: d.tela, historico: d.historico, can, membro, area, exporta: tiposPermitidos(d.tela, can).length > 0 })
  pendencias.carregar(can)
  window.scrollTo(0, 0)
  // Como no kit (dash.js:438), Administradores e Histórico vivem em #team: o CSS deles é escopado a ele.
  const equipe = no('div')
  equipe.id = 'team'
  const contexto = { raiz: equipe, cabecalho: shell.cabecalho(), dados, cliente: supabase, can, sessao: estado.sessao, avisar: shell.avisar, rota }
  if (d.tela === 'administradores') {
    registrarVisita(d.historico ? null : 'equipe')
    work.replaceChildren(equipe)
    tela = d.historico ? montarHistorico(contexto) : montarEquipe({ ...contexto, verComo, retomada })
    retomada = null
    return
  }
  registrarVisita(AREAS.includes(d.tela) ? d.tela : null)
  const pagina = no('div', 'pagina')
  work.replaceChildren(pagina)
  tela = montar({
    raiz: pagina, cabecalho: shell.cabecalho(), dados, cliente: supabase, can, recorte, rota, navegar, mudar, guardarCamada, aoDecidir,
    personalizarFiltros: shell.personalizarFiltros,
    // O protocolo do endereço já abriu a ficha (ou não foi achado): recarregar não repete.
    esquecerParametros: () => historia.trocar(paraLink(d.tela, recorte.atual())),
    avisar: shell.avisar, definirBairros: shell.definirBairros, travarSituacao: shell.travarSituacao,
    // recorte e nomeBairro: os da tela que não usa o período e os filtros comuns. recorte nulo: o arquivo não tem período.
    exportarDados: ({ total, tipo, filtros, dia, referencia, semTipos, aviso, recorte: r = recorte.atual(), nomeBairro = shell.nomeDoBairro(bairroDoArquivo(d.tela, r, filtros)) }) => {
      if (previa.ativa()) return shell.avisar(mensagemDe('previa_exportar'))
      abrirExportacao({ area: d.tela, tipo, dados, can, recorte: r, filtros, nomeBairro, total, dia, referencia, semTipos, aviso, avisar: shell.avisar })
    },
  })
}

function aoMudar(e) {
  // A prévia só existe enquanto o dono continua dono. Uma releitura da sessão que diga outra coisa desmonta tudo.
  const lendo = e.tipo === 'carregando' || e.tipo === 'vincular'
  if (previa.ativa() && !lendo && !(e.tipo === 'pronto' && e.can('administradores'))) desmontarTudo()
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

shell.aoSair(() => sessao?.sair())

historia.ouvir(window, renderizar)
iniciarSessao({ cliente: supabase, aoMudar }).then((s) => { sessao = s })
