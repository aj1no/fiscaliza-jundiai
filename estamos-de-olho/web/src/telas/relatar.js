import { Camera, Phone } from 'lucide'
import { dentroDosLimites } from '../limites.js'
import { config } from '../config.js'
import { supabase } from '../supabase.js'
import { no } from '../dom.js'
import { lerLimitesPresenca, RAIO_PADRAO, PRECISAO_PADRAO, IDADE_PADRAO_S } from '../config-db.js'
import { conferirPresenca, conferirLeitura, estadoAposExpirar, falhaDePresenca, avisoAposRenovar } from '../presenca.js'
import { relatar, problemasProximos, detalheProblema } from '../api.js'
import { marcarOcupado } from '../comemoracao.js'
import { obterPosicao, distanciaMetros } from '../geo.js'
import { CATEGORIAS, categoria, textoParecido, passoOnde, srcMascote } from '../categorias.js'
import { simboloCategoria, desenho } from '../v5/simbolos.js'
import { textoLugar, regraDePublicacao } from '../situacao.js'
import { caminhoNovaFoto } from '../fotos.js'
import { comprimirImagem } from '../imagem.js'
import { ErroApp, falhaDaFoto, mensagemDe, ehSucessoEquivalente } from '../erros.js'
import { sessaoAtual } from '../sessao.js'
import { definirAviso } from '../aviso.js'

const DESCRICAO_MAX = 500

const codigoDe = (err) => (err instanceof ErroApp ? err.codigo : 'desconhecido')

// Mantém o ponto dentro do círculo (centro, raioM). Fora dele, volta para a borda, na mesma direção.
export function limitarAoRaio(centro, ponto, raioM) {
  const d = distanciaMetros(centro, ponto)
  if (d <= raioM) return { lat: ponto.lat, lng: ponto.lng }
  const f = raioM / d
  return {
    lat: centro.lat + (ponto.lat - centro.lat) * f,
    lng: centro.lng + (ponto.lng - centro.lng) * f,
  }
}

// Escolha do passo "Onde?": 'sim' (é esse), 'nao' (recusa o parecido), 'aqui' (sem parecido).
export function escolhaDoOnde(botao, parecido, recusados) {
  if (botao === 'sim') return { problemaId: parecido.id, recusados: [] }
  if (botao === 'nao') return { problemaId: null, recusados: [...recusados, parecido.id] }
  return { problemaId: null, recusados: [...recusados] }
}

// Como a tela começa: 'problema' (reabertura: a categoria vem dele e a do atalho é ignorada),
// 'categoria' (atalho da home com categoria válida: pula a escolha) ou 'escolha' (grade de categorias).
export function inicioDoRelato(params = {}, categorias = CATEGORIAS) {
  if (params.problema) return { modo: 'problema', categoria: null }
  const id = params.categoria
  if (id && categorias.some((c) => c.id === id)) return { modo: 'categoria', categoria: id }
  return { modo: 'escolha', categoria: null }
}

export function primeiroNaoRecusado(lista, recusados) {
  return (lista ?? []).find((p) => !recusados.includes(p.id)) ?? null
}

// Reaberto com o ponto exato: o pino é o do problema; aproximado: a posição da pessoa.
export function pinoDaReabertura(detalhe, pos) {
  return detalhe.aproximado ? { lat: pos.lat, lng: pos.lng } : { lat: detalhe.lat, lng: detalhe.lng }
}

// Pino ao entrar em "Onde?": a posição da pessoa, ou o pino anterior (limitado ao raio) ao voltar de outro_parecido.
export function pinoInicialDoOnde(pos, pinoAnterior, raio) {
  if (!pinoAnterior) return { lat: pos.lat, lng: pos.lng }
  return limitarAoRaio(pos, pinoAnterior, raio)
}

// Voltar da foto desfaz a última recusa, para a pessoa poder mudar de ideia.
export function desfazerUltimaRecusa(recusados) {
  return (recusados ?? []).slice(0, -1)
}

// "Enviar relato" só aparece com foto pronta ou em preparo; enquanto envia, nada se mexe
// (nem tirar nem remover a foto), para o arquivo enviado ser o que está na tela.
export function estadoEnvio({ preparando, temFoto, enviando = false }) {
  return {
    enviarVisivel: !!preparando || !!temFoto,
    enviarHabilitado: !enviando && !preparando && !!temFoto,
    semFotoHabilitado: !enviando,
    fotoHabilitada: !enviando,
  }
}

// O caminho reaproveitado pode ter passado do prazo de 24 horas (relatar dá foto_invalida):
// sobe a mesma foto de novo, uma vez só.
export function retentarComFotoNova(codigo, rumo) {
  return codigo === 'foto_invalida' && rumo === 'reaproveitar'
}

export function caminhoParaEnvio(fotoEnviada, foto) {
  if (!foto) return 'nenhum'
  return fotoEnviada && fotoEnviada.foto === foto ? 'reaproveitar' : 'subir'
}

export function aposErroDeEnvio(codigo) {
  return codigo === 'outro_parecido' ? 'voltar_onde' : 'mostrar_erro'
}

export function mensagemDeSucesso(d, somou = false) {
  if (somou) return 'Obrigado! Seu relato foi somado a este problema.'
  if (d && d.status === 'pendente') {
    const { modo } = regraDePublicacao(d)
    if (modo === 'sorteio') return 'Relato recebido. Quem passar pelo local poderá ser convidado a confirmar.'
    if (modo === 'classico') return 'Relato recebido. Ele precisa ser relatado por outras pessoas para ser publicado no mapa.'
  }
  return 'Relato recebido.'
}

// Mascote da categoria na escolha do problema; se o desenho não carregar, troca pelo que
// reserva() devolver (o ícone da categoria).
export function mascoteCategoria(c, reserva) {
  const img = no('img', 'mascote-categoria')
  img.width = 72
  img.height = 72
  img.alt = ''
  img.addEventListener('error', () => img.replaceWith(reserva()), { once: true })
  img.src = srcMascote(c)
  return img
}

export function montar(el, params = {}) {
  let ativo = true
  let mapa = null
  // Limites da presença (public.config), relidos a cada leitura nova; os padrões valem até lá.
  let limites = { raioM: RAIO_PADRAO, precisaoMaxM: PRECISAO_PADRAO, idadeMaxMs: IDADE_PADRAO_S * 1000 }
  let urlFoto = null
  let enviando = false
  let preparando = false
  let seqFoto = 0
  let seq = 0
  let pedidoPos = null

  const fixo = params.problema ?? null
  const s = {
    pos: null, erroPos: null, pino: null, pinoExato: true, categoria: null, problemaId: fixo,
    foto: null, fotoEnviada: null, descricao: '', parecido: null, bairro: null, recusados: [], avisoOnde: null,
  }

  const raiz = no('section', 'relatar')
  el.replaceChildren(raiz)

  // Passo "Onde?" em uso: muda ao entrar nele e ao sair (desfazerOnde ou o mapa removido).
  let geracaoOnde = 0
  const limparMapa = () => { geracaoOnde++; if (mapa) { mapa.remove(); mapa = null } }
  const limparFoto = () => { if (urlFoto) { URL.revokeObjectURL(urlFoto); urlFoto = null } }

  const botao = (rotulo, aoClicar, classe = '') => {
    const b = no('button', classe, rotulo)
    b.type = 'button'
    b.addEventListener('click', aoClicar)
    return b
  }
  const aviso = (texto, tipo = 'erro') => {
    const p = no('p', `detalhe-msg ${tipo}`, texto)
    p.setAttribute('role', tipo === 'erro' ? 'alert' : 'status')
    return p
  }
  const titulo = (t) => {
    const h = no('header', 'relatar-topo')
    h.append(no('h1', null, t))
    return h
  }
  const iconeDe = (cat) => {
    return simboloCategoria(cat, 'folha-icone')
  }
  const mascoteDe = (c) => mascoteCategoria(c, () => iconeDe(c.id))

  // Página comum (sem mapa): passo 3, sucesso e erros.
  function pagina(...filhos) {
    limparMapa()
    raiz.className = 'relatar'
    raiz.replaceChildren(...filhos)
    el.scrollTop = 0
  }

  // Posição: pede de novo a cada tentativa; guarda a posição ou o erro.
  function garantirPos() {
    if (s.pos) return Promise.resolve()
    if (!pedidoPos) {
      pedidoPos = (async () => {
        try {
          const [pos, lidos] = await Promise.all([obterPosicao(), lerLimitesPresenca()])
          s.pos = pos
          s.erroPos = null
          limites = lidos
        } catch (err) {
          s.pos = null
          s.erroPos = err
        } finally {
          pedidoPos = null
        }
      })()
    }
    return pedidoPos
  }

  // Leitura vencida ou imprecisa: só a leitura sai (categoria, pino, descrição e foto ficam) e
  // uma nova é pedida.
  function renovarPos() {
    Object.assign(s, estadoAposExpirar(s))
    return garantirPos()
  }

  // A presença como o servidor vai conferir: idade e precisão da leitura e distância até o pino.
  // Na reabertura de um problema aproximado o ponto real não é conhecido: só a leitura.
  const conferirAgora = () => s.pinoExato
    ? conferirPresenca(s.pos, s.pino, limites, Date.now())
    : conferirLeitura(s.pos, limites, Date.now())

  // --- Passos 1 e 2: o mapa fica; a folha e o 📍 trocam ---
  let mapaEl = null
  let pinoEl = null
  let dicaEl = null
  let folhaAtual = null
  let abrirMarcacao
  let marcar
  let removerRaio
  let aoMover = null
  let aoParar = null

  function prepararMapa() {
    if (mapa) return
    raiz.className = 'relatar relatar-tela'
    mapaEl = no('div', 'relatar-mapa')
    pinoEl = no('div', 'relatar-pino')
    pinoEl.setAttribute('aria-hidden', 'true')
    pinoEl.hidden = true
    dicaEl = no('p', 'relatar-dica', 'Mova o mapa até a mira ficar sobre o problema.')
    dicaEl.hidden = true
    folhaAtual = null
    const quadro = no('div', 'relatar-quadro')
    quadro.append(mapaEl, pinoEl, dicaEl)
    raiz.replaceChildren(quadro)
    const controle = abrirMarcacao(mapaEl, texto => {
      dicaEl.textContent = texto
      dicaEl.hidden = false
    })
    mapa = controle.mapa
    marcar = controle.marcar
  }

  function trocarFolha(rotulo, ...filhos) {
    if (folhaAtual) folhaAtual.remove()
    const folha = no('section', 'folha relatar-folha')
    folha.setAttribute('role', 'region')
    folha.setAttribute('aria-label', rotulo)
    const corpo = no('div', 'folha-corpo')
    corpo.append(...filhos)
    folha.append(corpo)
    raiz.append(folha)
    folhaAtual = folha
    return folha
  }

  const irAoMapa = () => { location.hash = '#/mapa' }

  // Passo 1: O que você quer relatar?
  function etapaCategoria(preSelecionada = null) {
    prepararMapa()
    pinoEl.hidden = true
    dicaEl.hidden = true
    const grade = no('div', 'relatar-categorias')
    // Use a leitura já solicitada. Não recentralize depois que a marcação começar.
    if (!preSelecionada) {
      Promise.resolve(pedidoPos).then(() => {
        if (ativo && grade.isConnected && s.pos && dentroDosLimites(config, s.pos.lat, s.pos.lng)) {
          mapa.jumpTo({ center: [s.pos.lng, s.pos.lat], zoom: 16 })
        }
      })
    }
    const msg = no('p', 'folha-aviso')
    msg.setAttribute('role', 'status')
    let aguardando = false
    const botoes = []
    async function escolher(id) {
      if (aguardando) return
      aguardando = true
      s.categoria = id
      s.problemaId = null
      msg.className = 'folha-aviso'
      msg.setAttribute('role', 'status')
      msg.textContent = 'Obtendo sua localização...'
      for (const b of botoes) b.disabled = true
      await garantirPos()
      if (!ativo) return
      aguardando = false
      for (const b of botoes) b.disabled = false
      const passo = passoOnde({ pos: s.pos, erroPos: s.erroPos })
      if (!passo.podeSeguir) {
        msg.className = 'folha-aviso erro'
        msg.setAttribute('role', 'alert')
        msg.textContent = passo.aviso
        return
      }
      if (!dentroDosLimites(config, s.pos.lat, s.pos.lng)) {
        msg.className = 'folha-aviso erro'
        msg.setAttribute('role','alert')
        msg.textContent = 'Sua localização está fora da área do mapa de Jundiaí. Tente novamente no local.'
        s.pos = null
        return
      }
      msg.textContent = ''
      etapaOnde()
    }
    for (const c of CATEGORIAS) {
      const b = no('button', 'secundario relatar-categoria')
      b.type = 'button'
      b.append(mascoteDe(c), no('span', null, c.curto))
      b.addEventListener('click', () => escolher(c.id))
      botoes.push(b)
      grade.append(b)
    }
    trocarFolha('O que você quer relatar?', no('h2', 'folha-titulo', 'O que você quer relatar?'), grade, msg,
      botao('Cancelar', irAoMapa, 'secundario folha-botao'))
    // Atalho com categoria: segue como se a pessoa a tivesse tocado (se a localização falhar, o aviso aparece aqui).
    if (preSelecionada) escolher(preSelecionada)
  }

  // Passo 2: Onde?
  function etapaOnde(pinoInicial = null) {

    const inicio = pinoInicialDoOnde(s.pos, pinoInicial, limites.raioM)
    pinoEl.hidden = false
    dicaEl.hidden = false
    mapa.jumpTo({ center: inicio, zoom: 17 })
    s.pino = inicio
    s.parecido = null
    s.pinoExato = true
    geracaoOnde++

    removerRaio = marcar(s.pos, limites.raioM)
    aoMover = (e) => {
      if (e.ajusteLayout) return
      seq++
      s.parecido = null
      s.avisoOnde = null
      desenharOnde('procurando')
    }
    let recentrando = false
    aoParar = (e) => {
      if (e.ajusteLayout || recentrando) return // o moveend do próprio recentrar; quem recentrou segue o fluxo
      if (!s.pos) return // leitura nova a caminho (renovarNoOnde): ela recentra
      const c = mapa.getCenter()
      const p = limitarAoRaio(s.pos, { lat: c.lat, lng: c.lng }, limites.raioM)
      // Fora do raio: o mapa volta para a borda, para o 📍 ficar sempre no ponto escolhido.
      // Sem animação o moveend dispara na hora, então a trava impede repetição sem fim.
      if (mapa.project(p).dist(mapa.project(c)) >= 1) {
        recentrando = true
        try { mapa.jumpTo({ center: p }) } finally { recentrando = false }
      }
      s.pino = p
      procurarParecido()
    }
    mapa.on('movestart', aoMover)
    mapa.on('moveend', aoParar)
    procurarParecido()
  }

  async function procurarParecido() {
    if (!s.pos) return
    const minha = ++seq
    desenharOnde('procurando')
    try {
      const lista = await problemasProximos({
        categoria: s.categoria, lat: s.pino.lat, lng: s.pino.lng, userLat: s.pos.lat, userLng: s.pos.lng,
      }) ?? []
      if (!ativo || minha !== seq) return
      s.parecido = primeiroNaoRecusado(lista, s.recusados)
      desenharOnde('pronto')
    } catch (err) {
      if (!ativo || minha !== seq) return
      desenharOnde('erro', mensagemDe(codigoDe(err)))
    }
  }

  function desenharOnde(estado, erro = null) {
    const titulo2 = no('h2', 'folha-titulo', 'Confirme o local')
    const filhos = [titulo2, no('p', 'dica', 'O ponto no centro da mira ficará no relato.')]
    if (s.avisoOnde) {
      const a = no('p', 'folha-aviso erro', s.avisoOnde)
      a.setAttribute('role', 'alert')
      filhos.push(a)
    }
    const aquiNovo = (rotulo) => {
      const b = botao(rotulo, () => seguirDoOnde(escolhaDoOnde('aqui', null, s.recusados)), 'folha-botao')
      b.disabled = estado !== 'pronto'
      return b
    }
    if (estado === 'localizando') {
      const p = no('p', 'folha-aviso', 'Obtendo sua localização...')
      p.setAttribute('role', 'status')
      filhos.push(p, aquiNovo('Confirmar este ponto'))
    } else if (estado === 'impreciso') {
      filhos.push(botao('Tentar de novo', () => renovarNoOnde(null), 'folha-botao'))
    } else if (estado === 'procurando') {
      const p = no('p', 'folha-aviso', 'Procurando problemas parecidos...')
      p.setAttribute('role', 'status')
      filhos.push(p, aquiNovo('Confirmar este ponto'))
    } else if (estado === 'erro') {
      const p = no('p', 'folha-aviso erro', erro)
      p.setAttribute('role', 'alert')
      filhos.push(p, botao('Tentar de novo', procurarParecido, 'folha-botao'))
    } else if (s.parecido) {
      const p = no('p', 'folha-aviso', textoParecido(s.categoria, s.parecido.distancia_m))
      p.setAttribute('role', 'status')
      filhos.push(
        p,
        botao('Sim, é esse', () => seguirDoOnde(escolhaDoOnde('sim', s.parecido, s.recusados)), 'folha-botao'),
        botao('Não, é outro problema', () => seguirDoOnde(escolhaDoOnde('nao', s.parecido, s.recusados)), 'secundario folha-botao'),
      )
    } else {
      filhos.push(aquiNovo('Confirmar este ponto'))
    }
    filhos.push(botao('Trocar o tipo', () => { desfazerOnde(); s.recusados = []; s.avisoOnde = null; etapaCategoria() }, 'secundario folha-botao'))
    trocarFolha('Confirme o local', ...filhos)
  }

  // "Confirmar este ponto", "Sim, é esse" e "Não, é outro problema": confere a presença antes
  // de seguir para a foto. Sem sair do passo: leitura vencida pede outra; imprecisa mostra o
  // aviso e "Tentar de novo"; longe demais (os limites mudaram) traz o pino para o raio.
  function seguirDoOnde(escolha) {
    const falha = conferirAgora()
    const tipo = falhaDePresenca(falha)
    if (!tipo) {
      Object.assign(s, aplicar(escolha))
      etapaFoto()
      return
    }
    if (tipo === 'expirou') return renovarNoOnde(falha)
    if (tipo === 'impreciso') {
      s.avisoOnde = falha
      return desenharOnde('impreciso')
    }
    // o movestart apaga o aviso e o moveend guarda o pino limitado; o aviso volta depois
    mapa.jumpTo({ center: limitarAoRaio(s.pos, s.pino, limites.raioM) })
    s.avisoOnde = falha
    procurarParecido()
  }

  async function renovarNoOnde(texto) {
    const minha = geracaoOnde
    seq++
    s.parecido = null
    s.avisoOnde = texto
    desenharOnde('localizando')
    await renovarPos()
    if (!ativo || minha !== geracaoOnde) return
    if (!s.pos) {
      s.avisoOnde = s.erroPos ? mensagemDe(codigoDe(s.erroPos)) : passoOnde({ pos: null }).aviso
      return desenharOnde('impreciso')
    }
    // O círculo segue a leitura nova; o pino fica, se ainda estiver dentro do raio.
    removerRaio()
    removerRaio = marcar(s.pos, limites.raioM)
    const p = limitarAoRaio(s.pos, s.pino, limites.raioM)
    if (p.lat !== s.pino.lat || p.lng !== s.pino.lng) {
      mapa.jumpTo({ center: p }) // o moveend limita, guarda o pino e procura de novo
      return
    }
    procurarParecido()
  }

  function desfazerOnde() {
    seq++
    geracaoOnde++
    mapa.off('movestart', aoMover)
    mapa.off('moveend', aoParar)
    removerRaio()
  }

  // Com ?problema=<id>: categoria e problema vêm dele; o pino é a posição da pessoa.
  async function etapaProblemaFixo() {
    const minha = ++seq
    pagina(titulo('Relatar um problema'), no('p', 'dica', 'Obtendo sua localização...'))
    await garantirPos()
    if (!ativo || minha !== seq) return
    const passo = passoOnde({ pos: s.pos, erroPos: s.erroPos })
    if (!passo.podeSeguir) {
      return pagina(titulo('Relatar um problema'), aviso(passo.aviso), botao('Tentar de novo', etapaProblemaFixo))
    }
    try {
      const d = await detalheProblema(fixo, s.pos)
      if (!ativo || minha !== seq) return
      s.categoria = d.categoria
      s.bairro = textoLugar(d)
      s.pino = pinoDaReabertura(d, s.pos)
      s.pinoExato = !d.aproximado
      etapaFoto()
    } catch (err) {
      if (!ativo || minha !== seq) return
      const voltar = no('a', 'btn secundario', 'Voltar ao mapa')
      voltar.href = '#/mapa'
      pagina(titulo('Relatar um problema'), aviso(mensagemDe(codigoDe(err))), botao('Tentar de novo', etapaProblemaFixo), voltar)
    }
  }

  const aplicar = ({ problemaId, recusados }) => ({ problemaId, recusados, avisoOnde: null })

  async function voltarDaFoto() {
    if (fixo) { location.hash = `#/p/${encodeURIComponent(fixo)}`; return }
    if (!s.pos) {
      await garantirPos()
      if (!ativo) return
      if (!s.pos) { s.problemaId = null; s.recusados = []; limparMapa(); return etapaCategoria() }
    }
    s.problemaId = null
    s.avisoOnde = null
    s.recusados = desfazerUltimaRecusa(s.recusados)
    limparMapa()
    prepararMapa()
    etapaOnde(s.pino)
  }

  // Passo 3: Quer mandar uma foto?
  function etapaFoto() {
    const resumo = no('div', 'relatar-resumo')
    const nomes = no('div', 'relatar-resumo-texto')
    nomes.append(no('strong', null, categoria(s.categoria)?.curto ?? 'Problema'))
    const bairro = s.bairro ?? 'Jundiaí'
    nomes.append(no('span', null, bairro))
    resumo.append(iconeDe(s.categoria), nomes)

    const entrada = no('input')
    entrada.type = 'file'
    entrada.accept = 'image/*'
    entrada.setAttribute('capture', 'environment')
    entrada.hidden = true
    entrada.id = 'relatar-foto'
    const tirar = botao('Tirar foto', () => entrada.click(), 'relatar-foto-btn')
    tirar.prepend(desenho(Camera))
    const previa = no('div', 'relatar-previa')
    const msg = no('p', 'detalhe-msg')
    msg.setAttribute('role', 'status')

    const area = no('textarea')
    area.id = 'relatar-descricao'
    area.maxLength = DESCRICAO_MAX
    area.rows = 4
    area.value = s.descricao
    const rotulo = no('label', null, 'Quer contar mais? (opcional)')
    rotulo.htmlFor = area.id
    const contador = no('p', 'dica')
    const atualizar = () => { contador.textContent = `${area.value.length}/${DESCRICAO_MAX}` }
    area.addEventListener('input', () => { s.descricao = area.value; atualizar() })
    atualizar()

    const enviar = botao('Enviar relato', () => enviarRelato(true))
    const semFoto = botao('Enviar sem foto', () => enviarRelato(false), 'secundario')
    // GPS impreciso no envio: pede outra leitura sem sair do passo.
    const tentar = botao('Tentar de novo', () => renovarNaFoto(null), 'secundario')
    tentar.hidden = true
    let localizando = false

    let remover = null
    const atualizarBotoes = () => {
      const e = estadoEnvio({ preparando, temFoto: !!s.foto, enviando })
      enviar.hidden = !e.enviarVisivel
      enviar.disabled = !e.enviarHabilitado || localizando
      semFoto.disabled = !e.semFotoHabilitado || localizando
      tentar.disabled = localizando
      tirar.disabled = !e.fotoHabilitada
      if (remover) remover.disabled = !e.fotoHabilitada
    }
    const pintarPrevia = () => {
      previa.replaceChildren()
      semFoto.hidden = !!urlFoto
      remover = null
      if (urlFoto) {
        const img = no('img')
        img.src = urlFoto
        img.alt = 'Prévia da foto escolhida'
        remover = botao('Remover foto', () => {
          if (enviando) return
          seqFoto += 1; preparando = false
          s.foto = null; s.fotoEnviada = null; limparFoto(); msg.textContent = ''; pintarPrevia()
        }, 'secundario')
        previa.append(img, remover)
      }
      atualizarBotoes()
    }
    entrada.addEventListener('change', async () => {
      const arquivo = entrada.files?.[0]
      if (!arquivo || enviando) return
      const minha = ++seqFoto
      preparando = true
      s.foto = null
      s.fotoEnviada = null
      limparFoto()
      pintarPrevia()
      msg.textContent = 'Preparando a foto...'
      msg.className = 'detalhe-msg'
      let blob = null
      let falha = null
      try {
        blob = await comprimirImagem(arquivo)
      } catch (err) {
        falha = err
      }
      if (!ativo || minha !== seqFoto) return
      preparando = false
      entrada.value = ''
      if (falha) {
        msg.textContent = falha.message === 'foto_grande'
          ? 'A foto ficou grande demais. Escolha outra ou envie sem foto.'
          : 'Não foi possível usar esta foto. Escolha outra ou envie sem foto.'
        msg.className = 'detalhe-msg erro'
        pintarPrevia()
        return
      }
      s.foto = blob
      urlFoto = URL.createObjectURL(blob)
      msg.textContent = ''
      pintarPrevia()
    })

    function avisarFoto(texto, tipo = 'erro') {
      msg.className = tipo === 'erro' ? 'detalhe-msg erro' : 'detalhe-msg'
      msg.setAttribute('role', tipo === 'erro' ? 'alert' : 'status')
      msg.textContent = texto
    }

    // Leitura vencida ou imprecisa: a descrição e a foto ficam; o aviso fica até o próximo envio.
    async function renovarNaFoto(texto) {
      if (localizando) return
      localizando = true
      tentar.hidden = true
      if (texto) avisarFoto(texto)
      else avisarFoto('Obtendo sua localização...', 'status')
      atualizarBotoes()
      await renovarPos()
      if (!ativo) return
      localizando = false
      if (!s.pos) {
        avisarFoto(s.erroPos ? mensagemDe(codigoDe(s.erroPos)) : passoOnde({ pos: null }).aviso)
        tentar.hidden = false
      } else {
        // Leitura nova e boa: o aviso de "atualize" ou de GPS impreciso dá lugar ao de sucesso (não reenvia
        // sozinho). Se a leitura nova também não serve, vale o texto dessa falha.
        const falha = conferirAgora()
        if (falha) {
          avisarFoto(falha)
          tentar.hidden = falhaDePresenca(falha) !== 'impreciso'
        } else {
          const ok = avisoAposRenovar(s.pos)
          avisarFoto(ok.texto, ok.tipo)
        }
      }
      atualizarBotoes()
    }

    async function enviarRelato(comFoto) {
      if (enviando || localizando) return
      if (comFoto && (preparando || !s.foto)) return
      const falha = conferirAgora()
      const tipo = falhaDePresenca(falha)
      if (tipo === 'expirou') return renovarNaFoto(falha)
      if (tipo) {
        avisarFoto(falha)
        tentar.hidden = tipo !== 'impreciso'
        return
      }
      tentar.hidden = true
      enviando = true
      // A festa de uma conquista espera o envio terminar.
      const liberarOcupado = marcarOcupado('relatar')
      atualizarBotoes()
      msg.className = 'detalhe-msg'
      msg.textContent = 'Enviando...'
      // Qualquer falha do Storage vira foto_nao_enviada; o caminho só é guardado depois do envio.
      const subirFoto = async (foto) => {
        if (!sessaoAtual().usuario?.id) throw new ErroApp('nao_autenticado')
        const caminho = caminhoNovaFoto(crypto.randomUUID())
        let falhou = false
        try {
          const { error } = await supabase.storage.from('fotos')
            .upload(caminho, foto, { contentType: 'image/jpeg', cacheControl: '600' })
          falhou = Boolean(error)
        } catch {
          falhou = true
        }
        if (falhou) {
          throw await falhaDaFoto(() => problemasProximos({
            categoria: s.categoria, lat: s.pino.lat, lng: s.pino.lng, userLat: s.pos.lat, userLng: s.pos.lng,
          }))
        }
        s.fotoEnviada = { path: caminho, foto }
        return caminho
      }
      const pedir = (fotoPath) => relatar({
        categoria: s.categoria, lat: s.pino.lat, lng: s.pino.lng,
        userLat: s.pos.lat, userLng: s.pos.lng, precisao: s.pos.precisao,
        descricao: s.descricao.trim() || null, fotoPath, problemaId: s.problemaId, recusados: s.recusados,
      })
      try {
        const fotoDoEnvio = s.foto
        const rumo = comFoto ? caminhoParaEnvio(s.fotoEnviada, fotoDoEnvio) : 'nenhum'
        let fotoPath = null
        if (rumo === 'reaproveitar') fotoPath = s.fotoEnviada.path
        else if (rumo === 'subir') fotoPath = await subirFoto(fotoDoEnvio)
        let id
        try {
          id = await pedir(fotoPath)
        } catch (err) {
          if (!ativo || !retentarComFotoNova(codigoDe(err), rumo)) throw err
          // uma tentativa só: a nova foto acabou de subir, então não cai de novo neste caminho
          s.fotoEnviada = null
          id = await pedir(await subirFoto(fotoDoEnvio))
        }
        let d = null
        try { d = await detalheProblema(id, s.pos) } catch { d = null }
        if (ativo) etapaSucesso(id, mensagemDeSucesso(d, Boolean(s.problemaId)))
        window.dispatchEvent(new CustomEvent('conquistas-verificar'))
      } catch (err) {
        // Se relatar falhar depois do upload, s.fotoEnviada guarda o caminho para a próxima tentativa.
        if (!ativo) return
        enviando = false
        const cod = codigoDe(err)
        if (aposErroDeEnvio(cod) === 'voltar_onde' && !fixo) {
          // Mantém descrição, foto e recusados; volta ao mapa e busca de novo.
          const pinoAnterior = s.pino
          s.problemaId = null
          s.avisoOnde = mensagemDe(cod)
          limparMapa()
          prepararMapa()
          etapaOnde(pinoAnterior)
          return
        }
        if (ehSucessoEquivalente(cod)) {
          if (s.problemaId) {
            definirAviso(mensagemDe(cod))
            location.hash = `#/p/${encodeURIComponent(s.problemaId)}`
            return
          }
          const voltar = no('a', 'btn', 'Voltar ao mapa')
          voltar.href = '#/mapa'
          pagina(titulo('Relatar um problema'), aviso(mensagemDe(cod), 'ok'), voltar)
          return
        }
        // O servidor recusou a precisão: a mesma leitura não volta; pede outra, como a vencida.
        if (cod === 'gps_impreciso') {
          atualizarBotoes()
          return renovarNaFoto(mensagemDe(cod))
        }
        atualizarBotoes()
        msg.className = 'detalhe-msg erro'
        msg.setAttribute('role', 'alert')
        msg.textContent = mensagemDe(cod)
      } finally {
        liberarOcupado()
      }
    }

    pagina(
      titulo('Quer mandar uma foto?'),
      resumo,
      no('p', 'dica', 'Evite rostos e placas de carro.'),
      tirar, entrada, previa, msg, tentar,
      rotulo, area, contador,
      enviar, semFoto,
      botao('Voltar', voltarDaFoto, 'secundario'),
    )
    pintarPrevia()
  }

  function etapaSucesso(id, texto) {
    const ok = no('p', 'detalhe-msg ok relatar-ok', texto)
    ok.setAttribute('role', 'status')
    const prefeitura = no('a', 'btn', 'Quer avisar a prefeitura também?')
    prefeitura.prepend(desenho(Phone))
    prefeitura.href = `#/e-agora/${encodeURIComponent(id)}`
    const ver = no('a', 'btn secundario', 'Ver o problema')
    ver.href = `#/p/${encodeURIComponent(id)}`
    const mapaLink = no('a', 'btn secundario', 'Voltar ao mapa')
    mapaLink.href = '#/mapa'
    pagina(titulo('Pronto!'), ok, prefeitura, ver, mapaLink)
  }

  const inicio = inicioDoRelato(params)
  async function iniciar() {
    if (fixo) return etapaProblemaFixo()
    garantirPos()
    pagina(titulo('Relatar um problema'), aviso('Carregando o mapa…', 'info'))
    try {
      abrirMarcacao = (await import('../v5/marcacao.js')).abrirMarcacao
      if (ativo) etapaCategoria(inicio.categoria)
    } catch {
      if (ativo) pagina(titulo('Relatar um problema'), aviso('Não foi possível abrir o mapa. Confira a conexão e o suporte a mapas 3D no navegador.'),
        botao('Tentar de novo', iniciar), botao('Voltar ao mapa', irAoMapa, 'secundario'))
    }
  }
  iniciar()

  return () => {
    ativo = false
    seqFoto += 1
    limparMapa()
    limparFoto()
  }
}
