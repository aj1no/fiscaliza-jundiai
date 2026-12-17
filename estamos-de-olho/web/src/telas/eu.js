import { Mail, ChevronRight } from 'lucide'
import { DESTINOS, hrefDestino } from '../v5/inicio.js'
import { no } from '../dom.js'
import { supabase } from '../supabase.js'
import { estadoSessao } from '../sessao.js'
import { meuPerfil, meusRelatos, definirApelido, excluirMinhaConta, adminResumo } from '../api.js'
import { categoria } from '../categorias.js'
import { simboloCategoria, desenho } from '../v5/simbolos.js'
import { textoSituacaoRelato } from '../situacao.js'
import { textoHa } from '../formato.js'
import { ErroApp, mensagemDe } from '../erros.js'
import { seloVerificado } from '../selo.js'
import { mensagemAuth, entrarComGoogle } from './entrar.js'
import { listaSelos } from './perfil.js'
import { problemasMostrados, fraseAjuda, problemasConsertados, fraseConsertados } from '../progresso.js'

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

function listaRelatos(itens, filtro = 'todos') {
  if (filtro !== 'todos') {
    itens = itens.filter(r => r.status === filtro)
    if (!itens.length) return no('p', 'dica', 'Nenhum relato nesta situação.')
  }
  if (!itens.length) return no('p', 'dica', 'Você ainda não fez nenhum relato.')
  const ul = no('ul', 'eu-relatos')
  for (const r of itens) {
    const cat = categoria(r.categoria)
    const li = no('li')
    const a = no('a', 'eu-relato')
    a.href = `#/p/${encodeURIComponent(r.problema_id)}`
    const img = simboloCategoria(r.categoria, 'eu-relato-icone')
    const texto = no('span', 'eu-relato-texto')
    texto.append(
      no('strong', null, cat?.curto ?? 'Problema'),
      no('span', null, textoSituacaoRelato(r.status)),
      no('span', 'dica', textoHa(r.relatado_em)),
    )
    a.append(img, texto, desenho(ChevronRight))
    li.append(a)
    ul.append(li)
  }
  return ul
}

function telaLogada(el, { ativo, recarregar }, p, relatos, resumo, avisoOk, filtro) {
  const raiz = no('section', 'perfil eu-logado')

  const topo = no('header', 'perfil-topo')
  const h1 = no('h1', null, `Olá, ${p.apelido ?? 'cidadão'}`)
  if (p.verificado) h1.append(' ', seloVerificado())
  topo.append(h1)

  const cartao = no('div', 'eu-cartao')
  const n = problemasMostrados(relatos)
  const consertados = fraseConsertados(problemasConsertados(relatos), n)
  cartao.append(no('p', null, fraseAjuda(n)))
  if (consertados) cartao.append(no('p', null, consertados))
  cartao.append(listaSelos(p.selos))

  const relatosSecao = no('div', 'detalhe-secao')
  const filtros = no('nav', 'eu-filtros')
  filtros.setAttribute('aria-label', 'Filtrar meus relatos')
  for (const destino of DESTINOS) {
    const a = no('a', null, destino.filtro === 'todos' ? 'Todos' : destino.rotulo)
    a.href = hrefDestino(destino.filtro)
    if (destino.filtro === (filtro ?? 'todos')) a.setAttribute('aria-current', 'page')
    filtros.append(a)
  }
  relatosSecao.append(no(filtro ? 'h1' : 'h2', null, 'Meus relatos'), filtros, listaRelatos(relatos, filtro))
  if (filtro) {
    const conta = no('a', 'eu-linha', 'Minha conta')
    conta.href = '#/eu'
    const criar = no('a', 'btn', 'Relatar um problema')
    criar.href = '#mapa/relatar'
    raiz.append(relatosSecao, criar, conta)
    el.replaceChildren(raiz)
    return
  }

  // Linhas simples
  const apelidoLinha = no('div', 'eu-apelido')
  const mudar = no('button', 'eu-linha', 'Mudar meu apelido')
  mudar.type = 'button'
  mudar.addEventListener('click', () => {
    apelidoLinha.replaceChildren(formApelido(p, ativo, recarregar, () => {
      apelidoLinha.replaceChildren(mudar)
      mudar.focus()
    }))
    apelidoLinha.querySelector('input').focus()
  })
  apelidoLinha.append(mudar)

  const sobre = no('a', 'eu-linha', 'Sobre o Juntos de Olho')
  sobre.href = '#/sobre'
  const sair = no('button', 'eu-linha', 'Sair')
  sair.type = 'button'
  sair.addEventListener('click', async () => {
    await supabase.auth.signOut().catch(() => {})
    location.hash = '#/mapa'
  })

  const linhas = [apelidoLinha]
  if (resumo) {
    const pendentes = resumo.observacao + resumo.em_analise
    const admin = no('a', 'eu-linha', resumo.precisa_mfa ? 'Administração' : `Administração (${pendentes})`)
    admin.href = '#/admin'
    linhas.push(admin)
  }
  linhas.push(sobre, sair)

  raiz.append(topo)
  if (avisoOk) {
    const ok = no('p', 'detalhe-msg ok', avisoOk)
    ok.setAttribute('role', 'status')
    ok.tabIndex = -1
    raiz.append(ok)
    queueMicrotask(() => ok.focus())
  }
  raiz.append(cartao, relatosSecao, ...linhas, blocoExcluir(p, ativo))
  el.replaceChildren(raiz)
}

function formApelido(p, ativo, recarregar, cancelarForm) {
  const form = no('form', 'perfil-form')
  form.noValidate = true
  const rot = no('label', null, 'Apelido')
  rot.htmlFor = 'eu-apelido'
  const campo = no('input')
  campo.id = 'eu-apelido'
  campo.type = 'text'
  campo.minLength = 3
  campo.maxLength = 20
  campo.autocomplete = 'nickname'
  campo.autocapitalize = 'none'
  campo.spellcheck = false
  campo.value = p.apelido ?? ''
  const dica = no('p', 'dica', '3 a 20 letras, números, _ . -')
  dica.id = 'eu-apelido-regra'
  const erro = no('p', 'erro')
  erro.setAttribute('role', 'alert')
  campo.setAttribute('aria-describedby', 'eu-apelido-regra')
  const salvar = no('button', null, 'Salvar apelido')
  salvar.type = 'submit'
  const cancelar = no('button', 'secundario', 'Cancelar')
  cancelar.type = 'button'
  cancelar.addEventListener('click', cancelarForm)
  form.append(rot, campo, dica, erro, salvar, cancelar)
  form.addEventListener('submit', async (e) => {
    e.preventDefault()
    const novo = campo.value.trim()
    if (novo === p.apelido) { cancelarForm(); return }
    erro.textContent = ''
    salvar.disabled = true
    try {
      await definirApelido(novo)
      if (!ativo()) return
      window.dispatchEvent(new CustomEvent('perfil-atualizado'))
      recarregar('Apelido mudado.')
    } catch (err) {
      if (!ativo()) return
      erro.textContent = mensagemDe(codigoDe(err))
      salvar.disabled = false
    }
  })
  return form
}

function blocoExcluir(p, ativo) {
  const caixa = no('div', 'perfil-excluir')
  const abrir = no('button', 'secundario excluir-conta', 'Excluir minha conta')
  abrir.type = 'button'
  caixa.append(abrir)
  abrir.addEventListener('click', () => {
    const form = no('form', 'perfil-form')
    form.noValidate = true
    form.append(no('p', null, 'Isso apaga seu perfil e seus dados pessoais. Seus relatos continuam no mapa, sem identificação. Não dá para desfazer.'))
    const rot = no('label', null, `Para confirmar, digite seu apelido (${p.apelido})`)
    rot.htmlFor = 'eu-confirma'
    const campo = no('input')
    campo.id = 'eu-confirma'
    campo.type = 'text'
    campo.autocomplete = 'off'
    campo.spellcheck = false
    const erro = no('p', 'erro')
    erro.setAttribute('role', 'alert')
    const ok = no('button', null, 'Excluir definitivamente')
    ok.type = 'submit'
    ok.disabled = true
    const cancelar = no('button', 'secundario', 'Cancelar')
    cancelar.type = 'button'
    cancelar.addEventListener('click', () => { caixa.replaceChildren(abrir); abrir.focus() })
    campo.addEventListener('input', () => { ok.disabled = campo.value.trim() !== p.apelido })
    form.append(rot, campo, erro, ok, cancelar)
    form.addEventListener('submit', async (e) => {
      e.preventDefault()
      if (campo.value.trim() !== p.apelido) return
      ok.disabled = true
      erro.textContent = ''
      try {
        await excluirMinhaConta()
        await supabase.auth.signOut()
        location.hash = '#/mapa'
      } catch (err) {
        if (!ativo()) return
        erro.textContent = mensagemDe(codigoDe(err))
        ok.disabled = false
      }
    })
    caixa.replaceChildren(form)
    campo.focus()
  })
  return caixa
}

// Sem usuário: porta de entrada. Com usuário: o perfil de quem está logado.
export function montar(el, { filtro } = {}) {
  let vivo = true
  let seq = 0
  const ativo = () => vivo

  const carregando = () => {
    const p = no('p', 'dica', 'Carregando...')
    p.setAttribute('role', 'status')
    el.replaceChildren(p)
  }

  const falha = (codigo) => {
    const raiz = no('section', 'perfil')
    const msg = no('p', 'detalhe-msg erro', mensagemDe(codigo))
    msg.setAttribute('role', 'alert')
    const de_novo = no('button', null, 'Tentar de novo')
    de_novo.type = 'button'
    de_novo.addEventListener('click', () => carregar())
    raiz.append(msg, de_novo)
    el.replaceChildren(raiz)
  }

  async function carregar(avisoOk = null) {
    const minha = ++seq
    carregando()
    try {
      const { usuario } = await estadoSessao()
      if (!vivo || minha !== seq) return
      if (!usuario) { telaSemLogin(el, ativo); return }
      const [p, relatos, resumo] = await Promise.all([
        meuPerfil(), meusRelatos(), adminResumo().catch(() => null),
      ])
      if (!vivo || minha !== seq) return
      if (!p) {
        const msg = no('p', 'detalhe-msg erro', mensagemDe('conta_excluida'))
        msg.setAttribute('role', 'alert')
        el.replaceChildren(msg)
        return
      }
      telaLogada(el, { ativo, recarregar: carregar }, p, relatos ?? [], resumo, avisoOk, filtro)
    } catch (err) {
      if (!vivo || minha !== seq) return
      falha(codigoDe(err))
    }
  }

  carregar()
  return () => { vivo = false }
}
