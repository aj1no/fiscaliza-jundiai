import { rotear } from './router.js'

// supabase.js e api.js sao importados sob demanda para que proximaRota
// (funcao pura) possa ser testada sem as variaveis VITE_* do cliente.

const EXIGEM_LOGIN = new Set(['relatar', 'eu', 'apelido'])

function normalizar(rota) {
  const s = String(rota ?? '')
  return s.startsWith('#') ? s : `#/${s}`
}

// Decide para onde ir. "Logado" vem do usuario da sessao: meuPerfil() devolve null
// tambem para conta banida/excluida, entao perfil nulo NAO significa deslogado.
export function proximaRota({ usuario, perfil }, rotaPedida) {
  const hash = normalizar(rotaPedida)
  const { tela } = rotear(hash)
  if (!usuario) return EXIGEM_LOGIN.has(tela) ? '#/entrar' : hash
  const semApelido = perfil != null && !perfil.apelido
  if (semApelido) return tela === 'apelido' ? hash : '#/apelido'
  if (tela === 'entrar' || tela === 'apelido') return '#/eu'
  return hash
}

let atual = { usuario: null, perfil: null }
let recuperando = typeof location !== 'undefined' && /(^|[#&])type=recovery(&|$)/.test(location.hash || '')

export const sessaoAtual = () => atual
export const emRecuperacaoDeSenha = () => recuperando
export const encerrarRecuperacao = () => { recuperando = false }

export async function estadoSessao() {
  const { supabase } = await import('./supabase.js')
  const { meuPerfil } = await import('./api.js')
  const { data } = await supabase.auth.getSession()
  const usuario = data?.session?.user ?? null
  let perfil = null
  if (usuario) {
    try { perfil = await meuPerfil() } catch { perfil = null }
  }
  atual = { usuario, perfil }
  return atual
}

// cb(evento, estado). Chamado fora do callback do supabase-js para poder usar await dentro dele sem travar.
export async function aoMudarSessao(cb) {
  const { supabase } = await import('./supabase.js')
  const { data } = supabase.auth.onAuthStateChange((evento) => {
    if (evento === 'PASSWORD_RECOVERY') recuperando = true
    setTimeout(async () => cb(evento, await estadoSessao()), 0)
  })
  return () => data.subscription.unsubscribe()
}
