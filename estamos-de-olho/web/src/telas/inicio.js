// Home da v5 (main#capa de juntos-verde/index.html). Nunca pede localização: "Perto de mim"
// só leva ao mapa, como na v5. No lugar dos atalhos, os "Números da cidade" dos últimos 30 dias
// (prévia das 10:13 de 17/12 aprovada pelo dono).
import { no } from '../dom.js'
import { estatisticas } from '../api.js'
import { abrirV5, telaAnterior } from '../v5/casca.js'
import { metricasDaCidade, notaMoradores, PERIODO_CIDADE } from '../v5/inicio.js'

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
  let ativa = true
  try {
    const $ = (id) => capa.querySelector('#' + id)

    // Números da cidade: carregando, as quatro métricas (com a linha dos moradores) ou o erro com
    // "Tentar novamente". Resposta que chega depois de sair da home é descartada.
    const resumo = $('resumo-cidade')
    const carregarResumo = async () => {
      resumo.replaceChildren(no('p', 'estado-cidade', 'Carregando os números…'))
      let est
      try {
        est = await estatisticas(PERIODO_CIDADE)
      } catch {
        if (!ativa) return
        const tentar = no('button', 'tentar-cidade', 'Tentar novamente')
        tentar.type = 'button'
        tentar.addEventListener('click', carregarResumo)
        resumo.replaceChildren(no('p', 'estado-cidade', 'Não foi possível carregar os números.'), tentar)
        return
      }
      if (!ativa) return
      const grade = no('dl', 'metricas-cidade')
      for (const [rotulo, valor] of metricasDaCidade(est ?? {})) {
        const celula = no('div')
        celula.append(no('dt', null, rotulo), no('dd', null, valor))
        grade.append(celula)
      }
      resumo.replaceChildren(grade)
      const nota = notaMoradores(est ?? {})
      if (nota) resumo.append(no('p', 'participacao', nota))
    }
    carregarResumo()

    $('perto').addEventListener('click', () => { location.hash = 'mapa' })
    $('relatar-capa').addEventListener('click', () => { location.hash = 'mapa/relatar' })

    // Acesso à conta: discreto, na linha de texto do rodapé (os números têm a seção #cidade).
    const links = no('span', 'rodape-links')
    links.append(linkRodape('Minha conta', '#/eu'))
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
      ativa = false
      const ativo = document.activeElement
      if (ativo && capa.contains(ativo) && ativo !== $('projeto')) {
        if (ativo.id) focoGuardado = '#' + ativo.id
        else if (ativo.getAttribute('href')) focoGuardado = `a[href="${ativo.getAttribute('href')}"]`
      }
      fechar()
    }
  } catch (e) {
    ativa = false
    fechar()
    throw e
  }
}
