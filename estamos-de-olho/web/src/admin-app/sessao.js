// Sessão do painel: login do app (mesma origem e mesmo supabase-js), segunda etapa e permissões reais
// (admin_sessao). Estados: carregando, visitante, cidadao, vincular, segunda_etapa, pronto, erro.
// Nada vai para o armazenamento do navegador: o que o painel sabe fica em memória e some em desmontarTudo().
import { criarCan } from './permissoes.js'
import { codigoDoErro } from './erros.js'

// ===== desmontagem =====
const urls = new Set()
const caches = new Set()
let controlador = new AbortController()
let limpeza = { esvaziar: () => {}, fecharDialogos: () => {}, revogar: (u) => URL.revokeObjectURL(u) }

// main.js diz como esvaziar o main e fechar os diálogos (e os testes trocam por funções falsas).
export function configurarDesmontagem(opcoes) {
  limpeza = { ...limpeza, ...opcoes }
}
export const sinalGlobal = () => controlador.signal
// URLs blob: (fotos, exportações) e caches em memória: revogadas e limpos na desmontagem.
export function registrarUrl(url) { urls.add(url); return url }
export function liberarUrl(url) { if (urls.delete(url)) limpeza.revogar(url) }
export function registrarCache(cache) { caches.add(cache); return cache }

// Em SIGNED_OUT, USER_UPDATED, troca de usuário, sem_permissao ou membro_inativo: esvazia o main, fecha
// os diálogos, aborta o que está pendente, revoga as URLs blob: e limpa os caches.
export function desmontarTudo() {
  controlador.abort()
  controlador = new AbortController()
  limpeza.fecharDialogos()
  limpeza.esvaziar()
  for (const u of urls) limpeza.revogar(u)
  urls.clear()
  for (const c of caches) c.clear?.()
}

// ===== estados =====
export function estadoDe(resposta) {
  if (resposta?.precisa_mfa === true) return 'segunda_etapa'
  if (resposta?.membro) return 'pronto'
  return 'cidadao'
}

export async function iniciarSessao({ aoMudar, cliente }) {
  let usuarioId
  let seq = 0
  let atual = { tipo: 'carregando' }
  const vinculoTentado = new Set()
  const mudar = (e) => { atual = e; aoMudar(e) }

  const rpc = async (nome) => {
    const { data, error } = await cliente.rpc(nome)
    if (error) throw Object.assign(new Error(error.message), { codigo: codigoDoErro(error) })
    return data
  }

  async function carregar() {
    const minha = ++seq
    const valer = () => minha === seq
    mudar({ tipo: 'carregando' })
    try {
      const { data } = await cliente.auth.getSession()
      if (!valer()) return
      const usuario = data?.session?.user ?? null
      usuarioId = usuario?.id ?? null
      if (!usuario) return mudar({ tipo: 'visitante' })
      let resposta = await rpc('admin_sessao')
      if (!valer()) return
      // D19: quem tem convite pendente com o mesmo e-mail é ligado no primeiro acesso (uma vez por conta).
      if (resposta == null && !vinculoTentado.has(usuario.id)) {
        vinculoTentado.add(usuario.id)
        mudar({ tipo: 'vincular' })
        const v = await rpc('admin_equipe_vincular')
        if (!valer()) return
        if (v?.vinculado === true) {
          resposta = await rpc('admin_sessao')
          if (!valer()) return
        }
      }
      const tipo = estadoDe(resposta)
      if (tipo === 'pronto') return mudar({ tipo, usuario, sessao: resposta, can: criarCan(resposta) })
      return mudar({ tipo, usuario })
    } catch (e) {
      if (valer()) mudar({ tipo: 'erro', codigo: e.codigo ?? codigoDoErro(e) })
    }
  }

  const { data } = cliente.auth.onAuthStateChange((evento, sessao) => {
    // Fora do callback do supabase-js: nada de await aqui dentro.
    setTimeout(() => {
      const novo = sessao?.user?.id ?? null
      if (evento === 'SIGNED_OUT' || evento === 'USER_UPDATED' || (evento === 'SIGNED_IN' && novo !== usuarioId)) {
        desmontarTudo()
        carregar()
      } else if (evento === 'MFA_CHALLENGE_VERIFIED') {
        carregar()
      }
    }, 0)
  })

  await carregar()
  return {
    atual: () => atual,
    recarregar: carregar,
    // Uma chamada respondeu sem_permissao, membro_inativo, mfa_necessario ou nao_autenticado: o que estava
    // na tela não vale mais.
    perdeuAcesso: async () => { desmontarTudo(); await carregar() },
    encerrar: () => data?.subscription?.unsubscribe(),
  }
}
