const MAPA = { tela: 'mapa', params: {} }

function decodificar(s) {
  try { return decodeURIComponent(s) } catch { return null }
}

export function rotear(hash) {
  const [caminho, consulta = ''] = String(hash || '').replace(/^#\/?/, '').split('?', 2)
  const partes = caminho.split('/').filter(Boolean)
  const [a, b, resto] = partes
  if (resto !== undefined) return { ...MAPA }
  switch (a) {
    case undefined:
    case 'mapa':
      return { ...MAPA }
    case 'p':
    case 'u': {
      const id = b ? decodificar(b) : null
      if (!id) return { ...MAPA }
      return { tela: a === 'p' ? 'detalhe' : 'perfil', params: { id } }
    }
    case 'numeros':
      return b === undefined ? { tela: 'numeros', params: {} } : { ...MAPA }
    case 'ranking':
      return { tela: 'numeros', params: {} }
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
export function iniciarRoteador(telas, elemento, janela = window, guarda = null) {
  let desmontar = null
  const ir = () => {
    if (typeof desmontar === 'function') desmontar()
    desmontar = null
    const hash = janela.location.hash
    const destino = guarda ? guarda(hash) : null
    if (destino && JSON.stringify(rotear(destino)) !== JSON.stringify(rotear(hash))) {
      janela.location.hash = destino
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
  janela.addEventListener('hashchange', ir)
  ir()
  return () => {
    janela.removeEventListener?.('hashchange', ir)
    if (typeof desmontar === 'function') desmontar()
    desmontar = null
  }
}
