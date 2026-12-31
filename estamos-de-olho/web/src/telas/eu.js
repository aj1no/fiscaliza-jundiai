import { Mail } from 'lucide'
import { numero as formatarNumero } from '../plural.js'
import { no } from '../dom.js'
import { supabase } from '../supabase.js'
import { estadoSessao } from '../sessao.js'
import { sairDaConta } from '../sair.js'
import { meuPerfil, meusRelatos, meusEmblemas, definirApelido, excluirMinhaConta, adminResumo } from '../api.js'
import { desenho } from '../v5/simbolos.js'
import { ErroApp, mensagemDe } from '../erros.js'
import { seloVerificado, ROTULO_VERIFICADO } from '../selo.js'
import { icone } from '../icone-linha.js'
import { SELOS, ORDEM } from '../selos.js'
import {
  resumoRelatos, filtrarRelatos, quantosMostrar, proximoLimite, rotuloMais, textoTempoRelato, rotuloRelato,
  estadoRelato, destaques, proximaConquista, tudoCompleto, estadoEu, hashEu, filtrarColecao, contagemFiltros,
  TXT_TUDO_COMPLETO, TXT_COLECAO_VAZIA, rotulosImpacto, textoInfoRelatos, textoAvisoColecao,
} from '../eu-regras.js'
import { mensagemAuth, entrarComGoogle } from './entrar.js'
import { arte, progresso, etiquetaNivel, cartao, fichaPessoal, abrirFicha, ligarFicha, botaoCompartilhar } from './emblemas-ui.js'

// A pessoa acabou de voltar da coleção: o foco vai ao link "Ver todos os emblemas" (como na referência).
let voltouDaColecao = false

const codigoDe = (err) => (err instanceof ErroApp ? err.codigo : 'desconhecido')

function telaSemLogin(el, ativo) {
  const raiz = no('section', 'eu-entrada')
  const msg = no('p', 'erro')
  msg.setAttribute('role', 'alert')

  const google = no('button', null, 'Entrar com Google')
  google.type = 'button'
  google.addEventListener('click', async () => {
    const { error } = await entrarComGoogle()
    if (ativo() && error) msg.textContent = mensagemAuth(error)
  })

  const email = no('a', 'btn secundario', 'Entrar com e-mail')
  email.prepend(desenho(Mail))
  email.href = '#/entrar'
  const sobre = no('a', 'eu-linha', 'Sobre o Juntos de Olho')
  sobre.href = '#/sobre'

  const cena = no('img', 'eu-cena')
  cena.src = 'juntos/bairro.svg'
  cena.alt = ''
  const convite = no('div', 'eu-convite')
  convite.append(
    no('h1', null, 'Entre para relatar'),
    no('p', null, 'Qualquer pessoa pode ver o mapa. Para relatar ou confirmar um problema, você precisa de uma conta. Assim cada relato fica ligado a uma conta.'),
    google, email, msg, sobre,
  )
  raiz.append(convite, cena)
  el.replaceChildren(raiz)
}


// A ficha do titular oferece "Compartilhar conquista" em qualquer emblema já ganho (nível >= 1); o bloqueado não.
const acoesFicha = (e) => (e.nivel >= 1 ? [botaoCompartilhar(e)] : [])

function telaLogada(el, { ativo, uid }, { p, relatos, emblemas, resumo }, estado, tela) {
  const modelo = document.getElementById('conta-eu')
  const raiz = modelo.content.firstElementChild.cloneNode(true)
  const $ = (id) => raiz.querySelector('#' + id)
  const compacto = matchMedia('(max-width:760px)')

  // ----- cabeçalho -----
  const { enviados, resolvidos } = resumoRelatos(relatos)
  $('nome').textContent = `Olá, ${p.apelido ?? 'cidadão'}`
  if (p.verificado) {
    const v = seloVerificado(26)
    v.id = 'verificada'
    v.removeAttribute('class')
    v.setAttribute('aria-label', ROTULO_VERIFICADO)
    v.removeAttribute('title')
    $('nome').after(v)
  }
  const numero = (n, texto) => {
    const s = no('span')
    s.append(no('b', null, formatarNumero(n)), ` ${texto}`)
    return s
  }
  $('impacto').append(
    ...rotulosImpacto(enviados, resolvidos).map((texto, i) => numero([enviados, resolvidos][i], texto)),
  )
  $('verPublico').href = `#/u/${encodeURIComponent(uid)}`

  // ----- meus relatos -----
  const gravar = () => {
    if (/^#\/eu(\?|$)/.test(location.hash)) history.replaceState({ ...history.state, euRolagem: undefined }, '', hashEu(estado))
  }
  const linhaRelato = (r) => {
    const { visual, rotulo } = estadoRelato(r.status)
    const a = no('a', 'relato')
    a.href = `#/p/${encodeURIComponent(r.problema_id)}`
    const pino = no('img')
    pino.src = `juntos/pinos/pino-${visual}-${r.categoria}.svg`
    pino.alt = ''
    const assunto = no('span', 'assunto')
    assunto.append(no('strong', null, rotuloRelato(r.categoria)), no('small', null, textoTempoRelato(r.relatado_em)))
    a.append(pino, assunto, no('span', `estado ${visual}`, rotulo), icone('right', 17))
    // Voltar da ocorrência restaura o filtro, o limite (já na rota) e a rolagem (guardada na entrada do histórico).
    a.addEventListener('click', () => history.replaceState({ ...history.state, euRolagem: tela.scrollTop }, '', location.href))
    return a
  }
  const desenharRelatos = (focar = false) => {
    const casos = filtrarRelatos(relatos, estado.filtro)
    const base = quantosMostrar({ compacto: compacto.matches, limite: 0 })
    const qtd = Math.min(quantosMostrar({ compacto: compacto.matches, limite: estado.limite }), casos.length)
    const anterior = $('historico').children.length
    $('historico').replaceChildren(...casos.slice(0, qtd).map(linhaRelato))
    $('infoRelatos').textContent = textoInfoRelatos(qtd, casos.length)
    if (!qtd) $('historico').textContent = relatos.length ? 'Nenhum relato nesta situação.' : 'Você ainda não fez nenhum relato.'
    $('rodapeRelatos').hidden = casos.length <= base
    $('painelEu').classList.toggle('expandido', estado.limite > 0)
    $('recolher').hidden = !estado.limite
    const mais = $('maisRelatos')
    mais.hidden = qtd >= casos.length
    mais.replaceChildren(rotuloMais(estado.limite, casos.length, qtd), icone('seta', 19))
    if (focar) $('historico').children[anterior]?.focus()
  }
  $('situacao').value = estado.filtro
  $('maisRelatos').addEventListener('click', () => {
    estado.limite = proximoLimite($('historico').children.length)
    desenharRelatos(true)
    gravar()
  })
  $('recolher').addEventListener('click', () => {
    estado.limite = 0
    desenharRelatos()
    gravar()
    $('situacao').focus()
    $('meus').scrollIntoView({ block: 'center' })
  })
  $('situacao').addEventListener('change', () => {
    estado.filtro = $('situacao').value
    estado.limite = 0
    desenharRelatos()
    gravar()
  })
  const aoMudarTamanho = () => { if (!estado.limite) desenharRelatos() }
  compacto.addEventListener('change', aoMudarTamanho)

  // ----- meus emblemas: a vitrine do perfil e a coleção (#/eu?emblemas) abrem a mesma ficha -----
  const conquistados = emblemas.filter((e) => e.nivel >= 1).length
  $('qtd').textContent = `${formatarNumero(conquistados)} de ${formatarNumero(ORDEM.length)}`
  const abrir = (e, origem) => abrirFicha($('ficha'), fichaPessoal(e, acoesFicha), origem)
  for (const e of destaques(emblemas)) {
    const b = no('button')
    b.type = 'button'
    b.setAttribute('aria-haspopup', 'dialog')
    b.setAttribute('aria-label', `${SELOS[e.codigo].nome} · ${etiquetaNivel(e)}`)
    b.append(arte(e.codigo, e.nivel), no('span', null, SELOS[e.codigo].nome))
    b.addEventListener('click', () => abrir(e, b))
    $('destaques').append(b)
  }
  const proxima = proximaConquista(emblemas)
  if (proxima) {
    const b = no('button')
    b.type = 'button'
    b.setAttribute('aria-haspopup', 'dialog')
    const falta = no('span', 'falta')
    falta.append(no('small', null, 'Próxima conquista'), no('strong', null, SELOS[proxima.codigo].nome), progresso(proxima))
    b.append(arte(proxima.codigo, proxima.nivel), falta, icone('right', 17))
    b.addEventListener('click', () => abrir(proxima, b))
    $('caminho').append(b)
  } else if (tudoCompleto(emblemas)) {
    $('caminho').append(no('p', null, TXT_TUDO_COMPLETO))
  }
  $('todosSelos').append(icone('seta', 19))
  $('retorno').addEventListener('click', () => { voltouDaColecao = true })

  const NOMES_FILTRO = { todos: 'Todos', conquistados: 'Conquistados', a_conquistar: 'A conquistar' }
  const contagem = contagemFiltros(emblemas)
  const desenharColecao = () => {
    const itens = filtrarColecao(emblemas, estado.ver)
    if (itens.length) $('lista').replaceChildren(...itens.map((e) => cartao(e, { aoAbrir: abrir })))
    else $('lista').replaceChildren(no('p', 'dica', TXT_COLECAO_VAZIA))
    for (const b of $('filtros').children) b.setAttribute('aria-pressed', String(b.dataset.ver === estado.ver))
    $('aviso').textContent = textoAvisoColecao(itens.length, NOMES_FILTRO[estado.ver])
  }
  for (const ver of Object.keys(NOMES_FILTRO)) {
    const b = no('button', null, NOMES_FILTRO[ver])
    b.type = 'button'
    b.dataset.ver = ver
    b.append(' ', no('span', null, String(contagem[ver])))
    b.addEventListener('click', () => { estado.ver = ver; desenharColecao(); gravar() })
    $('filtros').append(b)
  }
  if (estado.colecao) {
    $('painelEu').hidden = true
    $('atalhoPub').hidden = true
    $('colecaoPessoal').hidden = false
    desenharColecao()
  }

  // ----- minha conta -----
  $('engrenagem').append(icone('user'))
  $('expandir').append(icone('right', 17))
  const editar = (abrir) => {
    $('mudar').hidden = abrir
    $('editar').hidden = !abrir
    $('erroApelido').textContent = ''
    if (abrir) { $('apelido').value = p.apelido ?? ''; $('apelido').focus() } else $('mudar').focus()
  }
  $('mudar').addEventListener('click', () => editar(true))
  $('cancelar').addEventListener('click', () => editar(false))
  $('editar').addEventListener('submit', async (ev) => {
    ev.preventDefault()
    const novo = $('apelido').value.trim()
    if (novo === p.apelido) { editar(false); return }
    const salvar = $('editar').querySelector('[type=submit]')
    $('erroApelido').textContent = ''
    salvar.disabled = true
    try {
      await definirApelido(novo)
      if (!ativo()) return
      p.apelido = novo
      $('nome').textContent = `Olá, ${novo}`
      $('avisoConta').textContent = 'Apelido mudado.'
      window.dispatchEvent(new CustomEvent('perfil-atualizado'))
      editar(false)
    } catch (err) {
      if (!ativo()) return
      $('erroApelido').textContent = mensagemDe(codigoDe(err))
      $('apelido').focus()
    } finally {
      salvar.disabled = false
    }
  })
  if (resumo) {
    const pendentes = resumo.observacao + resumo.em_analise
    $('admin').textContent = resumo.precisa_mfa ? 'Administração' : `Administração (${formatarNumero(pendentes)})`
    $('admin').hidden = false
  }
  $('sair').addEventListener('click', async () => {
    await sairDaConta(supabase, { conta: uid })
    location.hash = '#/mapa'
  })
  $('excluir').addEventListener('click', () => {
    $('excluir').hidden = true
    $('rotuloExcluir').textContent = `Para confirmar, digite seu apelido (${p.apelido})`
    $('formExcluir').hidden = false
    $('confirmaExcluir').focus()
  })
  $('cancelarExcluir').addEventListener('click', () => {
    $('formExcluir').hidden = true
    $('confirmaExcluir').value = ''
    $('excluirSim').disabled = true
    $('erroExcluir').textContent = ''
    $('excluir').hidden = false
    $('excluir').focus()
  })
  $('confirmaExcluir').addEventListener('input', () => { $('excluirSim').disabled = $('confirmaExcluir').value.trim() !== p.apelido })
  $('formExcluir').addEventListener('submit', async (ev) => {
    ev.preventDefault()
    if ($('confirmaExcluir').value.trim() !== p.apelido) return
    $('excluirSim').disabled = true
    $('erroExcluir').textContent = ''
    try {
      await excluirMinhaConta()
    } catch (err) {
      if (!ativo()) return
      $('erroExcluir').textContent = mensagemDe(codigoDe(err))
      $('excluirSim').disabled = false
      return
    }
    // A conta já não existe: daqui em diante nada pode manter a sessão dela no aparelho.
    await sairDaConta(supabase, { conta: uid })
    location.hash = '#/mapa'
  })
  ligarFicha($('ficha'), $('fechar'))

  desenharRelatos()
  tela?.removeAttribute('role') // o <main> da página assume o papel
  el.replaceChildren(raiz)
  return { desfazer: () => compacto.removeEventListener('change', aoMudarTamanho) }
}

// Sem usuário: porta de entrada. Com usuário: a página Eu de quem está logado.
export function montar(el, { filtro } = {}) {
  let vivo = true
  let seq = 0
  let uid = null
  let desfazer = null
  let resolvido = false // a primeira leitura da sessão já voltou
  const ativo = () => vivo
  const tela = document.getElementById('tela')
  const estado = estadoEu(location.hash)
  if (filtro && !/[?&]f=/.test(location.hash)) estado.filtro = filtro

  // A página (e o que ela mostra) é da conta que a abriu: ao trocar de conta, nada da anterior fica.
  const limpar = () => {
    desfazer?.()
    desfazer = null
    tela?.setAttribute('role', 'main') // telaLogada tira o papel; as outras telas o têm
    el.replaceChildren()
  }

  const carregando = () => {
    const p = no('p', 'dica', 'Carregando...')
    p.setAttribute('role', 'status')
    el.replaceChildren(p)
  }

  // Falha: só o aviso e "Tentar de novo" (a página só aparece com perfil, relatos e os 13 emblemas).
  const aviso = (codigo) => {
    const raiz = no('section', 'perfil')
    const msg = no('p', 'detalhe-msg erro', mensagemDe(codigo))
    msg.setAttribute('role', 'alert')
    const de_novo = no('button', null, 'Tentar de novo')
    de_novo.type = 'button'
    de_novo.addEventListener('click', () => carregar())
    raiz.append(msg, de_novo)
    return raiz
  }

  async function carregar() {
    const minha = ++seq
    carregando()
    try {
      const { usuario } = await estadoSessao()
      if (!vivo || minha !== seq) return
      resolvido = true
      if (!usuario) { limpar(); uid = null; telaSemLogin(el, ativo); return }
      if (uid && uid !== usuario.id) { limpar(); carregando() }
      uid = usuario.id
      const [p, relatos, emblemas, resumo] = await Promise.all([
        meuPerfil(), meusRelatos(), meusEmblemas(), adminResumo().catch(() => null),
      ])
      if (!vivo || minha !== seq || uid !== usuario.id) return
      if (!p) {
        limpar()
        const msg = no('p', 'detalhe-msg erro', mensagemDe('conta_excluida'))
        msg.setAttribute('role', 'alert')
        el.replaceChildren(msg)
        return
      }
      // Os 13 emblemas são parte da página: resposta vazia ou incompleta é falha (nunca "tudo completo").
      if (!Array.isArray(emblemas) || emblemas.length !== ORDEM.length) throw new ErroApp('desconhecido')
      desfazer?.()
      ;({ desfazer } = telaLogada(el, { ativo, uid }, { p, relatos: relatos ?? [], emblemas, resumo }, estado, tela))
      const rolagem = history.state?.euRolagem
      if (rolagem > 0) tela.scrollTop = rolagem
      if (estado.colecao) {
        document.title = 'Meus emblemas · Juntos de Olho'
        el.querySelector('#titulo').focus({ preventScroll: true })
      } else if (voltouDaColecao) {
        el.querySelector('#todosSelos').focus({ preventScroll: true })
      }
      voltouDaColecao = false
    } catch (err) {
      if (!vivo || minha !== seq) return
      el.replaceChildren(aviso(codigoDe(err)))
    }
  }

  const { data: assinatura } = supabase.auth.onAuthStateChange((_evento, sessao) => {
    const novo = sessao?.user?.id ?? null
    if (!resolvido || novo === uid) return
    // Fora do callback do supabase-js: ele não pode esperar outra chamada dele.
    setTimeout(() => { if (vivo) { limpar(); uid = novo; carregar() } }, 0)
  })

  carregar()
  return () => {
    vivo = false
    assinatura?.subscription?.unsubscribe()
    desfazer?.()
    tela?.setAttribute('role', 'main')
  }
}
