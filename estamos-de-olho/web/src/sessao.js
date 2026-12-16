import { rotear } from './router.js'
import { proximaRota, decidirRetorno } from './rotas.js'
import { supabase } from './supabase.js'
import { meuPerfil } from './api.js'

let atual = { usuario: null, perfil: null }
let recuperando = typeof location !== 'undefined' && /(^|[#&])type=recovery(&|$)/.test(location.hash || '')

export const sessaoAtual = () => atual
export const emRecuperacaoDeSenha = () => recuperando
export const encerrarRecuperacao = () => { recuperando = false }

export async function estadoSessao() {
  const { data } = await supabase.auth.getSession()
  const usuario = data?.session?.user ?? null
  let perfil = null
  if (usuario) {
    try { perfil = await meuPerfil() } catch { perfil = null }
  }
  atual = { usuario, perfil }
  return atual
}

// Guarda do roteador. Em recuperacao de senha so a tela de entrar e permitida;
// sair dela (qualquer outra rota) encerra o modo, para nao pular as regras de login/apelido.
export function guardaDeRota(hash) {
  if (recuperando) {
    if (rotear(hash).tela === 'entrar') return hash
    recuperando = false
  }
  const destino = proximaRota(atual, hash)
  return comRetorno(hash, destino)
}

// Borda do retorno pos-login: so { hash, ts } em sessionStorage; a decisao e de rotas.js.
const CHAVE_RETORNO = 'jdo:retorno'
const CHAVE_OAUTH = 'jdo:oauth'
// Chamado ao iniciar o login com Google: so entao o retorno vale ao reabrir na home.
export function marcarOAuth() {
  try { globalThis.sessionStorage?.setItem(CHAVE_OAUTH, '1') } catch { /* sem armazenamento */ }
}
function comRetorno(hash, destino) {
  let armazem
  try { armazem = globalThis.sessionStorage } catch { return destino }
  if (!armazem) return destino
  try {
    let guardado = null
    try { guardado = JSON.parse(armazem.getItem(CHAVE_RETORNO)) } catch { guardado = null }
    const r = decidirRetorno(atual, hash, destino, guardado, Date.now(), armazem.getItem(CHAVE_OAUTH) === '1')
    if (r.consumirOAuth) armazem.removeItem(CHAVE_OAUTH)
    if (r.limpar) armazem.removeItem(CHAVE_RETORNO)
    if (r.guardar) armazem.setItem(CHAVE_RETORNO, JSON.stringify(r.guardar))
    return r.destino
  } catch { return destino }
}

// Assine ANTES de qualquer await: o auth-js entrega PASSWORD_RECOVERY logo apos o initialize().
// cb(evento, estado) roda fora do callback do supabase-js para poder usar await sem travar.
export function aoMudarSessao(cb, { cliente = supabase, irPara = () => {} } = {}) {
  const { data } = cliente.auth.onAuthStateChange((evento) => {
    if (evento === 'PASSWORD_RECOVERY') {
      recuperando = true
      irPara('#/entrar')
    }
    setTimeout(async () => cb(evento, await estadoSessao()), 0)
  })
  return () => data.subscription.unsubscribe()
}
