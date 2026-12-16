// Home da v5 (main#capa de juntos-verde/index.html). Nunca pede localização: "Perto de mim"
// só leva ao mapa, como na v5.
import {
  createElement, Construction, Sprout, Lightbulb, Trash2, Footprints, Signpost, TreeDeciduous, Droplets, MessageCircle,
} from 'lucide'
import { no } from '../dom.js'
import { icon } from '../v5/lugares.js'
import { abrirV5, telaAnterior } from '../v5/casca.js'
import { ATALHOS, DESTINOS, hrefAtalho, hrefDestino } from '../v5/inicio.js'

// Mesmo mapeamento da v5 (fiscalizacao.js): um ícone por categoria, na ordem dos atalhos.
const SIMBOLOS = {
  buraco: Construction,
  mato_alto: Sprout,
  iluminacao: Lightbulb,
  lixo_entulho: Trash2,
  calcada: Footprints,
  sinalizacao: Signpost,
  arvore: TreeDeciduous,
  vazamento_esgoto: Droplets,
  outros: MessageCircle,
}
const desenho = (icone) => createElement(icone, { 'aria-hidden': 'true', 'stroke-width': 2 })

export const TITULO = 'Juntos de Olho • Jundiaí, SP'

// Foco a devolver ao voltar para a home (como o `origemFoco` da v5).
let focoGuardado = null

function linkRodape(texto, href) {
  const a = no('a', 'rodape-link', texto)
  a.href = href
  return a
}

export function montar(el) {
  const { conteudo: capa, fechar } = abrirV5(el, 'v5-inicio', TITULO)
  try {
    const $ = (id) => capa.querySelector('#' + id)

    for (const { id, rotulo } of ATALHOS) {
      const link = no('a')
      link.href = hrefAtalho(id)
      link.append(desenho(SIMBOLOS[id]), no('span', null, rotulo), icon('link'))
      $('tipos').append(link)
    }
    for (const { rotulo, filtro } of DESTINOS) {
      const link = no('a')
      link.href = hrefDestino(filtro)
      link.append(no('span', null, rotulo), icon('link'))
      $('destinos').append(link)
    }

    $('perto').addEventListener('click', () => { location.hash = 'mapa' })
    $('relatar-capa').addEventListener('click', () => { location.hash = 'mapa/relatar' })

    // Acesso às telas da conta e dos números: discretos, na linha de texto do rodapé.
    const links = no('span', 'rodape-links')
    links.append(linkRodape('Minha conta', '#/eu'), ' · ', linkRodape('Números da cidade', '#/numeros'))
    capa.querySelector('.rodape > span').append(links)

    // Foco ao chegar (navegar() da v5): nada na abertura da página; vindo do projeto, no link
    // "Sobre o projeto"; vindo de um link da home, nele de novo; senão, no título.
    const anterior = telaAnterior()
    const guardado = focoGuardado && capa.querySelector(focoGuardado)
    focoGuardado = null
    if (anterior === 'sobre' && location.hash !== '#inicio-site') $('projeto').focus()
    else if (anterior !== null && anterior !== 'sobre' && guardado) guardado.focus()
    else if (anterior !== null) {
      window.scrollTo(0, 0)
      $('nome').focus({ preventScroll: true })
    }

    return () => {
      const ativo = document.activeElement
      if (ativo && capa.contains(ativo) && ativo !== $('projeto')) {
        if (ativo.id) focoGuardado = '#' + ativo.id
        else if (ativo.getAttribute('href')) focoGuardado = `a[href="${ativo.getAttribute('href')}"]`
      }
      fechar()
    }
  } catch (e) {
    fechar()
    throw e
  }
}
