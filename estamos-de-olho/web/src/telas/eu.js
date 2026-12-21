import { Mail } from 'lucide'
import { no } from '../dom.js'
import { supabase } from '../supabase.js'
import { estadoSessao } from '../sessao.js'
import { meuPerfil, meusRelatos, meusEmblemas, definirApelido, excluirMinhaConta, adminResumo } from '../api.js'
import { desenho } from '../v5/simbolos.js'
import { ErroApp, mensagemDe } from '../erros.js'
import { seloVerificado } from '../selo.js'
import { icone } from '../icone-linha.js'
import { SELOS, ORDEM, arteDe, rotuloNivel } from '../selos.js'
import {
  resumoRelatos, filtrarRelatos, quantosMostrar, proximoLimite, rotuloMais, textoTempoRelato, rotuloRelato,
  estadoRelato, destaques, proximaConquista, tudoCompleto, passosProgresso, estadoEu, hashEu,
} from '../eu-regras.js'
import { mensagemAuth, entrarComGoogle } from './entrar.js'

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
    no('p', null, 'Qualquer pessoa pode ver o mapa. Para relatar ou confirmar um problema, você precisa de uma conta. Assim cada relato vem de uma pessoa de verdade.'),
    google, email, msg, sobre,
  )
  raiz.append(convite, cena)
  el.replaceChildren(raiz)
}


const ROMANOS = ['', 'I', 'II', 'III']
const etiquetaNivel = (e) => (SELOS[e.codigo].unica && e.nivel ? 'Conquista única' : rotuloNivel(e.nivel))

// Arte do emblema: em cor quando conquistado; em cinza, com cadeado, quando ainda falta.
function arte(codigo, nivel, aberto = nivel > 0) {
  const span = no('span', aberto ? 'arte' : 'arte bloqueado')
  const img = no('img')
  img.src = arteDe(codigo, nivel)
  img.alt = ''
  span.append(img)
  if (!aberto) {
    const cadeado = no('span', 'cadeado')
    cadeado.append(icone('lock', 16))
    span.append(cadeado)
  }
  return span
}

// Barras da próxima meta, uma por critério. Conquista única sem o selo: só o aviso.
function progresso(e) {
  if (SELOS[e.codigo].unica) {
    const feito = no('span', 'feito', e.nivel ? 'Primeiro relato publicado' : 'Aguardando o primeiro relato publicado')
    if (e.nivel) feito.prepend(icone('ok', 17))
    return feito
  }
  const passos = passosProgresso(e)
  if (!passos.length) {
    const feito = no('span', 'feito', 'Nível máximo')
    feito.prepend(icone('ok', 17))
    return feito
  }
  const raiz = no('span', 'progresso')
  raiz.append(no('span', 'sr', `Para o nível ${ROMANOS[e.nivel + 1]}`))
  for (const p of passos) {
    const conta = no('span', 'conta', p.texto)
    if (p.cumprido) conta.append(icone('ok', 15))
    const barra = no('span')
    barra.style.width = `${p.pct}%`
    const trilho = no('span', 'trilho')
    trilho.setAttribute('aria-hidden', 'true')
    trilho.append(barra)
    const passo = no('span', 'passo')
    passo.append(conta, trilho)
    raiz.append(passo)
  }
  return raiz
}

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
    v.setAttribute('aria-label', 'Conta verificada')
    v.removeAttribute('title')
    $('nome').after(v)
  }
  const numero = (n, texto) => {
    const s = no('span')
    s.append(no('b', null, String(n)), ` ${texto}`)
    return s
  }
  $('impacto').append(
    numero(enviados, enviados === 1 ? 'relato enviado' : 'relatos enviados'),
    numero(resolvidos, resolvidos === 1 ? 'resolvido' : 'resolvidos'),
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
    $('infoRelatos').textContent = `${qtd} de ${casos.length} relatos`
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

  // ----- meus emblemas -----
  const conquistados = emblemas.filter((e) => e.nivel >= 1).length
  $('qtd').textContent = `${conquistados} de ${ORDEM.length}`
  // A ficha de cada emblema chega com a coleção (Tarefa 8): por ora o toque leva à coleção.
  const irParaColecao = () => { location.hash = '#/eu?emblemas' }
  for (const e of destaques(emblemas)) {
    const b = no('button')
    b.type = 'button'
    b.setAttribute('aria-label', `${SELOS[e.codigo].nome} · ${etiquetaNivel(e)}`)
    b.append(arte(e.codigo, e.nivel), no('span', null, SELOS[e.codigo].nome))
    b.addEventListener('click', irParaColecao)
    $('destaques').append(b)
  }
  const proxima = proximaConquista(emblemas)
  if (proxima) {
    const b = no('button')
    b.type = 'button'
    const falta = no('span', 'falta')
    falta.append(no('small', null, 'Próxima conquista'), no('strong', null, SELOS[proxima.codigo].nome), progresso(proxima))
    b.append(arte(proxima.codigo, proxima.nivel), falta, icone('right', 17))
    b.addEventListener('click', irParaColecao)
    $('caminho').append(b)
  } else if (tudoCompleto(emblemas)) {
    $('caminho').append(no('p', null, 'Você chegou ao máximo em todos os emblemas.'))
  }
  $('todosSelos').append(icone('seta', 19))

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
    $('admin').textContent = resumo.precisa_mfa ? 'Administração' : `Administração (${pendentes})`
    $('admin').hidden = false
  }
  $('sair').addEventListener('click', async () => {
    await supabase.auth.signOut().catch(() => {})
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
      await supabase.auth.signOut()
      location.hash = '#/mapa'
    } catch (err) {
      if (!ativo()) return
      $('erroExcluir').textContent = mensagemDe(codigoDe(err))
      $('excluirSim').disabled = false
    }
  })
  $('fechar').append(icone('close', 22))
  $('fechar').addEventListener('click', () => $('ficha').close())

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
  let dados = null
  let resolvido = false // a primeira leitura da sessão já voltou
  const ativo = () => vivo
  const tela = document.getElementById('tela')
  const estado = estadoEu(location.hash)
  if (filtro && !/[?&]f=/.test(location.hash)) estado.filtro = filtro

  // A página (e o que ela mostra) é da conta que a abriu: ao trocar de conta, nada da anterior fica.
  const limpar = () => {
    desfazer?.()
    desfazer = null
    dados = null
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
      dados = { p, relatos: relatos ?? [], emblemas, resumo }
      ;({ desfazer } = telaLogada(el, { ativo, uid }, dados, estado, tela))
      const rolagem = history.state?.euRolagem
      if (rolagem > 0) tela.scrollTop = rolagem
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
