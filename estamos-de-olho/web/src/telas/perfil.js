import { no } from '../dom.js'
import { supabase } from '../supabase.js'
import { meuPerfil, perfilPublico, meusRelatos, definirApelido, excluirMinhaConta, adminResumo } from '../api.js'
import { selosDe } from '../selos.js'
import { categoria } from '../categorias.js'
import { ROTULOS_STATUS, textoHa } from '../formato.js'
import { ErroApp, mensagemDe } from '../erros.js'
import { seloVerificado } from './ranking.js'

const codigoDe = (err) => (err instanceof ErroApp ? err.codigo : 'desconhecido')

function listaSelos(codigos) {
  const itens = selosDe(codigos)
  if (!itens.length) return no('p', 'dica', 'Nenhum selo ainda.')
  const ul = no('ul', 'selos')
  for (const s of itens) {
    const li = no('li', 'selo')
    const ic = no('span', 'selo-icone')
    ic.innerHTML = s.icone // constante do código (selos.js), nunca dado do banco
    ic.setAttribute('aria-hidden', 'true')
    const txt = no('span')
    txt.append(no('strong', null, s.nome), no('br'), no('small', 'dica', s.descricao))
    li.append(ic, txt)
    ul.append(li)
  }
  return ul
}

function cabecalho(p) {
  const h = no('header', 'perfil-topo')
  const h1 = no('h1', null, p.apelido ?? 'Conta')
  if (p.verificado) h1.append(' ', seloVerificado())
  h.append(h1, no('p', 'perfil-pontos', `${p.pontos} ${p.pontos === 1 ? 'ponto' : 'pontos'}`))
  return h
}

function secao(titulo, ...filhos) {
  const s = no('div', 'detalhe-secao')
  s.append(no('h2', null, titulo), ...filhos)
  return s
}

export function montar(el, params = {}) {
  return params.id ? montarPublico(el, params.id) : montarEu(el)
}

function montarPublico(el, id) {
  let ativo = true
  const raiz = no('section', 'perfil')
  raiz.append(no('p', 'dica', 'Carregando...'))
  el.replaceChildren(raiz)
  perfilPublico(id).then((p) => {
    if (!ativo) return
    if (!p) {
      const voltar = no('a', 'btn secundario', 'Ver ranking')
      voltar.href = '#/ranking/cidadaos'
      raiz.replaceChildren(no('p', null, 'Perfil não encontrado.'), voltar)
      return
    }
    raiz.replaceChildren(cabecalho(p), secao('Selos', listaSelos(p.selos)))
  }).catch((err) => {
    if (!ativo) return
    const p = no('p', 'detalhe-msg erro', mensagemDe(codigoDe(err)))
    p.setAttribute('role', 'alert')
    raiz.replaceChildren(p)
  })
  return () => { ativo = false }
}

function montarEu(el) {
  let ativo = true
  let seq = 0
  const raiz = no('section', 'perfil')
  el.replaceChildren(raiz)
  let msg = null

  const aviso = (texto, tipo) => {
    msg = no('p', `detalhe-msg ${tipo}`, texto)
    msg.setAttribute('role', tipo === 'erro' ? 'alert' : 'status')
    return msg
  }

  function formApelido(p, aoSalvar) {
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
    campo.spellcheck = false
    campo.value = p.apelido ?? ''
    const erro = no('p', 'erro')
    erro.setAttribute('role', 'alert')
    const salvar = no('button', null, 'Salvar apelido')
    salvar.type = 'submit'
    form.append(rot, campo, erro, salvar)
    form.addEventListener('submit', async (e) => {
      e.preventDefault()
      const novo = campo.value.trim()
      if (novo === p.apelido) return
      erro.textContent = ''
      salvar.disabled = true
      try {
        await definirApelido(novo)
        if (!ativo) return
        window.dispatchEvent(new CustomEvent('perfil-atualizado'))
        aoSalvar()
      } catch (err) {
        if (!ativo) return
        erro.textContent = mensagemDe(codigoDe(err))
        salvar.disabled = false
      }
    })
    return form
  }

  function blocoExcluir(p) {
    const caixa = no('div', 'perfil-excluir')
    const abrir = no('button', 'secundario', 'Excluir minha conta')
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
      cancelar.addEventListener('click', () => caixa.replaceChildren(abrir))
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
          if (!ativo) return
          erro.textContent = mensagemDe(codigoDe(err))
          ok.disabled = false
        }
      })
      caixa.replaceChildren(form)
      campo.focus()
    })
    return caixa
  }

  function listaRelatos(itens) {
    if (!itens.length) return no('p', 'dica', 'Você ainda não fez nenhum relato.')
    const ul = no('ul', 'perfil-relatos')
    for (const r of itens) {
      const li = no('li')
      const a = no('a', null, categoria(r.categoria)?.rotulo ?? 'Problema')
      a.href = `#/p/${encodeURIComponent(r.problema_id)}`
      li.append(a, no('span', 'dica', ` · ${ROTULOS_STATUS[r.status] ?? r.status} · ${textoHa(r.relatado_em)}`))
      ul.append(li)
    }
    return ul
  }

  async function carregar() {
    const minha = ++seq
    raiz.replaceChildren(no('p', 'dica', 'Carregando...'))
    try {
      const [p, relatos, resumo] = await Promise.all([
        meuPerfil(), meusRelatos(), adminResumo().catch(() => null),
      ])
      if (!ativo || minha !== seq) return
      if (!p) {
        raiz.replaceChildren(aviso(mensagemDe('conta_excluida'), 'erro'))
        return
      }
      const sair = no('button', 'secundario', 'Sair')
      sair.type = 'button'
      sair.addEventListener('click', async () => {
        await supabase.auth.signOut().catch(() => {})
        location.hash = '#/mapa'
      })
      const pendentes = resumo ? resumo.observacao + resumo.em_analise : 0
      const admin = resumo
        ? secao('Administração', Object.assign(no('a', null, pendentes > 0 ? `Administração (${pendentes})` : 'Administração'), { href: '#/admin' }))
        : null
      raiz.replaceChildren(
        cabecalho(p),
        secao('Apelido', formApelido(p, carregar)),
        secao('Selos', listaSelos(p.selos)),
        secao('Meus relatos', listaRelatos(relatos ?? [])),
        ...(admin ? [admin] : []),
        secao('Conta', sair, blocoExcluir(p)),
      )
    } catch (err) {
      if (!ativo || minha !== seq) return
      raiz.replaceChildren(aviso(mensagemDe(codigoDe(err)), 'erro'))
    }
  }

  carregar()
  return () => { ativo = false }
}
