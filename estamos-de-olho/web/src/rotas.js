import { rotear } from './router.js'

const EXIGEM_LOGIN = new Set(['relatar', 'apelido', 'acompanhar'])

function normalizar(rota) {
  const s = String(rota ?? '')
  return s.startsWith('#') ? s : `#/${s}`
}

// Decide para onde ir. "Logado" vem do usuario da sessao: meuPerfil() devolve null
// tambem para conta banida/excluida, entao perfil nulo NAO significa deslogado.
export function proximaRota({ usuario, perfil }, rotaPedida) {
  const hash = normalizar(rotaPedida)
  const { tela } = rotear(hash)
  if (!usuario) {
    if (tela === 'relatar') return '#/eu'
    return EXIGEM_LOGIN.has(tela) ? '#/entrar' : hash
  }
  const semApelido = perfil != null && !perfil.apelido
  if (semApelido) return tela === 'apelido' ? hash : '#/apelido'
  if (tela === 'entrar' || tela === 'apelido') return '#/eu'
  return hash
}

// Retorno pos-login. Logica pura; o armazenamento (sessionStorage) fica na borda (sessao.js).
// Guarda so o hash pedido, nunca coordenadas.
const RETORNAVEIS = new Set(['relatar', 'acompanhar'])

// Hash a lembrar quando um visitante deslogado e desviado de uma rota que exige login; senao null.
export function intencaoParaGuardar({ usuario }, rotaPedida) {
  if (usuario) return null
  const hash = normalizar(rotaPedida)
  return RETORNAVEIS.has(rotear(hash).tela) ? hash : null
}

// Se a guarda mandou um usuario logado de entrar/apelido para o destino padrao (#/eu) e ha um
// retorno valido guardado, devolve-o e pede para limpar (uso unico). Caso contrario, mantem o destino.
export function aplicarRetorno({ usuario }, rotaPedida, destino, retorno) {
  const { tela } = rotear(normalizar(rotaPedida))
  const valido = typeof retorno === 'string' && RETORNAVEIS.has(rotear(retorno).tela)
  if (usuario && (tela === 'entrar' || tela === 'apelido') && destino === '#/eu' && valido) {
    return { destino: retorno, limpar: true }
  }
  return { destino, limpar: false }
}
