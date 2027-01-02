import { CATEGORIAS } from './categorias.js'

const MAPA = { tela: 'mapa', params: {} }
const FILTROS_LISTA = ['todos', 'pendente', 'aberto', 'resolvido']

function decodificar(s) {
  try { return decodeURIComponent(s) } catch { return null }
}

// Troca a rota sem empilhar histórico (o Voltar não cai de novo na rota barrada).
export function redirecionar(janela, hash) {
  const h = hash.startsWith('#') ? hash : '#' + hash
  if (typeof janela.location.replace === 'function') janela.location.replace(h)
  else janela.location.hash = hash
}

export function rotear(hash) {
  const [caminho, consulta = ''] = String(hash || '').replace(/^#\/?/, '').split('?', 2)
  const partes = caminho.split('/').filter(Boolean)
  const [a, b, resto] = partes
  if (resto !== undefined) return { ...MAPA }
  switch (a) {
    case undefined:
    case 'inicio-site':
      return { tela: 'inicio', params: {} }
    case 'mapa': {
      if (b === undefined) return { ...MAPA }
      if (b === 'relatar') return { tela: 'relatar', params: {} }
      if (b.startsWith('relatar-')) {
        const cat = b.slice('relatar-'.length)
        return CATEGORIAS.some((c) => c.id === cat)
          ? { tela: 'relatar', params: { categoria: cat } }
          : { ...MAPA }
      }
      if (b.startsWith('lista-')) {
        const filtro = b.slice('lista-'.length)
        return FILTROS_LISTA.includes(filtro)
          ? { tela: 'acompanhar', params: { filtro } }
          : { ...MAPA }
      }
      return { ...MAPA }
    }
    case 'p':
    case 'u': {
      const id = b ? decodificar(b) : null
      if (!id) return { ...MAPA }
      return { tela: a === 'p' ? 'detalhe' : 'perfil', params: { id } }
    }
    case 'numeros':
      return b === undefined ? { tela: 'inicio', params: { detalhes: true } } : { ...MAPA }
    case 'ranking':
      return { tela: 'inicio', params: { detalhes: true } }
    case 'e-agora': {
      if (b === undefined) return { tela: 'e-agora', params: {} }
      const id = decodificar(b)
      return id ? { tela: 'e-agora', params: { id } } : { ...MAPA }
    }
    case 'relatar': {
      if (b !== undefined) return { ...MAPA }
      const problema = new URLSearchParams(consulta).get('problema')
      return { tela: 'relatar', params: problema ? { problema } : {} }
    }
    case 'eu':
    case 'entrar':
    case 'apelido':
    case 'sobre':
    case 'admin':
      return b === undefined ? { tela: a, params: {} } : { ...MAPA }
    default:
      return { ...MAPA }
  }
}

// guarda(hash) -> hash de destino (ou o proprio hash). Se levar a outra rota, redireciona.
// Além do hashchange, o popstate que troca a busca (?p= do "Ver ponto no mapa", que entra por
// history.pushState): voltar ou avançar por essa entrada muda mais que o fragmento, e aí o
// navegador não dispara hashchange. Com a busca igual, o hashchange já cuida.
export function iniciarRoteador(telas, elemento, janela = window, guarda = null) {
  let desmontar = null
  let busca = janela.location.search
  // Endereço (busca + hash) da última montagem: um hashchange de verdade para o mesmo endereço
  // (já montado pelo popstate) não monta de novo. O hashchange sintético (irPara, "Ver ponto no
  // mapa") sempre monta.
  let montado = null
  const endereco = () => (janela.location.search ?? '') + janela.location.hash
  const ir = () => {
    busca = janela.location.search
    montado = endereco()
    if (typeof desmontar === 'function') desmontar()
    desmontar = null
    const hash = janela.location.hash
    const destino = guarda ? guarda(hash) : null
    if (destino && JSON.stringify(rotear(destino)) !== JSON.stringify(rotear(hash))) {
      elemento.replaceChildren() // nenhum quadro do markup antigo sob o CSS da nova rota
      redirecionar(janela, destino)
      return
    }
    const { tela, params } = rotear(hash)
    elemento.replaceChildren()
    const modulo = telas[tela]
    if (modulo && typeof modulo.montar === 'function') {
      desmontar = modulo.montar(elemento, params)
    } else {
      elemento.textContent = 'Em construção'
    }
    janela.dispatchEvent?.(new CustomEvent('tela', { detail: { tela, params } }))
  }
  const aoVoltar = () => {
    if (janela.location.search !== busca) ir()
  }
  const aoMudarHash = (e) => {
    if (e?.isTrusted && endereco() === montado) return
    ir()
  }
  janela.addEventListener('hashchange', aoMudarHash)
  janela.addEventListener('popstate', aoVoltar)
  ir()
  return () => {
    janela.removeEventListener?.('hashchange', aoMudarHash)
    janela.removeEventListener?.('popstate', aoVoltar)
    if (typeof desmontar === 'function') desmontar()
    desmontar = null
  }
}
