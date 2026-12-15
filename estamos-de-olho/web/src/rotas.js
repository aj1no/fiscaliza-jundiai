import { rotear } from './router.js'

const EXIGEM_LOGIN = new Set(['relatar', 'apelido'])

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
