// Home da v5 (main#capa de juntos-verde/index.html). Nunca pede localização: "Perto de mim"
// só leva ao mapa, como na v5. No lugar dos atalhos, os "Números da cidade" dos últimos 30 dias
// (prévia das 10:13 de 17/12 aprovada pelo dono).
import { estatisticas } from '../api.js'
import { abrirV5, telaAnterior } from '../v5/casca.js'
import { ligarResumoCidade } from '../v5/resumo-cidade.js'
import { ligarExpansor, montarDetalhes } from '../numeros-detalhes.js'

export const TITULO = 'Juntos de Olho • Jundiaí, SP'

// Foco a devolver ao voltar para a home (como o `origemFoco` da v5).
let focoGuardado = null

export function montar(el, params = {}) {
  const { conteudo: capa, fechar } = abrirV5(el, 'v5-inicio', TITULO)
  let ativa = true
  try {
    const $ = (id) => capa.querySelector('#' + id)

    // Números da cidade (v5/resumo-cidade.js). Resposta que chega depois de sair da home é descartada.
    // "Ver detalhes" expande os números ali mesmo, com os dados que a home já buscou (nenhuma outra
    // chamada). #/numeros e #/ranking chegam aqui com params.detalhes e abrem já expandido.
    let expansor = null
    const aoCarregar = (est) => {
      if (expansor || !ativa) return
      const area = $('detalhes-cidade')
      expansor = ligarExpansor({
        botao: $('ver-numeros'),
        area,
        fim: $('fim-detalhes'),
        montar: () => montarDetalhes(area.querySelector('.conteudo-local'), est),
        reduzido: () => matchMedia('(prefers-reduced-motion: reduce)').matches,
        janela: window,
      })
      if (params.detalhes) expansor.abrir()
    }
    ligarResumoCidade({ resumo: $('resumo-cidade'), aviso: $('aviso-cidade'), buscar: estatisticas, ativa: () => ativa, aoCarregar })()

    $('perto').addEventListener('click', () => { location.hash = 'mapa' })
    $('relatar-capa').addEventListener('click', () => { location.hash = 'mapa/relatar' })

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
      expansor?.destruir()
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
