import L from 'leaflet'
import { config } from '../config.js'
import { supabase } from '../supabase.js'
import {
  detalheProblema, euTambemVi, confirmarResolucao, contestarResolucao, denunciar,
} from '../api.js'
import { obterPosicao, distanciaMetros } from '../geo.js'
import { categoria } from '../categorias.js'
import { textoDiasAberto, textoVistos, textoAguardando } from '../formato.js'
import { ErroApp, mensagemDe, ehSucessoEquivalente } from '../erros.js'
import { sessaoAtual } from '../sessao.js'
import { acoesVisiveis, dicaLocalizacao } from '../acoes.js'
import { consumirAviso } from '../aviso.js'

const ROTULOS_TEMPO = {
  relatado: 'Relatado',
  publicado: 'Publicado no mapa',
  resolvido: 'Marcado como resolvido',
  reaberto: 'Reaberto',
  contestado: 'Resolução contestada',
  expirado: 'Expirado',
}
const ROTULOS_STATUS = { pendente: 'Aguardando confirmação', aberto: 'Aberto', resolvido: 'Resolvido', expirado: 'Expirado' }
const RAIO_PADRAO = 150
const MOTIVO_MAX = 300

const no = (tag, classe, texto) => {
  const e = document.createElement(tag)
  if (classe) e.className = classe
  if (texto !== undefined) e.textContent = texto
  return e
}
const codigoDe = (err) => (err instanceof ErroApp ? err.codigo : 'desconhecido')
const fmtData = (d) => new Date(d).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' })

async function lerRaioPresenca() {
  try {
    const { data } = await supabase.from('config').select('valor').eq('chave', 'raio_presenca_m').maybeSingle()
    const n = Number(data?.valor)
    return Number.isFinite(n) && n > 0 ? n : RAIO_PADRAO
  } catch {
    return RAIO_PADRAO
  }
}

export function montar(el, params = {}) {
  const id = params.id
  let ativo = true
  let mapa = null
  let posicao = null
  let raioPresencaM = RAIO_PADRAO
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

  async function executar(fn, sucesso) {
    try {
      await fn()
      if (!ativo) return
      msgAtual = { texto: sucesso, tipo: 'ok' }
    } catch (err) {
      if (!ativo) return
      const cod = codigoDe(err)
      msgAtual = ehSucessoEquivalente(cod)
        ? { texto: mensagemDe(cod), tipo: 'ok' }
        : { texto: mensagemDe(cod), tipo: 'erro' }
    }
    carregar()
  }

  async function posicaoAtual() {
    // Posição só para a chamada; nunca é gravada no cliente além desta tela.
    posicao = await obterPosicao()
    return posicao
  }

  function denunciarRelato(relatoId) {
    const bruto = window.prompt(`Por que denunciar? (até ${MOTIVO_MAX} caracteres)`)
    if (bruto == null) return
    const motivo = bruto.trim()
    if (!motivo) return mensagem('Descreva o motivo da denúncia.', 'erro')
    if (motivo.length > MOTIVO_MAX) return mensagem(`O motivo pode ter no máximo ${MOTIVO_MAX} caracteres.`, 'erro')
    executar(() => denunciar(relatoId, motivo), 'Denúncia enviada. Obrigado.')
  }

  async function compartilhar() {
    const url = `${location.origin}/#/p/${encodeURIComponent(id)}`
    try {
      if (navigator.share) {
        await navigator.share({ title: 'Estamos de olho', url })
      } else {
        await navigator.clipboard.writeText(url)
        mensagem('Link copiado.', 'ok')
      }
    } catch (err) {
      if (err?.name === 'AbortError') return
      mensagem('Não foi possível compartilhar. Copie o link da barra de endereço.', 'erro')
    }
  }

  function botaoDeAcao(acao, d) {
    const mk = (rotulo, aoClicar, secundario = false) => {
      const b = no('button', secundario ? 'secundario' : '', rotulo)
      b.type = 'button'
      b.addEventListener('click', aoClicar)
      return b
    }
    switch (acao) {
      case 'relatar': {
        const a = no('a', 'btn', 'Relatar este também')
        a.href = `#/relatar?problema=${encodeURIComponent(d.id)}`
        return a
      }
      case 'vi':
        return mk('Eu também vi', () => executar(() => euTambemVi(d.id), 'Obrigado! Registramos que você viu.'), true)
      case 'resolvido':
        return mk('Está resolvido', () => executar(async () => {
          const p = await posicaoAtual()
          await confirmarResolucao(d.id, p.lat, p.lng)
        }, 'Confirmação registrada.'))
      case 'contestar':
        return mk('Não está resolvido', () => executar(async () => {
          const p = await posicaoAtual()
          await contestarResolucao(d.id, p.lat, p.lng)
        }, 'Contestação registrada.'), true)
      default:
        return mk('Compartilhar', compartilhar, true)
    }
  }

  function secaoRelatos(titulo, itens, montarItem) {
    const s = no('div', 'detalhe-secao')
    s.append(no('h2', null, titulo))
    for (const it of itens) s.append(montarItem(it))
    return s
  }

  function botaoDenunciar(relatoId) {
    const b = no('button', 'secundario denunciar', 'denunciar')
    b.type = 'button'
    b.addEventListener('click', () => denunciarRelato(relatoId))
    return b
  }

  function desenhar(d) {
    if (mapa) { mapa.remove(); mapa = null }
    const cat = categoria(d.categoria)
    const dist = posicao && !d.aproximado ? distanciaMetros(posicao, { lat: d.lat, lng: d.lng }) : null
    const ctx = { logado: logado(), distanciaM: dist, raioPresencaM }

    const filhos = []
    const topo = no('header', 'detalhe-topo')
    topo.append(no('h1', null, cat ? cat.rotulo : 'Problema'))
    const sub = [d.bairro, ROTULOS_STATUS[d.status] ?? d.status].filter(Boolean).join(' · ')
    topo.append(no('p', 'detalhe-sub', sub))
    if (d.status === 'pendente') {
      topo.append(no('p', 'selo-aguardando', textoAguardando(d.relatores_ciclo, d.limiar_publicacao)))
    } else if (d.status === 'aberto') {
      topo.append(no('p', null, textoDiasAberto(d.dias_aberto)))
      const n = d.relatores_total
      topo.append(no('p', null, `confirmado por ${n === 1 ? '1 pessoa' : `${n} pessoas`}`))
    } else if (d.status === 'resolvido') {
      topo.append(no('p', null, `resolvido em ${fmtData(d.resolvido_em)}`))
    }
    if (d.vistos_total > 0 && d.visto_ultimo) topo.append(no('p', null, textoVistos(d.vistos_total, d.visto_ultimo)))
    filhos.push(topo)

    const mapaEl = no('div', 'detalhe-mapa')
    filhos.push(mapaEl)
    if (d.aproximado) filhos.push(no('p', 'dica', 'Local aproximado até o problema ser confirmado.'))

    const msg = no('p', 'detalhe-msg')
    msg.setAttribute('aria-live', 'polite')
    filhos.push(msg)

    const barra = no('div', 'detalhe-acoes')
    for (const a of acoesVisiveis(d, ctx)) barra.append(botaoDeAcao(a, d))
    filhos.push(barra)
    const dica = dicaLocalizacao(ctx)
    if (dica) filhos.push(no('p', 'dica', dica))
    else if (logado() && d.aproximado) filhos.push(no('p', 'dica', 'Para relatar ou confirmar, chegue perto do local.'))

    if (d.fotos?.length) {
      filhos.push(secaoRelatos('Fotos', d.fotos, (f) => {
        const fig = no('figure', 'detalhe-foto')
        const img = no('img')
        img.src = supabase.storage.from('fotos').getPublicUrl(f.path).data.publicUrl
        img.alt = `Foto do problema${cat ? `: ${cat.rotulo}` : ''}`
        img.loading = 'lazy'
        fig.append(img, botaoDenunciar(f.relato_id))
        return fig
      }))
    }
    if (d.descricoes?.length) {
      filhos.push(secaoRelatos('Descrições', d.descricoes, (x) => {
        const bloco = no('blockquote', 'detalhe-desc')
        bloco.append(no('p', null, x.texto))
        const rod = no('footer', null, `${x.apelido} · ${fmtData(x.criado_em)} `)
        rod.append(botaoDenunciar(x.relato_id))
        bloco.append(rod)
        return bloco
      }))
    }
    if (d.linha_do_tempo?.length) {
      const s = secaoRelatos('Linha do tempo', [], () => null)
      const ol = no('ol', 'detalhe-tempo')
      for (const e of d.linha_do_tempo) ol.append(no('li', null, `${ROTULOS_TEMPO[e.tipo] ?? e.tipo} · ${fmtData(e.em)}`))
      s.append(ol)
      filhos.push(s)
    }

    raiz.replaceChildren(...filhos)
    if (msgAtual) mensagem(msgAtual.texto, msgAtual.tipo)

    mapa = L.map(mapaEl, { zoomControl: false, dragging: false, scrollWheelZoom: false, doubleClickZoom: false, touchZoom: false, keyboard: false })
      .setView([d.lat, d.lng], d.aproximado ? 15 : 17)
    L.tileLayer(config.tileUrl, { attribution: config.tileAttribution, maxZoom: 19 }).addTo(mapa)
    const cor = cat?.cor ?? '#B58CFF'
    if (d.aproximado) {
      L.circle([d.lat, d.lng], { radius: d.raio_m, color: cor, weight: 2, dashArray: '6 6', fillColor: cor, fillOpacity: 0.25 }).addTo(mapa)
    } else {
      L.circleMarker([d.lat, d.lng], { radius: 11, color: '#141414', weight: 2, fillColor: cor, fillOpacity: 1 }).addTo(mapa)
    }
  }

  async function carregar() {
    const minha = ++seq
    try {
      const d = await detalheProblema(id, posicao)
      if (!ativo || minha !== seq) return
      desenhar(d)
    } catch (err) {
      if (!ativo || minha !== seq) return
      const p = no('p', 'detalhe-msg erro', mensagemDe(codigoDe(err)))
      p.setAttribute('role', 'alert')
      const voltar = no('a', 'btn secundario', 'Voltar ao mapa')
      voltar.href = '#/'
      raiz.replaceChildren(p, voltar)
    }
  }

  raiz.append(no('p', 'dica', 'Carregando...'))
  carregar()
  lerRaioPresenca().then((r) => { raioPresencaM = r })
  obterPosicao().then((p) => {
    if (!ativo) return
    posicao = p
    carregar()
  }).catch(() => {})

  return () => {
    ativo = false
    if (mapa) { mapa.remove(); mapa = null }
  }
}
