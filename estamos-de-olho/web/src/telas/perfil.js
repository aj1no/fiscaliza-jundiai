// Perfil público de outra pessoa (#/u/<id>), no layout da referência (conta/perfil.js, modo "Perfil público"):
// faixa com o apelido e "Jundiaí, SP", e só os emblemas conquistados. Nenhum relato, contador ou meta.
// O perfil de quem está logado fica em eu.js.
import { no } from '../dom.js'
import { perfilPublico } from '../api.js'
import { ErroApp, mensagemDe } from '../erros.js'
import { seloVerificado } from '../selo.js'
import { filtrarColecao } from '../eu-regras.js'
import { SELOS } from '../selos.js'
import { cartao, fichaPublica, abrirFicha, ligarFicha } from './emblemas-ui.js'

const codigoDe = (err) => (err instanceof ErroApp ? err.codigo : 'desconhecido')

export function montar(el, params = {}) {
  let ativo = true
  const tela = document.getElementById('tela')
  const carregando = no('p', 'dica', 'Carregando...')
  carregando.setAttribute('role', 'status')
  el.replaceChildren(carregando)
  perfilPublico(params.id).then((p) => {
    if (!ativo) return
    if (!p) {
      const voltar = no('a', 'btn secundario', 'Ver os números da cidade')
      voltar.href = '#/numeros'
      el.replaceChildren(no('p', null, 'Perfil não encontrado.'), voltar)
      return
    }
    const pagina = document.getElementById('conta-publico').content.firstElementChild.cloneNode(true)
    const $ = (id) => pagina.querySelector('#' + id)
    $('nome').textContent = p.apelido ?? 'Conta'
    if (p.verificado) {
      const v = seloVerificado(26)
      v.id = 'verificada'
      v.removeAttribute('class')
      v.setAttribute('aria-label', 'Conta verificada')
      v.removeAttribute('title')
      $('nome').after(v)
    }
    $('impacto').textContent = 'Jundiaí, SP'
    // Só o que a conta conquistou (nível >= 1), na ordem do catálogo; códigos desconhecidos ficam de fora.
    const emblemas = filtrarColecao((p.emblemas ?? []).filter((e) => Object.hasOwn(SELOS, e.codigo)), 'conquistados')
    const abrir = (e, origem) => abrirFicha($('ficha'), fichaPublica(e), origem)
    if (emblemas.length) $('lista').append(...emblemas.map((e) => cartao(e, { publico: true, aoAbrir: abrir })))
    else $('lista').append(no('p', 'dica', 'Nenhum selo ainda.'))
    $('aviso').textContent = `${emblemas.length} ${emblemas.length === 1 ? 'emblema' : 'emblemas'}. Perfil público`
    ligarFicha($('ficha'), $('fechar'))
    tela?.removeAttribute('role') // o <main> da página assume o papel
    el.replaceChildren(pagina)
  }).catch((err) => {
    if (!ativo) return
    const p = no('p', 'detalhe-msg erro', mensagemDe(codigoDe(err)))
    p.setAttribute('role', 'alert')
    el.replaceChildren(p)
  })
  return () => {
    ativo = false
    tela?.setAttribute('role', 'main')
  }
}
