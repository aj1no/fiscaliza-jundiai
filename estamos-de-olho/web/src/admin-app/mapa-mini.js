// Minimapa da Visão geral (kit: dash.js:325-344): uma bolha por bairro, no centro do cadastro. É um agregado:
// a bolha nunca é a posição de uma ocorrência.
import { no } from '../dom.js'
import { contagem, numero } from './formato.js'
import { tamanhoDoGrupo } from './mapa-classes.js'

const CASA = { center: [-46.882, -23.188], zoom: 11.7 }

// bairros: linhas de admin_mapa_bairros. aoEscolher(bairro_id). aoFalhar(tentarDeNovo). Devolve { mostrar, dispose, recriar }.
export function montarMini(caixa, { aoEscolher, aoFalhar, importar = () => import('./mapa-base.js') }) {
  let ativo = true
  let atual = null
  let base = null
  let marcas = []
  let bairros = []
  let escolhido = null

  function marcar() {
    for (const m of marcas) m.remove()
    marcas = bairros.filter((b) => b.total > 0 && b.centro).map((b) => {
      const el = no('button', 'bubble', numero(b.total))
      el.type = 'button'
      el.title = `${b.nome} · ${contagem(b.total, 'ocorrência', 'ocorrências')}`
      el.style.width = el.style.height = tamanhoDoGrupo(b.total, 1.35, 57) + 'px'
      el.addEventListener('click', () => aoEscolher(b.bairro_id))
      const m = base.marcador(el, [b.centro.lng, b.centro.lat], atual)
      el.setAttribute('aria-label', el.title)
      return m
    })
  }
  const lugar = () => {
    const c = bairros.find((b) => b.bairro_id === escolhido)?.centro
    return c ? { center: [c.lng, c.lat], zoom: 14 } : CASA
  }
  function criar() {
    atual?.remove()
    atual = null
    marcas = []
    caixa.replaceChildren()
    atual = base.criarMapaDoPainel(caixa, { ...lugar(), scrollZoom: false }).mapa
    marcar()
  }

  function falhou(e) {
    console.error(e)
    if (ativo) aoFalhar(() => mostrar(bairros, escolhido))
  }
  async function mostrar(lista, bairroEscolhido) {
    const mudou = bairroEscolhido !== escolhido
    bairros = lista
    escolhido = bairroEscolhido
    try {
      base ??= await importar()
      if (!ativo) return
      if (!atual) return criar()
      if (mudou) atual.jumpTo(lugar())
      marcar()
    } catch (e) { falhou(e) }
  }

  return {
    mostrar,
    recriar() { if (atual) try { criar() } catch (e) { falhou(e) } },
    dispose() { ativo = false; atual?.remove(); atual = null },
  }
}
