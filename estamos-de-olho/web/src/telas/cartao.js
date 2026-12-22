// Cartão do pino de uma ocorrência no mapa da v5. Abre dentro da ficha do mapa (#ficha), com as
// classes da v5 (.titulo, .f-icon e .situacao de fiscalizacao.css, .actions de estilo.css). A
// lógica de dados é a do cartão antigo: detalhe, "Eu também vi", confirmar ou contestar o conserto
// e o link para o detalhe.
import { no } from '../dom.js'
import { detalheProblema, euTambemVi, confirmarResolucao, contestarResolucao } from '../api.js'
import { botoesDoProblema, TEXTO_VI_OK, ROTULOS_ACAO } from '../acoes.js'
import { lerLimitesPresenca, lerDiasReabrir, RAIO_PADRAO, PRECISAO_PADRAO, IDADE_PADRAO_S } from '../config-db.js'
import { obterPosicao, distanciaMetros } from '../geo.js'
import { categoria } from '../categorias.js'
import { blocoSituacao, textoLugar } from '../situacao.js'
import { estadoCartao } from '../cartao-estado.js'
import { ErroApp, mensagemDe, ehSucessoEquivalente } from '../erros.js'
import { conferirLeitura, erroDePresenca, textoDoErro } from '../presenca.js'
import { sessaoAtual } from '../sessao.js'
import { marcarOcupado } from '../comemoracao.js'
import { icon } from '../v5/lugares.js'
import { estiloDoPino, simboloDaCategoria } from '../v5/pinos.js'

const DICA_VI = 'Registra que você viu. Não conta para publicar nem para resolver.'

function botaoIcone(nome, simbolo, fn) {
  const b = no('button', 'icone')
  b.type = 'button'
  b.title = nome
  b.setAttribute('aria-label', nome)
  b.append(icon(simbolo))
  b.onclick = fn
  return b
}

// Confirmação com a presença conferida: pede uma leitura nova (obter), confere idade e precisão
// e só então chama confirmar(id, lat, lng, precisao). Leitura recusada lança erroDePresenca.
// Usada pelo cartão e pelo detalhe.
export async function confirmarPresente(id, obter, limites, confirmar, agora = () => Date.now()) {
  const q = await obter()
  const falha = conferirLeitura(q, limites, agora())
  if (falha) throw erroDePresenca(falha)
  await confirmar(id, q.lat, q.lng, q.precisao)
  return q
}

// Abre o cartão do pino `p` ({ id, categoria, status }) em `caixa` (a #ficha do mapa).
// pos: { lat, lng } da pessoa, ou null. aoFechar: chamado uma vez, depois de fechar.
// devolverFoco: elemento que recebe o foco se o que tinha o foco antes sumiu.
// Devolve a função que fecha o cartão.
export function abrirCartao(caixa, p, { pos = null, aoFechar = () => {}, devolverFoco = null } = {}) {
  const cat = categoria(p.categoria)
  const rotulo = cat ? cat.rotulo : 'Problema'
  const anterior = document.activeElement
  let aberto = true
  let seq = 0
  let estado = { carregando: true, erro: null, detalhe: null }
  let mensagem = null
  let posicao = pos
  let raioPresencaM = RAIO_PADRAO
  let diasReabrir = null // prazo da reabertura (config); null até a leitura chegar
  let limites = { raioM: RAIO_PADRAO, precisaoMaxM: PRECISAO_PADRAO, idadeMaxMs: IDADE_PADRAO_S * 1000 }
  let emVoo = false

  // Topo fixo (símbolo, lugar e fechar) e corpo redesenhado a cada carga.
  const simbolo = no('span', 'f-icon ' + estiloDoPino(p.status, p.aproximado).estado)
  simbolo.append(simboloDaCategoria(p.categoria))
  const sub = no('div', null, 'Ocorrência')
  const topo = no('div', 'titulo')
  topo.append(simbolo, sub, botaoIcone('Fechar ocorrência', 'x', () => fechar()))
  const titulo = no('h2', null, rotulo)
  const corpo = no('div')
  caixa.replaceChildren(topo, titulo, corpo)
  const rotuloDaCaixa = caixa.getAttribute('aria-label')
  caixa.setAttribute('aria-label', rotulo)
  caixa.hidden = false
  caixa.tabIndex = -1
  caixa.scrollTop = 0

  function fechar() {
    if (!aberto) return
    aberto = false
    seq++
    if (rotuloDaCaixa === null) caixa.removeAttribute('aria-label')
    else caixa.setAttribute('aria-label', rotuloDaCaixa)
    caixa.hidden = true
    caixa.replaceChildren()
    const destino = anterior && anterior.isConnected && anterior !== document.body && !caixa.contains(anterior)
      ? anterior
      : devolverFoco
    if (caixa.contains(document.activeElement) || document.activeElement === document.body) destino?.focus?.({ preventScroll: true })
    aoFechar()
  }

  // Executa a ação, guarda o aviso do resultado e recarrega o cartão.
  async function executar(fn, sucesso) {
    if (emVoo) return
    emVoo = true
    for (const b of corpo.querySelectorAll('.actions button:not([data-bloqueado])')) b.disabled = true
    // A festa de uma conquista espera a confirmação terminar; depois do sucesso, o app pergunta ao servidor.
    const liberar = marcarOcupado('confirmar')
    try {
      await fn()
      mensagem = { texto: sucesso, tipo: 'ok' }
      window.dispatchEvent(new CustomEvent('conquistas-verificar'))
    } catch (err) {
      const cod = err instanceof ErroApp ? err.codigo : 'desconhecido'
      mensagem = ehSucessoEquivalente(cod)
        ? { texto: mensagemDe(cod), tipo: 'ok' }
        : { texto: textoDoErro(err), tipo: 'erro' }
    } finally {
      liberar()
    }
    emVoo = false
    if (aberto) carregar(false)
  }

  async function posicaoAgora() {
    posicao = await obterPosicao()
    return posicao
  }

  function aoClicar(acao, d) {
    if (acao === 'vi') return () => executar(() => euTambemVi(d.id), TEXTO_VI_OK)
    if (acao === 'resolvido' || acao === 'sim_consertado') {
      return () => executar(async () => {
        // Leitura vencida ou imprecisa não vai ao servidor; a precisão vai junto (gps_impreciso).
        await confirmarPresente(d.id, posicaoAgora, limites, confirmarResolucao)
      }, 'Confirmação registrada.')
    }
    return () => executar(async () => {
      const q = await posicaoAgora()
      await contestarResolucao(d.id, q.lat, q.lng)
    }, 'Resposta registrada.')
  }

  // Mesmo botão do detalhe, com o motivo logo abaixo da fileira quando está desativado.
  function botao(b, d, logado, notas) {
    const texto = ROTULOS_ACAO[b.acao]
    const el = no('button', null, texto)
    el.type = 'button'
    if (b.ativo && b.acao === 'voltou') {
      el.onclick = () => {
        location.hash = `#/relatar?problema=${encodeURIComponent(d.id)}`
      }
      return el
    }
    if (b.ativo) {
      el.onclick = aoClicar(b.acao, d)
    } else {
      const idMotivo = `cartao-motivo-${b.acao}`
      el.disabled = true
      el.dataset.bloqueado = 'sim'
      el.setAttribute('aria-describedby', idMotivo)
      const motivo = logado ? no('p', null, b.motivo) : no('p')
      if (!logado) {
        const entrar = no('a', null, b.motivo)
        entrar.href = '#/eu'
        motivo.append(entrar)
      }
      motivo.id = idMotivo
      notas.push(motivo)
    }
    if (b.acao === 'vi') notas.push(no('p', null, DICA_VI))
    return el
  }

  // O cartão mostra só a ação principal; no "alguém disse que foi consertado", o par Sim/Não.
  function acoesDoCartao(d) {
    const logado = !!sessaoAtual().usuario
    const distanciaM = posicao && !d.aproximado ? distanciaMetros(posicao, { lat: d.lat, lng: d.lng }) : null
    const botoes = botoesDoProblema(d, { logado, distanciaM, raioPresencaM, semLocalizacao: !posicao, diasReabrir })
    if (!botoes.length) return []
    const usados = botoes[0].acao === 'sim_consertado' ? botoes : [botoes[0]]
    const fileira = no('div', 'actions')
    const notas = []
    for (const b of usados) fileira.append(botao(b, d, logado, notas))
    const filhos = []
    if (botoes[0].acao === 'sim_consertado') filhos.push(no('p', null, 'Você passou por lá? Está consertado?'))
    filhos.push(fileira, ...notas)
    return filhos
  }

  // O redesenho troca o botão que tinha o foco: leva o foco para o aviso do resultado.
  function focarMensagem() {
    const m = corpo.querySelector('[data-mensagem]')
    if (m) m.focus()
  }

  function desenhar() {
    const est = estadoCartao(estado)
    const filhos = []
    if (est === 'carregando') {
      filhos.push(no('p', null, 'Carregando…'))
    } else if (est === 'erro') {
      const msg = no('p', 'f-erro', 'Não foi possível abrir este problema.')
      msg.setAttribute('role', 'alert')
      filhos.push(msg)
    } else {
      const d = estado.detalhe
      const sit = blocoSituacao(d)
      sub.textContent = 'Ocorrência · ' + textoLugar(d)
      simbolo.className = 'f-icon ' + estiloDoPino(d.status, d.aproximado).estado
      filhos.push(
        no('span', 'situacao ' + estiloDoPino(d.status, d.aproximado).estado, sit.titulo),
      )
      if (sit.detalhe) filhos.push(no('p', null, sit.detalhe)) // "Expirado" não traz motivo: nada de <p> vazio
      if (sit.aviso) filhos.push(no('p', null, sit.aviso))
      if (d.aproximado) filhos.push(no('p', null, 'Local aproximado até o problema ser confirmado.'))
      if (mensagem) {
        const m = no('p', mensagem.tipo === 'erro' ? 'f-erro' : 'f-ok', mensagem.texto)
        m.setAttribute('role', mensagem.tipo === 'erro' ? 'alert' : 'status')
        m.tabIndex = -1
        m.dataset.mensagem = ''
        filhos.push(m)
      }
      filhos.push(...acoesDoCartao(d))
      const tudo = no('a', null, 'Ver tudo sobre o problema')
      tudo.href = `#/p/${encodeURIComponent(p.id)}`
      const linha = no('p')
      linha.append(tudo)
      filhos.push(linha)
    }
    corpo.replaceChildren(...filhos)
  }

  async function carregar(inicial = true) {
    const minha = ++seq
    // Depois de uma ação, só redesenha quando o detalhe novo chega: o aviso recebe o foco uma vez só.
    if (inicial) {
      estado = { carregando: true, erro: null, detalhe: null }
      desenhar()
    }
    try {
      const detalhe = await detalheProblema(p.id, posicao)
      if (!aberto || minha !== seq) return
      estado = { carregando: false, erro: null, detalhe }
    } catch (err) {
      if (!aberto || minha !== seq) return
      // Falha ao atualizar depois de uma ação: mantém o detalhe anterior e só mostra o aviso.
      if (!inicial && estado.detalhe) estado = { ...estado, carregando: false, erro: null }
      else estado = { carregando: false, erro: err, detalhe: null }
    }
    desenhar()
    if (!inicial) focarMensagem()
  }

  carregar()
  lerLimitesPresenca().then((l) => {
    limites = l
    const r = l.raioM
    if (r === raioPresencaM) return
    raioPresencaM = r
    if (aberto && estado.detalhe && !emVoo) desenhar()
  }).catch(() => {})
  lerDiasReabrir().then((n) => {
    if (n == null || n === diasReabrir) return
    diasReabrir = n
    if (aberto && estado.detalhe && !emVoo) desenhar()
  }).catch(() => {})
  caixa.focus({ preventScroll: true })
  return fechar
}
