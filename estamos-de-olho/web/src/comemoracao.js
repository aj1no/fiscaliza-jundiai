// Comemoração automática (§8 do MD): textos da festa e a fila que mostra as conquistas novas do servidor.
// Sem DOM: quem mostra é telas/festa.js; quem liga tudo é main.js. O servidor decide o que é novo
// (minhas_conquistas_novas reserva cada linha por 2 minutos) e guarda o que já foi exibido
// (marcar_conquista_exibida): nada aqui usa localStorage nem parâmetros da URL.
import { SELOS, rotuloNivel } from './selos.js'
import { quantia, unidadeSegundoCriterio } from './eu-regras.js'
import { contagem, plural } from './plural.js'

// Textos de celebrar() em conta/perfil.js, com a meta do nível que veio do servidor.
export function textoFesta({ codigo, nivel, anterior, quantidade, variedade }) {
  const s = SELOS[codigo]
  const q = quantidade
  const v = variedade
  const meta = s.unica ? '' : quantia(q, s.unidade) + (v ? ` em ${quantia(v, unidadeSegundoCriterio(codigo))} ${plural(v, 'diferente', 'diferentes')}` : '')
  const motivo = {
    primeiro_relato: 'Seu primeiro relato foi publicado! Agora seus vizinhos podem acompanhar o problema com você.',
    cacador_buracos: `Você ajudou a colocar ${contagem(q, 'buraco', 'buracos')} no mapa${v ? `, com relatos em ${contagem(v, 'semana', 'semanas')} ${plural(v, 'diferente', 'diferentes')}` : ''}.`,
    rua_limpa: `Você registrou ${contagem(q, 'ponto', 'pontos')} de lixo ou entulho${v ? ` ao longo de ${contagem(v, 'semana', 'semanas')}` : ''}.`,
    olho_no_mato: `Você identificou ${contagem(q, 'local', 'locais')} com mato alto e ajudou a dar visibilidade ao problema.`,
    fiscal_do_bairro: `Você publicou ${meta} no mesmo bairro.`,
    confirmador: `Você fez ${meta} ${plural(q, 'de conserto', 'de consertos')} no mapa.`,
  }[codigo]
  return {
    titulo: anterior ? `Você chegou ${nivel === 3 ? 'ao ouro!' : 'à prata!'}` : 'Nova conquista!',
    faixa: s.unica ? 'Conquista única' : rotuloNivel(nivel),
    motivo: motivo ?? `Você atingiu a meta de ${meta}.`,
  }
}

// Troca de conta: fecha a festa e a prévia dos Stories (a prévia é filha da festa) da conta anterior.
export function fecharDialogosDaConta(camada) {
  if (!camada) return
  for (const seletor of ['dialog.festa', 'dialog.story-preview']) {
    for (const d of camada.querySelectorAll(seletor)) d.close()
  }
}

// Momento seguro: página visível, nenhum diálogo aberto e nenhum envio em curso.
export const podeComemorarAgora = ({ oculto, dialogoAberto, ocupado }) => !oculto && !dialogoAberto && !ocupado

// ----- ocupado: o relatar durante o envio; o cartão e o detalhe durante a confirmação -----
const ocupacoes = new Set()
const aoLiberar = new Set()

// Devolve a função que libera (idempotente). Quando a última ocupação sai, avisa quem pediu.
// limiteMs: rede de segurança para quem pode sumir sem liberar (a pergunta do mapa): libera sozinha.
export function marcarOcupado(motivo, { limiteMs = 0 } = {}) {
  const marca = { motivo }
  ocupacoes.add(marca)
  const liberar = () => {
    if (marca.timer) clearTimeout(marca.timer)
    if (!ocupacoes.delete(marca) || ocupacoes.size) return
    for (const fn of [...aoLiberar]) fn()
  }
  if (limiteMs > 0) marca.timer = setTimeout(liberar, limiteMs)
  return liberar
}
export const estaOcupado = () => ocupacoes.size > 0
export function aoLiberarOcupacao(fn) {
  aoLiberar.add(fn)
  return () => aoLiberar.delete(fn)
}

// No máximo uma chamada a cada `ms` (o evento `tela` dispara a cada navegação).
export function limitarIntervalo(fn, ms, agora = Date.now) {
  let ultima = -Infinity
  return (...args) => {
    const t = agora()
    if (t - ultima < ms) return undefined
    ultima = t
    return fn(...args)
  }
}

// A reserva do servidor dura 2 minutos. Um item guardado aqui por mais que isso (a pessoa estava
// enviando um relato, por exemplo) pode já ter ido para outra aba: é descartado e pedido de novo.
const VALIDADE_MS = 110000

// A festa aberta renova a reserva antes que ela vença (2 min no servidor).
const RENOVAR_MS = 90000
// Uma nova tentativa de marcar como exibida, depois desta pausa.
const PAUSA_MARCAR_MS = 1500

const pausa = (ms) => new Promise((r) => setTimeout(r, ms))

// buscar(): linhas de minhas_conquistas_novas; marcar(id): marcar_conquista_exibida; renovar(id):
// renovar_conquista; mostrar(item): a festa, resolvida quando fecha ("Continuar" ou Escape); podeAgora():
// momento seguro; agora(): relógio em ms; esperar(ms) e relogio ({ setInterval, clearInterval }): para os testes.
export function criarFila({
  buscar, marcar, renovar = async () => {}, mostrar, podeAgora, agora = Date.now, esperar = pausa,
  relogio = globalThis,
}) {
  let conta = null
  let geracao = 0 // muda a cada troca de conta: respostas e festas da conta anterior não valem mais
  let pendentes = []
  let mostrando = false
  let buscando = null // { geracao, promessa }

  async function verificar() {
    if (!conta) return
    // Uma busca da conta atual em curso serve para esta chamada; uma da conta anterior é esperada e
    // descartada, e então sai uma nova, já da conta atual.
    while (buscando) {
      if (buscando.geracao === geracao) return buscando.promessa
      await buscando.promessa.catch(() => {})
    }
    if (!conta) return
    const minha = geracao
    const promessa = (async () => {
      let itens = []
      try {
        itens = (await buscar()) ?? []
      } catch {
        itens = []
      }
      if (minha !== geracao) return
      const t = agora()
      for (const it of itens) {
        if (!pendentes.some((p) => p.item.id === it.id)) pendentes.push({ item: it, recebido: t })
      }
    })()
    const esta = { geracao: minha, promessa }
    buscando = esta
    try {
      await promessa
    } finally {
      if (buscando === esta) buscando = null
    }
    if (minha === geracao) void drenar()
  }

  async function marcarComNovaTentativa(id) {
    try {
      await marcar(id)
    } catch {
      await esperar(PAUSA_MARCAR_MS)
      await marcar(id).catch(() => {})
    }
  }

  // Roda solta: quem verifica não espera a festa fechar.
  async function drenar() {
    while (!mostrando && pendentes.length && podeAgora()) {
      const { item, recebido } = pendentes[0]
      if (agora() - recebido > VALIDADE_MS) {
        pendentes = []
        void verificar()
        return
      }
      pendentes.shift()
      const minha = geracao
      mostrando = true
      const renovacao = relogio.setInterval(() => { if (minha === geracao) renovar(item.id)?.catch?.(() => {}) }, RENOVAR_MS)
      try {
        await mostrar(item)
        relogio.clearInterval(renovacao)
        if (minha === geracao) await marcarComNovaTentativa(item.id)
      } finally {
        relogio.clearInterval(renovacao)
        mostrando = false
      }
      if (minha !== geracao) return
    }
  }

  return {
    verificar,
    // Troca de conta (ou saída): o que era da conta anterior some antes de a nova ver qualquer coisa.
    // Devolve true quando a conta mudou (quem chama fecha a festa aberta da conta anterior).
    aoTrocarConta(uid) {
      const nova = uid ?? null
      if (nova === conta) return false
      conta = nova
      geracao++
      pendentes = []
      return true
    },
    // O momento ficou seguro (envio terminou, diálogo fechou, página voltou): mostra o que há e pergunta de novo.
    async liberar() {
      void drenar()
      await verificar()
    },
  }
}
