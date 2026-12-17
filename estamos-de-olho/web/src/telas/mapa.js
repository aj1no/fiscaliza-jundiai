// Mapa da v5 (div#atlas e dialog#info de juntos-verde/index.html), rota `mapa`. Porta o main.js da
// v5: base e lugares (v5/base.js e v5/lugares.js, intactos), tema, favoritos, camadas, ficha de
// lugar, compartilhar, teclado, escala, zoom, cidade, GPS ao entrar (v5/gps.js) e o diálogo
// "Dados do mapa". Por cima, os pinos das ocorrências da área visível (problemas_na_area), o
// cartão do pino e as perguntas sorteadas, pelos pontos de encaixe `aoCarregarEstilo`,
// `antesDoClique` e `limpezas`. Carregado sob demanda por telas/mapa-carregador.js, para o
// MapLibre ficar fora do pacote da home.
import maplibregl from 'maplibre-gl'
import { no } from '../dom.js'
import { lerValidacaoSorteio, lerRelatosParaPublicar, lerConfirmacoesParaResolver } from '../config-db.js'
import { abrirV5, telaAnterior } from '../v5/casca.js'
import { criarMapa, base, limite, origem, dentroDoRecorte } from '../v5/base.js'
import { icon, rotulos, cor, distancia, sprites, adicionarLocais, filtrar, regras } from '../v5/lugares.js'
import { raio } from '../v5/presenca.js'
import { criarGps } from '../v5/gps.js'
import {
  posInicial as calcularPosInicial,
  lerLinkDeLocal,
  textoDistancia,
  chaveLugar as key,
  ponto,
  vemDoLinkDoPonto,
  temaDoAparelho,
  CONSULTA_TEMA,
  CHAVE_TEMA_ANTIGA,
  urlDoPmtiles,
} from '../v5/atlas.js'
import { PRIVACIDADE, ATRIBUICAO, paragrafosComoFunciona } from '../v5/textos-servico.js'
import {
  featuresDosPinos,
  areasDosPinos,
  desenharPinos,
  pinoMaisPerto,
  PINO,
  DESLOCAMENTO_PINO,
  TONS,
} from '../v5/pinos.js'
import { problemasNaArea, sortearPergunta } from '../api.js'
import { caixaComMargem, chaveConsulta, resultadoDaArea, AVISO_INCOMPLETO } from '../area.js'
import {
  podeSortearAgora,
  destinoDaGuardada,
  acaoAoRetomar,
  deveRecarregarPinos,
  deveSortearDeNovo,
} from '../pergunta.js'
import { sessaoAtual } from '../sessao.js'
import { abrirCartao } from './cartao.js'
import { abrirPergunta } from './pergunta.js'

export const TITULO = 'Juntos de Olho • Jundiaí, SP'

// Dados públicos da v5 em web/public/juntos/, relativos à base do app.
const pastaJuntos = () => new URL(import.meta.env.BASE_URL + 'juntos/', location.href)
// SHA-256 curto de public/juntos/jundiai.pmtiles, gravado no build (vite.config.js).
const VERSAO_PMTILES = typeof __VERSAO_PMTILES__ === 'string' ? __VERSAO_PMTILES__ : ''

function obter(chave, valor) {
  try {
    return JSON.parse(localStorage.getItem(chave)) ?? valor
  } catch {
    return valor
  }
}

// Lugares, índice, linhas e ícones: lidos uma vez por página, como o `dados` da v5. Uma falha
// libera nova tentativa na próxima entrada no mapa.
let dados = null
function carregarDados() {
  if (!dados) {
    const ler = async (nome) => {
      const r = await fetch(new URL(nome + '.json', pastaJuntos()))
      if (!r.ok) throw Error(nome)
      return r.json()
    }
    dados = Promise.all([ler('locais'), ler('busca'), ler('linhas'), ler('paradas'), sprites()]).then(
      ([l, b, linhas, pontos, imagens]) => {
        const lista = l.concat(
          pontos.map(([lng, lat, nome, osm]) => ({
            pt: [lng, lat],
            nome: nome || 'Parada de ônibus',
            cat: 'parada',
            rank: 10,
            osm,
          })),
        )
        lista.forEach((p, id) => (p.id = id))
        const indice = lista.concat(
          b.map(([nome, cat, x, y]) => ({ nome, cat, pt: [x, y], rank: cat === 'bairro' ? 2 : 12 })),
        )
        return { lista, indice, linhas, imagens }
      },
    )
    dados.catch(() => {
      dados = null
    })
  }
  return dados
}

// Espera depois de o mapa parar antes de consultar os pinos da área.
const ESPERA_PINOS_MS = 300
export const FALHA_PINOS = 'Não foi possível atualizar os problemas do mapa. Os canais da Prefeitura estão em '

// primeiraTela: o mapa é a primeira tela da página. O carregador mede isso antes do import, porque
// a troca de tela já foi registrada quando o módulo chega.
export function montar(el, params = {}, { primeiraTela = telaAnterior() === null } = {}) {
  // Link de consulta (?local= ou ?p=) vale quando o mapa é a primeira tela da página, como no
  // iniciar() da v5, que só o lê uma vez, ao carregar, ou quando a entrada de histórico veio do
  // "Ver ponto no mapa" do detalhe (navegação dentro do app).
  const aplicarLink = primeiraTela || vemDoLinkDoPonto(history.state)
  const { conteudo: atlas, fechar: fecharCasca } = abrirV5(el, 'v5-atlas', TITULO, { mapa: true })
  const $ = (id) => atlas.querySelector('#' + id)
  let ativo = true,
    timer,
    map = null,
    gps = null,
    info = null,
    marcador = null,
    eu = null
  // Tudo o que desmontar() desfaz antes de remover o mapa (ouvintes globais, timers e o cartão
  // ou a pergunta abertos; as respostas que chegarem depois são descartadas por `ativo`).
  const limpezas = []
  // <meta name="theme-color"> do index.html e a cor de cada um, devolvida ao sair do mapa (a home
  // e a página do projeto ficam claras).
  const coresDaBarra = [...document.querySelectorAll('meta[name="theme-color"]')].map((m) => [m, m.content])
  const ouvir = (alvo, tipo, fn) => {
    alvo.addEventListener(tipo, fn)
    limpezas.push(() => alvo.removeEventListener(tipo, fn))
  }

  function desmontar() {
    if (!ativo) return
    ativo = false
    clearTimeout(timer)
    gps?.destruir()
    for (const limpar of limpezas) limpar()
    marcador?.remove()
    eu?.remove()
    map?.remove()
    if (info?.open) info.close()
    info?.remove()
    document.documentElement.classList.remove('noite')
    for (const [meta, cor] of coresDaBarra) meta.content = cor
    fecharCasca()
  }

  try {
    const btn = (nome, simbolo, fn, cls = 'icone') => {
      const b = no('button', cls)
      b.title = nome
      b.setAttribute('aria-label', nome)
      b.onclick = fn
      b.append(icon(simbolo))
      return b
    }
    // `extra`: nós depois do texto (o link para os canais, na falha dos pinos).
    function aviso(txt, ms = 4200, ...extra) {
      if (!ativo) return
      clearTimeout(timer)
      $('mensagem').replaceChildren(txt, ...extra)
      $('mensagem').hidden = !txt
      if (ms) timer = setTimeout(() => aviso('', 0), ms)
    }
    function salvarLocal(chave, v) {
      try {
        localStorage.setItem(chave, JSON.stringify(v))
      } catch {
        aviso('O navegador não permitiu salvar neste aparelho.')
      }
    }
    const mobile = () => matchMedia('(max-width:740px)').matches
    const posInicial = () =>
      calcularPosInicial({ largura: innerWidth, altura: innerHeight, mobile: mobile(), centro: origem })

    // Tema automático (v5 de 17/12/2026, 08:28): o do aparelho, acompanhado ao vivo; sem botão
    // próprio nem chave local (a escolha manual de antes é apagada).
    try {
      localStorage.removeItem(CHAVE_TEMA_ANTIGA)
    } catch {
      // armazenamento indisponível: nada a apagar
    }
    const esquema = window.matchMedia?.(CONSULTA_TEMA) ?? null
    let escuro = temaDoAparelho(esquema),
      salvos = obter('edo-salvos', []),
      modo = '',
      atual = null,
      pos = null,
      imagens = null,
      lista = [],
      linhas = {},
      indice = []
    const aoFecharFicha = new Set()
    // Ocorrências: pinos da área (linhas de problemas_na_area), o cartão aberto e a pergunta
    // aberta ou guardada ({ pergunta, pos }) até a ficha ficar livre.
    let estiloPronto = false,
      semLocais = false,
      imgsPinos = null,
      linhasPinos = [],
      seqPinos = 0,
      chavePinos = null,
      timerPinos = null,
      posPinos = null,
      posPinosMs = null,
      fecharCartao = null,
      pergunta = null,
      guardada = null,
      sorteando = false,
      ultimaSorteada = null,
      ultimaSorteadaMs = null,
      timerRetomar = null,
      avisoDeFalha = null

    // Como o tema() da v5: a classe `noite` e a cor da barra do navegador (`--fundo` no noturno,
    // `--papel` no claro), só enquanto o mapa está aberto.
    function tema() {
      document.documentElement.classList.toggle('noite', escuro)
      const cor = getComputedStyle(atlas)
        .getPropertyValue(escuro ? '--fundo' : '--papel')
        .trim()
      if (cor) for (const [meta] of coresDaBarra) meta.content = cor
    }
    tema()

    // Estilo da v5 com o PMTiles da pasta juntos/ (base.js aponta para a raiz da página), com a
    // versão do arquivo no endereço: uma cartografia nova não reaproveita o cache HTTP da antiga.
    function atualizarEstilo() {
      const estilo = base(escuro, $('divisas').checked, $('nomes').checked)
      estilo.sources.cidade.url = urlDoPmtiles(pastaJuntos(), VERSAO_PMTILES)
      return estilo
    }
    const centro = posInicial()
    map = criarMapa('mapa', { center: centro.center, zoom: centro.zoom, style: atualizarEstilo() })
    map.jumpTo({ center: map.unproject(centro.pontoCentral) })
    map.touchZoomRotate.disableRotation()
    map.addControl(new maplibregl.ScaleControl({ maxWidth: 100 }), 'bottom-left')
    map.on('error', (e) => {
      console.error(e.error)
      $('aguarde').hidden = true
      aviso('Falha ao carregar parte do mapa. Confira a conexão e recarregue.', 7500)
    })

    function filtros() {
      filtrar(map, atual?.id)
    }
    // Camadas próprias recolocadas a cada estilo novo (setStyle do tema apaga todas). A Tarefa 3
    // registra aqui as dos pinos das ocorrências.
    const aoCarregarEstilo = []
    function montarLocais() {
      estiloPronto = true
      if (map.getSource('pontos')) return
      if (imagens) {
        adicionarLocais(map, lista, imagens, escuro)
        filtros()
        precisao()
      } else if (!semLocais) return
      for (const fn of aoCarregarEstilo) fn()
    }
    map.on('style.load', montarLocais)
    carregarDados()
      .then((d) => {
        if (!ativo) return
        ;({ lista, indice, linhas, imagens } = d)
        if (map.getLayer('fundo')) montarLocais()
        $('aguarde').hidden = true
        if (aplicarLink && !location.hash.startsWith('#mapa/')) {
          const p = lerLinkDeLocal(location.search, indice, dentroDoRecorte)
          if (p) selecionar(p)
          // Aplicado, o ?p= sai do endereço (o hash fica); um recarregar não volta ao ponto.
          const url = new URL(location.href)
          if (url.searchParams.has('p')) {
            url.searchParams.delete('p')
            history.replaceState(history.state, '', url.pathname + url.search + url.hash)
          }
        }
      })
      .catch((e) => {
        if (!ativo) return
        console.error(e)
        // Sem os lugares, os pinos das ocorrências entram mesmo assim.
        semLocais = true
        if (estiloPronto) montarLocais()
        $('aguarde').setAttribute('role', 'alert')
        $('aguarde').textContent = 'Não foi possível carregar os locais. Recarregue o mapa.'
      })

    function mover(p, zoom) {
      map.easeTo({
        center: p,
        offset: mobile() ? [0, -52] : [Math.min(170, innerWidth * 0.17), -32],
        zoom,
        duration: 500,
      })
    }
    function recarregar() {
      estiloPronto = false
      map.setStyle(atualizarEstilo(), { diff: false })
    }
    // Como o main.js da v5: o tema do aparelho mudou com o mapa aberto.
    if (esquema)
      ouvir(esquema, 'change', (e) => {
        escuro = temaDoAparelho(e)
        tema()
        recarregar()
      })
    $('divisas').onchange = $('nomes').onchange = recarregar
    $('mais').onclick = () => map.zoomIn()
    $('menos').onclick = () => map.zoomOut()
    $('inicio').onclick = () => {
      reset()
      const { center, zoom, offset } = posInicial()
      map.easeTo({ center, zoom, offset, duration: 520 })
    }
    $('cidade').onclick = () => {
      reset()
      map.fitBounds(limite[0].concat(limite[1]), {
        padding: mobile()
          ? { top: 194, right: 25, bottom: 65, left: 25 }
          : { top: 42, right: 78, bottom: 65, left: 385 },
        duration: 550,
      })
    }
    function camadas(mostrar) {
      const devolver = $('opcoes').contains(document.activeElement)
      $('opcoes').hidden = !mostrar
      if (mostrar) $('sairCamadas').focus()
      else if (devolver) $('camadas').focus()
      $('camadas').setAttribute('aria-expanded', mostrar)
    }
    $('camadas').onclick = () => camadas($('opcoes').hidden)
    $('sairCamadas').onclick = () => camadas(false)

    // "Dados do mapa": conteúdo da v5 e, depois dele, as regras, a privacidade e as atribuições
    // do serviço conectado.
    info = document.getElementById('v5-info').content.firstElementChild.cloneNode(true)
    for (const e of info.querySelectorAll('[data-i]')) e.append(icon(e.dataset.i))
    const regrasServico = no('div')
    const textoRegras = (opcoes) =>
      regrasServico.replaceChildren(...paragrafosComoFunciona(opcoes).map((t) => no('p', null, t)))
    textoRegras({ sorteio: null, publicar: null, resolver: null })
    Promise.all([lerValidacaoSorteio(), lerRelatosParaPublicar(), lerConfirmacoesParaResolver()])
      .then(([sorteio, publicar, resolver]) => {
        if (ativo) textoRegras({ sorteio, publicar, resolver })
      })
      .catch(() => {})
    const atribuicao = no('p')
    const osm = no('a', null, ATRIBUICAO.rotuloOsm)
    osm.href = ATRIBUICAO.urlOsm
    osm.target = '_blank'
    osm.rel = 'noopener'
    atribuicao.append(ATRIBUICAO.bairros, osm, ATRIBUICAO.fim)
    info.append(
      no('h3', null, 'Como funciona'),
      regrasServico,
      no('h3', null, 'Privacidade'),
      ...PRIVACIDADE.map((t) => no('p', null, t)),
      no('h3', null, 'Atribuições'),
      atribuicao,
    )
    el.append(info)
    $('fontes').onclick = $('dados-mapa').onclick = () => {
      camadas(false)
      info.showModal()
    }
    info.querySelector('#sairSobre').onclick = () => info.close()
    info.onclick = (e) => {
      if (e.target === info) info.close()
    }

    function simbolo(p) {
      const s = no('span', 'simbolo')
      s.style.setProperty('--c', cor(p))
      s.append(icon(p.icone || p.cat))
      return s
    }
    function fecharFicha() {
      const selecionado = atual
      fecharCartao?.()
      // A pergunta aberta só sai da ficha por guardarPergunta() (quem precisa da ficha chama).
      if (!pergunta) $('ficha').hidden = true
      atual = null
      marcador?.remove()
      marcador = null
      if (selecionado) {
        filtros()
        for (const fn of aoFecharFicha) fn()
      }
    }
    function reset() {
      fecharFicha()
      camadas(false)
      modo = ''
      $('lista').hidden = true
      $('explorar').hidden = false
      $('salvos').setAttribute('aria-pressed', 'false')
      filtros()
      // Ficha e lista fechadas: a pergunta guardada pode voltar.
      retomarDepois()
    }
    const distanciaTexto = (pt) => textoDistancia(distancia(pt, pos.pt))
    function subtitulo(p) {
      if (p.cat === 'parada') return 'Parada · OSM ' + p.osm
      if (p.cat === 'rua' || p.cat === 'bairro') return rotulos[p.cat] + ' · Jundiaí'
      return [rotulos[p.cat], p.bairro].filter(Boolean).join(' · ')
    }
    function resultados(titulo, itens, vazio) {
      guardarPergunta()
      fecharFicha()
      camadas(false)
      $('explorar').hidden = true
      $('lista').hidden = false
      const top = no('div', 'titulo')
      top.append(no('h2', null, titulo), btn('Fechar lista', 'x', reset))
      const r = no('div')
      r.id = 'resultados'
      $('lista').replaceChildren(top, r)
      top.querySelector('button').focus()
      if (!itens.length) {
        r.append(no('p', null, vazio))
        return
      }
      let n = 0
      const mais = no('button', 'mais', 'Ver mais')
      const exibir = () => {
        mais.remove()
        for (const p of itens.slice(n, n + 40)) {
          const b = no('button', 'item')
          const t = no('span')
          t.append(
            no('strong', null, p.nome),
            no('small', null, subtitulo(p) + (pos ? ' · ' + distanciaTexto(p.pt) : '')),
          )
          b.append(simbolo(p), t, icon('next'))
          b.onclick = () => selecionar(p)
          r.append(b)
        }
        n += 40
        if (n < itens.length) r.append(mais)
      }
      mais.onclick = exibir
      exibir()
    }
    function favoritos() {
      if (modo === 'salvos') return reset()
      reset()
      modo = 'salvos'
      $('salvos').setAttribute('aria-pressed', 'true')
      const itens = salvos.map((k) => indice.find((p) => key(p) === k)).filter(Boolean)
      resultados('Salvos', itens, 'Abra um local no mapa e toque na estrela para guardá-lo aqui.')
    }
    $('salvos').onclick = favoritos
    ouvir(document, 'keydown', (e) => {
      // Com a pergunta aberta, o Esc é dela (telas/pergunta.js dispensa).
      if (document.querySelector('dialog[open]') || pergunta) return
      if (e.key === 'Escape') {
        if (!$('opcoes').hidden) camadas(false)
        else if (atual) $('ficha').querySelector('[aria-label="Fechar local"]').click()
        else reset()
      }
    })
    async function copiar(p) {
      const url = new URL(location.href)
      url.search = ''
      url.hash = 'mapa'
      if (p.cat === 'pin') url.searchParams.set('p', p.pt.join(','))
      else url.searchParams.set('local', key(p))
      try {
        if (navigator.share) {
          await navigator.share({ title: p.nome, url: url.href })
          return
        }
        await navigator.clipboard.writeText(url.href)
        if (!ativo) return
        aviso('Link do local copiado.')
      } catch (e) {
        if (!ativo) return
        if (e.name !== 'AbortError') prompt('Copie o link deste local', url.href)
      }
    }
    function textoCoords(p) {
      return p.pt[1].toFixed(5) + ', ' + p.pt[0].toFixed(5) + (pos ? ' · ' + distanciaTexto(p.pt) : '')
    }
    function selecionar(p, aproximar = true) {
      camadas(false)
      guardarPergunta()
      fecharFicha()
      atual = p
      filtros()
      if (mobile()) $('lista').hidden = true
      const el = no('div'),
        sm = no('div', 'escolha')
      sm.style.setProperty('--c', cor(p))
      sm.append(icon(p.icone || p.cat))
      el.append(sm)
      marcador = new maplibregl.Marker({ element: el, anchor: 'bottom', offset: [0, -4] })
        .setLngLat(p.pt)
        .addTo(map)
      const invocador = document.activeElement
      const f = $('ficha')
      f.hidden = false
      f.tabIndex = -1
      f.focus({ preventScroll: true })
      f.replaceChildren()
      const top = no('div', 'titulo')
      top.append(simbolo(p), no('div', null, subtitulo(p)))
      if (p.cat !== 'pin') {
        const fav = btn('Salvar local', 'star', () => {
          const k = key(p)
          salvos = salvos.includes(k) ? salvos.filter((x) => x !== k) : [k, ...salvos]
          salvarLocal('edo-salvos', salvos)
          atualizar()
        })
        const atualizar = () => {
          const s = salvos.includes(key(p))
          fav.setAttribute('aria-pressed', s)
          fav.title = s ? 'Remover dos salvos' : 'Salvar local'
          fav.setAttribute('aria-label', fav.title)
        }
        atualizar()
        top.append(fav)
      }
      top.append(
        btn('Fechar local', 'x', () => {
          fecharFicha()
          if (modo === 'salvos') {
            modo = ''
            favoritos()
          } else if (modo) $('lista').hidden = false
          else reset()
          if (invocador?.isConnected && invocador !== document.body && invocador.getClientRects().length)
            invocador.focus()
          else $('inicio').focus()
        }),
      )
      f.append(top, no('h2', null, p.nome))
      if (p.ref && p.ref !== p.bairro && p.ref.length < 124) f.append(no('p', null, p.ref))
      const det = no('p', null, textoCoords(p))
      det.id = 'coords'
      f.append(det)
      if (p.osm) f.append(no('p', null, 'Parada colaborativa. Linhas urbanas não confirmadas neste ponto.'))
      const a = no('div', 'actions')
      const ir = btn('Aproximar', 'locate', () => mover(p.pt, Math.min(19, Math.max(map.getZoom() + 1, 17))), '')
      ir.append('Aproximar')
      const share = btn('Compartilhar', 'share', () => copiar(p), '')
      share.append('Compartilhar')
      a.append(ir, share)
      f.append(a)
      if (linhas[p.terminal]) {
        const link = no('a', null, 'Horários no SITU ↗')
        link.href = 'https://situ.jundiai.sp.gov.br/' + p.terminal + '.php'
        link.target = '_blank'
        link.rel = 'noopener'
        const t = no('h3', null, 'Linhas · ')
        t.append(link)
        f.append(t)
        for (const [codigo, nome] of linhas[p.terminal]) {
          const l = no('div', 'linha')
          l.append(no('b', null, codigo), no('span', null, nome))
          f.append(l)
        }
      }
      f.scrollTop = 0
      if (aproximar) mover(p.pt, p.cat === 'bairro' ? 14.5 : p.cat === 'rua' ? 16.2 : 16.7)
    }
    const pins = Object.keys(regras)
    // Antes da consulta aos lugares: quem devolver true fica com o clique (na Tarefa 3, o toque
    // num pino de ocorrência tem prioridade sobre a ficha de lugar e o toque livre).
    const antesDoClique = []
    map.on('click', (e) => {
      if (e.originalEvent.target.closest('.pino-relato')) return
      if (antesDoClique.some((fn) => fn(e))) return
      if (!$('opcoes').hidden) {
        camadas(false)
        return
      }
      if (!map.getLayer('destaque')) return
      const f = map.queryRenderedFeatures(e.point, { layers: pins })[0]
      if (f) {
        selecionar(lista[f.properties.id])
        return
      }
      if (atual || modo || fecharCartao) {
        reset()
        return
      }
      const xy = e.lngLat.toArray()
      if (dentroDoRecorte(xy)) selecionar(ponto(xy), mobile())
    })
    map.on('mousemove', (e) => {
      const tocaveis = [
        ...(map.getLayer('destaque') ? pins : []),
        ...(map.getLayer('ocorrencias') ? ['ocorrencias'] : []),
      ]
      map.getCanvas().style.cursor =
        tocaveis.length && map.queryRenderedFeatures(e.point, { layers: tocaveis }).length ? 'pointer' : ''
    })
    function precisao() {
      if (!map.getSource('cidade') || !map.getLayer('destaque')) return
      if (!map.getSource('precisao')) {
        map.addSource('precisao', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
        map.addLayer(
          {
            id: 'alcance',
            filter: ['==', ['get', 'tipo'], 'gps'],
            type: 'fill',
            source: 'precisao',
            paint: { 'fill-color': '#1b77fe', 'fill-opacity': 0.12, 'fill-outline-color': '#2577d7' },
          },
          'paradas',
        )
        // Contorno do raio de relato: fica oculto até a marcação do relato (etapa 3).
        map.addLayer(
          {
            id: 'limite-relato',
            type: 'line',
            source: 'precisao',
            filter: ['==', ['get', 'tipo'], 'limite'],
            layout: { visibility: 'none' },
            paint: {
              'line-color': escuro ? '#82eda6' : '#03594d',
              'line-dasharray': [3, 2],
              'line-width': 2,
            },
          },
          'paradas',
        )
      }
      if (!pos) {
        map.getSource('precisao').setData({ type: 'FeatureCollection', features: [] })
        return
      }
      const [x, y] = pos.pt
      function circulo(tipo, metros) {
        const delta = ((metros / 6371000) * 180) / Math.PI
        const pontos = Array.from({ length: 96 }, (_, i) => {
          const angulo = (i * Math.PI) / 48
          return [x + (delta * Math.cos(angulo)) / Math.cos((y * Math.PI) / 180), y + delta * Math.sin(angulo)]
        })
        pontos.push(pontos[0])
        return { type: 'Feature', properties: { tipo }, geometry: { type: 'Polygon', coordinates: [pontos] } }
      }
      map.getSource('precisao').setData({
        type: 'FeatureCollection',
        features: [circulo('limite', raio), ...(Number.isFinite(pos.m) && pos.m > 0 ? [circulo('gps', pos.m)] : [])],
      })
    }

    // GPS: estados de v5/gps.js refletidos no botão, no ponto azul, no círculo e na ficha.
    function mudouGps({ evento, pos: leitura, centralizar }) {
      const g = $('gps')
      if (evento === 'parado') {
        pos = null
        eu?.remove()
        eu = null
        precisao()
        if (atual) $('coords').textContent = textoCoords(atual)
        g.removeAttribute('aria-busy')
        g.classList.remove('ativo')
        $('compartilhar-gps').checked = false
        g.querySelector('b').textContent = 'Minha localização'
        g.title = 'Minha localização'
      } else if (evento === 'buscando') {
        $('compartilhar-gps').checked = true
        g.setAttribute('aria-busy', 'true')
        g.querySelector('b').textContent = 'Localizando…'
      } else if (evento === 'posicao') {
        pos = leitura
        const { pt, m } = pos
        g.removeAttribute('aria-busy')
        g.classList.add('ativo')
        g.title = 'Centralizar na minha localização'
        g.querySelector('b').textContent = 'Minha localização'
        if (!eu) eu = new maplibregl.Marker({ element: no('div', 'me') }).setLngLat(pt).addTo(map)
        else eu.setLngLat(pt)
        precisao()
        if (atual) $('coords').textContent = textoCoords(atual)
        if (centralizar && !atual) map.jumpTo({ center: pt, zoom: m <= 150 ? 16.8 : 14 })
        // Ao andar: pinos de novo (sem recentralizar) e, se der, uma pergunta.
        if (deveRecarregarPinos(posPinos, posLatLng(), posPinosMs, Date.now())) consultarPinos()
        retomarDepois()
      }
      // TODO etapa 3: 'expirou' (leitura passou da validade) atualiza "Confirme o local", como o
      // fiscal.atualizarGps() da v5. Sem a marcação do relato, nada muda na tela.
    }
    gps = criarGps({
      geolocation: window.isSecureContext ? navigator.geolocation ?? null : null,
      documento: document,
      janela: window,
      dentroDoRecorte,
      aoMudar: mudouGps,
      aoFalhar: (txt) => aviso(txt, 6500),
    })
    function recentrar() {
      reset()
      aviso('', 0)
      gps.localizar()
    }
    $('gps').onclick = $('retomar-gps').onclick = recentrar
    $('compartilhar-gps').onchange = (e) => {
      if (e.target.checked) gps.localizar()
      else gps.parar()
    }

    $('voltar').onclick = () => {
      location.hash = 'inicio-site'
    }
    // Até a etapa 3, #mapa/relatar abre a tela de relatar atual.
    $('relatar-painel').onclick = $('relatar-mapa').onclick = () => {
      location.hash = 'mapa/relatar'
    }
    const canvas = map.getCanvas()
    canvas.setAttribute(
      'aria-label',
      'Mapa de Jundiaí. Mova com as setas, amplie com mais e menos e marque o centro com Enter. Com um problema no centro, Enter abre o problema.',
    )
    canvas.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return
      // Um pino de problema a até 20 px do centro abre o cartão, como o toque.
      if (map.getLayer('ocorrencias')) {
        const cx = canvas.clientWidth / 2
        const cy = canvas.clientHeight / 2
        const achados = map.queryRenderedFeatures(
          [
            [cx - 20, cy - 20],
            [cx + 20, cy + 20],
          ],
          { layers: ['ocorrencias'] },
        )
        const f = pinoMaisPerto(
          achados.map((valor) => {
            // Centro do ícone: a ponta fica no ponto e o pino (40 px) sobe a partir dela.
            const { x, y } = map.project(valor.geometry.coordinates)
            return { xy: [x, y - PINO.lado / 2], valor }
          }),
          [cx, cy],
        )
        if (f) {
          abrirOcorrencia(f.properties)
          return
        }
      }
      const pt = map.getCenter().toArray()
      if (dentroDoRecorte(pt)) selecionar(ponto(pt))
      else aviso('Mova o centro para a área de Jundiaí.')
    })

    // ── Ocorrências ──────────────────────────────────────────────────────────────────────────
    const ficha = $('ficha')
    const posLatLng = () => (pos ? { lat: pos.pt[1], lng: pos.pt[0] } : null)

    // Camadas dos pinos, recolocadas a cada estilo novo (o setStyle do tema e das camadas apaga).
    // Só depois dos lugares (ou sem eles, se falharam): os pinos ficam acima dos ícones dos lugares
    // e a área, abaixo. montarLocais() chama de novo por aoCarregarEstilo.
    function montarPinos() {
      if (!ativo || !estiloPronto) return
      if (!map.getSource('pontos') && !semLocais) return
      if (imgsPinos)
        for (const [id, img] of Object.entries(imgsPinos))
          if (!map.hasImage(id)) map.addImage(id, img, { pixelRatio: 2 })
      if (!map.getSource('ocorrencias-area'))
        map.addSource('ocorrencias-area', { type: 'geojson', data: areasDosPinos(linhasPinos) })
      if (!map.getSource('ocorrencias'))
        map.addSource('ocorrencias', { type: 'geojson', data: featuresDosPinos(linhasPinos) })
      if (!map.getLayer('ocorrencias-area')) {
        // Abaixo da primeira camada de lugares (paradas, a de baixo em lugares.js).
        const abaixo = map.getLayer('paradas') ? 'paradas' : undefined
        map.addLayer(
          {
            id: 'ocorrencias-area',
            type: 'fill',
            source: 'ocorrencias-area',
            paint: { 'fill-color': TONS.pendente, 'fill-opacity': 0.16 },
          },
          abaixo,
        )
        map.addLayer(
          {
            id: 'ocorrencias-area-borda',
            type: 'line',
            source: 'ocorrencias-area',
            paint: { 'line-color': TONS.pendente, 'line-width': 2, 'line-dasharray': [3, 2] },
          },
          abaixo,
        )
      }
      if (imgsPinos && !map.getLayer('ocorrencias'))
        map.addLayer({
          id: 'ocorrencias',
          type: 'symbol',
          source: 'ocorrencias',
          layout: {
            'icon-image': ['get', 'img'],
            'icon-anchor': 'bottom',
            'icon-offset': [0, DESLOCAMENTO_PINO],
            'icon-allow-overlap': true,
            'icon-ignore-placement': true,
          },
        })
    }
    aoCarregarEstilo.push(montarPinos)
    desenharPinos()
      .then((imgs) => {
        if (!ativo) return
        imgsPinos = imgs
        montarPinos()
      })
      .catch((e) => {
        if (ativo) console.error(e)
      })

    function atualizarPinos() {
      if (!estiloPronto) return
      map.getSource('ocorrencias')?.setData(featuresDosPinos(linhasPinos))
      map.getSource('ocorrencias-area')?.setData(areasDosPinos(linhasPinos))
    }

    // Consulta da área visível (com margem): 300 ms depois de o mapa parar, sem repetir a mesma
    // chave e descartando respostas fora de ordem. Em falha, os pinos de antes ficam.
    async function consultarPinos(forcar = false) {
      if (!ativo) return
      const b = map.getBounds()
      const caixa = caixaComMargem({ oeste: b.getWest(), sul: b.getSouth(), leste: b.getEast(), norte: b.getNorth() }, 0.2)
      const quem = posLatLng()
      const chave = chaveConsulta(caixa, {}, quem)
      if (!forcar && chave === chavePinos) return
      chavePinos = chave
      const minha = ++seqPinos
      if (quem) {
        posPinos = quem
        posPinosMs = Date.now()
      }
      try {
        const linhas = await problemasNaArea({ caixa, userLat: quem?.lat ?? null, userLng: quem?.lng ?? null })
        if (!ativo || minha !== seqPinos) return
        const { pinos: novos, incompleto } = resultadoDaArea(linhas)
        linhasPinos = novos
        atualizarPinos()
        if (incompleto) aviso(AVISO_INCOMPLETO, 6500)
        else if (avisoDeFalha?.isConnected) aviso('', 0)
      } catch {
        if (!ativo || minha !== seqPinos) return
        if (chavePinos === chave) chavePinos = null
        // Fica até a próxima consulta boa ou até a pessoa fechar (sem prazo).
        const canais = no('a', null, 'E agora?')
        canais.href = '#/e-agora'
        const fechar = btn('Fechar aviso', 'x', () => aviso('', 0))
        avisoDeFalha = canais
        aviso(FALHA_PINOS, 0, canais, '. ', fechar)
      }
    }
    function agendarPinos() {
      clearTimeout(timerPinos)
      timerPinos = setTimeout(consultarPinos, ESPERA_PINOS_MS)
    }
    map.on('moveend', agendarPinos)
    agendarPinos()

    // Cartão do pino, na ficha do mapa. O toque no pino vem antes da ficha de lugar e do toque livre.
    function abrirOcorrencia(props) {
      camadas(false)
      guardarPergunta()
      fecharFicha()
      if (mobile()) $('lista').hidden = true
      fecharCartao = abrirCartao(ficha, props, {
        pos: posLatLng(),
        devolverFoco: map.getCanvas(),
        aoFechar() {
          fecharCartao = null
          retomarDepois()
        },
      })
    }
    antesDoClique.push((e) => {
      if (!map.getLayer('ocorrencias')) return false
      const { x, y } = e.point
      const f = map.queryRenderedFeatures(
        [
          [x - 6, y - 6],
          [x + 6, y + 6],
        ],
        { layers: ['ocorrencias'] },
      )[0]
      if (!f) return false
      abrirOcorrencia(f.properties)
      return true
    })

    // Perguntas: só sorteia com a ficha livre, sem diálogo aberto, com a aba visível e sem outra
    // chamada em curso. A que chega com algo aberto fica guardada e volta quando a ficha fica
    // livre (podeRetomar). Sair do mapa fecha sem dispensar.
    const algoAberto = () =>
      fecharCartao !== null || pergunta !== null || atual !== null || !!document.querySelector('dialog[open]')
    const visivel = () => document.visibilityState === 'visible'
    function mostrarPergunta(dados, p) {
      const esta = { dados, pos: p, abertura: null }
      pergunta = esta
      esta.abertura = abrirPergunta(ficha, dados, {
        devolverFoco: map.getCanvas(),
        aoResponder: () => consultarPinos(true),
        aoFechar() {
          if (pergunta === esta) pergunta = null
          retomarDepois()
        },
      })
    }
    // Quem precisa da ficha tira a pergunta dela sem dispensar e a guarda para depois.
    function guardarPergunta() {
      if (!pergunta) return
      const { dados, pos: p, abertura } = pergunta
      if (!abertura.encerrada()) guardada = { pergunta: dados, pos: p }
      abertura.fechar()
    }
    function tentarSortear() {
      const quem = posLatLng()
      if (!ativo || !quem || !sessaoAtual().usuario) return
      if (!podeSortearAgora({ visivel: visivel(), cartaoAberto: algoAberto(), emCurso: sorteando })) return
      const agora = Date.now()
      if (!deveSortearDeNovo(ultimaSorteada, quem, agora, ultimaSorteadaMs)) return
      ultimaSorteada = quem
      ultimaSorteadaMs = agora
      sorteando = true
      sortearPergunta(quem.lat, quem.lng)
        .then((q) => {
          if (!ativo || !q) return
          if (algoAberto() || !visivel()) guardada = { pergunta: q, pos: quem }
          else mostrarPergunta(q, quem)
        })
        .catch(() => {})
        .finally(() => {
          sorteando = false
        })
    }
    function retomar() {
      if (!ativo || !visivel() || algoAberto()) return
      const destino = destinoDaGuardada(guardada, posLatLng(), Date.now())
      const acao = acaoAoRetomar(destino)
      if (acao === 'abrir') {
        const g = guardada
        guardada = null
        mostrarPergunta(g.pergunta, g.pos)
        return
      }
      // A guardada ainda vale (longe ou sem posição): espera por ela, sem sortear outra.
      if (acao === 'esperar') return
      if (destino === 'descartar') guardada = null
      tentarSortear()
    }
    function retomarDepois() {
      clearTimeout(timerRetomar)
      timerRetomar = setTimeout(retomar, 0)
    }
    aoFecharFicha.add(retomarDepois)
    ouvir(info, 'close', retomarDepois)
    ouvir(document, 'visibilitychange', () => {
      if (visivel()) retomarDepois()
    })
    // Primeiro na desmontagem: fecha o cartão e a pergunta (sem dispensar) e para os timers.
    limpezas.unshift(() => {
      fecharCartao?.()
      pergunta?.abertura.fechar()
      clearTimeout(timerPinos)
      clearTimeout(timerRetomar)
    })

    // Entrada no mapa (navegar() da v5): pede a localização, ou espera a aba voltar.
    if (document.hidden) gps.adiar()
    else gps.localizar()
    $('inicio').focus({ preventScroll: true })

    return desmontar
  } catch (e) {
    desmontar()
    throw e
  }
}
