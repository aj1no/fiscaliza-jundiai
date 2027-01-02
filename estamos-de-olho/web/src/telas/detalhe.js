import { Phone, Eye, Wrench, Check, X, Share2 } from 'lucide'
import { supabase } from '../supabase.js'
import { no } from '../dom.js'
import { lerLimitesPresenca, lerDiasReabrir, RAIO_PADRAO, PRECISAO_PADRAO, IDADE_PADRAO_S } from '../config-db.js'
import {
  detalheProblema, euTambemVi, confirmarResolucao, contestarResolucao, denunciar,
} from '../api.js'
import { obterPosicao, distanciaMetros } from '../geo.js'
import { categoria } from '../categorias.js'
import { ErroApp, mensagemDe, ehSucessoEquivalente } from '../erros.js'
import { textoDoErro } from '../presenca.js'
import { confirmarPresente } from './cartao.js'
import { sessaoAtual } from '../sessao.js'
import { marcarOcupado } from '../comemoracao.js'
import { botoesDoProblema, TEXTO_VI_OK, ROTULOS_ACAO, esconderReabrirVencido } from '../acoes.js'
import { simboloCategoria, desenho } from '../v5/simbolos.js'
import { blocoSituacao, textoLugar } from '../situacao.js'
import { consumirAviso } from '../aviso.js'
import { urlsAssinadas } from '../fotos.js'
import { TXT_NAO_CARREGA, TXT_LINK_RESTRITO } from '../mensagem.js'
import { linkDoPonto, ESTADO_PONTO_NO_MAPA } from '../v5/atlas.js'

const ROTULOS_TEMPO = {
  relatado: 'Relatado',
  publicado: 'Publicado no mapa',
  resolvido: 'Marcado como resolvido',
  reaberto: 'Reaberto',
  contestado: 'Resolução contestada',
  expirado: 'Expirado',
}
const MOTIVO_MAX = 300

// Abre o mapa no ponto sem recarregar a página: entrada de histórico nova com o ?p= e a marca
// que o mapa lê (telas/mapa.js aplica o link mesmo sem ser a primeira tela).
function irParaPonto(e, href) {
  if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
  e.preventDefault()
  history.pushState({ [ESTADO_PONTO_NO_MAPA]: true }, '', href)
  window.dispatchEvent(new HashChangeEvent('hashchange'))
}

const codigoDe = (err) => (err instanceof ErroApp ? err.codigo : 'desconhecido')
const fmtData = (d) => new Date(d).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' })

export function montar(el, params = {}) {
  const id = params.id
  let ativo = true
  let posicao = null
  let semLocalizacao = false
  let raioPresencaM = RAIO_PADRAO
  let diasReabrir = null // prazo da reabertura (config); null até a leitura chegar
  let ultimoDesenho = null
  let limites = { raioM: RAIO_PADRAO, precisaoMaxM: PRECISAO_PADRAO, idadeMaxMs: IDADE_PADRAO_S * 1000 }
  const avisoInicial = consumirAviso()
  let msgAtual = avisoInicial ? { texto: avisoInicial, tipo: 'ok' } : null
  let seq = 0

  const raiz = no('section', 'detalhe')
  el.replaceChildren(raiz)

  const logado = () => !!sessaoAtual().usuario

  function mensagem(texto, tipo) {
    msgAtual = texto ? { texto, tipo } : null
    const p = raiz.querySelector('.detalhe-msg')
    if (!p) return
    p.textContent = texto || ''
    p.className = `detalhe-msg ${tipo || ''}`
    p.setAttribute('role', tipo === 'erro' ? 'alert' : 'status')
  }

  let emVoo = false

  function travarAcoes(travar) {
    emVoo = travar
    for (const b of raiz.querySelectorAll('.detalhe-acoes button:not([data-bloqueado])')) b.disabled = travar
  }

  async function executar(fn, sucesso) {
    if (emVoo) return
    travarAcoes(true)
    // A festa de uma conquista espera a ação terminar; depois do sucesso, o app pergunta ao servidor.
    const liberar = marcarOcupado('confirmar')
    try {
      await fn()
      window.dispatchEvent(new CustomEvent('conquistas-verificar'))
      if (!ativo) return
      msgAtual = { texto: sucesso, tipo: 'ok' }
    } catch (err) {
      if (!ativo) return
      const cod = codigoDe(err)
      msgAtual = ehSucessoEquivalente(cod)
        ? { texto: mensagemDe(cod), tipo: 'ok' }
        : { texto: textoDoErro(err), tipo: 'erro' }
    } finally {
      liberar()
    }
    travarAcoes(false)
    carregar()
  }

  async function posicaoAtual() {
    // Posição só para a chamada; nunca é gravada no cliente além desta tela.
    posicao = await obterPosicao()
    return posicao
  }

  function denunciarRelato(relatoId) {
    const modal = no('dialog', 'detalhe-denuncia')
    const form = no('form')
    const titulo = no('h2', null, 'Denunciar conteúdo')
    titulo.id = 'denuncia-titulo'
    modal.setAttribute('aria-labelledby', titulo.id)
    const rotulo = no('label', null, 'Por que você quer denunciar este conteúdo?')
    rotulo.htmlFor = 'denuncia-motivo'
    const campo = no('textarea')
    campo.id = rotulo.htmlFor
    campo.maxLength = MOTIVO_MAX
    campo.required = true
    const enviar = no('button', null, 'Enviar denúncia')
    enviar.type = 'submit'
    enviar.disabled = true
    campo.oninput = () => { enviar.disabled = !campo.value.trim() }
    const cancelar = no('button', 'secundario', 'Cancelar')
    cancelar.type = 'button'
    cancelar.onclick = () => modal.close()
    form.append(titulo, rotulo, campo, no('p', 'dica', 'Até ' + MOTIVO_MAX + ' caracteres.'), enviar, cancelar)
    modal.append(form)
    modal.onclose = () => modal.remove()
    form.onsubmit = (e) => {
      e.preventDefault()
      const motivo = campo.value.trim()
      if (!motivo || motivo.length > MOTIVO_MAX) return
      modal.close()
      executar(() => denunciar(relatoId, motivo), 'Denúncia enviada. Obrigado.')
    }
    raiz.append(modal)
    modal.showModal()
  }

  async function compartilhar(pendente) {
    const url = `${location.origin}/#/p/${encodeURIComponent(id)}`
    try {
      if (navigator.share) {
        await navigator.share({ title: 'Juntos de Olho', url })
        if (pendente) mensagem(TXT_LINK_RESTRITO, 'ok')
      } else {
        await navigator.clipboard.writeText(url)
        mensagem(pendente ? `Link copiado. ${TXT_LINK_RESTRITO}` : 'Link copiado.', 'ok')
      }
    } catch (err) {
      if (err?.name === 'AbortError') return
      mensagem('Não foi possível compartilhar. Copie o link da barra de endereço.', 'erro')
    }
  }

  function aoClicar(acao, d) {
    switch (acao) {
      case 'vi':
        return () => executar(() => euTambemVi(d.id), TEXTO_VI_OK)
      case 'resolvido':
      case 'sim_consertado':
        return () => executar(async () => {
          // Leitura vencida ou imprecisa não vai ao servidor; a precisão vai junto (gps_impreciso).
          await confirmarPresente(d.id, posicaoAtual, limites, confirmarResolucao)
        }, 'Confirmação registrada.')
      default:
        return () => executar(async () => {
          const p = await posicaoAtual()
          await contestarResolucao(d.id, p.lat, p.lng)
        }, 'Resposta registrada.')
    }
  }

  // Um botão da situação, com o motivo escrito logo abaixo quando está desativado.
  function blocoBotao(b, d, sessaoLogada, i) {
    const bloco = no('div', 'detalhe-acao')
    const icone = {vi:Eye, resolvido:Wrench, sim_consertado:Check, nao_consertado:X}[b.acao]
    const rotulo = ROTULOS_ACAO[b.acao].replace(/^(👁|🔧|✓|✗) /u, '')
    const secundario = b.acao === 'nao_consertado' ? 'secundario' : ''
    if (b.ativo && b.acao === 'voltou') {
      const a = no('a', `btn ${secundario}`, rotulo)
      a.href = `#/relatar?problema=${encodeURIComponent(d.id)}`
      bloco.append(a)
      return bloco
    }
    const botao = no('button', secundario, rotulo)
    if (icone) botao.prepend(desenho(icone))
    botao.type = 'button'
    if (b.ativo) {
      botao.addEventListener('click', aoClicar(b.acao, d))
    } else {
      const idMotivo = `motivo-${i}`
      botao.disabled = true
      botao.dataset.bloqueado = 'sim'
      botao.setAttribute('aria-describedby', idMotivo)
      const motivo = sessaoLogada ? no('p', 'detalhe-motivo', b.motivo) : no('a', 'detalhe-motivo', b.motivo)
      if (!sessaoLogada) motivo.href = '#/eu'
      motivo.id = idMotivo
      bloco.append(botao, motivo)
      if (b.acao === 'vi') bloco.append(no('p', 'dica', 'Registra que você viu. Não conta para publicar nem para resolver.'))
      return bloco
    }
    bloco.append(botao)
    if (b.acao === 'vi') bloco.append(no('p', 'dica', 'Registra que você viu. Não conta para publicar nem para resolver.'))
    return bloco
  }

  function secaoDenunciavel(titulo, itens, montarItem) {
    const s = no('div', 'detalhe-secao')
    s.append(no('h2', null, titulo))
    for (const it of itens) s.append(montarItem(it))
    return s
  }

  function botaoDenunciar(relatoId) {
    const b = no('button', 'secundario denunciar', 'Denunciar')
    b.type = 'button'
    b.addEventListener('click', () => denunciarRelato(relatoId))
    return b
  }

  function desenhar(d, urls = new Map()) {
    ultimoDesenho = [d, urls]
    const fotosVisiveis = (d.fotos ?? []).filter((f) => urls.has(f.path))
    const cat = categoria(d.categoria)
    const dist = posicao && !d.aproximado ? distanciaMetros(posicao, { lat: d.lat, lng: d.lng }) : null
    const sessaoLogada = logado()
    const sit = blocoSituacao(d)
    const filhos = []

    const barraTopo = no('div', 'detalhe-barra')
    const voltar = no('a', 'detalhe-voltar', '← Voltar ao mapa')
    voltar.href = '#/mapa'
    const comp = no('button', 'secundario detalhe-compartilhar', 'Compartilhar')
    comp.type = 'button'
    comp.addEventListener('click', () => compartilhar(d.status === 'pendente'))
    comp.prepend(desenho(Share2))
    barraTopo.append(voltar, comp)
    filhos.push(barraTopo)

    const topo = no('header', 'detalhe-topo')
    const img = simboloCategoria(d.categoria, 'detalhe-icone')
    const titulos = no('div', 'detalhe-titulos')
    titulos.append(no('h1', null, cat ? cat.curto : 'Problema'), no('p', 'detalhe-sub', textoLugar(d)))
    topo.append(img, titulos)
    filhos.push(topo)

    const bloco = no('div', `detalhe-situacao sit-${sit.cor}`)
    bloco.append(no('strong', 'detalhe-situacao-titulo', sit.titulo))
    if (sit.detalhe) bloco.append(no('span', null, sit.detalhe))
    filhos.push(bloco)
    if (sit.aviso) filhos.push(no('p', 'aviso', sit.aviso))

    if (fotosVisiveis.length) {
      filhos.push(no('div', 'detalhe-fotos'))
      const fotos = filhos[filhos.length - 1]
      for (const f of fotosVisiveis) {
        const el = no('img', 'detalhe-foto')
        el.src = urls.get(f.path)
        el.alt = `Foto do problema${cat ? `: ${cat.rotulo}` : ''}`
        el.loading = 'lazy'
        fotos.append(el)
      }
    }

    const msg = no('p', 'detalhe-msg')
    msg.setAttribute('aria-live', 'polite')

    const botoes = botoesDoProblema(d, { logado: sessaoLogada, distanciaM: dist, raioPresencaM, semLocalizacao: semLocalizacao && !posicao, diasReabrir })
    if (botoes.length) {
      const grupo = no('div', 'detalhe-acoes')
      if (botoes.some((b) => b.acao === 'sim_consertado')) {
        grupo.append(no('p', 'detalhe-pergunta', 'Você passou por lá? Está consertado?'))
      }
      botoes.forEach((b, i) => grupo.append(blocoBotao(b, d, sessaoLogada, i)))
      filhos.push(msg, grupo)
    } else {
      filhos.push(msg)
    }

    if (d.status !== 'resolvido') {
      const pref = no('a', 'detalhe-prefeitura', 'Quero avisar a prefeitura')
      pref.prepend(desenho(Phone))
      pref.href = `#/e-agora/${encodeURIComponent(d.id)}`
      filhos.push(pref)
    }

    const href = linkDoPonto(d)
    if (href) {
      const ver = no('a', 'btn secundario detalhe-ver-mapa', 'Ver ponto no mapa')
      ver.href = href
      ver.addEventListener('click', (e) => irParaPonto(e, href))
      filhos.push(ver)
    }
    if (d.aproximado) filhos.push(no('p', 'dica', 'Local aproximado até o problema ser confirmado.'))

    const hist = no('details', 'detalhe-historico')
    hist.append(no('summary', null, 'Ver histórico e descrições'))
    let temHistorico = false
    if (d.descricoes?.length) {
      temHistorico = true
      hist.append(secaoDenunciavel('Descrições', d.descricoes, (x) => {
        const quote = no('blockquote', 'detalhe-desc')
        quote.append(no('p', null, x.texto))
        const rod = no('footer', null, `${x.apelido} · ${fmtData(x.criado_em)} `)
        rod.append(botaoDenunciar(x.relato_id))
        quote.append(rod)
        return quote
      }))
    }
    if (fotosVisiveis.length) {
      temHistorico = true
      hist.append(secaoDenunciavel('Fotos', fotosVisiveis, (f) => {
        const fig = no('figure', 'detalhe-foto-item')
        const el = no('img')
        el.src = urls.get(f.path)
        el.alt = `Foto do problema${cat ? `: ${cat.rotulo}` : ''}`
        el.loading = 'lazy'
        fig.append(el, botaoDenunciar(f.relato_id))
        return fig
      }))
    }
    if (d.linha_do_tempo?.length) {
      temHistorico = true
      const s = no('div', 'detalhe-secao')
      s.append(no('h2', null, 'Linha do tempo'))
      const ol = no('ol', 'detalhe-tempo')
      for (const e of d.linha_do_tempo) ol.append(no('li', null, `${ROTULOS_TEMPO[e.tipo] ?? e.tipo} · ${fmtData(e.em)}`))
      s.append(ol)
      hist.append(s)
    }
    if (!temHistorico) hist.append(no('p', 'dica', 'Ainda não há nada por aqui.'))
    filhos.push(hist)

    raiz.replaceChildren(...filhos)
    if (msgAtual) mensagem(msgAtual.texto, msgAtual.tipo)
  }

  async function carregar() {
    const minha = ++seq
    try {
      const d = await detalheProblema(id, posicao)
      if (!ativo || minha !== seq) return
      const urls = await urlsAssinadas(supabase, (d.fotos ?? []).map((f) => f.path))
      if (!ativo || minha !== seq) return
      desenhar(d, urls)
    } catch (err) {
      if (!ativo || minha !== seq) return
      const p = no('p', 'detalhe-msg erro', codigoDe(err) === 'nao_encontrado' ? TXT_NAO_CARREGA : mensagemDe(codigoDe(err)))
      p.setAttribute('role', 'alert')
      const voltar = no('a', 'detalhe-voltar', '← Voltar ao mapa')
      voltar.href = '#/mapa'
      raiz.replaceChildren(voltar, p)
    }
  }

  raiz.append(no('p', 'dica', 'Carregando...'))
  carregar()
  lerLimitesPresenca().then((l) => { limites = l; raioPresencaM = l.raioM })
  lerDiasReabrir().then((n) => {
    if (!ativo || n == null || n === diasReabrir) return
    diasReabrir = n
    if (ultimoDesenho) esconderReabrirVencido(raiz, ultimoDesenho[0], { diasReabrir })
  }).catch(() => {})
  obterPosicao().then((p) => {
    if (!ativo) return
    posicao = p
    carregar()
  }).catch(() => {
    if (!ativo) return
    semLocalizacao = true
    carregar()
  })

  return () => {
    ativo = false
  }
}
