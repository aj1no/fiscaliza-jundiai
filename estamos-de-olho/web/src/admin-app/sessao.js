// Sessão do painel: login do app (mesma origem e mesmo supabase-js), segunda etapa e permissões reais
// (admin_sessao). Estados: carregando, visitante, sessao_expirada, cidadao, desativado, vincular,
// segunda_etapa, pronto, erro.
// Nada vai para o armazenamento do navegador: o que o painel sabe fica em memória e some em desmontarTudo().
import { criarCan } from './permissoes.js'
import { codigoDoErro } from './erros.js'
import { sairDaConta as sairNoSupabase } from '../sair.js'

// ===== desmontagem =====
const urls = new Set()
const caches = new Set()
let controlador = new AbortController()
let limpeza = { esvaziar: () => {}, esvaziarShell: () => {}, fecharDialogos: () => {}, revogar: (u) => URL.revokeObjectURL(u) }

// main.js diz como esvaziar o main e o shell (menu, nome, título) e fechar os diálogos (e os testes trocam por funções falsas).
export function configurarDesmontagem(opcoes) {
  limpeza = { ...limpeza, ...opcoes }
}
export const sinalGlobal = () => controlador.signal
// URLs blob: (fotos, exportações) e caches em memória: revogadas e limpos na desmontagem.
export function registrarUrl(url) { urls.add(url); return url }
export function liberarUrl(url) { if (urls.delete(url)) limpeza.revogar(url) }
export function registrarCache(cache) { caches.add(cache); return cache }

// Em SIGNED_OUT, USER_UPDATED, troca de usuário, sem_permissao, membro_inativo ou sessão expirada: esvazia
// o main e o shell na hora (antes de qualquer resposta do servidor), fecha os diálogos, aborta o que está pendente, revoga as URLs blob: e limpa os caches.
export function desmontarTudo() {
  zerar(() => { limpeza.esvaziar(); limpeza.esvaziarShell() })
}
function zerar(esvaziar) {
  controlador.abort()
  controlador = new AbortController()
  limpeza.fecharDialogos()
  esvaziar?.()
  for (const u of urls) limpeza.revogar(u)
  urls.clear()
  for (const c of caches) c.clear?.()
}

// A prévia "Ver como" começa com os caches vazios, e o que ela deixar neles não sobra: a função devolvida põe de volta o que havia antes.
// Nos dois sentidos, o que estava em curso é cancelado. Um cache que guarda o estado fora das próprias chaves traz fotografar().
export function isolarCaches() {
  const voltas = [...caches].map(fotografar)
  zerar()
  return () => { zerar(); for (const v of voltas) v() }
}
function fotografar(cache) {
  if (cache.fotografar) return cache.fotografar()
  if (cache instanceof Map) { const itens = [...cache]; return () => { for (const [k, v] of itens) cache.set(k, v) } }
  const campos = { ...cache }
  return () => { Object.assign(cache, campos) }
}

// ===== estados =====
export function estadoDe(resposta) {
  if (resposta?.precisa_mfa === true) return 'segunda_etapa'
  if (resposta?.membro) return 'pronto'
  return 'cidadao'
}

export async function iniciarSessao({ aoMudar, cliente, sairDaConta = sairNoSupabase }) {
  let usuarioId
  let seq = 0
  let atual = { tipo: 'carregando' }
  let expirada = false
  let saindo = null // a conta que saiu e ainda pode estar guardada
  const vinculoTentado = new Set()
  const mudar = (e) => { atual = e; aoMudar(e) }

  const rpc = async (nome) => {
    const { data, error } = await cliente.rpc(nome)
    if (error) throw Object.assign(new Error(error.message), { codigo: codigoDoErro(error) })
    return data
  }

  // admin_sessao responde null tanto para quem não é da equipe quanto para o membro desativado. O portão das
  // RPCs separa os dois (membro_inativo antes de qualquer outra checagem do membro). A sondagem é uma leitura
  // que um membro sem acesso nunca conclui. Só sem_permissao prova que a pessoa não é da equipe: qualquer outra
  // resposta (servidor fora, código novo, leitura concluída) vira erro com nova tentativa, sem afirmar nada.
  async function semMembro() {
    try {
      await rpc('admin_equipe_listar')
    } catch (e) {
      if (e.codigo === 'membro_inativo') return 'desativado'
      if (e.codigo === 'sem_permissao') return 'cidadao'
      throw e
    }
    throw Object.assign(new Error('admin_sessao vazia para quem passa no portão'), { codigo: 'desconhecido' })
  }

  // O servidor não aceita mais o token: sai só desta sessão. Com a sessão velha guardada, o app mandaria
  // #/entrar de volta para #/eu (rotas.js) e a pessoa não chegaria ao login.
  async function expirar() {
    expirada = true
    mudar({ tipo: 'sessao_expirada' })
    try { await cliente.auth.signOut({ scope: 'local' }) } catch { /* o estado já leva ao login */ }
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
      if (!usuario) return mudar({ tipo: expirada ? 'sessao_expirada' : 'visitante' })
      let resposta = await rpc('admin_sessao')
      if (!valer()) return
      expirada = false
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
      let tipo = estadoDe(resposta)
      if (tipo === 'cidadao') {
        tipo = await semMembro()
        if (!valer()) return
      }
      if (tipo === 'pronto') return mudar({ tipo, usuario, sessao: resposta, can: criarCan(resposta) })
      return mudar({ tipo, usuario })
    } catch (e) {
      if (!valer()) return
      const codigo = e.codigo ?? codigoDoErro(e)
      if (codigo === 'sessao_expirada') return expirar()
      mudar({ tipo: 'erro', codigo })
    }
  }

  // Ninguém mais nesta aba: some o que está à vista, e uma leitura em curso não vale mais.
  function virarVisitante() {
    desmontarTudo()
    seq++
    usuarioId = null
    mudar({ tipo: expirada ? 'sessao_expirada' : 'visitante' })
  }

  const { data } = cliente.auth.onAuthStateChange((evento, sessao) => {
    // Fora do callback do supabase-js: nada de await aqui dentro.
    setTimeout(() => {
      const novo = sessao?.user?.id ?? null
      // Vale o aviso, e não a sessão guardada: quando a saída é em outra aba, ela ainda pode estar visível aqui.
      if (evento === 'SIGNED_OUT') return virarVisitante()
      if (evento === 'SIGNED_IN' && novo && novo === saindo) return
      if (evento === 'USER_UPDATED' || (evento === 'SIGNED_IN' && novo !== usuarioId)) {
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
    // A tela some no clique, sem esperar o servidor.
    sair: async () => {
      expirada = false
      const quem = saindo = usuarioId
      virarVisitante()
      try { await sairDaConta(cliente) } finally { if (saindo === quem) saindo = null }
    },
    // Uma chamada respondeu com um código de PERDA_DE_ACESSO (erros.js): o que estava na tela não vale mais.
    perdeuAcesso: async (codigo) => {
      desmontarTudo()
      await (codigo === 'sessao_expirada' ? expirar() : carregar())
    },
    encerrar: () => data?.subscription?.unsubscribe(),
  }
}
