// Perfil público de outra pessoa (#/u/<id>), no layout da referência (conta/perfil.js, modo "Perfil público"):
// faixa com o apelido e "Juntos de Olho · Jundiaí", e só os emblemas conquistados. Nenhum relato, contador ou meta.
// O perfil de quem está logado fica em eu.js.
import { no } from '../dom.js'
import { perfilPublico } from '../api.js'
import { ErroApp, mensagemDe } from '../erros.js'
import { seloVerificado, ROTULO_VERIFICADO } from '../selo.js'
import { filtrarColecao, TXT_PERFIL_VAZIO, textoAvisoColecao } from '../eu-regras.js'
import { SELOS } from '../selos.js'
import { cartao, fichaPublica, abrirFicha, ligarFicha } from './emblemas-ui.js'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const codigoDe = (err) => (err instanceof ErroApp ? err.codigo : 'desconhecido')

export function montar(el, params = {}) {
  let ativo = true
  let ficha = null
  const tela = document.getElementById('tela')

  const naoEncontrado = () => {
    const voltar = no('a', 'btn secundario', 'Ver os números da cidade')
    voltar.href = '#/numeros'
    el.replaceChildren(no('p', null, 'Perfil não encontrado.'), voltar)
  }

  function carregar() {
    const carregando = no('p', 'dica', 'Carregando...')
    carregando.setAttribute('role', 'status')
    el.replaceChildren(carregando)
    // Um id que não é uuid nunca existe: nem chama o servidor.
    if (!UUID.test(String(params.id ?? ''))) { naoEncontrado(); return }
    perfilPublico(params.id).then((p) => {
      if (!ativo) return
      if (!p) { naoEncontrado(); return }
      const pagina = document.getElementById('conta-publico').content.firstElementChild.cloneNode(true)
      const $ = (id) => pagina.querySelector('#' + id)
      $('nome').textContent = p.apelido ?? 'Conta'
      if (p.verificado) {
        const v = seloVerificado(26)
        v.id = 'verificada'
        v.removeAttribute('class')
        v.setAttribute('aria-label', ROTULO_VERIFICADO)
        v.removeAttribute('title')
        $('nome').after(v)
      }
      $('impacto').textContent = 'Juntos de Olho · Jundiaí'
      // Só o que a conta conquistou (nível >= 1), na ordem do catálogo; códigos desconhecidos ficam de fora.
      const emblemas = filtrarColecao((p.emblemas ?? []).filter((e) => Object.hasOwn(SELOS, e.codigo)), 'conquistados')
      const abrir = (e, origem) => abrirFicha($('ficha'), fichaPublica(e), origem)
      if (emblemas.length) $('lista').append(...emblemas.map((e) => cartao(e, { publico: true, aoAbrir: abrir })))
      else $('lista').append(no('p', 'dica', TXT_PERFIL_VAZIO))
      $('aviso').textContent = textoAvisoColecao(emblemas.length, 'Perfil público')
      ligarFicha($('ficha'), $('fechar'))
      ficha = $('ficha')
      tela?.removeAttribute('role') // o <main> da página assume o papel
      document.title = 'Perfil público · Juntos de Olho'
      el.replaceChildren(pagina)
    }).catch((err) => {
      if (!ativo) return
      const msg = no('p', 'detalhe-msg erro', mensagemDe(codigoDe(err)))
      msg.setAttribute('role', 'alert')
      const de_novo = no('button', null, 'Tentar de novo')
      de_novo.type = 'button'
      de_novo.addEventListener('click', carregar)
      el.replaceChildren(msg, de_novo)
    })
  }

  carregar()
  return () => {
    ativo = false
    if (ficha?.open) ficha.close()
    tela?.setAttribute('role', 'main')
  }
}
