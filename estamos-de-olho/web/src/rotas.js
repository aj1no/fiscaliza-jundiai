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
// Guarda so o hash pedido e a hora, nunca coordenadas.
const RETORNAVEIS = new Set(['relatar', 'acompanhar'])
export const VALIDADE_RETORNO_MS = 30 * 60 * 1000

function retornoValido(guardado, agoraMs) {
  if (!guardado || typeof guardado.hash !== 'string' || !guardado.hash.startsWith('#')) return false
  if (typeof guardado.ts !== 'number' || guardado.ts > agoraMs) return false
  if (agoraMs - guardado.ts > VALIDADE_RETORNO_MS) return false
  return RETORNAVEIS.has(rotear(guardado.hash).tela)
}

// Decide o que fazer com a intencao de retorno a cada navegacao.
//  estado: { usuario }; hashPedido: rota pedida; destino: resultado de proximaRota;
//  guardado: { hash, ts } | null; agoraMs: relogio; vindoDoOAuth: marca de login Google em curso.
// Devolve { guardar: {hash, ts} | null, limpar: boolean, destino, consumirOAuth: boolean }.
export function decidirRetorno({ usuario }, hashPedido, destino, guardado, agoraMs, vindoDoOAuth = false) {
  const pedido = normalizar(hashPedido)
  const { tela } = rotear(pedido)
  const valido = retornoValido(guardado, agoraMs)
  const consumirOAuth = tela === 'inicio' && vindoDoOAuth
  let limpar = guardado != null && !valido // expirada ou invalida
  if (!usuario) {
    if (RETORNAVEIS.has(tela)) return { guardar: { hash: pedido, ts: agoraMs }, limpar: false, destino, consumirOAuth }
    // 'eu' e onde o login comeca (relatar deslogado cai aqui): nao apaga a intencao.
    if (tela !== 'entrar' && tela !== 'apelido' && tela !== 'eu') limpar = limpar || guardado != null
    return { guardar: null, limpar, destino, consumirOAuth }
  }
  // Logado: o retorno dispara ao sair de entrar/apelido para #/eu, ou ao voltar do login
  // do Google (recarrega na home, sem passar por entrar).
  const dispara = valido && (
    ((tela === 'entrar' || tela === 'apelido') && destino === '#/eu') ||
    (tela === 'inicio' && vindoDoOAuth && destino === pedido)
  )
  if (dispara) return { guardar: null, limpar: true, destino: guardado.hash, consumirOAuth }
  return { guardar: null, limpar, destino, consumirOAuth }
}
